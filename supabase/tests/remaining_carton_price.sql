-- 0109 cartonprice: the counter sells the carton of 120 and the carton of 144 of one item, each at its own price.
begin;
create extension if not exists pgtap with schema extensions;
select plan(47);
insert into auth.users(id) values ('ca910000-0000-0000-0000-000000000001'),('ca910000-0000-0000-0000-000000000002'),('ca910000-0000-0000-0000-000000000003');
create function pg_temp.act(p_user text) returns void language sql as
 $$ select set_config('request.jwt.claims',json_build_object('sub','ca910000-0000-0000-0000-00000000000'||p_user,'role','authenticated')::text,true) $$;
create function pg_temp.id(p_key text) returns uuid language sql as $$ select current_setting('cp.'||p_key)::uuid $$;
create function pg_temp.day() returns date language sql as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
-- One transaction has one time: what was bought so far moves an hour back.
create function pg_temp.tick() returns void language plpgsql security definer as $$ begin
 set local session_replication_role=replica;
 update public.purchase_bill_items set created_at=created_at-interval '1 hour' where tenant_id=current_setting('cp.tenant')::uuid;
 update public.purchase_bills set created_at=created_at-interval '1 hour' where tenant_id=current_setting('cp.tenant')::uuid;
 set local session_replication_role=origin;
end $$;
create function pg_temp.buy(p_qty numeric,p_pack text) returns void language sql as $$
 select post_purchase_v2(pg_temp.id('shop'),gen_random_uuid()::text,jsonb_build_object('business_date',pg_temp.day(),'payment_type','credit',
  'round_off_paise',0,'total_paise',p_qty*48000,'lines',jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('parle'),'unit_level',1,'qty',p_qty,
   'unit_price_paise',48000,'line_total_paise',p_qty*48000)||case when p_pack is null then '{}'::jsonb else jsonb_build_object('pack',p_pack) end))) $$;
create function pg_temp.line(p_level int,p_qty text,p_price bigint,p_pack numeric default null,p_manual bigint default null) returns jsonb language sql as $$
 select jsonb_build_object('item_id',pg_temp.id('parle'),'unit_level',p_level,'qty',p_qty,'price_kind','retail','discount_paise',0,'expected_unit_price_paise',p_price)
  ||case when p_pack is null then '{}'::jsonb else jsonb_build_object('pack',p_pack) end
  ||case when p_manual is null then '{}'::jsonb else jsonb_build_object('manual_unit_price_paise',p_manual) end $$;
create function pg_temp.sale(p_dev text,p_client text,p_total bigint,p_lines jsonb,p_type text default 'gst_included') returns jsonb language sql as $$
 select sp_sync_post_sale(p_dev,1,pg_temp.id('shop'),null,pg_temp.day(),0,0,p_client,p_lines,
  jsonb_build_array(jsonb_build_object('amount_paise',p_total,'mode','cash')),null,p_type,false,p_total) $$;
create function pg_temp.stock() returns numeric language sql as $$
 select trim_scale(on_hand) from stock_current where shop_id=pg_temp.id('shop') and item_id=pg_temp.id('parle') $$;
create function pg_temp.split() returns text language sql as $$
 select string_agg(trim_scale(pack)||':'||trim_scale(pieces),' ' order by seq) from list_carton_stock(pg_temp.id('shop'),array[pg_temp.id('parle')]) $$;

select ok(not has_function_privilege('anon','public.set_carton_price(uuid,uuid,text,numeric,bigint,text)','execute')
 and not has_function_privilege('anon','public.list_carton_prices(uuid)','execute'),'no anonymous access');
select ok(not has_function_privilege('authenticated','public.phase4_post_sale_unlocked(uuid,uuid,date,bigint,bigint,text,jsonb,jsonb,text)','execute'),'the posting body is still internal');
select ok(not has_function_privilege('authenticated','public.carton_price_now(uuid,uuid,uuid,text,numeric)','execute')
 and not has_function_privilege('authenticated','public.carton_line_price(uuid,uuid,jsonb)','execute'),'nor are the price helpers open');
