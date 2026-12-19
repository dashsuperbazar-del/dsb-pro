-- MIG 0102 stockclose (owner 19 Dec): until sales billing goes live, a shelf count closes the period.
-- Per item: sold = system stock − counted − damaged, posted as ONE summary sale at the owner's amounts
-- (no customer, no payment: the cash was handled outside DSB Pro), left out of the day book, the counter
-- reconciliation and GST (old DSB / the CA files GST); profit (FIFO) still counts it. Damaged stock and
-- stock found above the system figure are ADJUSTMENT movements with no money. Recorded on stock_counts
-- (kind='close'), so backup/export and RLS already cover it. Design: docs/STOCK_CLOSE_PLAN.md.

alter table sale_invoices add column summary_kind text check (summary_kind in ('stock_close'));
alter table stock_counts add column kind text not null default 'count' check (kind in ('count','close'));
alter table stock_counts add column sale_invoice_id uuid;
alter table stock_counts add constraint stock_counts_sale_fk foreign key (tenant_id,sale_invoice_id) references sale_invoices(tenant_id,id);
alter table stock_count_lines add column sold_qty numeric(18,6) not null default 0 check (sold_qty>=0);
alter table stock_count_lines add column damaged_qty numeric(18,6) not null default 0 check (damaged_qty>=0);
alter table stock_count_lines add column amount_paise bigint not null default 0 check (amount_paise>=0);
alter table stock_count_lines add column amount_estimated boolean not null default false;

-- A stock-close sale is a summary, not a counter sale: no return (it would refund cash that never came in)
-- and no void (stock would jump back above the shelf count). A wrong close is corrected by the next count.
create or replace function stock_close_sale_guard() returns trigger language plpgsql set search_path=public as $$
begin
 if tg_table_name='sale_returns' then
   if exists(select 1 from sale_invoices where tenant_id=new.tenant_id and id=new.sale_invoice_id and summary_kind is not null) then
     raise exception 'DSB_STOCK_CLOSE_SALE: a stock-close summary sale cannot be returned; correct it with the next stock count';
   end if;
 elsif old.summary_kind is not null and (new.status is distinct from old.status or new.total_paise<>old.total_paise
       or new.summary_kind is distinct from old.summary_kind) then
   raise exception 'DSB_STOCK_CLOSE_SALE: a stock-close summary sale cannot be voided or changed; correct it with the next stock count';
 end if;
 return new;
end $$;
create trigger sale_returns_stock_close_guard before insert on sale_returns for each row execute function stock_close_sale_guard();
create trigger sale_invoices_stock_close_guard before update on sale_invoices for each row execute function stock_close_sale_guard();
revoke all on function stock_close_sale_guard() from public,anon,authenticated,service_role;

