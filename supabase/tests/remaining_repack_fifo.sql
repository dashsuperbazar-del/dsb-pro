-- MIG 0101 repackfifo: a repack's cost is the FIFO cost of the bulk it uses up (oldest layers first, after every
-- earlier sale/repack), the same layers the profit report consumes — no longer the newest purchase cost.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);
insert into auth.users(id) values ('ea000000-0000-0000-0000-000000000001');
create function pg_temp.id(p_key text) returns uuid language sql as $$ select current_setting('rf.'||p_key)::uuid $$;
create function pg_temp.d(p_off int) returns date language sql as $$ select (now() at time zone 'Asia/Kolkata')::date+p_off $$;
set role authenticated;
select set_config('request.jwt.claims',json_build_object('sub','ea000000-0000-0000-0000-000000000001','role','authenticated')::text,true);
select create_tenant('RF Co','rf-co','RF Shop','rf-tenant');
select set_config('rf.shop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
insert into items(tenant_id,name,unit1,client_id) values
 (current_tenant_id(),'Dal loose','kg','rf-bulk'),(current_tenant_id(),'Dal 1kg pack','pkt','rf-pack'),
 (current_tenant_id(),'Dal 2kg pack','pkt','rf-pack2'),
 (current_tenant_id(),'Rice loose','kg','rf-rice'),(current_tenant_id(),'Rice 1kg pack','pkt','rf-rpack');
select set_config('rf.'||substr(client_id,4),id::text,false) from items where client_id like 'rf-%';
select set_item_price(pg_temp.id('bulk'),pg_temp.id('shop'),'retail',1::smallint,9000::bigint,'rf-p1');
select set_item_price(pg_temp.id('pack'),pg_temp.id('shop'),'retail',1::smallint,6000::bigint,'rf-p2');
-- 10 kg @ ₹40 (two days ago), then 10 kg @ ₹50 with a ₹50 bill discount = net ₹45 (yesterday).
select post_purchase(pg_temp.id('shop'),null,'RF-1',pg_temp.d(-2),0,0,'rf-buy1',jsonb_build_array(
 jsonb_build_object('item_id',pg_temp.id('bulk'),'unit_level',1,'qty',10,'unit_price_paise',4000)),null);
select post_purchase(pg_temp.id('shop'),null,'RF-2',pg_temp.d(-1),5000,0,'rf-buy2',jsonb_build_array(
 jsonb_build_object('item_id',pg_temp.id('bulk'),'unit_level',1,'qty',10,'unit_price_paise',5000)),null);
-- A loose sale of 4 kg (yesterday, after both bills) uses the oldest layer first. Separate days keep the
-- order clear: inside one test transaction every row has the same created_at.
select post_sale(pg_temp.id('shop'),null,pg_temp.d(-1),0,0,'rf-sale',jsonb_build_array(
 jsonb_build_object('item_id',pg_temp.id('bulk'),'unit_level',1,'qty',4,'price_kind','retail')),
 jsonb_build_array(jsonb_build_object('amount_paise',36000,'mode','cash')),null);

-- Repack 10 kg → 10 packs: 6 kg left @ ₹40 + 4 kg @ ₹45 = ₹420 (the old rule said 10 × ₹45 = ₹450).
select set_config('rf.r1',post_repack(pg_temp.id('shop'),pg_temp.id('bulk'),10,pg_temp.id('pack'),10,null,'rf-r1')::text,false);
select is((select cost_total_paise from repacks where id=pg_temp.id('r1')),42000::bigint,'FIFO: oldest ₹40 layer first, then ₹45 net');
select is((select packed_unit_cost from repacks where id=pg_temp.id('r1')),4200.000000::numeric,'pack cost = ₹420 / 10');
select is((select bulk_unit_cost from repacks where id=pg_temp.id('r1')),4200.000000::numeric,'bulk cost per kg is the FIFO average');
select ok((select cost_known from repacks where id=pg_temp.id('r1')),'cost known');
-- The next repack continues where the first stopped: 6 kg @ ₹45 → 3 packs of 2 kg.
select set_config('rf.r2',post_repack(pg_temp.id('shop'),pg_temp.id('bulk'),6,pg_temp.id('pack2'),3,null,'rf-r2')::text,false);
select is((select cost_total_paise from repacks where id=pg_temp.id('r2')),27000::bigint,'second repack takes the next layer (6 × ₹45)');
select is((select qty_base from stock_current where item_id=pg_temp.id('bulk')),0.000000::numeric,'bulk used up');
-- Profit sees the same cost: selling 2 packs costs 2 × ₹42 (FIFO over the pack layers).
select post_sale(pg_temp.id('shop'),null,pg_temp.d(0),0,0,'rf-sale2',jsonb_build_array(
 jsonb_build_object('item_id',pg_temp.id('pack'),'unit_level',1,'qty',2,'price_kind','retail')),
 jsonb_build_array(jsonb_build_object('amount_paise',12000,'mode','cash')),null);
reset role;
select is((select sum(known_cost)::bigint from profit_line_costs((select tenant_id from shops where id=pg_temp.id('shop')),
  pg_temp.id('shop'),pg_temp.d(0),pg_temp.d(0)) where item_id=pg_temp.id('pack')),8400::bigint,'profit: 2 packs cost ₹84');
select is((select sum(known_cost)::bigint from profit_line_costs((select tenant_id from shops where id=pg_temp.id('shop')),
  pg_temp.id('shop'),pg_temp.d(-1),pg_temp.d(0)) where item_id=pg_temp.id('bulk')),16000::bigint,'profit: the loose sale still costs 4 × ₹40');
set role authenticated;
-- Stock with no purchase cost (a count adds 5 kg rice) is estimated at the last known cost, like the profit report.
select post_purchase(pg_temp.id('shop'),null,'RF-3',pg_temp.d(-2),0,0,'rf-buy3',jsonb_build_array(
 jsonb_build_object('item_id',pg_temp.id('rice'),'unit_level',1,'qty',2,'unit_price_paise',6000)),null);
reset role;
insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id)
 values((select tenant_id from shops where id=pg_temp.id('shop')),pg_temp.id('shop'),pg_temp.id('rice'),'ADJUSTMENT',
        gen_random_uuid(),5,'rf-adj');
set role authenticated;
select set_config('rf.r3',post_repack(pg_temp.id('shop'),pg_temp.id('rice'),7,pg_temp.id('rpack'),7,null,'rf-r3')::text,false);
select is((select cost_total_paise from repacks where id=pg_temp.id('r3')),42000::bigint,'2 kg @ ₹60 known + 5 kg uncosted estimated @ ₹60');
select ok((select cost_known from repacks where id=pg_temp.id('r3')),'estimated cost counts as known');
-- Replay is idempotent and does not recompute.
select is(post_repack(pg_temp.id('shop'),pg_temp.id('bulk'),10,pg_temp.id('pack'),10,null,'rf-r1'),pg_temp.id('r1'),'replay returns the same repack');
select is((select count(*)::int from repacks),3,'three repacks, no duplicates');
select * from finish();
rollback;
