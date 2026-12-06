-- 0093 K11 repack: bulk stock → packed stock as ONE atomic server event (stock out of the bulk item, stock in to the
-- packed item, cost snapshot), or nothing. Loss is bulk taken minus what the packs hold; it is shown, never a
-- separate movement (the bulk-out quantity already removes it). Online only, owner/manager (POST_PURCHASES).
-- Cost: bulk qty × the bulk item's newest purchase NET unit cost (discount/extras spread as in FIFO) (else its cost_last price) spread over the packed
-- qty, frozen on the row. Profit FIFO: REPACK_OUT uses up bulk layers (not cost of goods sold); REPACK_IN is a
-- layer of the packed item at the snapshot (unknown when the bulk had no cost).
alter table stock_movements drop constraint stock_movements_source_type_check;
alter table stock_movements add constraint stock_movements_source_type_check check(source_type in (
  'PURCHASE','PURCHASE_VOID','SALE','SALE_VOID','RETURN','ADJUSTMENT',
  'SALE_RETURN','SALE_RETURN_VOID','PURCHASE_RETURN','PURCHASE_RETURN_VOID','REPACK_OUT','REPACK_IN'
));

create table repacks(
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references tenants(id), shop_id uuid not null references shops(id),
 business_date date not null,
 bulk_item_id uuid not null references items(id), bulk_qty_base numeric(18,6) not null check(bulk_qty_base>0),
 packed_item_id uuid not null references items(id), packed_qty_base numeric(18,6) not null check(packed_qty_base>0),
 bulk_unit_cost numeric(18,6) not null default 0 check(bulk_unit_cost>=0),
 packed_unit_cost numeric(18,6) not null default 0 check(packed_unit_cost>=0),
 cost_total_paise bigint not null default 0 check(cost_total_paise>=0),
 cost_known boolean not null,
 note text check(note is null or char_length(note)<=200),
 created_by uuid not null default auth.uid(), created_at timestamptz not null default now(),
 updated_at bigint not null default 0, deleted_at bigint, client_id text not null,
 check(bulk_item_id<>packed_item_id),
 unique(tenant_id,client_id)
);
create index repacks_shop_idx on repacks(tenant_id,shop_id,business_date);
create trigger repacks_set_updated_at before insert or update on repacks for each row execute function set_updated_at();
create trigger audit_repacks after insert or update on repacks for each row execute function audit_row_change();
alter table repacks enable row level security;
revoke all on repacks from public,anon,authenticated;
grant select on repacks to authenticated;
create policy repacks_read on repacks for select
 using(tenant_id=current_tenant_id() and deleted_at is null and c1_shop_visible(shop_id));

create or replace function post_repack(p_shop_id uuid,p_bulk_item_id uuid,p_bulk_qty_base numeric,
  p_packed_item_id uuid,p_packed_qty_base numeric,p_note text,p_client_id text) returns uuid
