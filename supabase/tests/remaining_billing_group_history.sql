-- 0110 billinggroup, what happens around a count: bills cancelled, corrected or sent late, items that leave the group, and the cost of pieces
-- that moved. Every part is its own shop with butter (20 bought at 4) and cream (20 at 4) in one group at 5.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users(id) select ('ca930000-0000-0000-0000-0000000000'||lpad(g::text,2,'0'))::uuid from generate_series(1,30) g;
create function pg_temp.id(p_key text) returns uuid language sql as $$ select current_setting('bh.'||p_key)::uuid $$;
create function pg_temp.day() returns date language sql as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
-- One transaction has one time: everything written so far moves a second back.
create function pg_temp.tick(p_by interval default '1 second') returns void language plpgsql security definer as $$
declare t text; begin
 set local session_replication_role=replica;
 foreach t in array array['stock_movements','purchase_bill_items','purchase_bills','sale_invoice_items','stock_counts','stock_count_lines','group_counts','sale_invoices','sale_returns','purchase_returns','purchase_return_items','repacks'] loop
  execute format('update public.%I set created_at=created_at-$2 where tenant_id=$1',t) using current_setting('bh.tenant')::uuid,p_by;
 end loop;
 update public.group_counts set counted_at=counted_at-p_by where tenant_id=current_setting('bh.tenant')::uuid;
 update public.sale_invoices set made_at=made_at-p_by where tenant_id=current_setting('bh.tenant')::uuid;
 update public.items set group_since=group_since-p_by where tenant_id=current_setting('bh.tenant')::uuid;
 set local session_replication_role=origin;
end $$;
-- p_left: what was left before this delivery, counted p_ago before now.
create function pg_temp.buy(p_item text,p_qty numeric,p_price bigint default 400,p_left numeric default null,p_ago interval default '0') returns uuid language sql as $$
 select (post_purchase_v2(pg_temp.id('shop'),gen_random_uuid()::text,jsonb_build_object('business_date',pg_temp.day(),'payment_type','credit',
  'round_off_paise',0,'total_paise',p_qty*p_price,'lines',jsonb_build_array(jsonb_build_object('item_id',pg_temp.id(p_item),'unit_level',2,'qty',p_qty,
   'unit_price_paise',p_price,'line_total_paise',p_qty*p_price)||case when p_left is null then '{}'::jsonb
    else jsonb_build_object('left_before',p_left,'left_at',floor(extract(epoch from now()-p_ago)*1000)) end)))->>'billId')::uuid $$;
create function pg_temp.fix(p_bill uuid,p_item text,p_qty numeric,p_price bigint) returns jsonb language sql as $$
 select edit_purchase_bill(p_bill,gen_random_uuid()::text,jsonb_build_object('party_id',null,'bill_no',null,'business_date',pg_temp.day(),'discount_paise',0,'payment_type','credit','notes',null,
  'round_off_paise',0,'total_paise',p_qty*p_price,'lines',jsonb_build_array(jsonb_build_object('item_id',pg_temp.id(p_item),'unit_level',2,'qty',p_qty,'unit_price_paise',p_price,'line_total_paise',p_qty*p_price)))) $$;
create function pg_temp.line(p_item text,p_qty numeric) returns jsonb language sql as $$
 select jsonb_build_object('item_id',pg_temp.id(p_item),'unit_level',case when p_item='group' then 1 else 2 end,'qty',p_qty,'price_kind','retail','discount_paise',0) $$;
create function pg_temp.sell(p_total bigint,variadic p_lines jsonb[]) returns uuid language sql as $$
 select post_sale(pg_temp.id('shop'),null,pg_temp.day(),0,0,gen_random_uuid()::text,to_jsonb(p_lines),jsonb_build_array(jsonb_build_object('amount_paise',p_total,'mode','cash')),null) $$;
create function pg_temp.has(p_item text) returns numeric language sql as $$
 select coalesce((select trim_scale(on_hand) from stock_current where shop_id=pg_temp.id('shop') and item_id=pg_temp.id(p_item)),0) $$;
