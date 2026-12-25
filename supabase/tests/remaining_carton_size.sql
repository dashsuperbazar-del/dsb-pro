-- 0108 cartonsize: one item bought in cartons of 120 and of 144.
begin;
create extension if not exists pgtap with schema extensions;
select plan(105);
insert into auth.users(id) values ('ca510000-0000-0000-0000-000000000001'),('ca510000-0000-0000-0000-000000000002'),('ca510000-0000-0000-0000-000000000003');
create function pg_temp.act(p_user text) returns void language sql as
 $$ select set_config('request.jwt.claims',json_build_object('sub','ca510000-0000-0000-0000-00000000000'||p_user,'role','authenticated')::text,true) $$;
create function pg_temp.id(p_key text) returns uuid language sql as $$ select current_setting('cs.'||p_key)::uuid $$;
create function pg_temp.day(p_ago int) returns date language sql as $$ select (now() at time zone 'Asia/Kolkata')::date-p_ago $$;
create function pg_temp.bill(p_item text,p_level int,p_qty numeric,p_price bigint,p_ago int,p_pack text default null) returns jsonb language sql as $$
 select jsonb_build_object('business_date',pg_temp.day(p_ago),'payment_type','credit',
  'round_off_paise',(round(p_qty*p_price/100)*100-p_qty*p_price)::bigint,'total_paise',(round(p_qty*p_price/100)*100)::bigint,
  'lines',jsonb_build_array(jsonb_build_object('item_id',pg_temp.id(p_item),'unit_level',p_level,'qty',p_qty,'unit_price_paise',p_price,
   'line_total_paise',(p_qty*p_price)::bigint)||case when p_pack is null then '{}'::jsonb else jsonb_build_object('pack',p_pack) end)) $$;
-- One transaction has one time: before each step everything so far moves an hour back, as if it happened earlier.
create function pg_temp.tick() returns void language plpgsql security definer as $$ begin
 set local session_replication_role=replica;
 update public.purchase_bill_items set created_at=created_at-interval '1 hour' where tenant_id=current_setting('cs.tenant')::uuid;
 update public.sale_invoice_items set created_at=created_at-interval '1 hour' where tenant_id=current_setting('cs.tenant')::uuid;
 update public.carton_counts set counted_at=counted_at-interval '1 hour' where tenant_id=current_setting('cs.tenant')::uuid;
 update public.purchase_bills set created_at=created_at-interval '1 hour',voided_at=voided_at-interval '1 hour' where tenant_id=current_setting('cs.tenant')::uuid;
 update public.sale_invoices set voided_at=voided_at-interval '1 hour' where tenant_id=current_setting('cs.tenant')::uuid;
 update public.purchase_returns set created_at=created_at-interval '1 hour',voided_at=voided_at-interval '1 hour' where tenant_id=current_setting('cs.tenant')::uuid;
 update public.sale_returns set created_at=created_at-interval '1 hour',voided_at=voided_at-interval '1 hour' where tenant_id=current_setting('cs.tenant')::uuid;
 set local session_replication_role=origin;
end $$;
create function pg_temp.buy(p_key text,p_item text,p_level int,p_qty numeric,p_price bigint,p_ago int,p_pack text default null) returns void language plpgsql as $$
declare v jsonb; begin
 perform pg_temp.tick(); perform set_config('cs.'||p_key||'.req',gen_random_uuid()::text,false);
 v:=post_purchase_v2(pg_temp.id('shop'),current_setting('cs.'||p_key||'.req'),pg_temp.bill(p_item,p_level,p_qty,p_price,p_ago,p_pack));
 perform set_config('cs.'||p_key,v->>'billId',false);
end $$;
create function pg_temp.sell(p_key text,p_item text,p_level int,p_qty numeric) returns void language plpgsql as $$
begin perform pg_temp.tick(); perform set_config('cs.'||p_key,post_sale(pg_temp.id('shop'),null,null,0,0,'cs-sale-'||p_key,
 jsonb_build_array(jsonb_build_object('item_id',pg_temp.id(p_item),'unit_level',p_level,'qty',p_qty,'price_kind','retail')),
 jsonb_build_array(jsonb_build_object('mode','cash','amount_paise',p_qty*case p_level when 1 then 60000 else 500 end)),null)::text,false); end $$;
create function pg_temp.stock(p_item text) returns numeric language sql as $$
 select trim_scale(coalesce((select on_hand from stock_current where shop_id=pg_temp.id('shop') and item_id=pg_temp.id(p_item)),0)) $$;