language plpgsql security definer set search_path=public as $$
declare v_tenant uuid; v_id uuid; v_on_hand numeric; v_cost numeric; v_known boolean; v_tz text; v_date date;
begin
 if not has_perm('POST_PURCHASES') then raise exception 'not permitted'; end if;
 if p_client_id is null or char_length(p_client_id) not between 1 and 100 then raise exception 'invalid client id'; end if;
 v_tenant:=phase3_assert_shop(p_shop_id);
 -- Idempotent replay: the same client id returns the posted repack (only if it is the same request).
 select id into v_id from repacks where tenant_id=v_tenant and client_id=p_client_id;
 if found then
   if exists(select 1 from repacks where id=v_id and (shop_id,bulk_item_id,bulk_qty_base,packed_item_id,packed_qty_base)
             is distinct from (p_shop_id,p_bulk_item_id,p_bulk_qty_base::numeric(18,6),p_packed_item_id,p_packed_qty_base::numeric(18,6)))
   then raise exception 'DSB_REPACK_CLIENT_ID_REUSED: this repack id was used for a different repack'; end if;
   return v_id;
 end if;
 if p_bulk_qty_base is null or p_bulk_qty_base<=0 or p_packed_qty_base is null or p_packed_qty_base<=0
   or p_bulk_qty_base<>p_bulk_qty_base::numeric(18,6) or p_packed_qty_base<>p_packed_qty_base::numeric(18,6)
 then raise exception 'DSB_REPACK_QTY: enter quantities above 0'; end if;
 if p_bulk_item_id is not distinct from p_packed_item_id then raise exception 'DSB_REPACK_SAME_ITEM: pick a different packed item'; end if;
 if (select count(*) from items where tenant_id=v_tenant and id in (p_bulk_item_id,p_packed_item_id) and deleted_at is null and is_active)<>2
 then raise exception 'item not found'; end if;
 -- Serialise stock changes of the bulk item so two repacks (or a repack and a sale check) cannot both pass.
 perform 1 from items where tenant_id=v_tenant and id=p_bulk_item_id for update;
 select coalesce(sum(qty_base),0) into v_on_hand from stock_movements
  where tenant_id=v_tenant and shop_id=p_shop_id and item_id=p_bulk_item_id and deleted_at is null;
 if v_on_hand<p_bulk_qty_base then
   raise exception 'DSB_REPACK_STOCK: only % of the bulk item in stock',trim(trailing '.' from trim(trailing '0' from v_on_hand::text));
 end if;
 -- Net line cost, as the FIFO purchase layers count it: bill discount and extra charges spread by line total.
 select (case when t.lt_sum>0 then pbi.line_total_paise::numeric*(greatest(pb.subtotal_paise-pb.discount_paise,0)+pb.extra_charges_paise)/t.lt_sum
              else 0 end)/pbi.base_qty into v_cost
  from purchase_bill_items pbi join purchase_bills pb on pb.tenant_id=pbi.tenant_id and pb.id=pbi.purchase_bill_id
  cross join lateral (select sum(x.line_total_paise) lt_sum from purchase_bill_items x where x.tenant_id=pbi.tenant_id and x.purchase_bill_id=pbi.purchase_bill_id) t
  where pbi.tenant_id=v_tenant and pbi.shop_id=p_shop_id and pbi.item_id=p_bulk_item_id and pb.status='POSTED' and pbi.base_qty>0
  order by pb.business_date desc,pb.created_at desc,pbi.created_at desc limit 1;
 if v_cost is null then
   select ip.price_paise::numeric/case ip.unit_level when 1 then coalesce(i.conv1,1)*coalesce(i.conv2,1) when 2 then coalesce(i.conv2,1) else 1 end
    into v_cost
    from item_prices ip join items i on i.tenant_id=ip.tenant_id and i.id=ip.item_id
    where ip.tenant_id=v_tenant and ip.item_id=p_bulk_item_id and ip.kind='cost_last' and ip.deleted_at is null
      and ip.effective_from<=clock_timestamp() and (ip.effective_to is null or ip.effective_to>clock_timestamp())
      and (ip.shop_id=p_shop_id or ip.shop_id is null)
    order by (ip.shop_id=p_shop_id) desc,ip.effective_from desc,ip.id desc limit 1;
 end if;
 v_known:=v_cost is not null; v_cost:=coalesce(v_cost,0);
 v_tz:=coalesce((select timezone from shops where id=p_shop_id),'Asia/Kolkata');
 v_date:=(clock_timestamp() at time zone v_tz)::date;
 insert into repacks(tenant_id,shop_id,business_date,bulk_item_id,bulk_qty_base,packed_item_id,packed_qty_base,
   bulk_unit_cost,packed_unit_cost,cost_total_paise,cost_known,note,client_id)
 values(v_tenant,p_shop_id,v_date,p_bulk_item_id,p_bulk_qty_base,p_packed_item_id,p_packed_qty_base,
   v_cost,round(v_cost*p_bulk_qty_base/p_packed_qty_base,6),round(v_cost*p_bulk_qty_base)::bigint,v_known,
   nullif(trim(p_note),''),p_client_id)
 returning id into v_id;
 insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id) values
  (v_tenant,p_shop_id,p_bulk_item_id,'REPACK_OUT',v_id,-p_bulk_qty_base,p_client_id||':out'),
  (v_tenant,p_shop_id,p_packed_item_id,'REPACK_IN',v_id,p_packed_qty_base,p_client_id||':in');
 return v_id;
end $$;
revoke all on function post_repack(uuid,uuid,numeric,uuid,numeric,text,text) from public,anon;
grant execute on function post_repack(uuid,uuid,numeric,uuid,numeric,text,text) to authenticated;