-- The count waiting from a bill, as Stock Manager shows it: what should be there now (null: count again), and what the group sold since.
create function pg_temp.waits(p_item text,p_key text default 'forwardBase') returns numeric language sql as $$
 select (i->'count'->>p_key)::numeric from jsonb_array_elements(get_group_stock(pg_temp.id('shop'))->'groups') g,jsonb_array_elements(g->'items') i where (i->>'id')::uuid=pg_temp.id(p_item) $$;
-- p: {"butter": 12}, or {"*butter": 12} for the count that waited.
create function pg_temp.cnt(p jsonb) returns jsonb language sql as $$
 select post_group_count(pg_temp.id('shop'),pg_temp.id('group'),(select jsonb_agg(jsonb_build_object('item_id',pg_temp.id(ltrim(k,'*')),'expected_base',pg_temp.has(ltrim(k,'*')),'counted_base',v::numeric)
  ||case when k like '*%' then '{"remembered":true}'::jsonb else '{}'::jsonb end) from jsonb_each_text(p) e(k,v)),0,0,null,gen_random_uuid()::text) $$;
create function pg_temp.took(p_item text,p_off numeric,p_reason text) returns void language sql as $$
 select post_stock_count(create_stock_count(pg_temp.id('shop'),pg_temp.day(),jsonb_build_array(jsonb_build_object('item_id',pg_temp.id(p_item),'taken_off',p_off,'reason',p_reason)),null,gen_random_uuid()::text)) $$;
create function pg_temp.close(p_item text,p_left numeric) returns jsonb language sql as $$
 select post_stock_close(pg_temp.id('shop'),jsonb_build_array(jsonb_build_object('item_id',pg_temp.id(p_item),'expected_base',pg_temp.has(p_item),'counted_base',p_left,'amount_paise',((pg_temp.has(p_item)-p_left)*600)::bigint)),null,gen_random_uuid()::text) $$;
create function pg_temp.sum(p_key text) returns bigint language sql as $$
 select (get_profit_report(pg_temp.id('shop'),pg_temp.day(),pg_temp.day())->'summary'->>p_key)::bigint $$;
create function pg_temp.worth(p_item text) returns numeric language sql security definer as $$
 select coalesce((select t.known_raw from public.fifo_take_cost(current_setting('bh.tenant')::uuid,current_setting('bh.shop')::uuid,current_setting('bh.'||p_item)::uuid,sc.on_hand) t),0)
 from public.stock_current sc where sc.shop_id=current_setting('bh.shop')::uuid and sc.item_id=current_setting('bh.'||p_item)::uuid $$;
create function pg_temp.price(p_item text,p_price bigint) returns void language sql as $$
 select set_item_price(pg_temp.id(p_item),pg_temp.id('shop'),'retail',2::smallint,p_price,gen_random_uuid()::text) $$;
create function pg_temp.state(p_item text) returns text language sql as $$
 select case when group_id is not null then 'in' when left_group_id is not null then 'left' else 'out' end from items where id=pg_temp.id(p_item) $$;
create function pg_temp.item(p_item text) returns void language plpgsql as $$
declare v uuid; begin
 insert into items(tenant_id,name,unit1,unit2,conv1,client_id) values(current_tenant_id(),p_item,'PKT','PC',12,'bh-'||p_item) returning id into v;
 perform set_config('bh.'||p_item,v::text,false),pg_temp.price(p_item,500);
