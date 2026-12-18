-- Packet itemalias (mig 0096): saved spoken names for items ("cheeni" = Sugar) used by the Quick Bill parser.
-- One item per name, never another item's exact name, owner/manager only, soft remove, tenant-isolated.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);
insert into auth.users(id) values
 ('e9600000-0000-0000-0000-000000000001'),('e9600000-0000-0000-0000-000000000002'),
 ('e9600000-0000-0000-0000-000000000003'),('e9600000-0000-0000-0000-000000000004');
create function pg_temp.act(p_user text) returns void language sql as
 $$ select set_config('request.jwt.claims',json_build_object('sub','e9600000-0000-0000-0000-00000000000'||p_user,'role','authenticated')::text,true) $$;
create function pg_temp.id(p_key text) returns uuid language sql as $$ select current_setting('ia.'||p_key)::uuid $$;
set role authenticated;
select pg_temp.act('1');
select create_tenant('IA Co','ia-co','IA Shop','ia-tenant');
select set_config('ia.tenant',current_tenant_id()::text,false);
select set_config('ia.shop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
insert into items(tenant_id,name,unit1,client_id) values
 (current_tenant_id(),'Sugar','kg','ia-s'),(current_tenant_id(),'Madhur Sugar 1kg','pkt','ia-m'),
 (current_tenant_id(),'Old Item','pc','ia-o');
select set_config('ia.'||substr(client_id,4),id::text,false) from items where client_id like 'ia-_';
reset role;
update items set deleted_at=1 where id=pg_temp.id('o');
insert into tenant_users(tenant_id,user_id,role,shop_ids,status,client_id) values
 (pg_temp.id('tenant'),'e9600000-0000-0000-0000-000000000002','manager',array[pg_temp.id('shop')],'active','ia-mgr'),
 (pg_temp.id('tenant'),'e9600000-0000-0000-0000-000000000003','cashier',array[pg_temp.id('shop')],'active','ia-cash');
set role authenticated;

select has_table('public','item_aliases','item_aliases exists');
select is((select relrowsecurity from pg_class where oid='public.item_aliases'::regclass),true,'RLS on');
select pg_temp.act('1');
select set_config('ia.a1',save_item_alias(pg_temp.id('s'),'  Cheeni  ','ia-a1')::text,false);
select is((select alias from item_aliases where id=pg_temp.id('a1')),'cheeni','stored trimmed and lower case');
select is(save_item_alias(pg_temp.id('s'),'cheeni','ia-a1'),pg_temp.id('a1'),'replay returns the same name');
select is(save_item_alias(pg_temp.id('s'),'CHEENI','ia-a1b'),pg_temp.id('a1'),'the same name for the same item is not duplicated');
select throws_like($$select save_item_alias(current_setting('ia.m')::uuid,'cheeni','ia-a2')$$,'%DSB_ALIAS_TAKEN%','one item per saved name');
select throws_like($$select save_item_alias(current_setting('ia.m')::uuid,'  SUGAR ','ia-a3')$$,'%DSB_ALIAS_IS_ITEM_NAME%','never another item''s exact name');
select throws_like($$select save_item_alias(current_setting('ia.s')::uuid,'c','ia-a4')$$,'%DSB_ALIAS_INVALID%','too short refused');
select throws_like($$select save_item_alias(current_setting('ia.s')::uuid,repeat('x',41),'ia-a5')$$,'%DSB_ALIAS_INVALID%','too long refused');
select throws_like($$select save_item_alias(current_setting('ia.o')::uuid,'purana','ia-a6')$$,'%item not found%','an archived item cannot get a name');
select throws_like($$select save_item_alias(current_setting('ia.s')::uuid,'sugar 2 kg','ia-a10')$$,'%DSB_ALIAS_INVALID%','digits and units refused');
select throws_like($$select save_item_alias(current_setting('ia.m')::uuid,'cheeni','ia-a1')$$,'%DSB_ALIAS_CLIENT_ID_REUSED%','a reused id with another item is refused');
reset role;
update items set is_active=false where id=pg_temp.id('o');
update items set deleted_at=null where id=pg_temp.id('o');
set role authenticated;
select throws_like($$select save_item_alias(current_setting('ia.o')::uuid,'purana','ia-a11')$$,'%item not found%','an inactive item cannot get a name');
select pg_temp.act('2');
select lives_ok($$select save_item_alias(current_setting('ia.m')::uuid,'madhur cheeni','ia-a7')$$,'a manager may save a name');
select pg_temp.act('3');
select throws_like($$select save_item_alias(current_setting('ia.s')::uuid,'shakkar','ia-a8')$$,'%not permitted%','a cashier may not save a name');
select is((select count(*)::int from item_aliases),2,'a cashier can read the saved names');
select throws_like($$insert into item_aliases(tenant_id,item_id,alias,client_id) values (current_setting('ia.tenant')::uuid,current_setting('ia.s')::uuid,'zz','ia-x')$$,'%permission denied%','no direct client insert');
select throws_like($$select remove_item_alias(current_setting('ia.a1')::uuid)$$,'%not permitted%','a cashier may not remove a name');
select pg_temp.act('1');
select lives_ok($$select remove_item_alias(current_setting('ia.a1')::uuid)$$,'owner removes a name');
select is((select count(*)::int from item_aliases where alias='cheeni'),0,'a removed name is hidden');
select lives_ok($$select save_item_alias(current_setting('ia.m')::uuid,'cheeni','ia-a9')$$,'a removed name can point at another item');
select pg_temp.act('4');
select create_tenant('IA Other','ia-other','IA Other Shop','ia-other-tenant');
select is((select count(*)::int from item_aliases),0,'another shop sees none of these names');
select throws_like($$select save_item_alias(current_setting('ia.s')::uuid,'other shop','ia-a12')$$,'%item not found%','another shop cannot name this shop''s item');
select pg_temp.act('1');
select is((select jsonb_array_length(phase6_export_tenant(pg_temp.id('shop'))->'itemAliases')),3,'export keeps every saved name, removed ones too');
select * from finish();
rollback;