-- "120:240 144:144", oldest size first; '' when the item has one size only.
create function pg_temp.split(p_item text) returns text language sql as $$
 select coalesce(string_agg(trim_scale(pack)||':'||trim_scale(pieces),' ' order by seq),'') from list_carton_stock(pg_temp.id('shop'),array[pg_temp.id(p_item)]) $$;

-- The size on the last bill: New Bill starts with it.
create function pg_temp.newest(p_item text) returns text language sql as $$
 select string_agg(trim_scale(pack)::text,' ') from list_carton_stock(pg_temp.id('shop'),array[pg_temp.id(p_item)]) where newest $$;

select has_function('public','list_carton_stock',array['uuid','uuid[]'],'list_carton_stock exists');
select ok(not has_function_privilege('anon','public.list_carton_stock(uuid,uuid[])','execute'),'no anonymous access');
select ok(not has_function_privilege('anon','public.set_carton_stock(uuid,uuid,jsonb,text)','execute'),'nor for correcting');
select ok((select relrowsecurity from pg_class where oid='public.carton_counts'::regclass) and not has_table_privilege('authenticated','carton_counts','INSERT,UPDATE,DELETE') and not has_table_privilege('anon','carton_counts','SELECT'),'carton_counts: row security, read only');
select ok(not has_function_privilege('anon','public.post_purchase_v2(uuid,text,jsonb)','execute'),'posting is still closed to anonymous');
select is((select count(*)::int from pg_proc where proname='post_purchase_v2'),1,'the posting function was replaced, not doubled');

