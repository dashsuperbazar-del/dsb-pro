-- Packet shopreset (mig 0085): reset hides everything, restore brings it back exactly, purge erases only
-- the due archived tenant. No money row is copied, moved or changed by reset/restore.
begin;
create extension if not exists pgtap with schema extensions;
select plan(40);
insert into auth.users(id) values ('e8500000-0000-0000-0000-000000000001'),('e8500000-0000-0000-0000-000000000002'),('e8500000-0000-0000-0000-000000000003');
create function pg_temp.as_user(u text, fresh boolean) returns void language sql as $$
 select set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated','amr',
   case when fresh then json_build_array(json_build_object('method','password','timestamp',extract(epoch from now())::bigint))
        else json_build_array(json_build_object('method','password','timestamp',extract(epoch from now())::bigint-3600)) end)::text,true) $$;
create function pg_temp.owner(fresh boolean default true) returns void language sql as $$ select pg_temp.as_user('e8500000-0000-0000-0000-000000000001',fresh) $$;
create function pg_temp.id(k text) returns uuid language sql as $$ select current_setting('e85.'||k)::uuid $$;
-- Shop A with an owner, a cashier, items, stock, a published storefront and one open online order.
set role authenticated; select pg_temp.owner();
select create_tenant('E85','e85-co','E85 Shop','e85-t');
select set_config('e85.a',current_tenant_id()::text,false);
select set_config('e85.shopA',(select id::text from shops where tenant_id=current_tenant_id() limit 1),false);
insert into items(tenant_id,name,unit1,client_id) values(current_tenant_id(),'Soap','pc','e85-i1'),(current_tenant_id(),'Oil','pc','e85-i2');
reset role;
insert into tenant_users(tenant_id,user_id,role,shop_ids) values(pg_temp.id('a'),'e8500000-0000-0000-0000-000000000002','cashier',array[pg_temp.id('shopA')]);
insert into item_prices(tenant_id,item_id,shop_id,kind,unit_level,price_paise,client_id) select pg_temp.id('a'),id,null,'retail',1,5000,'p-'||client_id from items where client_id like 'e85-%';
insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id) select pg_temp.id('a'),pg_temp.id('shopA'),id,'ADJUSTMENT',gen_random_uuid(),10,'s-'||client_id from items where client_id like 'e85-%';
set role authenticated; select pg_temp.owner();
select set_storefront_items(pg_temp.id('shopA'),(select jsonb_agg(jsonb_build_object('itemId',id,'published',true)) from items where client_id like 'e85-%'),'e85-si');
select set_storefront_settings(pg_temp.id('shopA'),'{"slug":"e85-shop","displayName":"E85","enabled":true}','e85-ss');
reset role;
select set_config('e85.i1',(select id::text from items where client_id='e85-i1'),false);
set role anon;
select place_order('e85-shop','d0000000-0000-4000-8000-000000000085',repeat('8',40),'pickup',null,'{"name":"A","phone":"9876543210"}',
 jsonb_build_array(jsonb_build_object('itemId',pg_temp.id('i1'),'unitLevel',1,'qty','2')));
reset role;
select set_config('e85.o',(select id::text from orders where request_id='d0000000-0000-4000-8000-000000000085'),false);
insert into invites(tenant_id,role,shop_ids,token,expires_at) values(pg_temp.id('a'),'cashier',array[pg_temp.id('shopA')],'e85-invite-token-000000000000000001',now()+interval '1 day');
select set_config('e85.stockA',(select sum(qty_base)::text from stock_movements where tenant_id=pg_temp.id('a')),false);
select set_config('e85.rowsA',(select count(*)::text from stock_movements where tenant_id=pg_temp.id('a')),false);