create or replace function profit_line_costs(p_tenant uuid,p_shop_id uuid,p_from date,p_to date)
returns table(line_id uuid,item_id uuid,d date,qty numeric,known_cost bigint,est_qty numeric,est_cost bigint,unknown_qty numeric)
language plpgsql stable security definer set search_path=public as $$
#variable_conflict use_column
declare
 v_tz text:=coalesce((select s.timezone from shops s where s.id=p_shop_id and s.tenant_id=p_tenant),'Asia/Kolkata');
 e record; v_item uuid:=null;
 q_qty numeric[]:='{}'; q_unit numeric[]:='{}'; q_known boolean[]:='{}'; v_head int:=1;
 v_cum numeric:=0; v_booked bigint:=0; v_line_known bigint; v_last_unit numeric; v_need numeric; v_take numeric; v_known_raw numeric; v_unk_q numeric; v_est_unit numeric; v_est_q numeric;
begin
 for e in
  with pl0 as (
   select pbi.id,pbi.item_id,pbi.purchase_bill_id,pbi.line_no,pbi.line_total_paise,pbi.base_qty,pbi.created_at,
          b.business_date,b.extra_charges_paise,greatest(b.subtotal_paise-b.discount_paise,0) net,
          sum(pbi.line_total_paise) over (partition by pbi.purchase_bill_id) lt_sum,
          row_number() over (partition by pbi.purchase_bill_id order by pbi.line_no desc) rn_last
   from purchase_bill_items pbi join purchase_bills b on b.tenant_id=pbi.tenant_id and b.id=pbi.purchase_bill_id
   where pbi.tenant_id=p_tenant and pbi.shop_id=p_shop_id and b.status='POSTED' and b.business_date<=p_to and pbi.base_qty>0
  ), pl1 as (  -- bill discount and extra charges are spread over the lines by line total: floor, remainder on the last line
   select pl0.*,
     case when lt_sum>0 then floor(line_total_paise::numeric*net/lt_sum) else 0 end dshare,
     case when lt_sum>0 then floor(line_total_paise::numeric*extra_charges_paise/lt_sum) else 0 end eshare
   from pl0
  ), purchase_layers as (
   select pl1.item_id,pl1.business_date d,pl1.created_at ts,pl1.line_no,pl1.id oid,pl1.base_qty qty,
     ((case when pl1.lt_sum=0 then 0
            when pl1.rn_last=1 then pl1.net-(sum(pl1.dshare) over (partition by pl1.purchase_bill_id)-pl1.dshare)
            else pl1.dshare end)
      +(case when pl1.rn_last=1 then pl1.extra_charges_paise-(sum(pl1.eshare) over (partition by pl1.purchase_bill_id)-pl1.eshare)
             else pl1.eshare end))::numeric/pl1.base_qty unit,
     true known
   from pl1
  ), repack_layers as (  -- K11: packed stock in at the cost snapshot taken when the repack was posted
   select r.packed_item_id item_id,r.business_date d,sm.created_at ts,0 line_no,sm.id oid,sm.qty_base qty,
          r.packed_unit_cost unit,r.cost_known known
   from repacks r join stock_movements sm on sm.tenant_id=r.tenant_id and sm.source_type='REPACK_IN' and sm.source_id=r.id
   where r.tenant_id=p_tenant and r.shop_id=p_shop_id and r.business_date<=p_to
  ), first_unit as (
   select distinct on (item_id) item_id,unit from (select item_id,d,ts,line_no,oid,unit from purchase_layers
     union all select item_id,d,ts,line_no,oid,unit from repack_layers where known) fl order by item_id,d,ts,line_no,oid
  ), returned_lines as (
   select sri.sale_invoice_item_id line_id
   from sale_return_items sri join sale_returns sr on sr.tenant_id=sri.tenant_id and sr.id=sri.sale_return_id
   where sri.tenant_id=p_tenant and sri.shop_id=p_shop_id and sr.status='POSTED' and sr.business_date between p_from and p_to
  ), ev as (
   select item_id,d,0 ko,ts,line_no,oid,'L' kind,qty,unit,known,false wanted from purchase_layers
   union all
   select item_id,d,0,ts,line_no,oid,'L',qty,unit,known,false from repack_layers
   union all
   select r.bulk_item_id,r.business_date,1,sm.created_at,0,sm.id,'O',-sm.qty_base,0::numeric,true,false
   from repacks r join stock_movements sm on sm.tenant_id=r.tenant_id and sm.source_type='REPACK_OUT' and sm.source_id=r.id
   where r.tenant_id=p_tenant and r.shop_id=p_shop_id and r.business_date<=p_to
   union all
   select sm.item_id,(sm.created_at at time zone v_tz)::date,0,sm.created_at,0,sm.id,'L',sm.qty_base,0::numeric,false,false
   from stock_movements sm
   where sm.tenant_id=p_tenant and sm.shop_id=p_shop_id and sm.source_type='ADJUSTMENT' and sm.qty_base>0
     and (sm.created_at at time zone v_tz)::date<=p_to
   union all
   select sii.item_id,si.business_date,1,sii.created_at,sii.line_no,sii.id,'S',sii.base_qty,0::numeric,true,
          (si.business_date between p_from and p_to or sii.id in (select line_id from returned_lines))
   from sale_invoice_items sii join sale_invoices si on si.tenant_id=sii.tenant_id and si.id=sii.sale_invoice_id
   where sii.tenant_id=p_tenant and sii.shop_id=p_shop_id and si.status='FINALIZED' and si.business_date<=p_to and sii.base_qty>0
   union all
   select pri.item_id,pr.business_date,1,pri.created_at,0,pri.id,'O',pri.base_qty,0::numeric,true,false
   from purchase_return_items pri join purchase_returns pr on pr.tenant_id=pri.tenant_id and pr.id=pri.purchase_return_id
   where pri.tenant_id=p_tenant and pri.shop_id=p_shop_id and pr.status='POSTED' and pr.business_date<=p_to and pri.base_qty>0
   union all
   select sm.item_id,(sm.created_at at time zone v_tz)::date,1,sm.created_at,0,sm.id,'O',-sm.qty_base,0::numeric,true,false
   from stock_movements sm
   where sm.tenant_id=p_tenant and sm.shop_id=p_shop_id and sm.source_type='ADJUSTMENT' and sm.qty_base<0
     and (sm.created_at at time zone v_tz)::date<=p_to
  )
  select ev.*,fu.unit first_unit
  from ev left join first_unit fu on fu.item_id=ev.item_id
  order by ev.item_id,ev.d,ev.ko,ev.ts,ev.line_no,ev.oid
 loop
  if e.item_id is distinct from v_item then
   v_item:=e.item_id; q_qty:='{}'; q_unit:='{}'; q_known:='{}'; v_head:=1; v_last_unit:=null; v_cum:=0; v_booked:=0;
  end if;
  if e.kind='L' then
   q_qty:=q_qty||e.qty; q_unit:=q_unit||e.unit; q_known:=q_known||e.known;
   if e.known then v_last_unit:=e.unit; end if;
  else
   v_need:=e.qty; v_known_raw:=0; v_unk_q:=0;
   while v_need>0 and v_head<=coalesce(array_length(q_qty,1),0) loop
    v_take:=least(v_need,q_qty[v_head]);
    if q_known[v_head] then v_known_raw:=v_known_raw+v_take*q_unit[v_head]; else v_unk_q:=v_unk_q+v_take; end if;
    q_qty[v_head]:=q_qty[v_head]-v_take;
    if q_qty[v_head]=0 then v_head:=v_head+1; end if;
    v_need:=v_need-v_take;
   end loop;
   if e.kind='S' then
    -- Round the RUNNING exact cost, not each line: lines then add up to the exact cost within half a paisa
    -- instead of losing up to half a paisa on every line (3 pieces costing 10.03 sold one by one: 3.34+3.34+3.35).
    v_cum:=v_cum+v_known_raw; v_line_known:=round(v_cum)::bigint-v_booked; v_booked:=v_booked+v_line_known;
   end if;
   if e.kind='S' and e.wanted then
    v_est_q:=v_unk_q+v_need;
    v_est_unit:=coalesce(v_last_unit,e.first_unit);
    line_id:=e.oid; item_id:=e.item_id; d:=e.d; qty:=e.qty; known_cost:=v_line_known;
    if v_est_unit is null then est_qty:=0; est_cost:=0; unknown_qty:=v_est_q;
    else est_qty:=v_est_q; est_cost:=round(v_est_q*v_est_unit)::bigint; unknown_qty:=0; end if;
    return next;
   end if;
  end if;
 end loop;