end $$;
create function pg_temp.shop(n int,p_butter numeric default 20,p_cream numeric default 20) returns void language plpgsql as $$
begin
 perform set_config('request.jwt.claims',json_build_object('sub','ca930000-0000-0000-0000-0000000000'||lpad(n::text,2,'0'),'role','authenticated')::text,true);
 perform create_tenant('BH '||n,'bh-'||n,'Shop','bh-tenant-'||n);
 perform set_config('bh.tenant',current_tenant_id()::text,false),set_config('bh.shop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false),
  set_config('bh.group',gen_random_uuid()::text,false);
 perform pg_temp.item('butter'),pg_temp.item('cream');
 perform pg_temp.buy('butter',p_butter); if p_cream>0 then perform pg_temp.buy('cream',p_cream); end if;
 perform create_billing_group(pg_temp.id('shop'),pg_temp.id('butter'),'Biscuits 5',null,null,'[]',pg_temp.id('group'),gen_random_uuid()::text);
 perform set_item_group(pg_temp.id('shop'),pg_temp.id('cream'),pg_temp.id('group'));
 perform pg_temp.tick();
end $$;
create function pg_temp.keep(p_key text,p uuid) returns void language sql as $$ select set_config('bh.'||p_key,p::text,false) $$;
set role authenticated;

-- A count from a bill is used only while nothing but purchases and sales came after it.
select pg_temp.shop(1);
select pg_temp.cnt('{"butter":12,"cream":20}'); select pg_temp.tick();
select pg_temp.buy('butter',24,400,12,'10 seconds');
select is(pg_temp.waits('butter'),null::numeric,'a count from before the last count of the group says nothing new');
select is(pg_temp.sum('stockLossPaise'),3200::bigint,'8 are lost once');
select pg_temp.tick(); select pg_temp.buy('butter',10,400,36); select is(pg_temp.waits('butter'),46::numeric,'a newer one does');
select pg_temp.took('butter',2,'damaged'); select is(pg_temp.waits('butter'),null::numeric,'not after pieces were booked as damaged: were they counted?');

select pg_temp.shop(2,40,40);
select pg_temp.keep('s1',pg_temp.sell(10000,pg_temp.line('group',20))); select pg_temp.tick();
select pg_temp.buy('butter',24,400,20); select pg_temp.tick();
select is(pg_temp.waits('butter'),44::numeric,'20 left and 24 came');
select void_sale(pg_temp.id('s1'),gen_random_uuid()::text);
select is(pg_temp.waits('butter'),null::numeric,'a bill of the group from before the count is cancelled: which item came back is not known');
select is(pg_temp.cnt('{"butter":64,"cream":40}')->>'lostBase','0','counted again, nothing is missing');

select pg_temp.shop(3,10,20);
select pg_temp.keep('b1',pg_temp.buy('butter',24)); select pg_temp.tick();   -- only 20 came
select pg_temp.buy('butter',12,400,30); select pg_temp.tick();
select pg_temp.fix(pg_temp.id('b1'),'butter',20,400);
select is(pg_temp.waits('butter'),42::numeric,'an old bill corrected after the count changes the books, not the shelf');
select is(pg_temp.cnt('{"*butter":42,"cream":20}')->>'lostBase','0','so nothing is lost');

select pg_temp.shop(4,20,20);
select register_device('bh-dev','test');
create function pg_temp.sync(p_item text,p_qty numeric,p_ago interval) returns jsonb language sql as $$
 select sp_sync_post_sale_at(floor(extract(epoch from now()-p_ago)*1000)::bigint,'bh-dev',1,pg_temp.id('shop'),null,pg_temp.day(),0,0,gen_random_uuid()::text,
  jsonb_build_array(pg_temp.line(p_item,p_qty)||'{"expected_unit_price_paise":500}'),jsonb_build_array(jsonb_build_object('amount_paise',p_qty*500,'mode','cash')),null,'gst_included',false,(p_qty*500)::bigint) $$;
select pg_temp.buy('butter',24,400,15); select pg_temp.tick('1 minute');   -- 5 were sold without a connection before the count
select ok((pg_temp.sync('butter',5,'5 minutes')->>'saleId') is not null,'a sale from before the count arrives after it');
select is(pg_temp.waits('butter'),39::numeric,'its pieces were gone when the shelf was counted');
select pg_temp.sync('butter',2,'10 seconds'); select is(pg_temp.waits('butter'),37::numeric,'one made after the count takes from it');
select pg_temp.sync('butter',1,'-1 hour');
select is((select max(made_at) from sale_invoices where shop_id=pg_temp.id('shop')),now(),'a phone with a fast clock sells now, not later');
select pg_temp.sell(500,pg_temp.line('butter',1));
select is((select count(*)::int from sale_invoices where shop_id=pg_temp.id('shop') and made_at is null),1,'a sale that does not say when is one made now');
select is(current_setting('dsb.sale_made_at',true),'','and no time is left behind');
select throws_ok($$select sp_sync_post_sale_at(0,'bh-dev',1,pg_temp.id('shop'),null,pg_temp.day(),0,0,'x','[]','[]',null,'gst_included',false,0)$$,null,'invalid sale time','no time is no sale');

select pg_temp.shop(5);
select pg_temp.buy('butter',24,400,12); select pg_temp.tick();
select pg_temp.took('butter',8,'entry mistake');
select is(pg_temp.waits('butter'),36::numeric,'the books put right after the count: the shelf is as it was');
select pg_temp.buy('cream',5,400,20,'8 days'); select is(pg_temp.waits('cream'),null::numeric,'a count that comes 8 days late is too old');
select is((select date_trunc('second',now()-counted_at) from group_counts where item_id=pg_temp.id('cream')),'8 days'::interval,'and keeps its own time');

-- A count typed late cannot make stock.
select pg_temp.shop(6,12,20);
select pg_temp.sell(5000,pg_temp.line('group',10)); select pg_temp.tick();
select pg_temp.buy('butter',24,400,12); select pg_temp.tick();   -- 12 were left in the morning; the 10 sold since were butter
select is((pg_temp.cnt('{"*butter":36,"cream":20}')-'items')-'stockCountId','{"lostBase":"0","soldBase":"0","foundBase":"0","saleInvoiceId":null}'::jsonb,'nothing is found');
select is(array[pg_temp.has('butter'),pg_temp.has('cream')],array[26,20]::numeric[],'the 10 sold came from the butter');
select ok((select bool_and(from_bill=(item_id=pg_temp.id('butter'))) from stock_count_lines where shop_id=pg_temp.id('shop')),'the count says which item was not counted now');

-- An item that leaves its group with a guess for its stock.
select pg_temp.shop(7,40,40);
select pg_temp.sell(20000,pg_temp.line('group',40)); select pg_temp.tick();   -- all 40 were butter
select pg_temp.price('butter',600);
select is(pg_temp.state('butter'),'left','its own price takes it out, to be counted once more');
select throws_like($$select pg_temp.close('butter',0)$$,'%DSB_GROUP_MEMBER%','Stock close would sell the pieces a second time');
select throws_like($$select create_stock_count(pg_temp.id('shop'),pg_temp.day(),jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('butter'),'counted_qty',0,'reason','physical count')),null,'x')$$,'%DSB_GROUP_MEMBER%','so would a count of it alone');
select ok((select (i->>'left')::boolean from jsonb_array_elements(get_group_stock(pg_temp.id('shop'))->'groups') g,jsonb_array_elements(g->'items') i where (i->>'id')::uuid=pg_temp.id('butter')),'Stock Manager lists it');
select throws_like($$select pg_temp.cnt('{"cream":40}')$$,'%DSB_GROUP_MEMBERS%','the group is not counted without it');
select lives_ok($$select pg_temp.sell(15000,pg_temp.line('group',30))$$,'30 of the 40 cream left are sold: the books take what butter has too many');
select is(pg_temp.has('butter')+pg_temp.has('cream'),10::numeric,'10 are left');
select pg_temp.tick();
select is(pg_temp.cnt('{"butter":0,"cream":10}')->>'lostBase','0','counted together, nothing is missing');
select is(pg_temp.state('butter'),'out','now it is on its own');
select is(pg_temp.sum('netRevenuePaise'),35000::bigint,'and only what was sold is sold');
select pg_temp.buy('butter',5); select lives_ok($$select pg_temp.close('butter',3)$$,'Stock close takes it now');

