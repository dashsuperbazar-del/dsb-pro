-- shopreset: owner "Reset everything" with a 30-day, all-or-nothing, date-wise restore, then a purge.
-- Design: docs/SHOP_RESET_DESIGN.md. A reset never copies, moves or deletes a money row: it creates a fresh
-- tenant (name/settings/shops/staff logins only), points every membership at it and archives the old tenant
-- untouched. RLS hides the archived tenant at once; restore points the memberships back. Purge (after 30
-- days) is run only by the database owner from the scheduled workflow, never by an app user.

alter table tenants drop constraint if exists tenants_status_check;
alter table tenants add constraint tenants_status_check check (status in ('active','suspended','archived'));

create table tenant_resets(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null,
 archived_tenant uuid not null,          -- the tenant this row can restore (no FK: it is erased at purge)
 current_tenant uuid not null,           -- the tenant made current by this reset/restore
 kind text not null check (kind in ('reset','restore')),
 reset_at timestamptz not null default now(),
 purge_after timestamptz not null,
 status text not null default 'archived' check (status in ('archived','restored','purged')),
 members jsonb not null default '[]'::jsonb,     -- [{userId,role,shopIds,status}] of the archived tenant
 storefront_was_enabled boolean not null default false,
 -- Owner's choice (changeable until the purge): also delete the older cloud backups/exports that hold this
 -- data. Default keep: if the choice was never saved, nothing extra is deleted.
 erase_backups boolean not null default false,
 counts jsonb not null default '{}'::jsonb,
 restored_at timestamptz,
 purged_at timestamptz,
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now(),
 updated_at bigint not null default 0,
 deleted_at bigint,
 client_id text,
 unique (created_by, client_id)
);
create unique index tenant_resets_one_archived on tenant_resets(archived_tenant) where status='archived';
create trigger tenant_resets_set_updated_at before insert or update on tenant_resets
  for each row execute function set_updated_at();
alter table tenant_resets enable row level security;
-- No grants: read and written only by the security definer functions below.

-- The owner typed their password in the last 5 minutes (Supabase JWT amr: method 'password' + timestamp).
create function shop_reset_fresh_password() returns boolean
language sql stable set search_path=public as $$
 select exists(
   select 1 from jsonb_array_elements(coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->'amr','[]'::jsonb)) a
   where a->>'method'='password' and (a->>'timestamp')::bigint >= extract(epoch from now())::bigint-300)
$$;

create function shop_reset_counts(p_tenant uuid) returns jsonb
language sql stable security definer set search_path=public as $$
 select jsonb_build_object(
  'purchaseBills',(select count(*) from purchase_bills where tenant_id=p_tenant and status='POSTED'),
  'sales',(select count(*) from sale_invoices where tenant_id=p_tenant and status='FINALIZED'),
  'payments',(select count(*) from payments where tenant_id=p_tenant),
  'items',(select count(*) from items where tenant_id=p_tenant and deleted_at is null),
  'suppliers',(select count(*) from parties where tenant_id=p_tenant and deleted_at is null),
  'customers',(select count(*) from customers where tenant_id=p_tenant and deleted_at is null),
  'expenses',(select count(*) from expenses where tenant_id=p_tenant),
  'photos',(select count(*) from storage.objects where bucket_id in ('bill-documents','item-images') and split_part(name,'/',1)=p_tenant::text),
  'openOrders',(select count(*) from orders where tenant_id=p_tenant and status in ('NEW','CONFIRMED','PREPARING','READY','OUT_FOR_DELIVERY')))
$$;
revoke all on function shop_reset_counts(uuid) from public, anon, authenticated;

create function shop_reset_assert_owner() returns uuid
language plpgsql stable security definer set search_path=public as $$
declare v_tenant uuid:=current_tenant_id();
begin
 if v_tenant is null or "current_role"() is distinct from 'owner' then raise exception 'DSB_RESET_OWNER_ONLY: only the shop owner can do this'; end if;
 return v_tenant;
end $$;
revoke all on function shop_reset_assert_owner() from public, anon, authenticated;

-- Reset/restore of one owner run one at a time; the shop is read only after the lock, so a second tap waits
-- and then sees the result of the first. Also waits for every posting in flight on these shops and stops new
-- online orders until commit, so nothing can land in a shop while it is being archived.
create function shop_reset_lock(p_tenant uuid) returns void
language plpgsql security definer set search_path=public as $$
declare v_shop uuid;
begin
 -- Same order as postings (fulfil_order etc.): the shop finance lock first, then orders.
 for v_shop in select id from shops where tenant_id=p_tenant order by id loop
   perform dsb_lock_shop_finance(p_tenant,v_shop);
 end loop;
 lock table orders in share mode;