-- Gates
set role authenticated;
select pg_temp.as_user('e8500000-0000-0000-0000-000000000002',true);
select throws_like($$ select reset_shop('CONFIRM','e85-reset-0001') $$,'%DSB_RESET_OWNER_ONLY%','a cashier cannot reset');
select pg_temp.owner(false);
select throws_like($$ select reset_shop('CONFIRM','e85-reset-0001') $$,'%DSB_RESET_PASSWORD%','an old password sign-in is refused');
select pg_temp.owner();
select throws_like($$ select reset_shop('confirm','e85-reset-0001') $$,'%DSB_RESET_CONFIRM%','the word must be exactly CONFIRM');
select throws_like($$ select reset_shop('CONFIRM','e85-reset-0001') $$,'%DSB_RESET_OPEN_ORDERS%','open online orders block the reset');
select is((shop_reset_preflight()->'counts'->>'items')::int,2,'the caution screen counts what will be hidden');
select set_order_status(pg_temp.id('o'),'CANCELLED',(select revision from orders where id=pg_temp.id('o')),'test');

-- Reset
select set_config('e85.r1',reset_shop('CONFIRM','e85-reset-0001')::text,false);
select set_config('e85.b',(current_setting('e85.r1')::jsonb->>'tenantId'),false);
select is(current_tenant_id(),pg_temp.id('b'),'after reset the owner works in a new, empty shop');
select is((select count(*) from items)::int,0,'no old item is visible');
select is((select count(*) from stock_movements)::int,0,'no old stock row is visible');
select is((select name from shops limit 1),'E85 Shop','the shop name is kept');
select is((reset_shop('CONFIRM','e85-reset-0001')->>'tenantId')::uuid,pg_temp.id('b'),'the same request again returns the same reset (no second reset)');
select throws_like(format($f$ select post_purchase(%L,null,'OLD-1',current_date,0,0,'e85-old-bill','[]'::jsonb) $f$,pg_temp.id('shopA')),'%shop not in tenant%','an unsent old-shop entry can never post into the new shop');
select pg_temp.as_user('e8500000-0000-0000-0000-000000000002',true);
select is(current_tenant_id(),pg_temp.id('b'),'staff logins move to the new shop');
-- A staff login token issued before the reset still names the old shop: it must not reach it.
select set_config('request.jwt.claims',json_build_object('sub','e8500000-0000-0000-0000-000000000002','role','authenticated',
  'tenant_id',pg_temp.id('a'),'app_role','cashier','shop_ids',json_build_array(pg_temp.id('shopA')))::text,true);
select is(current_tenant_id(),pg_temp.id('b'),'an old token naming the archived shop is ignored: the membership decides');
select is((select count(*) from items)::int,0,'an old token cannot read the archived shop');
select is((select shop_ids from tenant_users where user_id='e8500000-0000-0000-0000-000000000002'),(select array_agg(id) from shops where tenant_id=pg_temp.id('b')),'staff keep access to the (new) shop');
select pg_temp.owner();
select is(jsonb_array_length(list_reset_points()),1,'one restore point');
select is((list_reset_points()->0->>'daysLeft')::int,30,'30 days to restore');
select is((list_reset_points()->0->>'eraseBackups')::boolean,false,'old cloud backups are kept unless the owner chooses to erase them');
select is(set_reset_erase_backups((list_reset_points()->0->>'id')::uuid,true),true,'the owner can choose to erase the old cloud backups too');
reset role;
select is((select status from tenants where id=pg_temp.id('a')),'archived','the old shop is archived, not deleted');
select isnt((select revoked_at from invites where token='e85-invite-token-000000000000000001'),null,'an open staff invite to the old shop is cancelled');
-- The owner disables the cashier after the reset; restoring must not give that access back.
update tenant_users set status='disabled' where user_id='e8500000-0000-0000-0000-000000000002';
select is((select sum(qty_base)::text from stock_movements where tenant_id=pg_temp.id('a')),current_setting('e85.stockA'),'old stock rows are untouched');
select is((select enabled from storefront_settings where tenant_id=pg_temp.id('a')),false,'the old online shop is closed');
select set_config('e85.ref',(select public_ref from orders where id=pg_temp.id('o')),false);
set role anon;
select is(public_order_status(current_setting('e85.ref'),repeat('8',40)),null::jsonb,'old order tracking answers not found');
reset role;