end $$;
revoke all on function profit_line_costs(uuid,uuid,date,date) from public,anon,authenticated,service_role;

create or replace function get_stock_valuation(p_shop_id uuid)
returns table(item_id uuid,item_name text,qty_base numeric,cost_paise bigint,value_paise bigint)
language plpgsql stable security definer set search_path=public as $$
declare v_tenant uuid:=phase6_assert_report_access();
begin
 perform phase3_assert_shop(p_shop_id);
 return query
 with latest_purchase as (
  select distinct on (pbi.item_id) pbi.item_id,
   case when pbi.base_qty>0 then round(pbi.line_total_paise::numeric/pbi.base_qty)::bigint else 0::bigint end unit_cost
  from purchase_bill_items pbi join purchase_bills pb on pb.tenant_id=pbi.tenant_id and pb.id=pbi.purchase_bill_id
  where pbi.tenant_id=v_tenant and pbi.shop_id=p_shop_id and pb.status='POSTED'
  order by pbi.item_id,pb.business_date desc,pb.created_at desc,pbi.created_at desc
 ), latest_repack as (  -- K11: a packed item never bought is valued at its newest repack cost snapshot
  select distinct on (r.packed_item_id) r.packed_item_id item_id,round(r.packed_unit_cost)::bigint unit_cost
  from repacks r where r.tenant_id=v_tenant and r.shop_id=p_shop_id and r.cost_known
  order by r.packed_item_id,r.business_date desc,r.created_at desc
 ), latest_price as (
  select distinct on (ip.item_id) ip.item_id,
   round(ip.price_paise::numeric/case ip.unit_level when 1 then coalesce(i.conv1,1)*coalesce(i.conv2,1) when 2 then coalesce(i.conv2,1) else 1 end)::bigint unit_cost
  from item_prices ip join items i on i.tenant_id=ip.tenant_id and i.id=ip.item_id
  where ip.tenant_id=v_tenant and ip.kind='cost_last'
    and ip.deleted_at is null and ip.effective_from<=clock_timestamp()
    and (ip.effective_to is null or ip.effective_to>clock_timestamp())
    and (ip.shop_id=p_shop_id or ip.shop_id is null)
  order by ip.item_id,(ip.shop_id=p_shop_id) desc,ip.effective_from desc,ip.id desc
 ), valued as (
  select i.id,i.name,coalesce(sc.qty_base,0) qty,coalesce(lp.unit_cost,lr.unit_cost,lpr.unit_cost,0)::bigint cost
  from items i left join stock_current sc on sc.tenant_id=i.tenant_id and sc.shop_id=p_shop_id and sc.item_id=i.id
  left join latest_purchase lp on lp.item_id=i.id left join latest_repack lr on lr.item_id=i.id left join latest_price lpr on lpr.item_id=i.id
  where i.tenant_id=v_tenant and i.deleted_at is null
 )
 select id,name,qty,cost,round(qty*cost)::bigint from valued order by name;
