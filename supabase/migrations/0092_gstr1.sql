-- 0092 K8 GSTR-1: (1) the buyer's GSTIN is snapshotted when a sale is created, so a later edit or DPDP erasure of the
-- customer never moves a filed B2B invoice to B2C; (2) get_gstr1_lines returns per-line taxable/tax for sales, credit
-- notes (sale returns) and voided invoices, which the app groups into the GSTR-1 tables; (3) gstr1_filings records that
-- the owner filed a month, with a fingerprint of that month's lines. Filing NEVER blocks a sale or return (a confirmed
-- offline sale must not be refused); a later change to a filed month is shown as a warning to correct in GSTR-1A.
create table sale_buyer_gstin(
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references tenants(id), shop_id uuid not null references shops(id),
 sale_invoice_id uuid not null references sale_invoices(id),
 gstin text not null check (gstin=upper(gstin) and char_length(gstin)=15),
 created_by uuid, created_at timestamptz not null default now(),
 updated_at bigint not null default 0, deleted_at bigint, client_id text not null,
 unique(sale_invoice_id), unique(tenant_id,client_id)
);
create trigger sale_buyer_gstin_set_updated_at before insert or update on sale_buyer_gstin for each row execute function set_updated_at();
create trigger audit_sale_buyer_gstin after insert or update on sale_buyer_gstin for each row execute function audit_row_change();
alter table sale_buyer_gstin enable row level security;
revoke all on sale_buyer_gstin from public,anon,authenticated;
grant select on sale_buyer_gstin to authenticated;
create policy sale_buyer_gstin_read on sale_buyer_gstin for select
 using(tenant_id=current_tenant_id() and deleted_at is null and c1_shop_visible(shop_id));

create function k8_snapshot_buyer_gstin() returns trigger
language plpgsql security definer set search_path=public as $$
declare v_gstin text;
begin
 if new.customer_id is null then return new; end if;
 select upper(regexp_replace(c.gstin,'\s','','g')) into v_gstin from customers c where c.id=new.customer_id and c.tenant_id=new.tenant_id;
 if v_gstin is not null and char_length(v_gstin)=15 then
  insert into sale_buyer_gstin(tenant_id,shop_id,sale_invoice_id,gstin,created_by,client_id)
   values(new.tenant_id,new.shop_id,new.id,v_gstin,new.created_by,'gstin:'||new.id::text)
   on conflict(sale_invoice_id) do nothing;
 end if;
 return new;
end $$;
revoke all on function k8_snapshot_buyer_gstin() from public,anon,authenticated;
create trigger sale_invoices_buyer_gstin after insert on sale_invoices for each row execute function k8_snapshot_buyer_gstin();

-- Backfill: existing sales take the customer's CURRENT GSTIN (best available; erased customers have none).
insert into sale_buyer_gstin(tenant_id,shop_id,sale_invoice_id,gstin,created_by,client_id)
select si.tenant_id,si.shop_id,si.id,upper(regexp_replace(c.gstin,'\s','','g')),si.created_by,'gstin:'||si.id::text
 from sale_invoices si join customers c on c.id=si.customer_id and c.tenant_id=si.tenant_id
 where char_length(upper(regexp_replace(coalesce(c.gstin,''),'\s','','g')))=15
on conflict do nothing;

-- One row per sale line, credit-note line, or voided invoice (kind). Amounts in paise; taxable+tax = line gross after
-- bill discount/round-off allocation, same basis as get_gst_summary.
create function get_gstr1_lines(p_shop_id uuid,p_from date,p_to date)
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
  where sii.tenant_id=v_tenant and sii.shop_id=p_shop_id and si.status='FINALIZED' and si.business_date between p_from and p_to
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
  from sale_invoices si where si.tenant_id=v_tenant and si.shop_id=p_shop_id and si.status='VOID' and si.doc_no is not null
   and si.business_date between p_from and p_to
 union all
 select 'void_credit_note',sr.id,sr.doc_no,sr.business_date,null,null,null,null,null,null,0::numeric,0,0::bigint,0::bigint,0::bigint
  from sale_returns sr where sr.tenant_id=v_tenant and sr.shop_id=p_shop_id and sr.status='VOID' and sr.doc_no is not null
   and sr.business_date between p_from and p_to
 order by 1,4,3,9;
end $$;
revoke all on function get_gstr1_lines(uuid,date,date) from public,anon;
grant execute on function get_gstr1_lines(uuid,date,date) to authenticated;

