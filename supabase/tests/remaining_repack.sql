-- Packet K11 (mig 0093): repack is one atomic event — bulk out, packed in, cost snapshot — or nothing.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);
insert into auth.users(id) values ('e9300000-0000-0000-0000-000000000001');
create function pg_temp.id(p_key text) returns uuid language sql as $$ select current_setting('rp.'||p_key)::uuid $$;
set role authenticated;
select set_config('request.jwt.claims',json_build_object('sub','e9300000-0000-0000-0000-000000000001','role','authenticated')::text,true);
select create_tenant('RP Co','rp-co','RP Shop','rp-tenant');
select set_config('rp.shop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
insert into items(tenant_id,name,unit1,client_id) values (current_tenant_id(),'Sugar loose','kg','rp-bulk'),(current_tenant_id(),'Sugar 1kg pack','pkt','rp-pack');
select set_config('rp.bulk',(select id::text from items where client_id='rp-bulk'),false);
select set_config('rp.pack',(select id::text from items where client_id='rp-pack'),false);
select set_item_price(pg_temp.id('pack'),pg_temp.id('shop'),'retail',1::smallint,5000::bigint,'rp-price');
select post_purchase(pg_temp.id('shop'),null,'RP-1',(now() at time zone 'Asia/Kolkata')::date-1,0,0,'rp-buy',jsonb_build_array(
 jsonb_build_object('item_id',pg_temp.id('bulk'),'unit_level',1,'qty',50,'unit_price_paise',4000)),null);

select throws_like($$select post_repack(current_setting('rp.shop')::uuid,current_setting('rp.bulk')::uuid,60,current_setting('rp.pack')::uuid,60,null,'rp-x')$$,'%DSB_REPACK_STOCK%','cannot repack more than bulk stock');
select throws_like($$select post_repack(current_setting('rp.shop')::uuid,current_setting('rp.bulk')::uuid,5,current_setting('rp.bulk')::uuid,5,null,'rp-y')$$,'%DSB_REPACK_SAME_ITEM%','same item refused');
select throws_like($$select post_repack(current_setting('rp.shop')::uuid,current_setting('rp.bulk')::uuid,0,current_setting('rp.pack')::uuid,5,null,'rp-z')$$,'%DSB_REPACK_QTY%','zero qty refused');
select is((select count(*)::int from repacks),0,'refused repacks leave nothing');
-- 10 kg loose → 9 packs of 1 kg (1 kg lost in packing).
select set_config('rp.r1',post_repack(pg_temp.id('shop'),pg_temp.id('bulk'),10,pg_temp.id('pack'),9,'packing loss','rp-1')::text,false);
select is((select qty_base from stock_current where item_id=pg_temp.id('bulk')),40.000000::numeric,'bulk stock down by 10');
select is((select qty_base from stock_current where item_id=pg_temp.id('pack')),9.000000::numeric,'packed stock up by 9');
select is((select cost_total_paise from repacks),40000::bigint,'cost = 10 kg × ₹40');
select is((select round(packed_unit_cost,2) from repacks),4444.44::numeric,'pack cost carries the loss (₹400 / 9)');
select is(post_repack(pg_temp.id('shop'),pg_temp.id('bulk'),10,pg_temp.id('pack'),9,'packing loss','rp-1'),pg_temp.id('r1'),'replay returns the same repack');
select is((select count(*)::int from stock_movements where source_id=pg_temp.id('r1')),2,'replay adds no movement');
select throws_like($$select post_repack(current_setting('rp.shop')::uuid,current_setting('rp.bulk')::uuid,11,current_setting('rp.pack')::uuid,9,null,'rp-1')$$,'%DSB_REPACK_CLIENT_ID_REUSED%','reused id with other qty refused');
-- Sell 3 packs: FIFO cost comes from the repack snapshot, not unknown.
select post_sale(pg_temp.id('shop'),null,(now() at time zone 'Asia/Kolkata')::date,0,0,'rp-sale',jsonb_build_array(
 jsonb_build_object('item_id',pg_temp.id('pack'),'unit_level',1,'qty',3,'price_kind','retail')),
 jsonb_build_array(jsonb_build_object('amount_paise',15000,'mode','cash')),null);
reset role;
select is((select known_cost from profit_line_costs((select tenant_id from shops where id=pg_temp.id('shop')),pg_temp.id('shop'),(now() at time zone 'Asia/Kolkata')::date,(now() at time zone 'Asia/Kolkata')::date)),13333::bigint,'3 packs cost 3 × ₹44.44');
set role authenticated;
select is((select cost_paise from get_stock_valuation(pg_temp.id('shop')) where item_id=pg_temp.id('pack')),4444::bigint,'unbought pack valued at repack cost');
-- Discounted bill: ₹400 line, ₹40 bill discount → a net ₹36/kg layer after the ₹40 one.
select post_purchase(pg_temp.id('shop'),null,'RP-2',(now() at time zone 'Asia/Kolkata')::date,4000,0,'rp-buy2',jsonb_build_array(
 jsonb_build_object('item_id',pg_temp.id('bulk'),'unit_level',1,'qty',10,'unit_price_paise',4000)),null);
select set_config('rp.r2',post_repack(pg_temp.id('shop'),pg_temp.id('bulk'),1,pg_temp.id('pack'),1,null,'rp-2')::text,false);
-- 0100: the cost is FIFO, so this 1 kg still comes from the first ₹40 bill (40 kg left there); the ₹36 net
-- layer is used only after it (the net-of-discount layer cost is tested in remaining_repack_fifo.sql).
select is((select cost_total_paise from repacks where id=pg_temp.id('r2')),4000::bigint,'FIFO: oldest layer first, not the newest bill');
select ok(not has_table_privilege('authenticated','repacks','INSERT,UPDATE,DELETE'),'no client writes to repacks');
select * from finish();
rollback;
