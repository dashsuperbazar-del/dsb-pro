-- 0111 pricebatch: the sale prices of a purchase bill in one request; each is saved or refused by itself.
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);
insert into auth.users(id) values ('bb110000-0000-0000-0000-000000000001'),('bb110000-0000-0000-0000-000000000002'),('bb110000-0000-0000-0000-000000000003');
create function pg_temp.act(p_user text) returns void language sql as
 $$ select set_config('request.jwt.claims',json_build_object('sub','bb110000-0000-0000-0000-00000000000'||p_user,'role','authenticated')::text,true) $$;
create function pg_temp.id(p_key text) returns uuid language sql as $$ select current_setting('pb.'||p_key)::uuid $$;
create function pg_temp.p(p_item text,p_kind text,p_level int,p_price numeric,p_client text,p_pack text default null) returns jsonb language sql as $$
 select jsonb_build_object('item_id',pg_temp.id(p_item),'kind',p_kind,'unit_level',p_level,'price_paise',p_price,'client_id',p_client)
  ||case when p_pack is null then '{}'::jsonb else jsonb_build_object('pack',p_pack) end $$;
create function pg_temp.now(p_item text) returns text language sql as $$
 select string_agg(kind||unit_level||':'||price_paise,' ' order by kind,unit_level) from item_prices
  where item_id=pg_temp.id(p_item) and shop_id=pg_temp.id('shop') and effective_to is null and deleted_at is null $$;

select ok(not has_function_privilege('anon','public.set_sale_prices(uuid,jsonb)','execute')
 and has_function_privilege('authenticated','public.set_sale_prices(uuid,jsonb)','execute'),'signed-in only');

