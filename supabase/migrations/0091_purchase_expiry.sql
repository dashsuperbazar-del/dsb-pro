-- 0091 K7 expiry: an expiry date per purchase line, kept as metadata OFF the FIFO/stock/cost path
-- (no stock, cost, profit or ledger query reads it). One mark per line; a correction updates it (audited).
create table item_expiry_marks(
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references tenants(id), shop_id uuid not null references shops(id),
 item_id uuid not null references items(id),
 purchase_bill_item_id uuid not null references purchase_bill_items(id),
 expiry_date date not null,
 created_by uuid not null default auth.uid(), created_at timestamptz not null default now(),
 updated_at bigint not null default 0, deleted_at bigint, client_id text not null,
 unique(purchase_bill_item_id), unique(tenant_id,client_id)
);
create index item_expiry_marks_due_idx on item_expiry_marks(tenant_id,shop_id,expiry_date) where deleted_at is null;
create trigger item_expiry_marks_set_updated_at before insert or update on item_expiry_marks for each row execute function set_updated_at();
create trigger audit_item_expiry_marks after insert or update on item_expiry_marks for each row execute function audit_row_change();
alter table item_expiry_marks enable row level security;
revoke all on item_expiry_marks from public,anon,authenticated;
grant select on item_expiry_marks to authenticated;
create policy item_expiry_marks_read on item_expiry_marks for select
 using(tenant_id=current_tenant_id() and deleted_at is null and c1_shop_visible(shop_id));

create or replace function set_purchase_line_expiry(p_line_id uuid,p_expiry date,p_client_id text) returns uuid
language plpgsql security definer set search_path=public as $$
declare v_tenant uuid:=current_tenant_id(); v_line purchase_bill_items%rowtype; v_id uuid;
begin
 if not has_perm('POST_PURCHASES') then raise exception 'not permitted'; end if;
 if p_expiry is null or p_expiry < date '2000-01-01' or p_expiry > date '2100-01-01' then raise exception 'DSB_EXPIRY_INVALID: enter a real expiry date'; end if;
 if p_client_id is null or char_length(p_client_id) not between 1 and 100 then raise exception 'invalid client id'; end if;
 select l.* into v_line from purchase_bill_items l join purchase_bills b on b.id=l.purchase_bill_id
  where l.id=p_line_id and l.tenant_id=v_tenant and b.status='POSTED';
 if not found then raise exception 'purchase line not found'; end if;
 perform phase3_assert_shop(v_line.shop_id);
 insert into item_expiry_marks(tenant_id,shop_id,item_id,purchase_bill_item_id,expiry_date,client_id)
  values(v_tenant,v_line.shop_id,v_line.item_id,v_line.id,p_expiry,p_client_id)
  on conflict(purchase_bill_item_id) do update set expiry_date=excluded.expiry_date
  returning id into v_id;
 return v_id;
end $$;
revoke all on function set_purchase_line_expiry(uuid,date,text) from public,anon;
grant execute on function set_purchase_line_expiry(uuid,date,text) to authenticated;

-- Lines (still in stock on a FIFO view) expiring within p_days of the shop's business date (or already expired) for items still in stock.
create or replace function get_near_expiry(p_shop_id uuid,p_days int) returns table(
 item_id uuid,item_name text,expiry_date date,days_left int,bill_date date,bill_no text,line_qty numeric,unit_name text,on_hand numeric)
language plpgsql stable security definer set search_path=public as $$
declare v_tenant uuid; v_today date;
begin
 v_tenant:=phase3_assert_shop(p_shop_id);
 if p_days is null or p_days not between 0 and 365 then raise exception 'invalid days'; end if;
 v_today:=shop_business_date(p_shop_id);
 return query
 select m.item_id,i.name,m.expiry_date,(m.expiry_date-v_today)::int,b.business_date,b.bill_no,l.qty,l.unit_name_snapshot,s.on_hand
 from item_expiry_marks m
 join purchase_bill_items l on l.id=m.purchase_bill_item_id
 join purchase_bills b on b.id=l.purchase_bill_id and b.status='POSTED'
 join items i on i.id=m.item_id
 join stock_current s on s.tenant_id=m.tenant_id and s.shop_id=m.shop_id and s.item_id=m.item_id
 where m.tenant_id=v_tenant and m.shop_id=p_shop_id and m.deleted_at is null
   and m.expiry_date<=v_today+p_days
   -- FIFO view: this line still has units only if stock exceeds everything bought after it.
   and s.on_hand>coalesce((select sum(l2.base_qty) from purchase_bill_items l2
     join purchase_bills b2 on b2.id=l2.purchase_bill_id and b2.status='POSTED'
     where l2.tenant_id=m.tenant_id and l2.shop_id=m.shop_id and l2.item_id=m.item_id and l2.deleted_at is null
       and (b2.business_date,l2.created_at,l2.id)>(b.business_date,l.created_at,l.id)),0)
 order by m.expiry_date,i.name;
end $$;
revoke all on function get_near_expiry(uuid,int) from public,anon;
grant execute on function get_near_expiry(uuid,int) to authenticated;

-- The business export carries the expiry marks (re-issued from 0087 with one key added; every older key kept).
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
  'itemExpiryMarks',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from item_expiry_marks where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb)
 );
end $$;