set role authenticated;
select pg_temp.act('1');
select create_tenant('CS Co','cs-co','CS Shop','cs-tenant');
select set_config('cs.tenant',current_tenant_id()::text,false);
select set_config('cs.shop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
insert into items(tenant_id,name,unit1,unit2,conv1,unit3,conv2,client_id) values
 (current_tenant_id(),'Parle G','CTN','PC',120,null,null,'cs-parle'),(current_tenant_id(),'Soap','CTN','PC',12,null,null,'cs-soap'),
 (current_tenant_id(),'Loose','PC',null,null,null,null,'cs-loose'),(current_tenant_id(),'Marie','CTN','PKT',12,'PC',10,'cs-marie'),
 (current_tenant_id(),'Oats','CTN','PC',20,null,null,'cs-oats'),(current_tenant_id(),'Glucose','CTN','PC',10,null,null,'cs-glucose'),
 (current_tenant_id(),'Tiger','CTN','PC',120,null,null,'cs-tiger');
select set_config('cs.tiger',(select id::text from items where client_id='cs-tiger'),false);
select set_item_price(pg_temp.id('tiger'),pg_temp.id('shop'),'retail',1::smallint,60000::bigint,'cs-t1');
select set_item_price(pg_temp.id('tiger'),pg_temp.id('shop'),'retail',2::smallint,500::bigint,'cs-t2');
select set_config('cs.glucose',(select id::text from items where client_id='cs-glucose'),false);
select set_item_price(pg_temp.id('glucose'),pg_temp.id('shop'),'retail',1::smallint,60000::bigint,'cs-g1');
select set_item_price(pg_temp.id('glucose'),pg_temp.id('shop'),'retail',2::smallint,500::bigint,'cs-g2');
select set_config('cs.'||substr(client_id,4),id::text,false) from items where client_id like 'cs-%';
select set_item_price(pg_temp.id('parle'),pg_temp.id('shop'),'retail',1::smallint,60000::bigint,'cs-p1');
select set_item_price(pg_temp.id('parle'),pg_temp.id('shop'),'retail',2::smallint,500::bigint,'cs-p2');

-- Buying: the owner's own case.
select pg_temp.buy('b1','parle',1,2,48000,5);
select is(pg_temp.stock('parle'),240::numeric,'2 cartons of 120');
select is(pg_temp.split('parle'),'','one size: nothing to split');
select pg_temp.buy('b2','parle',1,1,60480,3,'144');
select is(pg_temp.stock('parle'),384::numeric,'1 carton of 144 adds 144 pieces to the same item');
select is(pg_temp.split('parle'),'120:240 144:144','both sizes are shown, the old one first');
select is(pg_temp.newest('parle'),'144','the size bought last is marked');
select is((select concat_ws('|',trim_scale(conv1_snapshot),unit_level,trim_scale(qty),trim_scale(base_qty),line_total_paise) from purchase_bill_items where purchase_bill_id=pg_temp.id('b2')),
 '144|1|1|144|60480','the line keeps its own size and its price');
select is((select trim_scale(conv1) from items where id=pg_temp.id('parle')),120::numeric,'the item keeps its own size');
select is((select cost_paise from get_stock_valuation(pg_temp.id('shop')) where item_id=pg_temp.id('parle')),420::bigint,'the cost of a piece is ₹604.80 ÷ 144 = ₹4.20, not ÷ 120');

-- The size is part of the request.
select is(post_purchase_v2(pg_temp.id('shop'),current_setting('cs.b2.req'),pg_temp.bill('parle',1,1,60480,3,'144'))->>'billId',current_setting('cs.b2'),'the same bill again is the same bill');
select is(post_purchase_v2(pg_temp.id('shop'),current_setting('cs.b2.req'),pg_temp.bill('parle',1,1,60480,3,'144.000'))->>'billId',current_setting('cs.b2'),'144.000 is 144');
select throws_like(format('select post_purchase_v2(%L::uuid,%L,%L::jsonb)',pg_temp.id('shop'),current_setting('cs.b2.req'),pg_temp.bill('parle',1,1,60480,3,'120')),'%DSB_PAYLOAD_MISMATCH%','another size under the same request is refused');
select throws_like(format('select post_purchase_v2(%L::uuid,%L,%L::jsonb)',pg_temp.id('shop'),current_setting('cs.b2.req'),pg_temp.bill('parle',1,1,60480,3)),'%DSB_PAYLOAD_MISMATCH%','and so is no size');
reset role;
select is((select jsonb_array_length(request->'lines'->0) from financial_requests where client_id=current_setting('cs.b1.req') and operation='purchase.post.v2'),7,'a bill without a size is saved as the same request as before this version');
set role authenticated;
select is(pg_temp.stock('parle'),384::numeric,'none of the retries moved stock');

-- What is refused.
select throws_like(format('select post_purchase_v2(%L::uuid,gen_random_uuid()::text,%L::jsonb)',pg_temp.id('shop'),pg_temp.bill('parle',2,1,500,0,'144')),'%DSB_INVALID_PACK%','a size on a line in pieces');
select throws_like(format('select post_purchase_v2(%L::uuid,gen_random_uuid()::text,%L::jsonb)',pg_temp.id('shop'),pg_temp.bill('loose',1,1,500,0,'144')),'%DSB_INVALID_PACK%','a size on an item without a small unit');
select throws_like(format('select post_purchase_v2(%L::uuid,gen_random_uuid()::text,%L::jsonb)',pg_temp.id('shop'),pg_temp.bill('parle',1,1,500,0,'0')),'%DSB_INVALID_PACK%','zero');
select throws_like(format('select post_purchase_v2(%L::uuid,gen_random_uuid()::text,%L::jsonb)',pg_temp.id('shop'),pg_temp.bill('parle',1,1,500,0,'-5')),'%DSB_INVALID_PACK%','less than zero');
select throws_like(format('select post_purchase_v2(%L::uuid,gen_random_uuid()::text,%L::jsonb)',pg_temp.id('shop'),pg_temp.bill('parle',1,1,500,0,'1000000')),'%DSB_INVALID_PACK%','too many');
select is(pg_temp.stock('parle'),384::numeric,'nothing refused moved stock');

-- Selling: what the split says after it.
select pg_temp.sell('s1','parle',2,5);
select is(pg_temp.split('parle'),'120:235 144:144','5 loose packets open an old carton');
select pg_temp.sell('s2','parle',1,1);
select is(pg_temp.split('parle'),'120:115 144:144','a carton sold as CTN is one of 120');
select pg_temp.sell('s3','parle',2,144);
select is(pg_temp.split('parle'),'120:115 144:0','144 pieces in one line is the carton of 144');
select is(pg_temp.stock('parle'),115::numeric,'the stock is the same figure');
select void_sale(pg_temp.id('s3'),'cs-void-s3');
select is(pg_temp.split('parle'),'120:115 144:144','a voided sale puts it back');
select pg_temp.sell('s4','parle',2,130);
select is(pg_temp.split('parle'),'144:129 120:0','more loose packets than the old cartons hold open the new one; an empty size comes last');
select is(pg_temp.newest('parle'),'144','selling does not change the size bought last');

-- Buying the old size again, a void, an edit, and stock that no bill explains.
select pg_temp.buy('b3','parle',1,1,48000,0);
select is(pg_temp.split('parle'),'144:129 120:120','bought again today: the packets sold before did not come out of it');
select is(pg_temp.newest('parle'),'120','the own size is the last one again');
select void_purchase(pg_temp.id('b3'),'cs-void-b3');
select is(pg_temp.split('parle'),'144:129 120:0','voiding that bill takes it out again');
select is(pg_temp.newest('parle'),'144','and the last bill is the one before it');
select set_config('cs.b2x.req',gen_random_uuid()::text,false);
select lives_ok(format('select edit_purchase_bill(%L::uuid,%L,%L::jsonb)',pg_temp.id('b2'),current_setting('cs.b2x.req'),pg_temp.bill('parle',1,1,60480,3,'150')),'the size on a posted bill can be corrected');
select is(pg_temp.stock('parle'),135::numeric,'150 instead of 144: 6 pieces more');
select is(pg_temp.split('parle'),'150:135 120:0','and only the corrected size is left');
select pg_temp.buy('b4','soap',1,3,12000,2);
select pg_temp.buy('b5','soap',1,1,15000,1,'15');
reset role;
insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id)
 values(pg_temp.id('tenant'),pg_temp.id('shop'),pg_temp.id('soap'),'ADJUSTMENT',gen_random_uuid(),7,'cs-count-1');