set role authenticated;
select pg_temp.act('3'); select create_tenant('Other','pb-other','Other Shop','pb-other');
select set_config('pb.othershop',(select id::text from shops where tenant_id=current_tenant_id() limit 1),false);
insert into items(tenant_id,name,unit1,client_id) values(current_tenant_id(),'Foreign','PC','pb-foreign');
select set_config('pb.foreign',(select id::text from items where client_id='pb-foreign'),false);
select pg_temp.act('1'); select create_tenant('PB Co','pb-co','PB Shop','pb-tenant');
select set_config('pb.tenant',current_tenant_id()::text,false);
select set_config('pb.shop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
insert into items(tenant_id,name,unit1,unit2,conv1,tax_rate_bp,client_id) values
 (current_tenant_id(),'Parle G','CTN','PC',120,500,'pb-a'),(current_tenant_id(),'Marie','CTN','PC',120,500,'pb-b'),(current_tenant_id(),'Good Day','CTN','PC',120,500,'pb-c');
select set_config('pb.'||right(client_id,1),id::text,false) from items where client_id in ('pb-a','pb-b','pb-c');

select set_config('pb.r',set_sale_prices(pg_temp.id('shop'),jsonb_build_array(pg_temp.p('b','retail',2,500,'k1'),pg_temp.p('a','wholesale',2,450,'k2'),pg_temp.p('a','retail',2,500,'k3'),
  pg_temp.p('a','retail',1,58000,'k4')))::text,false) is null;
select is(current_setting('pb.r')::jsonb,
 (select jsonb_object_agg(client_id,jsonb_build_object('id',id)) from item_prices where client_id in ('k1','k2','k3','k4')),'the answer names every price by its request id');
select is(pg_temp.now('a'),'retail1:58000 retail2:500 wholesale2:450','the prices of one item');
select is(pg_temp.now('b'),'retail2:500','and of the other');

-- The same request again: the same answer, nothing written twice.
select is(set_sale_prices(pg_temp.id('shop'),jsonb_build_array(pg_temp.p('b','retail',2,500,'k1')))->'k1'->>'id',
 (select id::text from item_prices where client_id='k1'),'a repeated request gives the saved price');
select is((select count(*)::int from item_prices where tenant_id=pg_temp.id('tenant')),4,'and writes nothing');

-- A new price replaces the old one and keeps it in the history.
select ok(set_sale_prices(pg_temp.id('shop'),jsonb_build_array(pg_temp.p('b','retail',2,600,'k5')))->'k5' ? 'id','a new price');
select is(pg_temp.now('b'),'retail2:600','is the price now');
select is((select count(*)::int from item_prices where item_id=pg_temp.id('b') and effective_to is not null),1,'the old one stays in the history');

-- One refused price does not take the others with it.
select set_config('pb.r',set_sale_prices(pg_temp.id('shop'),jsonb_build_array(
  pg_temp.p('c','retail',2,1000,'m1'),pg_temp.p('foreign','retail',1,1000,'m2'),pg_temp.p('c','mrp',2,1200,'m3'),pg_temp.p('c','cost_last',2,1200,'m4'),
  pg_temp.p('c','wholesale',2,0,'m5'),pg_temp.p('c','wholesale',9,900,'m6'),jsonb_build_object('client_id','m7','kind','retail','unit_level','x','price_paise',5,'item_id',pg_temp.id('c')),
  jsonb_build_object('client_id','m8','kind','retail','unit_level',1,'price_paise',12.5,'item_id',pg_temp.id('c')),pg_temp.p('c','wholesale',2,900,'m9')))::text,false) is null;
select is(current_setting('pb.r')::jsonb->'m2'->>'error','item not in tenant','an item of another business is refused');
select is((select array_agg(k order by k) from jsonb_object_keys(current_setting('pb.r')::jsonb) k where current_setting('pb.r')::jsonb->k ? 'error'),
 array['m2','m3','m4','m5','m6','m7','m8'],'so are MRP, cost, zero, a unit that does not exist and what is not a number');
select is((select count(*)::int from jsonb_object_keys(current_setting('pb.r')::jsonb)),9,'all nine are answered');
select is(pg_temp.now('c'),'retail2:1000 wholesale2:900','the good ones are saved');

-- A carton of another size goes to its own table.
select set_config('pb.r',set_sale_prices(pg_temp.id('shop'),jsonb_build_array(pg_temp.p('a','retail',1,69000,'c1','144'),pg_temp.p('a','retail',1,60000,'c2','120'),
 pg_temp.p('a','retail',1,60000,'c3')))::text,false) is null;
select is((select string_agg(trim_scale(pack)||':'||price_paise,' ') from carton_prices where item_id=pg_temp.id('a')),'144:69000','the carton of 144 has its own price');
select matches(current_setting('pb.r')::jsonb->'c2'->>'error','DSB_INVALID_PACK','the own size is not another size');
select is(pg_temp.now('a'),'retail1:60000 retail2:500 wholesale2:450','the own carton has the price sent without a size');

-- An item leaves its billing group when its price changes, as with one price at a time.
select set_config('pb.g',create_billing_group(pg_temp.id('shop'),pg_temp.id('c'),'Biscuits 10','PKT',12,
 '[{"kind":"retail","level":2,"pricePaise":1000},{"kind":"wholesale","level":2,"pricePaise":900}]',gen_random_uuid(),gen_random_uuid()::text)::text,false) is null;
select ok((select group_id is not null from items where id=pg_temp.id('c')),'an item in a group');
select set_config('pb.r',set_sale_prices(pg_temp.id('shop'),jsonb_build_array(pg_temp.p('c','retail',2,1100,'g1')))::text,false) is null;
select ok(current_setting('pb.r')::jsonb->'g1' ? 'id' and (select group_id is null from items where id=pg_temp.id('c')),'leaves it with its new price');

-- The whole request is refused.
select throws_like($$select set_sale_prices(pg_temp.id('shop'),'[]')$$,'%DSB_INVALID_PRICES%','no prices');
select throws_like($$select set_sale_prices(pg_temp.id('shop'),jsonb_build_array(pg_temp.p('a','retail',2,1,'d'),pg_temp.p('b','retail',2,1,'d')))$$,'%DSB_INVALID_PRICES%','one id for two prices');
select throws_like($$select set_sale_prices(pg_temp.id('shop'),jsonb_build_array(pg_temp.p('a','retail',2,1,'d1'),pg_temp.p('b','retail',2,1,'d2')-'client_id'))$$,'%DSB_INVALID_PRICES%','a price without an id');
select throws_ok($$select set_sale_prices(pg_temp.id('othershop'),jsonb_build_array(pg_temp.p('a','retail',2,1,'d3')))$$,null,null,'the shop of another business');
reset role;
alter table item_prices add constraint zz_not_this check (price_paise<>77777) not valid;
set local role authenticated;
select is(set_sale_prices(pg_temp.id('shop'),jsonb_build_array(pg_temp.p('a','retail',2,77777,'rule')))->'rule'->>'error','DSB_INTERNAL: the server could not do this (code 23514), please try again later','a rule of the table is not told');
select is(set_sale_prices(pg_temp.id('shop'),jsonb_build_array(pg_temp.p('a','retail',2,500,'unit')||'{"unit_level":null}'))->'unit'->>'error','invalid price','a price for no unit');
-- 0114: a price that can never be saved is refused as such, so the app stops offering to send it again.
select is(set_sale_prices(pg_temp.id('shop'),jsonb_build_array(pg_temp.p('a','retail',2,99999999999999999999,'leak')))->'leak'->>'error','invalid price','a price too large for any bill');
select is(set_sale_prices(pg_temp.id('shop'),jsonb_build_array(pg_temp.p('a','mrp',2,500,'keep')))->'keep'->>'error','invalid price','a kind that is no sale price');
reset role;
insert into tenant_users(tenant_id,user_id,role,shop_ids,status,client_id) values(pg_temp.id('tenant'),'bb110000-0000-0000-0000-000000000002','cashier',array[pg_temp.id('shop')],'active','pb-cash');
set role authenticated; select pg_temp.act('2');
select throws_like($$select set_sale_prices(pg_temp.id('shop'),jsonb_build_array(pg_temp.p('a','retail',2,1,'d4')))$$,'%not permitted%','a cashier cannot set prices');
select is((select count(*)::int from item_prices where client_id in ('d','d1','d2','d3','d4')),0,'and none of those wrote anything');
select * from finish();
rollback;