create or replace function post_stock_close(p_shop_id uuid,p_lines jsonb,p_notes text,p_client_id text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 v_tenant uuid; v_role text:="current_role"(); v_existing stock_counts%rowtype; v_count uuid; v_sale uuid:=null;
 v_date date; v_line jsonb; v_ord bigint; v_item items%rowtype; v_ids uuid[]:='{}';
 v_expected numeric; v_counted numeric; v_damaged numeric; v_amount bigint; v_now numeric; v_sold numeric; v_adj numeric;
 v_level int; v_factor numeric; v_qty numeric; v_price bigint; v_gross bigint; v_line_id uuid;
 v_seq bigint; v_prefix text; v_doc text; v_subtotal bigint:=0; v_discount bigint:=0; v_total bigint:=0; v_sale_line int:=0;
begin
 if not has_perm('COUNT_STOCK') or not has_perm('POST_SALES') or coalesce(v_role,'') not in ('owner','manager') then
   raise exception 'not permitted';
 end if;
 v_tenant:=phase3_assert_shop(p_shop_id);
 if p_client_id is null or btrim(p_client_id)='' then raise exception 'client_id required'; end if;
 select * into v_existing from stock_counts where tenant_id=v_tenant and client_id=p_client_id;
 if found then
   return jsonb_build_object('stockCountId',v_existing.id,'saleInvoiceId',v_existing.sale_invoice_id);
 end if;
 if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then
   raise exception 'DSB_STOCK_CLOSE_INVALID: a stock close needs at least one item';
 end if;
 perform dsb_lock_shop_finance(v_tenant,p_shop_id);
 v_date:=shop_business_date(p_shop_id);

 -- Validate every line and lock its stock row (item order, as post_sale) before writing anything.
 for v_line in select value from jsonb_array_elements(p_lines) loop
   if jsonb_typeof(v_line->'item_id')<>'string' or jsonb_typeof(v_line->'expected_base')<>'number'
      or jsonb_typeof(v_line->'counted_base')<>'number' or jsonb_typeof(coalesce(v_line->'damaged_base','0'::jsonb))<>'number'
      or jsonb_typeof(v_line->'amount_paise')<>'number' or (v_line->>'amount_paise')!~'^[0-9]+$' then
     raise exception 'DSB_STOCK_CLOSE_INVALID: invalid stock close line';
   end if;
   if (v_line->>'item_id')::uuid=any(v_ids) then raise exception 'DSB_STOCK_CLOSE_INVALID: an item appears twice'; end if;
   if (v_line->>'counted_base')::numeric<0 or coalesce((v_line->>'damaged_base')::numeric,0)<0 then
     raise exception 'DSB_STOCK_CLOSE_INVALID: counted and damaged cannot be negative';
   end if;
   if not exists(select 1 from items where id=(v_line->>'item_id')::uuid and tenant_id=v_tenant and deleted_at is null) then
     raise exception 'item not in tenant';
   end if;
   v_ids:=array_append(v_ids,(v_line->>'item_id')::uuid);
 end loop;
 for v_ord in 1..array_length(v_ids,1) loop
   insert into stock_current(tenant_id,shop_id,item_id,on_hand,reserved) values(v_tenant,p_shop_id,v_ids[v_ord],0,0) on conflict do nothing;
 end loop;
 perform 1 from stock_current where tenant_id=v_tenant and shop_id=p_shop_id and item_id=any(v_ids) order by item_id for update;

 insert into stock_counts(tenant_id,shop_id,business_date,status,notes,posted_at,client_id,kind)
 values(v_tenant,p_shop_id,v_date,'POSTED',nullif(btrim(coalesce(p_notes,'')),''),clock_timestamp(),p_client_id,'close')
 returning id into v_count;

 for v_line,v_ord in select value,ordinality from jsonb_array_elements(p_lines) with ordinality loop
   v_expected:=(v_line->>'expected_base')::numeric; v_counted:=(v_line->>'counted_base')::numeric;
   v_damaged:=coalesce((v_line->>'damaged_base')::numeric,0); v_amount:=(v_line->>'amount_paise')::bigint;
   select on_hand into v_now from stock_current where tenant_id=v_tenant and shop_id=p_shop_id and item_id=(v_line->>'item_id')::uuid;
   if v_now<>v_expected then
     raise exception 'DSB_STOCK_CHANGED: stock changed since the count was shown (now %, shown %); recount',v_now,v_expected;
   end if;
   if v_damaged>greatest(v_expected-v_counted,0) then
     raise exception 'DSB_STOCK_CLOSE_INVALID: damaged is more than the shelf is short (system %, counted %)',v_expected,v_counted;
   end if;
   v_sold:=v_expected-v_counted-v_damaged; if v_sold<0 then v_sold:=0; end if;
   if (v_sold>0 and v_amount<=0) or (v_sold=0 and v_amount<>0) then
     raise exception 'DSB_STOCK_CLOSE_INVALID: sold stock needs an amount, and an amount needs sold stock';
   end if;
   v_adj:=v_counted-v_expected+v_sold;
   insert into stock_count_lines(tenant_id,shop_id,stock_count_id,item_id,expected_qty,counted_qty,reason,client_id,
     sold_qty,damaged_qty,amount_paise,amount_estimated)
   values(v_tenant,p_shop_id,v_count,(v_line->>'item_id')::uuid,v_expected,v_counted,
     case when v_adj>0 then 'found' when v_adj<0 then 'damaged' end,p_client_id||':line:'||v_ord::text,
     v_sold,v_damaged,v_amount,coalesce((v_line->>'estimated')::boolean,false))
   returning id into v_line_id;
   if v_adj<>0 then
     insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id)
     values(v_tenant,p_shop_id,(v_line->>'item_id')::uuid,'ADJUSTMENT',v_count,v_adj,'stock-close:'||v_line_id::text);
   end if;
 end loop;

 -- One summary sale for everything sold, each line in the item's smallest unit at exactly the owner's amount:
 -- price = ceil(amount/qty), line discount = gross − amount (subtotal = Σ line_total + discount holds).
 -- Totals first (a finalized invoice is immutable), then the header, then the lines.
 for v_line in select to_jsonb(l) from stock_count_lines l where l.stock_count_id=v_count and l.sold_qty>0 order by l.client_id loop
   select * into v_item from items where id=(v_line->>'item_id')::uuid and tenant_id=v_tenant;
   v_level:=case when v_item.unit3 is not null then 3 when v_item.unit2 is not null then 2 else 1 end;
   v_factor:=case v_level when 1 then coalesce(v_item.conv1,1)*coalesce(v_item.conv2,1) when 2 then coalesce(v_item.conv2,1) else 1 end;
   v_qty:=(v_line->>'sold_qty')::numeric/v_factor; v_amount:=(v_line->>'amount_paise')::bigint;
   v_price:=ceil(v_amount/v_qty)::bigint; v_gross:=round(v_qty*v_price)::bigint;
   v_subtotal:=v_subtotal+v_gross; v_discount:=v_discount+(v_gross-v_amount); v_total:=v_total+v_amount;
 end loop;
 if v_total>0 then
   -- Its own series (CLOSE-), never a tax-invoice number: the GST invoice series stays gap-free.
   v_seq:=next_doc_no(p_shop_id,'STOCK_CLOSE');
   v_doc:='CLOSE-'||lpad(v_seq::text,6,'0');
   insert into sale_invoices(tenant_id,shop_id,customer_id,doc_no,doc_seq,business_date,status,subtotal_paise,discount_paise,
     extra_charges_paise,round_off_paise,total_paise,notes,finalized_at,client_id,invoice_type,tax_paise,summary_kind)
   values(v_tenant,p_shop_id,null,v_doc,v_seq,v_date,'FINALIZED',v_subtotal,v_discount,0,0,v_total,'Stock close: sales before billing',now(),
     p_client_id||':sale','gst_included',0,'stock_close')
   returning id into v_sale;
   for v_line in select to_jsonb(l) from stock_count_lines l where l.stock_count_id=v_count and l.sold_qty>0 order by l.client_id loop
     select * into v_item from items where id=(v_line->>'item_id')::uuid and tenant_id=v_tenant;
     v_level:=case when v_item.unit3 is not null then 3 when v_item.unit2 is not null then 2 else 1 end;
     v_factor:=case v_level when 1 then coalesce(v_item.conv1,1)*coalesce(v_item.conv2,1) when 2 then coalesce(v_item.conv2,1) else 1 end;
     v_qty:=(v_line->>'sold_qty')::numeric/v_factor; v_amount:=(v_line->>'amount_paise')::bigint;
     v_price:=ceil(v_amount/v_qty)::bigint; v_gross:=round(v_qty*v_price)::bigint; v_sale_line:=v_sale_line+1;
     insert into sale_invoice_items(tenant_id,shop_id,sale_invoice_id,item_id,line_no,item_name_snapshot,hsn_snapshot,tax_rate_bp_snapshot,
       unit_name_snapshot,conv1_snapshot,conv2_snapshot,unit_level,entry_mode,is_big_unit,qty,base_qty,price_kind,unit_price_paise,
       discount_paise,line_total_paise,client_id,price_source,list_price_snapshot_paise,overridden_by,tax_paise)
     values(v_tenant,p_shop_id,v_sale,v_item.id,v_sale_line,v_item.name,v_item.hsn,v_item.tax_rate_bp,
       case v_level when 1 then v_item.unit1 when 2 then v_item.unit2 else v_item.unit3 end,v_item.conv1,v_item.conv2,v_level,
       case v_level when 1 then 'big' when 2 then 'small' else 'piece' end,v_level=1,v_qty,(v_line->>'sold_qty')::numeric,'retail',
       v_price,v_gross-v_amount,v_amount,p_client_id||':sale:line:'||v_sale_line::text,'manual',
       sp_list_price(v_tenant,p_shop_id,v_item.id,'retail',v_level),auth.uid(),0);
     insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id)
     values(v_tenant,p_shop_id,v_item.id,'SALE',v_sale,-(v_line->>'sold_qty')::numeric,p_client_id||':sale:stock:'||v_sale_line::text);
   end loop;
   update stock_counts set sale_invoice_id=v_sale where id=v_count;
 end if;
 return jsonb_build_object('stockCountId',v_count,'saleInvoiceId',v_sale,'totalPaise',v_total);