set role authenticated;
select is(pg_temp.split('soap'),'12:43 15:15','pieces found by a count are in the item''s own size');
reset role;
insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id)
 values(pg_temp.id('tenant'),pg_temp.id('shop'),pg_temp.id('soap'),'ADJUSTMENT',gen_random_uuid(),-50,'cs-count-2');
set role authenticated;
select is(pg_temp.split('soap'),'15:8 12:0','and pieces missing come out of the oldest size');
select pg_temp.buy('b6','marie',1,1,60000,1);
select pg_temp.buy('b7','marie',1,2,70000,0,'14');
select is(pg_temp.stock('marie'),400::numeric,'three units: 1 × 12 × 10 and 2 × 14 × 10');
select is(pg_temp.split('marie'),'12:120 14:280','the pieces of three units');
select pg_temp.buy('b8','oats',1,1,40000,0,'24');
select is(pg_temp.split('oats'),'24:24 20:0','never bought in its own size: that one is listed with nothing left');

-- Two sizes that come in by turns: every loose packet comes out of the oldest carton still here.
select pg_temp.buy('b9','glucose',1,1,40000,9);
select pg_temp.buy('b10','glucose',1,1,44000,8,'11');
select pg_temp.buy('b11','glucose',1,1,40000,7);
select pg_temp.buy('b12','glucose',1,1,44000,6,'11');
select pg_temp.sell('s5','glucose',2,15);
select is(pg_temp.split('glucose'),'11:17 10:10','10 of the first carton and 5 of the second are gone');
select pg_temp.sell('s6','glucose',1,1);
select is(pg_temp.split('glucose'),'11:17 10:0','a carton of 10 sold as a carton leaves the 11s alone');

-- Correct cartons: the owner counts the shelf.
create function pg_temp.count_it(p_item text,p_sizes text,p_client text) returns uuid language sql as $$
 select set_carton_stock(pg_temp.id('shop'),pg_temp.id(p_item),p_sizes::jsonb,p_client) $$;
select set_config('cs.c1',pg_temp.count_it('glucose','[{"pack":"10","pieces":"6"},{"pack":"11","pieces":"11"}]','cs-count-g1')::text,false);
select is(pg_temp.split('glucose'),'10:6 11:11','the split is what was counted');
select is(pg_temp.stock('glucose'),17::numeric,'the stock is not changed');
select is(pg_temp.count_it('glucose','[{"pack":10.0,"pieces":6},{"pack":"11.00","pieces":"11"}]','cs-count-g1'),pg_temp.id('c1'),'the same count again is the same count');
select throws_like($q$select pg_temp.count_it('glucose','[{"pack":"10","pieces":"0"},{"pack":"11","pieces":"17"}]','cs-count-g1')$q$,'%DSB_PAYLOAD_MISMATCH%','another count under the same request is refused');
select throws_like($q$select pg_temp.count_it('glucose','[{"pack":"10","pieces":"5"},{"pack":"11","pieces":"11"}]','cs-count-g2')$q$,'%DSB_CARTON_TOTAL: the stock is 17 now, these cartons add up to 16%','cartons that do not add up to the stock are refused');
select throws_like($q$select pg_temp.count_it('glucose','[{"pack":"10","pieces":"6"},{"pack":"12","pieces":"11"}]','cs-count-g3')$q$,'%DSB_CARTON_SIZES%','a size never bought is refused');
select throws_like($q$select pg_temp.count_it('glucose','[{"pack":"10","pieces":"28"},{"pack":"11","pieces":"-11"}]','cs-count-g4')$q$,'%DSB_CARTON_SIZES%','less than nothing is refused');
select throws_like($q$select pg_temp.count_it('glucose','[{"pack":"10","pieces":"6"},{"pack":"10","pieces":"11"}]','cs-count-g5')$q$,'%DSB_CARTON_SIZES%','a size twice is refused');
select throws_like($q$insert into carton_counts(tenant_id,shop_id,item_id,sizes,client_id) values(pg_temp.id('tenant'),pg_temp.id('shop'),pg_temp.id('glucose'),'[1,2]','x')$q$,'%permission denied%','the app cannot write the table directly');
select pg_temp.sell('s7','glucose',2,7);
select is(pg_temp.split('glucose'),'11:10 10:0','after it, loose packets come out of the first size counted, then the next');
select pg_temp.buy('b13','glucose',1,2,40000,0);
select is(pg_temp.split('glucose'),'11:10 10:20','and a new bill is added to it');

