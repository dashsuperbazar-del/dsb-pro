-- 0107 stockvalue: Reports' stock value ignores free lines and never rounds the cost of one gram.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);
insert into auth.users(id) values ('ea700000-0000-0000-0000-000000000001');
create function pg_temp.id(p_key text) returns uuid language sql as $$ select current_setting('sv.'||p_key)::uuid $$;
create function pg_temp.day(p_ago int) returns date language sql as $$ select (now() at time zone 'Asia/Kolkata')::date-p_ago $$;
create function pg_temp.buy(p_item text,p_level int,p_qty numeric,p_price bigint,p_ago int,p_client text) returns uuid language sql as $$
 select post_purchase(pg_temp.id('shop'),null,p_client,pg_temp.day(p_ago),0,0,p_client,jsonb_build_array(
  jsonb_build_object('item_id',pg_temp.id(p_item),'unit_level',p_level,'qty',p_qty,'unit_price_paise',p_price)),null) $$;
create function pg_temp.val(p_item text) returns bigint language sql as $$
 select value_paise from get_stock_valuation(pg_temp.id('shop')) where item_id=pg_temp.id(p_item) $$;
create function pg_temp.cost(p_item text) returns bigint language sql as $$
 select cost_paise from get_stock_valuation(pg_temp.id('shop')) where item_id=pg_temp.id(p_item) $$;
set role authenticated;
select set_config('request.jwt.claims',json_build_object('sub','ea700000-0000-0000-0000-000000000001','role','authenticated')::text,true);
select create_tenant('SV Co','sv-co','SV Shop','sv-tenant');
select set_config('sv.shop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
insert into items(tenant_id,name,unit1,unit2,conv1,client_id) values
 (current_tenant_id(),'Rice','kg','g',1000,'sv-rice'),(current_tenant_id(),'Soap','ctn','pcs',12,'sv-soap'),
 (current_tenant_id(),'Gift','pcs',null,null,'sv-gift'),(current_tenant_id(),'Salt','kg','g',1000,'sv-salt'),
 (current_tenant_id(),'Never','pcs',null,null,'sv-never');
select set_config('sv.'||substr(client_id,4),id::text,false) from items where client_id like 'sv-%';

select pg_temp.buy('rice',1,50,4240,1,'sv-1');
select is(pg_temp.val('rice'),212000::bigint,'50 kg at ₹42.40 is ₹2,120, not ₹2,000');
select is(pg_temp.cost('rice'),4::bigint,'the cost of one gram is still shown as whole paise');
select pg_temp.buy('soap',1,2,24000,2,'sv-2');
select is(pg_temp.val('soap'),48000::bigint,'2 cartons at ₹240');
select pg_temp.buy('soap',1,1,0,1,'sv-3');
select is(pg_temp.val('soap'),72000::bigint,'a free carton is valued like the paid ones, never ₹0');
select is(pg_temp.cost('soap'),2000::bigint,'the last PAID cost is kept after a free line');
select pg_temp.buy('soap',1,1,30000,0,'sv-4');
select is(pg_temp.val('soap'),120000::bigint,'the newest paid bill sets the cost (4 cartons at ₹300)');
select pg_temp.buy('gift',1,5,0,0,'sv-5');
select is(pg_temp.val('gift'),0::bigint,'only ever received free and no saved cost: ₹0');
select set_item_price(pg_temp.id('gift'),pg_temp.id('shop'),'cost_last',1::smallint,700::bigint,'sv-price');
select is(pg_temp.val('gift'),3500::bigint,'a saved cost is used when nothing was ever paid for');
select pg_temp.buy('salt',2,1500,1,0,'sv-6');
select set_item_price(pg_temp.id('salt'),pg_temp.id('shop'),'cost_last',1::smallint,999::bigint,'sv-price2');
select is(pg_temp.val('salt'),1500::bigint,'a paid bill comes before a saved cost');
select is(pg_temp.val('never'),0::bigint,'no stock, no value');
select ok(not has_function_privilege('anon','get_stock_valuation(uuid)','execute'),'no anonymous access');
select set_config('sv.tenant',current_tenant_id()::text,false);
reset role;
insert into auth.users(id) values ('ea700000-0000-0000-0000-000000000002');
insert into tenant_users(tenant_id,user_id,role,shop_ids,created_by)
values(pg_temp.id('tenant'),'ea700000-0000-0000-0000-000000000002','cashier',array[pg_temp.id('shop')],'ea700000-0000-0000-0000-000000000001');
set role authenticated;
select set_config('request.jwt.claims',json_build_object('sub','ea700000-0000-0000-0000-000000000002','role','authenticated')::text,true);
select throws_ok(format('select * from get_stock_valuation(%L::uuid)',pg_temp.id('shop')),null,'not permitted','staff cannot read stock cost');
select * from finish();
rollback;