exception when unique_violation then
 select * into v_existing from stock_counts where tenant_id=v_tenant and client_id=p_client_id;
 if found then return jsonb_build_object('stockCountId',v_existing.id,'saleInvoiceId',v_existing.sale_invoice_id); end if;
 raise;
end $$;
revoke all on function post_stock_close(uuid,jsonb,text,text) from public,anon,service_role;
grant execute on function post_stock_close(uuid,jsonb,text,text) to authenticated;

-- Reports re-issued whole (day book, shop-day reconciliation from 0036; GST summary from 0065) with the one
-- change `summary_kind is null` on sales: a stock close is not counter takings and is not filed for GST here.
create or replace function get_day_book(p_shop_id uuid,p_from date,p_to date)
returns table(business_date date,sales_paise bigint,purchases_paise bigint,receipts_paise bigint,payments_paise bigint,expenses_paise bigint,net_cashflow_paise bigint)
language plpgsql stable security definer set search_path=public as $$
declare v_tenant uuid:=phase6_assert_report_access();
begin
 perform phase3_assert_shop(p_shop_id);
 return query
 with d as (select generate_series(p_from,p_to,'1 day'::interval)::date entry_date)
 select d.entry_date,
  (coalesce((select sum(total_paise) from sale_invoices s where s.tenant_id=v_tenant and s.shop_id=p_shop_id and s.status='FINALIZED' and s.summary_kind is null and s.business_date=d.entry_date),0)
   -coalesce((select sum(total_paise) from sale_returns r where r.tenant_id=v_tenant and r.shop_id=p_shop_id and r.status='POSTED' and r.business_date=d.entry_date),0))::bigint,
  (coalesce((select sum(total_paise) from purchase_bills b where b.tenant_id=v_tenant and b.shop_id=p_shop_id and b.status='POSTED' and b.business_date=d.entry_date),0)
   -coalesce((select sum(total_paise) from purchase_returns r where r.tenant_id=v_tenant and r.shop_id=p_shop_id and r.status='POSTED' and r.business_date=d.entry_date),0))::bigint,
  coalesce((select sum(case when direction='in' then amount_paise else -amount_paise end) from payments p
    where p.tenant_id=v_tenant and p.shop_id=p_shop_id and p.kind in ('customer','walkin') and p.status='POSTED' and p.business_date=d.entry_date),0)::bigint,
  coalesce((select sum(case when direction='out' then amount_paise else -amount_paise end) from payments p
    where p.tenant_id=v_tenant and p.shop_id=p_shop_id and p.kind='party' and p.status='POSTED' and p.business_date=d.entry_date),0)::bigint,
  coalesce((select sum(amount_paise) from expenses e where e.tenant_id=v_tenant and e.shop_id=p_shop_id and e.status='POSTED' and e.business_date=d.entry_date),0)::bigint,
  (coalesce((select sum(case when direction='in' then amount_paise else -amount_paise end) from payments p
     where p.tenant_id=v_tenant and p.shop_id=p_shop_id and p.kind in ('customer','walkin') and p.status='POSTED' and p.business_date=d.entry_date),0)
   -coalesce((select sum(case when direction='out' then amount_paise else -amount_paise end) from payments p
     where p.tenant_id=v_tenant and p.shop_id=p_shop_id and p.kind='party' and p.status='POSTED' and p.business_date=d.entry_date),0)
   -coalesce((select sum(amount_paise) from expenses e where e.tenant_id=v_tenant and e.shop_id=p_shop_id and e.status='POSTED' and e.business_date=d.entry_date),0))::bigint
 from d order by d.entry_date;