-- What happens to an older bill after the count moves only that bill's own size.
create function pg_temp.line(p_table text,p_key text) returns uuid language plpgsql as $$ declare v uuid; begin
 execute format('select id from %I where %I=$1',p_table||'_items',case p_table when 'purchase_bill' then 'purchase_bill_id' else 'sale_invoice_id' end) into v using pg_temp.id(p_key); return v; end $$;
select pg_temp.buy('t1','tiger',1,2,48000,9);
select pg_temp.buy('t2','tiger',1,1,60480,8,'144');
select pg_temp.buy('t3','tiger',1,1,60480,7,'144');
select pg_temp.sell('ts1','tiger',2,5);
select pg_temp.sell('ts2','tiger',2,144);
select pg_temp.sell('ts3','tiger',1,1);
select is(pg_temp.split('tiger'),'120:115 144:144','before the count');
select pg_temp.tick();
select pg_temp.count_it('tiger','[{"pack":"120","pieces":"100"},{"pack":"144","pieces":"159"}]','cs-count-t1');
select is(pg_temp.split('tiger'),'120:100 144:159','counted');
select pg_temp.tick(); select set_config('cs.t3x',gen_random_uuid()::text,false);
select lives_ok(format('select edit_purchase_bill(%L::uuid,%L,%L::jsonb)',pg_temp.id('t3'),current_setting('cs.t3x'),pg_temp.bill('tiger',1,1,61000,7,'144')),'only the price of a counted bill is corrected');
select is(pg_temp.split('tiger'),'120:100 144:159','which moves no carton');
select pg_temp.tick(); select set_config('cs.t3new',(select id::text from purchase_bills where status='POSTED' and edited_from_id=pg_temp.id('t3')),false);
select lives_ok(format('select edit_purchase_bill(%L::uuid,%L,%L::jsonb)',pg_temp.id('t3new'),gen_random_uuid(),pg_temp.bill('tiger',1,2,61000,7,'144')),'it was 2 cartons, not 1');
select is(pg_temp.split('tiger'),'120:100 144:303','one more carton of 144');
select pg_temp.tick();
select post_return('PURCHASE',pg_temp.id('t2'),current_date,'cs-ret-t2',jsonb_build_array(jsonb_build_object('purchase_bill_item_id',pg_temp.line('purchase_bill','t2'),'qty',1,'disposition','SUPPLIER_RETURN')),null);
select is(pg_temp.split('tiger'),'120:100 144:159','a counted carton of 144 sent back leaves the 120s alone');
select pg_temp.tick();
select void_sale(pg_temp.id('ts2'),'cs-void-ts2');
select is(pg_temp.split('tiger'),'144:303 120:100','a carton of 144 that comes back is a carton of 144');
select pg_temp.tick();
select post_return('SALE',pg_temp.id('ts1'),current_date,'cs-ret-ts1',jsonb_build_array(jsonb_build_object('sale_invoice_item_id',pg_temp.line('sale_invoice','ts1'),'qty',5,'disposition','RETURN_TO_SELLABLE')),null);
select is(pg_temp.split('tiger'),'144:308 120:100','loose pieces go back to the carton in use');
select pg_temp.tick();
select post_return('SALE',pg_temp.id('ts3'),current_date,'cs-ret-ts3',jsonb_build_array(jsonb_build_object('sale_invoice_item_id',pg_temp.line('sale_invoice','ts3'),'qty',1,'disposition','DAMAGED')),null);
select is(pg_temp.split('tiger'),'144:308 120:100','a damaged return is not stock');
select is(pg_temp.stock('tiger'),408::numeric,'and the sizes add up to the stock');