end $$;
revoke all on function shop_reset_lock(uuid) from public, anon, authenticated;

-- Caution screen data: counts of what will be hidden, devices and their last sync, open orders.
create function shop_reset_preflight() returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare v_tenant uuid:=shop_reset_assert_owner();
begin
 return jsonb_build_object('counts',shop_reset_counts(v_tenant),
  'devices',coalesce((select jsonb_agg(jsonb_build_object('label',d.label,'lastSeen',d.last_seen,'lastSync',d.last_sync_at) order by d.last_seen desc nulls last)
     from devices d where d.tenant_id=v_tenant and d.revoked_at is null),'[]'::jsonb));
end $$;

-- Points every membership of p_from at p_to. p_members: saved memberships of p_to (restore) or null (reset).
create function shop_reset_move_members(p_from uuid, p_to uuid, p_members jsonb, p_shop_map jsonb) returns void
language plpgsql security definer set search_path=public as $$
declare m tenant_users; v_saved jsonb; v_default uuid;
begin
 select id into v_default from shops where tenant_id=p_to and is_default and deleted_at is null order by created_at limit 1;
 if v_default is null then select id into v_default from shops where tenant_id=p_to and deleted_at is null order by created_at limit 1; end if;
 for m in select * from tenant_users where tenant_id=p_from for update loop
   v_saved:=(select x from jsonb_array_elements(coalesce(p_members,'[]'::jsonb)) x where x->>'userId'=m.user_id::text limit 1);
   if v_saved is not null then
     update tenant_users set tenant_id=p_to, role=v_saved->>'role',
       status=case when m.status<>'active' then m.status else v_saved->>'status' end,
       shop_ids=coalesce((select array_agg(s::uuid) from jsonb_array_elements_text(v_saved->'shopIds') s
                          where exists(select 1 from shops where id=s::uuid and tenant_id=p_to)),array[v_default])
      where id=m.id;
   else
     update tenant_users set tenant_id=p_to,
       shop_ids=coalesce((select array_agg(coalesce((p_shop_map->>s::text)::uuid,v_default)) from unnest(m.shop_ids) s),array[v_default])
      where id=m.id;
   end if;
 end loop;
end $$;
revoke all on function shop_reset_move_members(uuid,uuid,jsonb,jsonb) from public, anon, authenticated;