end $$;

create or replace function get_shop_day_reconciliation(p_shop_id uuid,p_business_date date)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare v_tenant uuid; v_date date; v_result jsonb;
begin
 v_tenant:=phase3_assert_shop(p_shop_id); v_date:=coalesce(p_business_date,shop_business_date(p_shop_id));
 with finalized as (
  select id,total_paise,discount_paise,extra_charges_paise from sale_invoices
  where tenant_id=v_tenant and shop_id=p_shop_id and business_date=v_date and status='FINALIZED' and summary_kind is null and deleted_at is null
 ), voided as (
  select id,total_paise from sale_invoices where tenant_id=v_tenant and shop_id=p_shop_id and business_date=v_date and status='VOID' and summary_kind is null and deleted_at is null
 ), day_returns as (
  select id,total_paise,cash_refund_paise from sale_returns
  where tenant_id=v_tenant and shop_id=p_shop_id and business_date=v_date and status='POSTED' and deleted_at is null
 ), direct_sale_receipts as (
  select p.id,p.amount_paise,p.mode from payments p join finalized f on f.id=p.source_sale_invoice_id
  where p.tenant_id=v_tenant and p.shop_id=p_shop_id and p.business_date=v_date and p.status='POSTED'
    and p.deleted_at is null and p.kind in ('walkin','customer') and p.direction='in'
 ), standalone_customer_receipts as (
  select p.id,p.amount_paise,p.mode from payments p
  where p.tenant_id=v_tenant and p.shop_id=p_shop_id and p.business_date=v_date and p.status='POSTED'
    and p.deleted_at is null and p.kind='customer' and p.source_sale_invoice_id is null and p.direction='in'
 ), standalone_allocations as (
  select r.id payment_id,coalesce(sum(pa.amount_paise) filter(where pa.status='POSTED' and pa.deleted_at is null),0)::bigint allocated_paise
  from standalone_customer_receipts r left join payment_allocations pa on pa.payment_id=r.id and pa.tenant_id=v_tenant group by r.id
 ), customer_cash as (
  select amount_paise::bigint signed_amount,mode from direct_sale_receipts
  union all select amount_paise::bigint,mode from standalone_customer_receipts
  union all select -p.amount_paise::bigint,p.mode from payments p
    where p.tenant_id=v_tenant and p.shop_id=p_shop_id and p.business_date=v_date and p.status='POSTED'
      and p.deleted_at is null and p.kind in ('walkin','customer') and p.direction='out'
 ), balance_events as (
  select customer_id,total_paise::bigint delta from sale_invoices
   where tenant_id=v_tenant and shop_id=p_shop_id and customer_id is not null and status='FINALIZED' and deleted_at is null
  union all
  select customer_id,case when direction='in' then -amount_paise else amount_paise end::bigint from payments
   where tenant_id=v_tenant and shop_id=p_shop_id and kind='customer' and customer_id is not null and status='POSTED' and deleted_at is null
  union all
  select customer_id,-total_paise::bigint from sale_returns
   where tenant_id=v_tenant and shop_id=p_shop_id and customer_id is not null and status='POSTED' and deleted_at is null
 ), customer_balances_now as (
  select customer_id,sum(delta)::bigint balance_paise from balance_events group by customer_id
 ), sold_base as (
  select sii.item_id,max(sii.item_name_snapshot) item_name,
    sum(sii.base_qty)::numeric sold_qty_smallest,count(*)::bigint sale_lines
  from sale_invoice_items sii join sale_invoices si on si.id=sii.sale_invoice_id and si.tenant_id=sii.tenant_id
  where sii.tenant_id=v_tenant and sii.shop_id=p_shop_id and si.business_date=v_date and si.status='FINALIZED' and si.summary_kind is null
    and sii.deleted_at is null and si.deleted_at is null group by sii.item_id
 ), returned_base as (
  select sri.item_id,max(sri.item_name_snapshot) item_name,sum(sri.base_qty)::numeric returned_qty_smallest
  from sale_return_items sri join sale_returns sr on sr.tenant_id=sri.tenant_id and sr.id=sri.sale_return_id
  where sri.tenant_id=v_tenant and sri.shop_id=p_shop_id and sr.business_date=v_date and sr.status='POSTED'
  group by sri.item_id
 ), sold as (
  select coalesce(s.item_id,r.item_id) item_id,coalesce(s.item_name,r.item_name) item_name,
    coalesce(s.sale_lines,0)::bigint sale_lines,
    coalesce(s.sold_qty_smallest,0)-coalesce(r.returned_qty_smallest,0) sold_qty_net
  from sold_base s full outer join returned_base r using(item_id)
 )
 select jsonb_build_object(
  'businessDate',v_date,
  'invoiceCount',(select count(*)::bigint from finalized),
  'salesTotalPaise',coalesce((select sum(total_paise) from finalized),0)::bigint,
  'saleReturnCount',(select count(*)::bigint from day_returns),
  'saleReturnTotalPaise',coalesce((select sum(total_paise) from day_returns),0)::bigint,
  'cashRefundPaise',coalesce((select sum(cash_refund_paise) from day_returns),0)::bigint,
  'netSalesTotalPaise',(coalesce((select sum(total_paise) from finalized),0)-coalesce((select sum(total_paise) from day_returns),0))::bigint,
  'discountPaise',coalesce((select sum(discount_paise) from finalized),0)::bigint,
  'extraChargesPaise',coalesce((select sum(extra_charges_paise) from finalized),0)::bigint,
  'voidCount',(select count(*)::bigint from voided),
  'voidedTotalPaise',coalesce((select sum(total_paise) from voided),0)::bigint,
  'directSaleReceiptsPaise',coalesce((select sum(amount_paise) from direct_sale_receipts),0)::bigint,
  'creditCreatedPaise',greatest(coalesce((select sum(total_paise) from finalized),0)-coalesce((select sum(amount_paise) from direct_sale_receipts),0),0)::bigint,
  'standaloneCustomerReceiptsPaise',coalesce((select sum(amount_paise) from standalone_customer_receipts),0)::bigint,
  'standaloneAllocatedPaise',coalesce((select sum(allocated_paise) from standalone_allocations),0)::bigint,
  'standaloneAdvancePaise',coalesce((select sum(greatest(r.amount_paise-a.allocated_paise,0)) from standalone_customer_receipts r join standalone_allocations a on a.payment_id=r.id),0)::bigint,
  'allCustomerReceiptsPaise',coalesce((select sum(signed_amount) from customer_cash),0)::bigint,
  'paymentModes',coalesce((select jsonb_build_object(
    'cash',coalesce(sum(signed_amount) filter(where mode='cash'),0)::bigint,
    'upi',coalesce(sum(signed_amount) filter(where mode='upi'),0)::bigint,
    'card',coalesce(sum(signed_amount) filter(where mode='card'),0)::bigint,
    'bank',coalesce(sum(signed_amount) filter(where mode='bank'),0)::bigint,
    'other',coalesce(sum(signed_amount) filter(where mode='other'),0)::bigint) from customer_cash),
    '{"cash":0,"upi":0,"card":0,"bank":0,"other":0}'::jsonb),
  'currentCustomerOutstandingPaise',coalesce((select sum(greatest(balance_paise,0)) from customer_balances_now),0)::bigint,
  'currentCustomerAdvancePaise',coalesce((select sum(greatest(-balance_paise,0)) from customer_balances_now),0)::bigint,
  'soldItems',coalesce((select jsonb_agg(jsonb_build_object(
    'itemId',s.item_id,'name',s.item_name,'soldQtySmallest',s.sold_qty_net,'saleLines',s.sale_lines,
    'smallestUnit',coalesce(i.unit3,i.unit2,i.unit1),'currentStockSmallest',coalesce(sc.qty_base,0)) order by s.item_name)
    from sold s join items i on i.id=s.item_id and i.tenant_id=v_tenant
    left join stock_current sc on sc.tenant_id=v_tenant and sc.shop_id=p_shop_id and sc.item_id=s.item_id),'[]'::jsonb)
 ) into v_result;
 return v_result;