-- A bill edited later, with nothing else changed on it, moves no carton: its goods came the day it was first entered.
insert into items(tenant_id,name,unit1,unit2,conv1,client_id) select current_tenant_id(),n,'CTN','PC',120,'cs-'||n from unnest(array['puma','lion','bear','wolf','deer','goat','fox','hare','mole','newt']) n;
select set_config('cs.'||n,(select id::text from items where client_id='cs-'||n),false) from unnest(array['puma','lion','bear','wolf','deer','goat','fox','hare','mole','newt']) n;
select set_item_price(pg_temp.id(n),pg_temp.id('shop'),'retail',2::smallint,500,'cs-price-'||n) from unnest(array['puma','lion','bear','wolf','deer','goat','fox','hare','mole','newt']) n;
create function pg_temp.edit(p_key text,p_item text,p_qty numeric,p_price bigint,p_ago int,p_pack text) returns void language plpgsql as $$
declare v jsonb; begin perform pg_temp.tick();
 v:=edit_purchase_bill(pg_temp.id(p_key),gen_random_uuid()::text,pg_temp.bill(p_item,1,p_qty,p_price,p_ago,p_pack));
 perform set_config('cs.'||p_key,(select id::text from purchase_bills where edited_from_id=pg_temp.id(p_key)),false); end $$;