create function shop_reset_archive(p_tenant uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_was boolean; v_members jsonb;
begin
 select coalesce(bool_or(enabled),false) into v_was from storefront_settings where tenant_id=p_tenant and deleted_at is null;
 update storefront_settings set enabled=false where tenant_id=p_tenant and enabled;
 select coalesce(jsonb_agg(jsonb_build_object('userId',user_id,'role',role,'shopIds',to_jsonb(shop_ids),'status',status)),'[]'::jsonb)
   into v_members from tenant_users where tenant_id=p_tenant;
 update tenants set status='archived' where id=p_tenant;
 update invites set revoked_at=now() where tenant_id=p_tenant and accepted_at is null and revoked_at is null;
 return jsonb_build_object('storefront',v_was,'members',v_members);
end $$;
revoke all on function shop_reset_archive(uuid) from public, anon, authenticated;

create function reset_shop(p_confirm text, p_client_id text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_old uuid; v_new uuid; v_t tenants; v_map jsonb:='{}'::jsonb; s shops; v_shop uuid; v_arch jsonb; v_row tenant_resets; v_counts jsonb;
begin
 perform shop_reset_assert_owner();
 if p_confirm is distinct from 'CONFIRM' then raise exception 'DSB_RESET_CONFIRM: type CONFIRM to reset'; end if;
 if not shop_reset_fresh_password() then raise exception 'DSB_RESET_PASSWORD: enter your password again'; end if;
 if p_client_id is null or char_length(p_client_id) not between 8 and 80 then raise exception 'DSB_RESET_REQUEST: bad request id'; end if;
 select * into v_row from tenant_resets where created_by=auth.uid() and client_id=p_client_id;
 if found then return jsonb_build_object('resetId',v_row.id,'tenantId',v_row.current_tenant,'purgeAfter',v_row.purge_after); end if;
 perform pg_advisory_xact_lock(hashtextextended('dsb:shop-reset:'||auth.uid()::text,0));
 select * into v_row from tenant_resets where created_by=auth.uid() and client_id=p_client_id;
 if found then return jsonb_build_object('resetId',v_row.id,'tenantId',v_row.current_tenant,'purgeAfter',v_row.purge_after); end if;
 v_old:=shop_reset_assert_owner();   -- read after the lock: a reset that just finished is seen
 perform shop_reset_lock(v_old);
 select * into v_t from tenants where id=v_old for update;
 if v_t.status is distinct from 'active' then raise exception 'DSB_RESET_REQUEST: the shop changed; open the app again'; end if;
 v_counts:=shop_reset_counts(v_old);
 if (v_counts->>'openOrders')::int>0 then
   raise exception 'DSB_RESET_OPEN_ORDERS: % online order(s) are still open; deliver or cancel them first',v_counts->>'openOrders';
 end if;
 insert into tenants(name,slug,gstin,address,settings,plan,created_by,client_id)
   values(v_t.name,left(v_t.slug,40)||'-'||substr(md5(gen_random_uuid()::text),1,6),v_t.gstin,v_t.address,v_t.settings,v_t.plan,auth.uid(),'reset:'||p_client_id)
   returning id into v_new;
 for s in select * from shops where tenant_id=v_old and deleted_at is null order by created_at loop
   insert into shops(tenant_id,name,code,address,invoice_prefix,is_default)
     values(v_new,s.name,s.code,s.address,s.invoice_prefix,s.is_default) returning id into v_shop;
   v_map:=v_map||jsonb_build_object(s.id::text,v_shop);
 end loop;
 v_arch:=shop_reset_archive(v_old);
 perform shop_reset_move_members(v_old,v_new,null,v_map);
 insert into tenant_resets(owner_id,archived_tenant,current_tenant,kind,purge_after,members,storefront_was_enabled,counts,client_id)
   values(auth.uid(),v_old,v_new,'reset',now()+interval '30 days',v_arch->'members',(v_arch->>'storefront')::boolean,v_counts,p_client_id)
   returning * into v_row;
 return jsonb_build_object('resetId',v_row.id,'tenantId',v_new,'purgeAfter',v_row.purge_after);
end $$;

-- Restore points the owner can still bring back (newest first).
create function list_reset_points() returns jsonb
language plpgsql stable security definer set search_path=public as $$
begin
 perform shop_reset_assert_owner();
 return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'kind',r.kind,'resetAt',r.reset_at,'purgeAfter',r.purge_after,
     'daysLeft',greatest(0,ceil(extract(epoch from (r.purge_after-now()))/86400))::int,'counts',r.counts,'tenantId',r.archived_tenant,'eraseBackups',r.erase_backups)
     order by r.reset_at desc)
   from tenant_resets r where r.owner_id=auth.uid() and r.status='archived' and r.purge_after>now()),'[]'::jsonb);
end $$;

