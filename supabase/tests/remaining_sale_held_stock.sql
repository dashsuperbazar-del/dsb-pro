-- Packet saleheldstock (mig 0086): one stock per product. The counter may sell held stock; nothing is sold twice.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);
insert into auth.users(id) values ('e8600000-0000-0000-0000-000000000001');
create function pg_temp.act() returns void language sql as
 $$ select set_config('request.jwt.claims','{"sub":"e8600000-0000-0000-0000-000000000001","role":"authenticated"}',true) $$;
create function pg_temp.id(k text) returns uuid language sql as $$ select current_setting('e86.'||k)::uuid $$;
set role authenticated; select pg_temp.act();
select create_tenant('E86','e86-co','E86 Shop','e86-t');
select set_config('e86.tenant',current_tenant_id()::text,false);
select set_config('e86.shop',(select id::text from shops where tenant_id=current_tenant_id() limit 1),false);
insert into items(tenant_id,name,unit1,client_id) values(current_tenant_id(),'Soap','pc','e86-a');
select set_config('e86.a',(select id::text from items where client_id='e86-a'),false);
reset role;
insert into item_prices(tenant_id,item_id,shop_id,kind,unit_level,price_paise,client_id) values(pg_temp.id('tenant'),pg_temp.id('a'),null,'retail',1,5000,'e86-p');
insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id) values(pg_temp.id('tenant'),pg_temp.id('shop'),pg_temp.id('a'),'ADJUSTMENT',gen_random_uuid(),5,'e86-s');
-- 4 of the 5 are held for an online order.
update stock_current set reserved=4 where item_id=pg_temp.id('a');
set role authenticated; select pg_temp.act();
create function pg_temp.sell(cid text, q int) returns uuid language sql as $$
 select post_sale(pg_temp.id('shop'),null,current_date,0,0,cid,jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('a'),'unit_level',1,'qty',q,'price_kind','retail')),
   jsonb_build_array(jsonb_build_object('mode','cash','amount_paise',q*5000)),null) $$;
select lives_ok($$ select pg_temp.sell('e86-sale-1',3) $$,'the counter sells 3 although only 1 is free (held stock is one stock)');
select is((select on_hand from stock_current where item_id=pg_temp.id('a')),2::numeric,'stock on hand follows the sale');
select is((select reserved from stock_current where item_id=pg_temp.id('a')),4::numeric,'the order''s hold is unchanged');
select throws_like($$ select pg_temp.sell('e86-sale-2',3) $$,'%insufficient stock%','selling more than on hand is still refused (negative stock off)');
reset role;
select throws_like($$ insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id)
  values(pg_temp.id('tenant'),pg_temp.id('shop'),pg_temp.id('a'),'ADJUSTMENT',gen_random_uuid(),-1,'e86-adj') $$,
  '%insufficient stock%','a count/adjustment still cannot go below what is held');
update shops set allow_negative_stock=true where id=pg_temp.id('shop');
set role authenticated; select pg_temp.act();
select lives_ok($$ select pg_temp.sell('e86-sale-3',3) $$,'with negative stock allowed the counter may go below zero, as before');
select * from finish();
rollback;