select ok((select relrowsecurity from pg_class where oid='public.carton_prices'::regclass) and not has_table_privilege('authenticated','carton_prices','INSERT,UPDATE,DELETE')
 and not has_table_privilege('anon','carton_prices','SELECT'),'the table is read only for the app');
select is((select count(*)::int from pg_proc where proname in ('phase4_post_sale_unlocked','phase5_sync_post_sale')),2,'the posting functions were replaced, not doubled');

set role authenticated;
select pg_temp.act('1');
select create_tenant('CP Co','cp-co','CP Shop','cp-tenant');
select set_config('cp.tenant',current_tenant_id()::text,false);
select set_config('cp.shop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
insert into items(tenant_id,name,unit1,unit2,conv1,tax_rate_bp,client_id) values (current_tenant_id(),'Parle G','CTN','PC',120,500,'cp-parle');
insert into items(tenant_id,name,unit1,client_id) values (current_tenant_id(),'Loose','PC','cp-loose');
select set_config('cp.parle',(select id::text from items where client_id='cp-parle'),false),set_config('cp.loose',(select id::text from items where client_id='cp-loose'),false);
select set_item_price(pg_temp.id('parle'),pg_temp.id('shop'),'retail',1::smallint,60000,'cp-own1');
select set_item_price(pg_temp.id('parle'),pg_temp.id('shop'),'retail',2::smallint,500,'cp-own2');
select register_device('cp-dev-1','test');
select pg_temp.buy(2,null); select pg_temp.tick(); select pg_temp.buy(2,'144');
select is(pg_temp.split(),'120:240 144:288','two cartons of each size');

-- No price for the size: never the price of the other carton.
select throws_like($$select pg_temp.sale('cp-dev-1','cp-s0',60000,jsonb_build_array(pg_temp.line(1,'1',60000,144)))$$,'%sale price unavailable%','a carton of 144 without a price is refused');
select throws_like($$select post_sale(pg_temp.id('shop'),null,pg_temp.day(),0,0,'cp-s00',jsonb_build_array(pg_temp.line(1,'1',60000,144)),'[]',null)$$,'%sale price unavailable%','also on the older path');
select is(pg_temp.stock(),528::numeric,'and nothing was written');

-- Setting it.
select set_config('cp.p1',set_carton_price(pg_temp.id('shop'),pg_temp.id('parle'),'retail',144,72000,'cp-p1')::text,false);
select is(set_carton_price(pg_temp.id('shop'),pg_temp.id('parle'),'retail',144.000,72000,'cp-p1'),pg_temp.id('p1'),'the same request again is the same price');
select throws_like($$select set_carton_price(pg_temp.id('shop'),pg_temp.id('parle'),'retail',144,73000,'cp-p1')$$,'%DSB_PAYLOAD_MISMATCH%','another price under the same request is refused');
select throws_like($$select set_carton_price(pg_temp.id('shop'),pg_temp.id('parle'),'retail',120,73000,'cp-p2')$$,'%DSB_INVALID_PACK%','the own carton keeps its price in one place');
select throws_like($$select set_carton_price(pg_temp.id('shop'),pg_temp.id('loose'),'retail',144,73000,'cp-p3')$$,'%DSB_INVALID_PACK%','an item with one unit has no carton size');
select throws_like($$select set_carton_price(pg_temp.id('shop'),pg_temp.id('parle'),'retail',144,0,'cp-p4')$$,'%invalid price%','no zero price');
select throws_like($$select set_carton_price(pg_temp.id('shop'),pg_temp.id('parle'),'mrp',144,72000,'cp-p5')$$,'%invalid price%','retail and wholesale only');
select set_carton_price(pg_temp.id('shop'),pg_temp.id('parle'),'wholesale',144,70000,'cp-p6');
select set_carton_price(pg_temp.id('shop'),pg_temp.id('parle'),'retail',144,71900,'cp-p7');
select results_eq($$select kind,trim_scale(pack),price_paise from list_carton_prices(pg_temp.id('shop')) order by kind$$,$$values ('retail',144::numeric,71900::bigint),('wholesale',144::numeric,70000::bigint)$$,'the newest price of each kind and size');
select set_carton_price(pg_temp.id('shop'),pg_temp.id('parle'),'retail',144,72000,'cp-p8');
select is((select count(*)::int from carton_prices),4,'every price is kept');
select throws_like($$insert into carton_prices(tenant_id,shop_id,item_id,kind,pack,price_paise,client_id) values(pg_temp.id('tenant'),pg_temp.id('shop'),pg_temp.id('parle'),'retail',144,1,'x')$$,'%permission denied%','the app cannot write the table directly');

-- Selling both on one bill, with loose packets.
select set_config('cp.r1',pg_temp.sale('cp-dev-1','cp-s1',133000,jsonb_build_array(pg_temp.line(1,'1',72000,144),pg_temp.line(1,'1',60000),pg_temp.line(2,'2',500)))::text,false);
select results_eq($$select line_no,unit_name_snapshot,trim_scale(conv1_snapshot),trim_scale(base_qty),unit_price_paise,list_price_snapshot_paise from sale_invoice_items where sale_invoice_id=(current_setting('cp.r1')::jsonb->>'saleId')::uuid order by line_no$$,
 $$values (1,'CTN of 144',144::numeric,144::numeric,72000::bigint,72000::bigint),(2,'CTN',120::numeric,120::numeric,60000::bigint,60000::bigint),(3,'PC',120::numeric,2::numeric,500::bigint,500::bigint)$$,'each carton at its own price, moving its own pieces');
select is(pg_temp.stock(),262::numeric,'528 less 144, 120 and 2');
select is(pg_temp.split(),'120:118 144:144','each carton left its own size, the loose ones the old carton');
select is(current_setting('cp.r1')::jsonb->'lines'->0->>'pack','144','the answer names the size booked');
select ok(not (current_setting('cp.r1')::jsonb->'lines'->1 ? 'pack'),'and a line without a size is answered as before');
select is((pg_temp.sale('cp-dev-1','cp-s1',133000,jsonb_build_array(pg_temp.line(1,'1',72000,144),pg_temp.line(1,'1',60000),pg_temp.line(2,'2',500)))->>'saleId'),current_setting('cp.r1')::jsonb->>'saleId','a retry is the same sale');
select throws_like($$select pg_temp.sale('cp-dev-1','cp-s1',133000,jsonb_build_array(pg_temp.line(1,'1',72000),pg_temp.line(1,'1',60000),pg_temp.line(2,'2',500)))$$,'%payload mismatch%','a retry with another size is refused');
select is(pg_temp.stock(),262::numeric,'the stock moved once');

-- A sale waiting on a phone.
select set_carton_price(pg_temp.id('shop'),pg_temp.id('parle'),'retail',144,72500,'cp-p9');
select throws_like($$select pg_temp.sale('cp-dev-1','cp-s2',72000,jsonb_build_array(pg_temp.line(1,'1',72000,144)))$$,'%price changed; review required%','a price changed since is not taken silently');
select throws_like($$select pg_temp.sale('cp-dev-1','cp-s3',60000,jsonb_build_array(pg_temp.line(1,'1',60000,144)))$$,'%price changed; review required%','nor the price of the other carton');
select throws_like($$select pg_temp.sale('cp-dev-1','cp-s4',500,jsonb_build_array(pg_temp.line(2,'1',500,144)))$$,'%DSB_INVALID_PACK%','a loose packet has no carton size');
select throws_like($$select pg_temp.sale('cp-dev-1','cp-s5',500,jsonb_build_array(pg_temp.line(1,'1',500,-144)))$$,'%DSB_INVALID_PACK%','less than nothing is refused');
select throws_like($$select pg_temp.sale('cp-dev-1','cp-s6',60000,jsonb_build_array(pg_temp.line(1,'1',60000)||'{"pack":"144"}'))$$,'%DSB_INVALID_PACK%','a size that is not a number is refused');
select is((pg_temp.sale('cp-dev-1','cp-s7',60000,jsonb_build_array(pg_temp.line(1,'1',60000,120)))->'lines'->0->>'pack'),'120','the own size said out loud is the own carton');
select is((select unit_name_snapshot from sale_invoice_items l join sale_invoices s on s.id=l.sale_invoice_id where s.client_id='cp-s7'),'CTN','at its own price and name');
select is(pg_temp.stock(),142::numeric,'120 pieces less');

-- A typed price, GST on top, too little stock.
select throws_like($$select pg_temp.sale('cp-dev-1','cp-s8',72500,jsonb_build_array(pg_temp.line(1,'1',72500,144)))$$,'%insufficient stock%','142 pieces are no carton of 144');
select pg_temp.buy(3,'144');
select set_config('cp.r9',pg_temp.sale('cp-dev-1','cp-s9',73500,jsonb_build_array(pg_temp.line(1,'1',72500,144,70000)),'gst_extra')::text,false);
select results_eq($$select l.unit_price_paise,l.list_price_snapshot_paise,l.price_source,l.tax_paise,trim_scale(l.base_qty) from sale_invoice_items l join sale_invoices s on s.id=l.sale_invoice_id where s.client_id='cp-s9'$$,
 $$values (70000::bigint,72500::bigint,'manual',3500::bigint,144::numeric)$$,'a typed price keeps the list price of that size beside it');
select set_config('cp.sale9',(select l.id::text from sale_invoice_items l join sale_invoices s on s.id=l.sale_invoice_id where s.client_id='cp-s9'),false);
select is(pg_temp.stock(),430::numeric,'142 and 432 less 144');
select lives_ok($$select post_return('SALE',(select id from sale_invoices where client_id='cp-s9'),pg_temp.day(),'cp-ret',jsonb_build_array(jsonb_build_object('sale_invoice_item_id',pg_temp.id('sale9'),'qty',1,'disposition','RETURN_TO_SELLABLE')),null)$$,'the carton comes back');
select is(pg_temp.stock(),574::numeric,'as 144 pieces');
select is((select sum(pieces) from list_carton_stock(pg_temp.id('shop'),array[pg_temp.id('parle')])),574::numeric,'and the sizes add up to the stock');

-- Who may do what.
reset role;
insert into tenant_users(tenant_id,user_id,role,shop_ids,status,client_id) values
 (pg_temp.id('tenant'),'ca910000-0000-0000-0000-000000000002','cashier',array[pg_temp.id('shop')],'active','cp-staff');
set role authenticated;
select pg_temp.act('2');
select register_device('cp-dev-2','test');
select is((select count(*)::int from list_carton_prices(pg_temp.id('shop'))),2,'staff may read the sale prices');
select lives_ok($$select pg_temp.sale('cp-dev-2','cp-t1',72500,jsonb_build_array(pg_temp.line(1,'1',72500,144)))$$,'and sell a carton at its price');
select throws_like($$select pg_temp.sale('cp-dev-2','cp-t2',71000,jsonb_build_array(pg_temp.line(1,'1',72500,144,71000)))$$,'%DSB_PRICE_OVERRIDE_NOT_PERMITTED%','not at another one');
select throws_like($$select set_carton_price(pg_temp.id('shop'),pg_temp.id('parle'),'retail',144,100,'cp-staff-p')$$,'%not permitted%','nor change it');
select throws_like($$select pg_temp.sale('cp-dev-2','cp-t3',100,jsonb_build_array(pg_temp.line(1,'1',100,150)))$$,'%sale price unavailable%','nor sell a size without a price');
select pg_temp.act('3');
select create_tenant('Other CP','other-cp','Other Shop','cp-other');
select throws_ok(format('select * from list_carton_prices(%L::uuid)',pg_temp.id('shop')),null,null,'another business cannot read them');
select is((select count(*)::int from carton_prices),0,'nor the table');
select * from finish();
rollback;