select pg_temp.shop(8,40,40);
select pg_temp.price('butter',600); select is(pg_temp.state('butter'),'out','without a bill of the group there is no guess: it just leaves');
select set_item_group(pg_temp.id('shop'),pg_temp.id('butter'),pg_temp.id('group'),true); select pg_temp.tick();
select pg_temp.keep('s1',pg_temp.sell(5000,pg_temp.line('group',10))); select pg_temp.tick();
select set_item_group(pg_temp.id('shop'),pg_temp.id('butter'),null); select is(pg_temp.state('butter'),'left','taken out after a bill');
select set_item_group(pg_temp.id('shop'),pg_temp.id('butter'),pg_temp.id('group'),true); select is(pg_temp.state('butter'),'in','and put back');
select pg_temp.price('butter',600);
select pg_temp.item('soap'); select pg_temp.price('soap',600); select set_config('bh.group2',gen_random_uuid()::text,false);
select create_billing_group(pg_temp.id('shop'),pg_temp.id('soap'),'Soaps 6',null,null,'[]',pg_temp.id('group2'),gen_random_uuid()::text);
select throws_like($$select set_item_group(pg_temp.id('shop'),pg_temp.id('butter'),pg_temp.id('group2'))$$,'%DSB_GROUP_UNSETTLED%','not into another group before it was counted');
select pg_temp.buy('butter',10,400,38); select pg_temp.tick();
select pg_temp.cnt('{"*butter":48,"cream":32}'); select is(pg_temp.state('butter'),'left','a count taken over from a bill does not settle it');
select pg_temp.cnt('{"butter":48,"cream":32}'); select is(pg_temp.state('butter'),'out','a count now does'); select pg_temp.tick();
select void_sale(pg_temp.id('s1'),gen_random_uuid()::text);
select is(pg_temp.state('butter'),'left','a bill from when it was in the group is cancelled: count both once more');
update items set is_active=false where id=pg_temp.id('group');
select is((select (g->>'closed')::boolean from jsonb_array_elements(get_group_stock(pg_temp.id('shop'))->'groups') g where (g->>'id')::uuid=pg_temp.id('group')),true,'a group put away is still listed while an item of it waits');