-- All or nothing: the chosen archived tenant becomes current again; the current one is archived (30 days).
create function restore_reset_point(p_reset_id uuid, p_confirm text, p_client_id text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_cur uuid; r tenant_resets; v_arch jsonb; v_row tenant_resets; v_counts jsonb;
begin
 perform shop_reset_assert_owner();
 if p_confirm is distinct from 'CONFIRM' then raise exception 'DSB_RESET_CONFIRM: type CONFIRM to restore'; end if;
 if not shop_reset_fresh_password() then raise exception 'DSB_RESET_PASSWORD: enter your password again'; end if;
 if p_client_id is null or char_length(p_client_id) not between 8 and 80 then raise exception 'DSB_RESET_REQUEST: bad request id'; end if;
 select * into v_row from tenant_resets where created_by=auth.uid() and client_id=p_client_id;
 if found then return jsonb_build_object('resetId',v_row.id,'tenantId',v_row.current_tenant,'purgeAfter',v_row.purge_after); end if;
 perform pg_advisory_xact_lock(hashtextextended('dsb:shop-reset:'||auth.uid()::text,0));
 select * into v_row from tenant_resets where created_by=auth.uid() and client_id=p_client_id;
 if found then return jsonb_build_object('resetId',v_row.id,'tenantId',v_row.current_tenant,'purgeAfter',v_row.purge_after); end if;
 v_cur:=shop_reset_assert_owner();   -- read after the lock
 select * into r from tenant_resets where id=p_reset_id and owner_id=auth.uid() for update;
 if not found or r.status<>'archived' or r.purge_after<=now() then raise exception 'DSB_RESET_GONE: this restore point is no longer available'; end if;
 if r.archived_tenant=v_cur then raise exception 'DSB_RESET_GONE: this data is already in use'; end if;
 perform shop_reset_lock(v_cur);
 perform 1 from tenants where id in (v_cur,r.archived_tenant) order by id for update;
 if (select status from tenants where id=r.archived_tenant) is distinct from 'archived'
    or (select status from tenants where id=v_cur) is distinct from 'active' then
   raise exception 'DSB_RESET_GONE: this restore point is no longer available';
 end if;
 v_counts:=shop_reset_counts(v_cur);
 if (v_counts->>'openOrders')::int>0 then
   raise exception 'DSB_RESET_OPEN_ORDERS: % online order(s) are still open; deliver or cancel them first',v_counts->>'openOrders';
 end if;
 v_arch:=shop_reset_archive(v_cur);
 update tenants set status='active' where id=r.archived_tenant;
 update storefront_settings set enabled=r.storefront_was_enabled where tenant_id=r.archived_tenant and r.storefront_was_enabled;
 perform shop_reset_move_members(v_cur,r.archived_tenant,r.members,null);
 update tenant_resets set status='restored',restored_at=now() where id=r.id;
 insert into tenant_resets(owner_id,archived_tenant,current_tenant,kind,purge_after,members,storefront_was_enabled,counts,client_id,erase_backups)
   values(auth.uid(),v_cur,r.archived_tenant,'restore',now()+interval '30 days',v_arch->'members',(v_arch->>'storefront')::boolean,v_counts,p_client_id,r.erase_backups)
   returning * into v_row;
 return jsonb_build_object('resetId',v_row.id,'tenantId',r.archived_tenant,'purgeAfter',v_row.purge_after);
end $$;

-- Owner: choose, until the purge, whether the older cloud backups that hold this data are deleted too.
create function set_reset_erase_backups(p_reset_id uuid, p_erase boolean) returns boolean
language plpgsql security definer set search_path=public as $$
begin
 perform shop_reset_assert_owner();
 update tenant_resets set erase_backups=coalesce(p_erase,false)
  where id=p_reset_id and owner_id=auth.uid() and status='archived';
 if not found then raise exception 'DSB_RESET_GONE: this restore point is no longer available'; end if;
 return coalesce(p_erase,false);
end $$;
revoke all on function set_reset_erase_backups(uuid,boolean) from public, anon;
grant execute on function set_reset_erase_backups(uuid,boolean) to authenticated;

-- Operator only (scheduled workflow, database owner): archived tenants whose 30 days are over.
create function shop_reset_due_tenants() returns uuid[]
language sql stable security definer set search_path=public as $$
 select coalesce(array_agg(archived_tenant),'{}') from tenant_resets where status='archived' and purge_after<=now()
$$;

-- Operator only: erase every row of the due archived tenants (photos are removed by the workflow first).
-- Immutability and FK triggers are off ONLY inside this transaction; every public table with tenant_id is
-- found from the catalog, so a future table cannot be missed.
create function purge_due_resets() returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_t uuid; v_tbl text; v_n bigint; v_total bigint; v_out jsonb:='[]'::jsonb;
begin
 set local session_replication_role = replica;
 for v_t in select unnest(shop_reset_due_tenants()) loop
   -- In use again, or photos not yet removed by the workflow: skip it (logged), never abort the others.
   if exists(select 1 from tenant_users where tenant_id=v_t) or (select status from tenants where id=v_t) is distinct from 'archived' then
     v_out:=v_out||jsonb_build_object('tenant',v_t,'skipped','in use'); continue;
   end if;
   if exists(select 1 from storage.objects where bucket_id in ('bill-documents','item-images') and split_part(name,'/',1)=v_t::text) then
     v_out:=v_out||jsonb_build_object('tenant',v_t,'skipped','photos still stored'); continue;
   end if;
   v_total:=0;
   for v_tbl in select c.table_name from information_schema.columns c join information_schema.tables t
       on t.table_schema=c.table_schema and t.table_name=c.table_name
       where c.table_schema='public' and c.column_name='tenant_id' and t.table_type='BASE TABLE' and c.table_name<>'tenant_resets'
       order by c.table_name loop
     execute format('delete from public.%I where tenant_id=$1',v_tbl) using v_t;
     get diagnostics v_n = row_count; v_total:=v_total+v_n;
   end loop;
   delete from tenants where id=v_t;
   update tenant_resets set status='purged',purged_at=now() where archived_tenant=v_t and status='archived';
   update tenant_resets set members='[]'::jsonb,counts='{}'::jsonb where archived_tenant=v_t;
   v_out:=v_out||jsonb_build_object('tenant',v_t,'rows',v_total,
     'eraseBackups',coalesce((select bool_or(erase_backups) from tenant_resets where archived_tenant=v_t),false));
 end loop;
 return v_out;
end $$;

revoke all on function shop_reset_fresh_password() from public, anon;
grant execute on function shop_reset_fresh_password() to authenticated;
revoke all on function shop_reset_preflight() from public, anon;
grant execute on function shop_reset_preflight() to authenticated;
revoke all on function reset_shop(text,text) from public, anon;
grant execute on function reset_shop(text,text) to authenticated;
revoke all on function list_reset_points() from public, anon;
grant execute on function list_reset_points() to authenticated;
revoke all on function restore_reset_point(uuid,text,text) from public, anon;
grant execute on function restore_reset_point(uuid,text,text) to authenticated;
revoke all on function shop_reset_due_tenants() from public, anon, authenticated, service_role;
revoke all on function purge_due_resets() from public, anon, authenticated, service_role;

-- Public order tracking answers "not found" for an archived shop.
create or replace function public_order_status(p_ref text,p_token text) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare o orders;
begin
 if p_ref is null or p_token is null or char_length(p_ref)<>10 or char_length(p_token) not between 32 and 128 then return null; end if;
 select * into o from orders where public_ref=upper(p_ref);
 if not found or o.token_digest<>encode(sha256(convert_to(p_token,'UTF8')),'hex') then return null; end if;
 if not exists(select 1 from tenants where id=o.tenant_id and status='active') then return null; end if;
 return jsonb_build_object('ref',o.public_ref,'status',o.status,'fulfilment',o.fulfilment,'deliverySlot',o.delivery_slot,
   'subtotalPaise',o.subtotal_paise::text,'deliveryFeePaise',o.delivery_fee_paise::text,'totalPaise',o.total_paise::text,
   'placedAt',o.created_at,'expiresAt',o.reservation_expires_at,'cancelReason',o.cancel_reason,
   'items',(select coalesce(jsonb_agg(jsonb_build_object('name',item_name,'unit',unit_name,'qty',qty::text,
       'unitPricePaise',unit_price_paise::text,'lineTotalPaise',line_total_paise::text) order by line_no),'[]'::jsonb)
     from order_items where order_id=o.id and qty>0));
end $$;

-- Phones: of the given tenant ids, which no longer exist (purged)? Answers existence only, never data, so
-- a phone can delete its local copy of a shop that is erased for good.
create function shop_reset_gone_tenants(p_ids uuid[]) returns uuid[]
language sql stable security definer set search_path=public as $$
 select coalesce(array_agg(x),'{}') from unnest(coalesce(p_ids,'{}')) x
 where cardinality(p_ids)<=50 and not exists(select 1 from tenants t where t.id=x)
$$;
revoke all on function shop_reset_gone_tenants(uuid[]) from public, anon;
grant execute on function shop_reset_gone_tenants(uuid[]) to authenticated;

-- A login token carries the shop (tenant) it was issued for, for up to an hour. After a reset or restore
-- that shop is archived: a token naming it must never read or write there. The claim is trusted only while
-- the user's active membership is in that same, active tenant; otherwise the membership row decides.
create or replace function "current_membership"()
returns table (tenant_id uuid, role text, shop_ids uuid[])
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  claim_tenant_id uuid;
begin
  claim_tenant_id := nullif(auth.jwt() ->> 'tenant_id', '')::uuid;

  if claim_tenant_id is not null and exists(
       select 1 from tenant_users tu join tenants t on t.id = tu.tenant_id
       where tu.user_id = auth.uid() and tu.tenant_id = claim_tenant_id
         and tu.status = 'active' and t.status = 'active') then
    return query
      select
        claim_tenant_id,
        auth.jwt() ->> 'app_role',
        coalesce(
          (select array_agg(elem::uuid) from jsonb_array_elements_text(auth.jwt() -> 'shop_ids') as elem),
          '{}'::uuid[]
        );
    return;
  end if;

  return query
    select tu.tenant_id, tu.role, tu.shop_ids
    from tenant_users tu join tenants t on t.id = tu.tenant_id
    where tu.user_id = auth.uid()
      and tu.status = 'active'
      and t.status = 'active';
end;
$$;