-- New entries in the new shop, then restore the old one (all or nothing)
insert into items(tenant_id,name,unit1,client_id) values(pg_temp.id('b'),'Sugar','kg','e85-i3');
set role authenticated; select pg_temp.owner(false);
select throws_like(format($f$ select restore_reset_point(%L,'CONFIRM','e85-restore-01') $f$,list_reset_points()->0->>'id'),'%DSB_RESET_PASSWORD%','restore needs the password too');
select pg_temp.owner();
select lives_ok(format($f$ select restore_reset_point(%L,'CONFIRM','e85-restore-01') $f$,list_reset_points()->0->>'id'),'restore the old shop');
select is(current_tenant_id(),pg_temp.id('a'),'the old shop is current again');
select is((select count(*) from items)::int,2,'old items are back');
select is((select sum(qty_base)::text from stock_movements),current_setting('e85.stockA'),'stock is exactly as before the reset');
select is((select enabled from storefront_settings limit 1),true,'the online shop is open again');
select is((list_reset_points()->0->>'tenantId')::uuid,pg_temp.id('b'),'the entries made after the reset are kept as their own restore point');
reset role;
select is((select status from tenant_users where user_id='e8500000-0000-0000-0000-000000000002'),'disabled','staff disabled after the reset stay disabled after a restore');
set role authenticated; select pg_temp.owner();

-- Purge: only the due archived shop, every row, and nothing of the live shop.
select throws_like($$ select purge_due_resets() $$,'%permission denied%','an app user cannot purge');
reset role;
update tenant_resets set purge_after=now()-interval '1 second' where archived_tenant=pg_temp.id('b') and status='archived';
insert into storage.objects(bucket_id,name) values('bill-documents',pg_temp.id('b')::text||'/left.webp');
select is(purge_due_resets()->0->>'skipped','photos still stored','rows are not erased while the shop''s photos are still stored');
delete from storage.objects where name=pg_temp.id('b')::text||'/left.webp';
update tenant_resets set erase_backups=true where archived_tenant=pg_temp.id('b') and status='archived';
insert into bill_readers(tenant_id,shop_id,routine_id,secret_id) select t,s,'trig_01AbCdEfGhIj',vault.create_secret('sk-ant-e85-'||k,null,'e85') from
 (values(pg_temp.id('b'),(select id from shops where tenant_id=pg_temp.id('b') limit 1),'gone'),(pg_temp.id('a'),pg_temp.id('shopA'),'kept')) v(t,s,k);
select set_config('e85.purged',purge_due_resets()::text,false);
select is((current_setting('e85.purged')::jsonb->0->>'tenant')::uuid,pg_temp.id('b'),'the due shop is purged');
select is((current_setting('e85.purged')::jsonb->0->>'eraseBackups')::boolean,true,'the purge tells the workflow to erase old backups (owner''s choice)');
select is((select sum(n) from (select (xpath('/row/n/text()',query_to_xml(format('select count(*) n from public.%I where tenant_id=%L',c.table_name,pg_temp.id('b')),false,true,'')))[1]::text::bigint n
  from information_schema.columns c join information_schema.tables t on t.table_schema=c.table_schema and t.table_name=c.table_name
  where c.table_schema='public' and c.column_name='tenant_id' and t.table_type='BASE TABLE') x)::int,0,'no row of the purged shop remains in any table');
select is((select count(*)::text from stock_movements where tenant_id=pg_temp.id('a')),current_setting('e85.rowsA'),'the live shop is untouched by the purge');
select is((select string_agg(decrypted_secret,',') from vault.decrypted_secrets where description='e85'),'sk-ant-e85-kept','the purged shop''s Claude token goes with it; the live shop keeps its own');
select is(shop_reset_gone_tenants(array[pg_temp.id('a'),pg_temp.id('b')]),array[pg_temp.id('b')],'phones learn which shop is gone for good (and only that)');
select * from finish();
rollback;