-- Pieces that moved keep the cost they were bought at, whatever is corrected or cancelled later.
select pg_temp.shop(9,1,50);
select pg_temp.keep('b1',pg_temp.buy('butter',99,4000)); select pg_temp.tick();   -- typed 40 instead of 4
select pg_temp.sell(50000,pg_temp.line('group',100)); select pg_temp.tick();
select pg_temp.cnt('{"butter":0,"cream":50}'); select pg_temp.tick();
select pg_temp.fix(pg_temp.id('b1'),'butter',99,400);
select is(array[pg_temp.sum('costOfGoodsPaise'),pg_temp.worth('cream')::bigint],array[40000,20000]::bigint[],'100 sold and 50 left, all at 4');

select pg_temp.shop(10,10,0);
select pg_temp.buy('butter',10,300); select pg_temp.tick();
select pg_temp.keep('s1',pg_temp.sell(5000,pg_temp.line('butter',10))); select pg_temp.tick();
select pg_temp.sell(2500,pg_temp.line('cream',5)); select pg_temp.tick();
select void_sale(pg_temp.id('s1'),gen_random_uuid()::text);
select is(pg_temp.sum('costOfGoodsPaise')+pg_temp.worth('butter'),7000::numeric,'a bill cancelled after pieces moved: sold and left still cost what was paid');
select is((select count(*)::int from information_schema.columns where table_schema='public' and table_name='stock_movements' and column_name like '%cost%'),0,'no cost stands where a cashier can read it');
select ok((select bool_and(m.shift_date=pg_temp.day() and m.shift_item_id<>m.item_id) from stock_movements m where m.shop_id=pg_temp.id('shop') and m.source_type='GROUP_SHIFT'),'a move names the other item and the day of its bill');
select lives_ok($$select post_repack(pg_temp.id('shop'),pg_temp.id('butter'),15,pg_temp.id('cream'),1,null,'bh-rp')$$,'all of it is packed');
select is((select cost_total_paise from repacks where client_id='bh-rp'),5000::bigint,'at what is left: 5 at 4 and 10 at 3');

