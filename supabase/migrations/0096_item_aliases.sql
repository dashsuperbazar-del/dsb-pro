-- Packet itemalias (mig 0096, owner 18 Dec 2026): saved spoken names for items ("cheeni" = Sugar, "shakkar" = Sugar)
-- that the Quick Bill smart entry bar matches like an item name. No money or stock is touched.
-- Guards against a silent wrong item: one item per saved name; never another active item's exact name; owner/manager
-- (MANAGE_MASTER_DATA) only; soft remove; names of archived items are refused (and ignored by the app).
create table item_aliases(
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references tenants(id),
 item_id uuid not null references items(id),
 alias text not null check(char_length(alias) between 2 and 40 and alias=lower(alias) and alias=btrim(alias)),
 created_by uuid not null default auth.uid(), created_at timestamptz not null default now(),
 updated_at bigint not null default 0, deleted_at bigint, client_id text not null,
 unique(tenant_id,client_id)
);
create unique index item_aliases_live_name on item_aliases(tenant_id,alias) where deleted_at is null;
create index item_aliases_item_idx on item_aliases(tenant_id,item_id);
create trigger item_aliases_set_updated_at before insert or update on item_aliases for each row execute function set_updated_at();
create trigger audit_item_aliases after insert or update on item_aliases for each row execute function audit_row_change();
alter table item_aliases enable row level security;
revoke all on item_aliases from public,anon,authenticated;
grant select on item_aliases to authenticated;
create policy item_aliases_read on item_aliases for select using(tenant_id=current_tenant_id() and deleted_at is null);

create or replace function dsb_alias_norm(p text) returns text language sql immutable as
$$ select lower(regexp_replace(btrim(coalesce(p,'')),'\s+',' ','g')) $$;

create or replace function save_item_alias(p_item_id uuid,p_alias text,p_client_id text) returns uuid
language plpgsql security definer set search_path=public as $$
declare v_tenant uuid; v_alias text; v_id uuid; v_item uuid;
begin
 if not has_perm('MANAGE_MASTER_DATA') or coalesce("current_role"(),'') not in ('owner','manager') then raise exception 'not permitted'; end if;
 v_tenant:=current_tenant_id();
 if v_tenant is null then raise exception 'not permitted'; end if;
 if p_client_id is null or char_length(p_client_id) not between 1 and 100 then raise exception 'invalid client id'; end if;
 v_alias:=dsb_alias_norm(p_alias);
 if char_length(v_alias) not between 2 and 40 or v_alias !~ '^[[:alpha:]]+( [[:alpha:]]+)*$' then raise exception 'DSB_ALIAS_INVALID: a saved name is 2 to 40 letters'; end if;
 select id,item_id into v_id,v_item from item_aliases where tenant_id=v_tenant and client_id=p_client_id;
 if found then
   if v_item<>p_item_id or (select alias from item_aliases where id=v_id)<>v_alias
   then raise exception 'DSB_ALIAS_CLIENT_ID_REUSED: this id was used for a different name'; end if;
   return v_id;
 end if;
 if not exists(select 1 from items where id=p_item_id and tenant_id=v_tenant and deleted_at is null and is_active)
 then raise exception 'item not found'; end if;
 perform pg_advisory_xact_lock(hashtextextended(v_tenant::text||':alias:'||v_alias,0));
 select id,item_id into v_id,v_item from item_aliases where tenant_id=v_tenant and alias=v_alias and deleted_at is null;
 if found then
   if v_item=p_item_id then return v_id; end if;
   raise exception 'DSB_ALIAS_TAKEN: "%" is already saved for another item',v_alias;
 end if;
 if exists(select 1 from items where tenant_id=v_tenant and deleted_at is null and id<>p_item_id and dsb_alias_norm(name)=v_alias)
 then raise exception 'DSB_ALIAS_IS_ITEM_NAME: "%" is another item''s name',v_alias; end if;
 insert into item_aliases(tenant_id,item_id,alias,client_id) values (v_tenant,p_item_id,v_alias,p_client_id) returning id into v_id;
 return v_id;
end $$;
revoke all on function save_item_alias(uuid,text,text) from public,anon;
grant execute on function save_item_alias(uuid,text,text) to authenticated;

create or replace function remove_item_alias(p_alias_id uuid) returns void
language plpgsql security definer set search_path=public as $$
declare v_tenant uuid;
begin
 if not has_perm('MANAGE_MASTER_DATA') or coalesce("current_role"(),'') not in ('owner','manager') then raise exception 'not permitted'; end if;
 v_tenant:=current_tenant_id();
 update item_aliases set deleted_at=(extract(epoch from clock_timestamp())*1000)::bigint
  where id=p_alias_id and tenant_id=v_tenant and deleted_at is null;
 if not found then raise exception 'saved name not found'; end if;
end $$;
revoke all on function remove_item_alias(uuid) from public,anon;
grant execute on function remove_item_alias(uuid) to authenticated;
revoke all on function dsb_alias_norm(text) from public,anon;

-- Backup/export: re-issued whole from 0093 with item_aliases added (tenant scope, like items).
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
  'repacks',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from repacks where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'itemAliases',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from item_aliases where tenant_id=v_tenant) x),'[]'::jsonb)
 );
end $$;