select pg_temp.buy('p1','puma',1,2,48000,5); select pg_temp.buy('p2','puma',1,2,60000,4,'144');
select pg_temp.sell('ps1','puma',2,144);
select pg_temp.edit('p2','puma',2,61000,4,'144');
select is(pg_temp.split('puma'),'120:240 144:144','the price of a bill is corrected after a sale: the sale still came out of the 144s');
select pg_temp.sell('ps2','puma',2,144);
select pg_temp.edit('p2','puma',2,62000,4,'144');
select is(pg_temp.split('puma'),'120:240 144:0','corrected twice, with every 144 sold: none comes back');
select pg_temp.edit('p2','puma',3,62000,4,'144');
select is(pg_temp.split('puma'),'120:240 144:144','it was 3 cartons, not 2');
-- Entered after a count, then edited.
select pg_temp.buy('l1','lion',1,1,48000,5); select pg_temp.buy('l2','lion',1,1,60000,4,'144');
select pg_temp.tick(); select pg_temp.count_it('lion','[{"pack":"144","pieces":"144"},{"pack":"120","pieces":"120"}]','cs-count-l1');
select is(pg_temp.split('lion'),'144:144 120:120','the owner uses the 144s first');
select pg_temp.edit('l2','lion',1,61000,4,'144');
select is(pg_temp.split('lion'),'144:144 120:120','and still does after the price of that bill is corrected');
select pg_temp.buy('l3','lion',1,2,60000,3,'144'); select pg_temp.sell('ls1','lion',2,288);
select is(pg_temp.split('lion'),'120:120 144:144','288 pieces are two cartons of 144, the counted one first');
select pg_temp.edit('l3','lion',2,61000,3,'144');
select is(pg_temp.split('lion'),'120:120 144:144','a bill entered after the count and corrected later moves nothing');
select pg_temp.edit('l2','lion',2,61000,4,'144');
select is(pg_temp.split('lion'),'120:120 144:288','a counted bill that was one carton short adds that carton');
select pg_temp.edit('l2','lion',1,61000,4,'144');
select is(pg_temp.split('lion'),'120:120 144:144','and loses it again');
select pg_temp.edit('l1','lion',1,48000,5,'144');
select is(pg_temp.split('lion'),'144:288 120:0','the counted carton of 120 was one of 144');
-- A return posted before the count and cancelled after it.
select pg_temp.buy('e1','bear',1,2,48000,5); select pg_temp.buy('e2','bear',1,2,60000,4,'144');
select pg_temp.tick();
select set_config('cs.er',post_return('PURCHASE',pg_temp.id('e2'),current_date,'cs-ret-e2',jsonb_build_array(jsonb_build_object('purchase_bill_item_id',pg_temp.line('purchase_bill','e2'),'qty',1,'disposition','SUPPLIER_RETURN')),null)::text,false);
select is(pg_temp.split('bear'),'120:240 144:144','one 144 went back to the supplier');
select pg_temp.tick(); select pg_temp.count_it('bear','[{"pack":"120","pieces":"240"},{"pack":"144","pieces":"144"}]','cs-count-e1');
select pg_temp.tick(); select void_return('PURCHASE',(select id from purchase_returns where client_id='cs-ret-e2'),'cs-void-e2');
select is(pg_temp.split('bear'),'120:240 144:288','cancelled after the count: the carton of 144 is back');
select pg_temp.buy('w1','wolf',1,2,48000,5); select pg_temp.buy('w2','wolf',1,2,60000,4,'144');
select pg_temp.sell('ws1','wolf',2,144); select pg_temp.tick();
select post_return('SALE',pg_temp.id('ws1'),current_date,'cs-ret-w1',jsonb_build_array(jsonb_build_object('sale_invoice_item_id',pg_temp.line('sale_invoice','ws1'),'qty',144,'disposition','RETURN_TO_SELLABLE')),null);
select is(pg_temp.split('wolf'),'120:240 144:288','a customer brought the carton back');
select pg_temp.tick(); select pg_temp.count_it('wolf','[{"pack":"120","pieces":"240"},{"pack":"144","pieces":"288"}]','cs-count-w1');
select pg_temp.tick(); select void_return('SALE',(select id from sale_returns where client_id='cs-ret-w1'),'cs-void-w1');
select is(pg_temp.split('wolf'),'120:240 144:144','cancelled after the count: it is sold again');
-- Damaged goods the supplier is told about but that stay in the shop: the stock does not move, so neither do the sizes.
select pg_temp.buy('d1','deer',1,2,48000,5); select pg_temp.buy('d2','deer',1,2,60000,4,'144'); select pg_temp.tick();
select post_return('PURCHASE',pg_temp.id('d2'),current_date,'cs-ret-d2',jsonb_build_array(jsonb_build_object('purchase_bill_item_id',pg_temp.line('purchase_bill','d2'),'qty',1,'disposition','RETURN_TO_SELLABLE')),null);
select is(pg_temp.stock('deer'),528::numeric,'a supplier return kept as sellable stock moves no stock');
select is(pg_temp.split('deer'),'120:240 144:288','and no carton');
select pg_temp.buy('g1','goat',1,2,48000,5); select pg_temp.buy('g2','goat',1,2,60000,4,'144'); select pg_temp.tick();
select pg_temp.count_it('goat','[{"pack":"120","pieces":"240"},{"pack":"144","pieces":"288"}]','cs-count-goat'); select pg_temp.tick();
select post_return('PURCHASE',pg_temp.id('g2'),current_date,'cs-ret-g2',jsonb_build_array(jsonb_build_object('purchase_bill_item_id',pg_temp.line('purchase_bill','g2'),'qty',1,'disposition','RETURN_TO_SELLABLE')),null);
select is(pg_temp.split('goat'),'120:240 144:288','nor after a count');
-- The owner counted two cartons of 144, one of them from a bill entered as 120. The only bill of 144 is then cancelled.
select pg_temp.buy('x1','fox',1,3,48000,5); select pg_temp.buy('x2','fox',1,1,60000,4,'144'); select pg_temp.tick();
select pg_temp.count_it('fox','[{"pack":"120","pieces":"216"},{"pack":"144","pieces":"288"}]','cs-count-fox'); select pg_temp.tick();
select void_purchase(pg_temp.id('x2'),'cs-void-x2');
select is(pg_temp.stock('fox'),360::numeric,'the cancelled carton left the stock');
select is(pg_temp.split('fox'),'120:216 144:144','the other counted carton of 144 is still shown');
select lives_ok($q$select pg_temp.count_it('fox','[{"pack":"120","pieces":"360"},{"pack":"144","pieces":"0"}]','cs-count-fox2')$q$,'and can be corrected');
-- A counted bill corrected, then a sale, then its price corrected: the goods came with the first correction.
select pg_temp.buy('h1','hare',1,2,48000,5); select pg_temp.buy('h2','hare',1,1,60000,4,'144');
select pg_temp.tick(); select pg_temp.count_it('hare','[{"pack":"120","pieces":"240"},{"pack":"144","pieces":"144"}]','cs-count-hare'); select pg_temp.tick();
select pg_temp.edit('h2','hare',2,60000,4,'144'); select pg_temp.sell('h3','hare',2,288);
select is(pg_temp.split('hare'),'120:240 144:0','a carton more, sold as two of 144');
select pg_temp.edit('h2','hare',2,61000,4,'144');
select is(pg_temp.split('hare'),'120:240 144:0','and its price corrected after the sale moves no carton');
select pg_temp.buy('m1','mole',1,2,48000,5); select pg_temp.buy('m2','mole',1,1,60000,4,'144');
select pg_temp.tick(); select pg_temp.count_it('mole','[{"pack":"120","pieces":"240"},{"pack":"144","pieces":"144"}]','cs-count-mole'); select pg_temp.tick();
select pg_temp.edit('m2','mole',1,60000,4,'150'); select pg_temp.sell('m3','mole',2,150);
select is(pg_temp.split('mole'),'120:240 144:0 150:0','another size');
select pg_temp.edit('m2','mole',1,61000,4,'150');
select is(pg_temp.split('mole'),'120:240 144:0 150:0','and its price corrected after the sale moves no carton');
select pg_temp.buy('n1','newt',1,2,48000,5); select pg_temp.buy('n0','newt',1,1,60000,4,'144'); select pg_temp.buy('n2','soap',1,1,60000,4);
select pg_temp.tick(); select pg_temp.count_it('newt','[{"pack":"120","pieces":"240"},{"pack":"144","pieces":"144"}]','cs-count-newt'); select pg_temp.tick();
select pg_temp.edit('n2','newt',1,60000,4,'144'); select pg_temp.sell('n3','newt',2,288);
select is(pg_temp.split('newt'),'120:240 144:0','an item put on the bill later');
select pg_temp.edit('n2','newt',1,61000,4,'144');
select is(pg_temp.split('newt'),'120:240 144:0','and its price corrected after the sale moves no carton');