-- What was lost before an item joined and is found after it.
select pg_temp.shop(11); select set_item_group(pg_temp.id('shop'),pg_temp.id('butter'),null); select is(pg_temp.state('butter'),'out','on its own');
select post_stock_count(create_stock_count(pg_temp.id('shop'),pg_temp.day(),jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('butter'),'counted_qty',15,'reason','physical count')),null,'bh-pc')); select pg_temp.tick();
select is(pg_temp.sum('stockLossPaise'),2000::bigint,'5 are missing');
select set_item_group(pg_temp.id('shop'),pg_temp.id('butter'),pg_temp.id('group')); select pg_temp.tick();
select is(pg_temp.cnt('{"butter":18,"cream":20}')->>'foundBase','3','3 of them turn up'); select is(pg_temp.sum('stockLossPaise'),800::bigint,'2 stay lost'); select pg_temp.tick();
select is(pg_temp.cnt('{"butter":18,"cream":24}')->>'foundBase','4','4 more of the other one'); select is(pg_temp.sum('stockLossPaise'),800::bigint,'that was lost alone, so they are no profit');

-- Damaged pieces of an item whose stock is a guess: how many go, not how many are left.
select pg_temp.shop(12,40,10);
select throws_like($$select create_stock_count(pg_temp.id('shop'),pg_temp.day(),jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('butter'),'counted_qty',38,'reason','damaged')),null,'x')$$,'%DSB_GROUP_MEMBER%','not how many are left');
select pg_temp.sell(2500,pg_temp.line('group',5)); select pg_temp.tick();
select pg_temp.took('butter',2,'damaged');
select is(pg_temp.has('butter')+pg_temp.has('cream'),43::numeric,'5 sold and 2 torn'); select is(pg_temp.sum('stockLossPaise'),800::bigint,'2 are lost, no more'); select pg_temp.tick();
select lives_ok($$select pg_temp.took('cream',12,'expired')$$,'more than the books guess: the other item has them'); select is(pg_temp.has('butter')+pg_temp.has('cream'),31::numeric,'31 are left');
select throws_like($$select pg_temp.took('cream',32,'expired')$$,'%DSB_%','not more than there are');
select throws_like($$select pg_temp.took('cream',0,'expired')$$,'%invalid stock count line%','nor none');
select throws_like($$select create_stock_count(pg_temp.id('shop'),pg_temp.day(),jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('butter'),'counted_qty',3,'taken_off',3,'reason','damaged')),null,'x')$$,'%invalid stock count line%','one of the two');

-- A new item cannot turn into the group, and what online orders wait for is not counted away.
select throws_like($$select create_item_v2(gen_random_uuid(),gen_random_uuid()::text,(select jsonb_build_object('name',name,'unit1',unit1,'unit2',unit2,'conv1',conv1) from items where id=pg_temp.id('group')))$$,'%DSB_ITEM_NAME_TAKEN%','a new item with the name of a group is refused');
reset role; update stock_current set reserved=5 where item_id=pg_temp.id('cream') and shop_id=pg_temp.id('shop'); set role authenticated;
select throws_like(format('select pg_temp.cnt(%L)','{"butter":20,"cream":3}'),'%DSB_COUNT_RESERVED: 5 of cream%','fewer than the online orders wait for');
reset role; update stock_current set reserved=0 where item_id=pg_temp.id('cream') and shop_id=pg_temp.id('shop'); set role authenticated;
select ok((check_invariants()->>'ok')::boolean,'invariants at the end');
select * from finish();
rollback;