end $$;

create or replace function get_gst_summary(p_shop_id uuid,p_from date,p_to date)
returns table(tax_rate_bp integer,taxable_sales_paise bigint,gross_sales_paise bigint,taxable_purchases_paise bigint,gross_purchases_paise bigint)
language plpgsql stable security definer set search_path=public as $$
declare v_tenant uuid:=phase6_assert_report_access();
begin
 perform phase3_assert_shop(p_shop_id);
 return query
 with sale_lines as (
  select rate,phase65_sale_line_cap(line_id) adjusted,extra_taxable from (
   select sii.id line_id,sii.tax_rate_bp_snapshot rate,
    case when si.invoice_type='gst_extra' then sii.line_total_paise-sii.tax_paise end extra_taxable
    from sale_invoice_items sii
    join sale_invoices si on si.tenant_id=sii.tenant_id and si.id=sii.sale_invoice_id
    where sii.tenant_id=v_tenant and sii.shop_id=p_shop_id and si.status='FINALIZED' and si.summary_kind is null and si.business_date between p_from and p_to
  ) original_lines
  union all
  select sri.tax_rate_bp_snapshot,-sri.amount_paise,
   case when si.invoice_type='gst_extra' then
     -(sri.amount_paise-case when sii.line_total_paise>0 then round(sri.amount_paise::numeric*sii.tax_paise/sii.line_total_paise)::bigint else 0 end)
   end
   from sale_return_items sri
   join sale_returns sr on sr.tenant_id=sri.tenant_id and sr.id=sri.sale_return_id
   join sale_invoice_items sii on sii.tenant_id=sri.tenant_id and sii.id=sri.sale_invoice_item_id
   join sale_invoices si on si.tenant_id=sii.tenant_id and si.id=sii.sale_invoice_id
   where sri.tenant_id=v_tenant and sri.shop_id=p_shop_id and sr.status='POSTED' and sr.business_date between p_from and p_to
 ), purchase_lines as (
  select pbi.tax_rate_bp_snapshot rate,
   phase65_purchase_line_cap(pbi.id) adjusted
  from purchase_bill_items pbi join purchase_bills pb on pb.tenant_id=pbi.tenant_id and pb.id=pbi.purchase_bill_id
  where pbi.tenant_id=v_tenant and pbi.shop_id=p_shop_id and pb.status='POSTED' and pb.business_date between p_from and p_to
  union all
  select pri.tax_rate_bp_snapshot,-pri.amount_paise from purchase_return_items pri
   join purchase_returns pr on pr.tenant_id=pri.tenant_id and pr.id=pri.purchase_return_id
   where pri.tenant_id=v_tenant and pri.shop_id=p_shop_id and pr.status='POSTED' and pr.business_date between p_from and p_to
 ), s as (
  select rate,sum(adjusted)::bigint gross,
   sum(case when extra_taxable is null then adjusted else 0 end)::bigint incl_gross,
   sum(coalesce(extra_taxable,0))::bigint extra_taxable
  from sale_lines group by rate
 ),
 p as (select rate,sum(adjusted)::bigint gross from purchase_lines group by rate),rates as (select rate from s union select rate from p)
 select r.rate,(round(coalesce(s.incl_gross,0)*10000.0/(10000+r.rate))+coalesce(s.extra_taxable,0))::bigint,coalesce(s.gross,0)::bigint,
  round(coalesce(p.gross,0)*10000.0/(10000+r.rate))::bigint,coalesce(p.gross,0)::bigint
 from rates r left join s using(rate) left join p using(rate) order by r.rate;
