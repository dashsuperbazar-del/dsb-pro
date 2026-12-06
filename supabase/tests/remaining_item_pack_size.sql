-- Packet U7 (mig 0093): pack size change ends prices of changed levels; stock and past sales unchanged.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);
insert into auth.users(id) values ('e9300000-0000-0000-0000-000000000001'),('e9300000-0000-0000-0000-000000000002');
create function pg_temp.act(p_user text) returns void language sql as
 $$ select set_config('request.jwt.claims',json_build_object('sub','e9300000-0000-0000-0000-00000000000'||p_user,'role','authenticated')::text,true) $$;
create function pg_temp.id(p_key text) returns uuid language sql as $$ select current_setting('ps.'||p_key)::uuid $$;
set role authenticated;
select pg_temp.act('1');
select create_tenant('PS Co','ps-co','PS Shop','ps-tenant');
select set_config('ps.shop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
insert into items(tenant_id,name,unit1,unit2,conv1,client_id) values (current_tenant_id(),'Soap','box','pcs',18,'ps-soap'),(current_tenant_id(),'Salt','kg',null,null,'ps-salt');
select set_config('ps.soap',(select id::text from items where client_id='ps-soap'),false);
select set_item_price(pg_temp.id('soap'),pg_temp.id('shop'),'retail',1::smallint,17000::bigint,'ps-p1');
select set_item_price(pg_temp.id('soap'),pg_temp.id('shop'),'retail',2::smallint,1000::bigint,'ps-p2');
select post_purchase(pg_temp.id('shop'),null,'PS-1','2026-09-01',0,0,'ps-buy',jsonb_build_array(
 jsonb_build_object('item_id',pg_temp.id('soap'),'unit_level',1,'qty',2,'unit_price_paise',15000)),null);
select is((select qty_base from stock_current where item_id=pg_temp.id('soap'))::int,36,'2 boxes of 18 in stock');

select is(set_item_pack_size(pg_temp.id('soap'),24,null),1,'box price ended');
select is((select conv1::int from items where id=pg_temp.id('soap')),24,'box is now 24');
select is((select count(*)::int from item_prices where item_id=pg_temp.id('soap') and unit_level=1 and kind='retail' and effective_to is null),0,'no current box price');
select is((select price_paise from item_prices where item_id=pg_temp.id('soap') and unit_level=2 and kind='retail' and effective_to is null),1000::bigint,'pcs price kept');
select is((select qty_base from stock_current where item_id=pg_temp.id('soap'))::int,36,'stock unchanged');
select is((select conv1_snapshot::int from purchase_bill_items where item_id=pg_temp.id('soap')),18,'old bill keeps 18');
select is(set_item_pack_size(pg_temp.id('soap'),24,null),0,'same size is a no-op');
select throws_like($$select set_item_pack_size(current_setting('ps.soap')::uuid,0,null)$$,'%DSB_PACK_SIZE%','zero refused');
select throws_like($$select set_item_pack_size((select id from items where client_id='ps-salt'),5,null)$$,'%one unit%','single-unit refused');
reset role;
select ok(not has_function_privilege('anon','set_item_pack_size(uuid,integer,integer)','execute'),'anon cannot call');
select * from finish();
rollback;