-- The pieces of all sizes are always the stock.
select is((select count(*)::int from (select c.item_id,sum(c.pieces) p from list_carton_stock(pg_temp.id('shop')) c group by 1) x
 join stock_current sc on sc.item_id=x.item_id and sc.shop_id=pg_temp.id('shop') where sc.on_hand<>x.p),0,'for every item the sizes add up to the stock');
select is((select count(distinct item_id)::int from list_carton_stock(pg_temp.id('shop'))),15,'without a list: every item with more than one size, and no other');
select is((select count(*)::int from list_carton_stock(pg_temp.id('shop'),array[pg_temp.id('loose')])),0,'an item with one unit is never listed');

-- Who may read it.
reset role;
insert into tenant_users(tenant_id,user_id,role,shop_ids,status,client_id) values
 (pg_temp.id('tenant'),'ca510000-0000-0000-0000-000000000002','cashier',array[pg_temp.id('shop')],'active','cs-staff');
set role authenticated;
select pg_temp.act('2');
select is((select count(distinct item_id)::int from list_carton_stock(pg_temp.id('shop'))),15,'staff may read it: it is stock, with no cost, supplier or date');
select throws_like($q$select pg_temp.count_it('glucose','[{"pack":"10","pieces":"20"},{"pack":"11","pieces":"10"}]','cs-count-s')$q$,'%not permitted%','a cashier cannot correct the cartons');
-- The AI that reads bills: a last rate for another size says its size; one for the own size is as it was.
select pg_temp.act('1');
select set_config('cs.ai',create_ai_key(pg_temp.id('shop'))->>'key',false);
reset role; set role anon;
select set_config('request.jwt.claims','{"role":"anon"}',true),set_config('request.headers',json_build_object('x-dsb-ai-key',current_setting('cs.ai'))::text,true);
select is(ai_catalog('tiger')->0->'lastCosts','[{"conv1": 144, "unitLevel": 1, "unitPricePaise": "61000"}]'::jsonb,'the AI is told the last rate was for a carton of 144');
select is(ai_catalog('glucose')->0->'lastCosts'->0 ? 'conv1',false,'and nothing new when it was the own size');
reset role; select set_config('request.headers','{}',true); set role authenticated;
select pg_temp.act('3');
select create_tenant('Other CS','other-cs','Other Shop','cs-other');
select throws_ok(format('select * from list_carton_stock(%L::uuid)',pg_temp.id('shop')),null,null,'another business cannot read this shop');
select set_config('cs.theirs',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
select is((select count(*)::int from list_carton_stock(pg_temp.id('theirs'),array[pg_temp.id('parle')])),0,'nor this item through its own shop');
select is((select count(*)::int from carton_counts),0,'nor see its carton counts');
select * from finish();
rollback;