end $$;

-- GSTR-1 lines re-issued whole from 0092 with the same filter: a stock close is not filed from DSB Pro.
create or replace function get_gstr1_lines(p_shop_id uuid,p_from date,p_to date)
returns table(kind text,doc_id uuid,doc_no text,business_date date,buyer_gstin text,buyer_name text,
 orig_doc_no text,orig_date date,hsn text,unit_name text,qty numeric,rate_bp integer,
 taxable_paise bigint,tax_paise bigint,doc_total_paise bigint)
language plpgsql stable security definer set search_path=public as $$
declare v_tenant uuid:=phase6_assert_report_access();
begin
 perform phase3_assert_shop(p_shop_id);
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>400 then raise exception 'DSB_GSTR1_RANGE: choose a period of up to one year'; end if;
 return query
 with sl as (
  select si.id,si.doc_no,si.business_date,si.total_paise,si.customer_id,si.invoice_type,
   sii.hsn_snapshot,sii.unit_name_snapshot,sii.qty,sii.tax_rate_bp_snapshot rate,sii.line_total_paise,sii.tax_paise line_tax,
   phase65_sale_line_cap(sii.id) adjusted
  from sale_invoice_items sii join sale_invoices si on si.tenant_id=sii.tenant_id and si.id=sii.sale_invoice_id
  where sii.tenant_id=v_tenant and sii.shop_id=p_shop_id and si.status='FINALIZED' and si.summary_kind is null and si.business_date between p_from and p_to
 ), sl2 as (
  select sl.*, case when invoice_type='gst_extra' then line_total_paise-line_tax
   else round(adjusted*10000.0/(10000+rate))::bigint end taxable from sl
 ), rl as (
  select sr.id,sr.doc_no,sr.business_date,sr.total_paise,si.customer_id,si.id inv_id,si.doc_no inv_no,si.business_date inv_date,
   sri.hsn_snapshot,sri.unit_name_snapshot,sri.qty,sri.tax_rate_bp_snapshot rate,sri.amount_paise,
   case when si.invoice_type='gst_extra' then
     sri.amount_paise-case when sii.line_total_paise>0 then round(sri.amount_paise::numeric*sii.tax_paise/sii.line_total_paise)::bigint else 0 end
   else round(sri.amount_paise*10000.0/(10000+sri.tax_rate_bp_snapshot))::bigint end taxable
  from sale_return_items sri
  join sale_returns sr on sr.tenant_id=sri.tenant_id and sr.id=sri.sale_return_id
  join sale_invoice_items sii on sii.tenant_id=sri.tenant_id and sii.id=sri.sale_invoice_item_id
  join sale_invoices si on si.tenant_id=sii.tenant_id and si.id=sii.sale_invoice_id
  where sri.tenant_id=v_tenant and sri.shop_id=p_shop_id and sr.status='POSTED' and sr.business_date between p_from and p_to
 )
 select 'sale'::text,sl2.id,sl2.doc_no,sl2.business_date,g.gstin,c.name,null::text,null::date,sl2.hsn_snapshot,sl2.unit_name_snapshot,
   sl2.qty::numeric,sl2.rate,sl2.taxable,(sl2.adjusted-sl2.taxable)::bigint,sl2.total_paise::bigint
  from sl2 left join sale_buyer_gstin g on g.tenant_id=v_tenant and g.sale_invoice_id=sl2.id and g.deleted_at is null
  left join customers c on c.id=sl2.customer_id and c.tenant_id=v_tenant
 union all
 select 'credit_note',rl.id,rl.doc_no,rl.business_date,g.gstin,c.name,rl.inv_no,rl.inv_date,rl.hsn_snapshot,rl.unit_name_snapshot,
   rl.qty::numeric,rl.rate,rl.taxable,(rl.amount_paise-rl.taxable)::bigint,rl.total_paise::bigint
  from rl left join sale_buyer_gstin g on g.tenant_id=v_tenant and g.sale_invoice_id=rl.inv_id and g.deleted_at is null
  left join customers c on c.id=rl.customer_id and c.tenant_id=v_tenant
 union all
 select 'void_invoice',si.id,si.doc_no,si.business_date,null,null,null,null,null,null,0::numeric,0,0::bigint,0::bigint,0::bigint
  from sale_invoices si where si.tenant_id=v_tenant and si.shop_id=p_shop_id and si.status='VOID' and si.summary_kind is null and si.doc_no is not null
   and si.business_date between p_from and p_to
 union all
 select 'void_credit_note',sr.id,sr.doc_no,sr.business_date,null,null,null,null,null,null,0::numeric,0,0::bigint,0::bigint,0::bigint
  from sale_returns sr where sr.tenant_id=v_tenant and sr.shop_id=p_shop_id and sr.status='VOID' and sr.doc_no is not null
   and sr.business_date between p_from and p_to
 order by 1,4,3,9;
end $$;