end $$;

create or replace function phase6_export_tenant(p_shop_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare v_base jsonb; v_tenant uuid;
begin
 v_base:=phase6_export_tenant_v4_base(p_shop_id); v_tenant:=(v_base->>'tenantId')::uuid;
 return v_base || jsonb_build_object(
  'schemaVersion',4,
  'saleReturns',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from sale_returns where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'saleReturnLines',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from sale_return_items where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'purchaseReturns',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from purchase_returns where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'purchaseReturnLines',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from purchase_return_items where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'accountOpenings',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from account_openings where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'openingSettlements',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from opening_settlements where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'financialRequests',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from financial_requests where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'shopFinancialHistory',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from shop_financial_history where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'supplierPaymentSchedules',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from supplier_payment_schedules where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'partyMerges',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from party_merges where tenant_id=v_tenant) x),'[]'::jsonb),
  'purchaseCharges',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from purchase_bill_charges where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'purchaseImages',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from purchase_bill_images where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'documentRemarks',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from document_remarks where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'documentRemarkEvents',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.version,x.id) from (select * from document_remark_events where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'storefrontSettings',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from storefront_settings where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'storefrontItems',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from storefront_items where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'orders',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from orders where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'orderItems',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select oi.* from order_items oi join orders o on o.id=oi.order_id where oi.tenant_id=v_tenant and o.shop_id=p_shop_id) x),'[]'::jsonb),
  'orderEvents',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select oe.* from order_events oe join orders o on o.id=oe.order_id where oe.tenant_id=v_tenant and o.shop_id=p_shop_id) x),'[]'::jsonb),
  'stockReservations',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from stock_reservations where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'salePriceFlags',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from sale_price_flags where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'itemExpiryMarks',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from item_expiry_marks where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'saleBuyerGstin',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from sale_buyer_gstin where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'gstr1Filings',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from gstr1_filings where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'repacks',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from repacks where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb)
 );
end $$;