create table gstr1_filings(
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references tenants(id), shop_id uuid not null references shops(id),
 period text not null check (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 fingerprint text not null, line_count integer not null, taxable_paise bigint not null, tax_paise bigint not null,
 filed_by uuid not null default auth.uid(), created_by uuid not null default auth.uid(), created_at timestamptz not null default now(),
 updated_at bigint not null default 0, deleted_at bigint, client_id text not null,
 unique(shop_id,period), unique(tenant_id,client_id)
);
create trigger gstr1_filings_set_updated_at before insert or update on gstr1_filings for each row execute function set_updated_at();
create trigger audit_gstr1_filings after insert or update on gstr1_filings for each row execute function audit_row_change();
alter table gstr1_filings enable row level security;
revoke all on gstr1_filings from public,anon,authenticated;
grant select on gstr1_filings to authenticated;
create policy gstr1_filings_read on gstr1_filings for select
 using(tenant_id=current_tenant_id() and deleted_at is null and c1_shop_visible(shop_id));

create function k8_gstr1_fingerprint(p_shop_id uuid,p_period text,out fingerprint text,out line_count integer,out taxable bigint,out tax bigint)
language plpgsql stable security definer set search_path=public as $$
declare v_from date:=to_date(p_period||'-01','YYYY-MM-DD');
begin
 select md5(coalesce(string_agg(concat_ws('|',l.kind,l.doc_id,l.doc_no,l.business_date,l.buyer_gstin,l.hsn,l.unit_name,l.qty,l.rate_bp,l.taxable_paise,l.tax_paise),';'
   order by l.kind,l.doc_id,l.hsn,l.rate_bp,l.taxable_paise,l.tax_paise,l.qty),'')),
  count(*)::int,coalesce(sum(case when l.kind='credit_note' then -l.taxable_paise else l.taxable_paise end),0)::bigint,
  coalesce(sum(case when l.kind='credit_note' then -l.tax_paise else l.tax_paise end),0)::bigint
 into fingerprint,line_count,taxable,tax
 from get_gstr1_lines(p_shop_id,v_from,(v_from+interval '1 month'-interval '1 day')::date) l;
end $$;
revoke all on function k8_gstr1_fingerprint(uuid,text) from public,anon,authenticated;

create function mark_gstr1_filed(p_shop_id uuid,p_period text,p_client_id text) returns uuid
language plpgsql security definer set search_path=public as $$
declare v_tenant uuid:=current_tenant_id(); v_id uuid; f record;
begin
 if coalesce("current_role"(),'')<>'owner' then raise exception 'DSB_OWNER_ONLY: only the owner can mark GSTR-1 filed'; end if;
 perform phase3_assert_shop(p_shop_id);
 if p_period is null or p_period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then raise exception 'DSB_GSTR1_PERIOD: period must be YYYY-MM'; end if;
 if to_date(p_period||'-01','YYYY-MM-DD')>current_date then raise exception 'DSB_GSTR1_PERIOD: that month has not started'; end if;
 if p_client_id is null or char_length(p_client_id) not between 1 and 100 then raise exception 'invalid client id'; end if;
 select * into f from k8_gstr1_fingerprint(p_shop_id,p_period);
 insert into gstr1_filings(tenant_id,shop_id,period,fingerprint,line_count,taxable_paise,tax_paise,client_id)
  values(v_tenant,p_shop_id,p_period,f.fingerprint,f.line_count,f.taxable,f.tax,p_client_id)
  on conflict(shop_id,period) do update set fingerprint=excluded.fingerprint,line_count=excluded.line_count,
   taxable_paise=excluded.taxable_paise,tax_paise=excluded.tax_paise,filed_by=auth.uid(),deleted_at=null
  returning id into v_id;
 return v_id;
end $$;
revoke all on function mark_gstr1_filed(uuid,text,text) from public,anon;
grant execute on function mark_gstr1_filed(uuid,text,text) to authenticated;

-- Filed months with "changed since filing" (current fingerprint differs).
create function get_gstr1_filings(p_shop_id uuid)
returns table(period text,filed_at timestamptz,taxable_paise bigint,tax_paise bigint,changed boolean,now_taxable_paise bigint,now_tax_paise bigint)
language plpgsql stable security definer set search_path=public as $$
declare v_tenant uuid:=phase6_assert_report_access();
begin
 perform phase3_assert_shop(p_shop_id);
 return query select g.period,g.created_at,g.taxable_paise,g.tax_paise,f.fingerprint<>g.fingerprint,f.taxable,f.tax
  from gstr1_filings g cross join lateral k8_gstr1_fingerprint(p_shop_id,g.period) f
  where g.tenant_id=v_tenant and g.shop_id=p_shop_id and g.deleted_at is null order by g.period desc limit 24;
end $$;
revoke all on function get_gstr1_filings(uuid) from public,anon;
grant execute on function get_gstr1_filings(uuid) to authenticated;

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
  'gstr1Filings',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from gstr1_filings where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb)
 );
end $$;

-- Review: a customer attached or changed before finalisation also takes the snapshot (finalised rows are immutable).
create trigger sale_invoices_buyer_gstin_upd after update of customer_id,status on sale_invoices for each row
 when (new.status='FINALIZED' and new.customer_id is not null) execute function k8_snapshot_buyer_gstin();
