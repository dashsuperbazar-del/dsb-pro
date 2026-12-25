-- 0110 billinggroup: Biscuits ₹5 is billed as one, its stock stays on butter, cream and Marie, a shelf count splits what was
-- sold, and what is missing is a cost in the profit report.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users(id) values ('ca920000-0000-0000-0000-000000000001'),('ca920000-0000-0000-0000-000000000002'),('ca920000-0000-0000-0000-000000000003');
create function pg_temp.act(p_user text) returns void language sql as
 $$ select set_config('request.jwt.claims',json_build_object('sub','ca920000-0000-0000-0000-00000000000'||p_user,'role','authenticated')::text,true) $$;
create function pg_temp.id(p_key text) returns uuid language sql as $$ select current_setting('bg.'||p_key)::uuid $$;
create function pg_temp.day() returns date language sql as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
-- One transaction has one time (some rows take the clock's): everything written so far moves to a second before it.
create function pg_temp.tick() returns void language plpgsql security definer as $$
declare t text; v_by interval:=clock_timestamp()-now()+interval '1 second'; begin
 set local session_replication_role=replica;
 foreach t in array array['stock_movements','purchase_bill_items','purchase_bills','sale_invoice_items','stock_counts','stock_count_lines','group_counts','sale_invoices','sale_returns','purchase_returns','purchase_return_items','repacks'] loop
  execute format('update public.%I set created_at=created_at-$2 where tenant_id=$1',t) using current_setting('bg.tenant')::uuid,v_by;
 end loop;
 update public.group_counts set counted_at=counted_at-v_by where tenant_id=current_setting('bg.tenant')::uuid;
 set local session_replication_role=origin;
end $$;
-- Buys pieces of one item: price per piece, optionally what was left before the delivery.
create function pg_temp.buy(p_item text,p_qty numeric,p_price bigint,p_client uuid default gen_random_uuid(),p_left numeric default null) returns uuid language sql as $$
 select (post_purchase_v2(pg_temp.id('shop'),p_client::text,jsonb_build_object('business_date',pg_temp.day(),'payment_type','credit',
  'round_off_paise',0,'total_paise',p_qty*p_price,'lines',jsonb_build_array(jsonb_build_object('item_id',pg_temp.id(p_item),'unit_level',2,'qty',p_qty,
   'unit_price_paise',p_price,'line_total_paise',p_qty*p_price)||case when p_left is null then '{}'::jsonb else jsonb_build_object('left_before',p_left) end)))->>'billId')::uuid $$;
create function pg_temp.line(p_item text,p_level int,p_qty numeric) returns jsonb language sql as $$
 select jsonb_build_object('item_id',pg_temp.id(p_item),'unit_level',p_level,'qty',p_qty,'price_kind','retail','discount_paise',0) $$;
create function pg_temp.sell(p_client text,p_total bigint,variadic p_lines jsonb[]) returns uuid language sql as $$
 select post_sale(pg_temp.id('shop'),null,pg_temp.day(),0,0,p_client,to_jsonb(p_lines),jsonb_build_array(jsonb_build_object('amount_paise',p_total,'mode','cash')),null) $$;
create function pg_temp.has(p_item text) returns numeric language sql as $$
 select coalesce((select trim_scale(on_hand) from stock_current where shop_id=pg_temp.id('shop') and item_id=pg_temp.id(p_item)),0) $$;
create function pg_temp.three() returns numeric language sql as $$ select pg_temp.has('butter')+pg_temp.has('cream')+pg_temp.has('marie') $$;
create function pg_temp.count3(p_client text,b numeric,c numeric,m numeric,p_sold numeric default 0,p_paise bigint default 0) returns jsonb language sql as $$
 select post_group_count(pg_temp.id('shop'),pg_temp.id('group'),jsonb_build_array(
  jsonb_build_object('item_id',pg_temp.id('butter'),'expected_base',pg_temp.has('butter'),'counted_base',b),
  jsonb_build_object('item_id',pg_temp.id('cream'),'expected_base',pg_temp.has('cream'),'counted_base',c),
  jsonb_build_object('item_id',pg_temp.id('marie'),'expected_base',pg_temp.has('marie'),'counted_base',m)),p_sold,p_paise,null,p_client) $$;
create function pg_temp.sum(p_key text) returns bigint language sql as $$
 select (get_profit_report(pg_temp.id('shop'),pg_temp.day(),pg_temp.day())->'summary'->>p_key)::bigint $$;
create function pg_temp.sold(p jsonb,p_item text) returns numeric language sql as $$
 select trim_scale((x->>'soldBase')::numeric) from jsonb_array_elements(p->'items') x where (x->>'itemId')::uuid=pg_temp.id(p_item) $$;
create function pg_temp.price(p_item text,p_kind text,p_level int) returns bigint language sql security definer as $$
 select public.sp_list_price(current_setting('bg.tenant')::uuid,current_setting('bg.shop')::uuid,current_setting('bg.'||p_item)::uuid,p_kind,p_level) $$;
create function pg_temp.worth(p_item text,p_qty numeric) returns numeric language sql security definer as $$
 select known_raw from public.fifo_take_cost(current_setting('bg.tenant')::uuid,current_setting('bg.shop')::uuid,current_setting('bg.'||p_item)::uuid,p_qty) $$;
create function pg_temp.grp(p_item text) returns uuid language sql as $$ select group_id from items where id=pg_temp.id(p_item) $$;

-- Rights.
select ok(not has_function_privilege('anon','public.create_billing_group(uuid,uuid,text,text,numeric,jsonb,uuid,text)','execute')
 and not has_function_privilege('anon','public.set_item_group(uuid,uuid,uuid,boolean)','execute')
 and not has_function_privilege('anon','public.post_group_count(uuid,uuid,jsonb,numeric,bigint,text,text)','execute')
 and not has_function_privilege('anon','public.get_group_stock(uuid)','execute'),'no anonymous access');
select is((select count(*)::int from pg_proc where pronamespace='public'::regnamespace
 and proname in ('group_cover','group_take','group_shift','group_spare','fifo_events','profit_line_costs','stock_loss_net','group_count_now','group_family','group_reopen_late','purchase_booked','group_links')
 and (has_function_privilege('authenticated',oid,'execute') or has_function_privilege('anon',oid,'execute'))),0,'the helpers are internal');
select ok((select relrowsecurity from pg_class where oid='public.group_counts'::regclass) and not has_table_privilege('authenticated','group_counts','INSERT,UPDATE,DELETE')
 and not has_table_privilege('anon','group_counts','SELECT'),'the counts are read only for the app');
select is((select count(*)::int from pg_proc where pronamespace='public'::regnamespace and proname in ('phase4_post_sale_unlocked','post_purchase_v2','get_profit_report','fifo_events','profit_line_costs','post_stock_close')),6,
 'functions were replaced, not doubled');

set role authenticated;
select pg_temp.act('1');
select create_tenant('BG Co','bg-co','BG Shop','bg-tenant');
select set_config('bg.tenant',current_tenant_id()::text,false);
select set_config('bg.shop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
insert into items(tenant_id,name,unit1,unit2,conv1,tax_rate_bp,hsn,client_id) values
 (current_tenant_id(),'Butter biscuit','PKT','PC',12,500,'1905','bg-butter'),(current_tenant_id(),'Cream biscuit','CTN','PC',144,500,null,'bg-cream'),
 (current_tenant_id(),'Marie biscuit','PKT','PC',12,500,'1905','bg-marie'),(current_tenant_id(),'Soap','PKT','PC',12,1800,null,'bg-soap'),
 (current_tenant_id(),'Sugar','BAG','KG',50,500,null,'bg-sugar'),(current_tenant_id(),'Plain','PKT','PC',12,500,null,'bg-plain');
select set_config('bg.'||substr(client_id,4),id::text,false) from items where client_id like 'bg-%';
select set_item_price(pg_temp.id(i),pg_temp.id('shop'),'retail',2::smallint,p,'bg-r-'||i) from (values ('butter',500),('cream',500),('marie',600),('soap',500),('sugar',500),('plain',500)) v(i,p);
select set_item_price(pg_temp.id('butter'),pg_temp.id('shop'),'wholesale',1::smallint,5400,'bg-w-butter');
select pg_temp.buy('butter',40,400); select pg_temp.buy('cream',30,400); select pg_temp.buy('marie',50,300); select pg_temp.buy('plain',10,400);
select pg_temp.tick();

-- Making the group from an item.
select set_config('bg.newid',gen_random_uuid()::text,false),set_config('bg.newreq',gen_random_uuid()::text,false);
select lives_ok($$select create_billing_group(pg_temp.id('shop'),pg_temp.id('butter'),'Biscuits 5','PKT',12,
 '[{"kind":"retail","level":2,"pricePaise":500},{"kind":"wholesale","level":2,"pricePaise":450}]',pg_temp.id('newid'),current_setting('bg.newreq'))$$,'a group is made from an item');
select set_config('bg.group',current_setting('bg.newid'),false);
select results_eq($$select is_group,unit1,unit2,trim_scale(conv1),tax_rate_bp,hsn,group_id from items where id=pg_temp.id('group')$$,
 $$values (true,'PKT','PC',12::numeric,500,'1905',null::uuid)$$,'it has the pack, the piece, the GST and the HSN of the item');
select is(pg_temp.grp('butter'),pg_temp.id('group'),'the item is in it');
select is(array[pg_temp.price('group','retail',2),pg_temp.price('group','wholesale',2),pg_temp.price('group','wholesale',1),pg_temp.price('group','retail',1)],array[500,450,5400,6000]::bigint[],'typed prices, the item''s own for the packet, else 12 pieces');
select is(pg_temp.price('butter','wholesale',2),450::bigint,'the item takes the group''s price for a unit it had none for');
select lives_ok($$select create_billing_group(pg_temp.id('shop'),pg_temp.id('butter'),'Biscuits 5','PKT',12,
 '[{"kind":"retail","level":2,"pricePaise":500},{"kind":"wholesale","level":2,"pricePaise":450}]',pg_temp.id('newid'),current_setting('bg.newreq'))$$,'sent twice');
select is((select count(*)::int from items where name='Biscuits 5'),1,'it is one group');
select throws_like($$select create_billing_group(pg_temp.id('shop'),pg_temp.id('cream'),'Butter biscuit','PKT',12,'[{"kind":"retail","level":2,"pricePaise":500}]',gen_random_uuid(),gen_random_uuid()::text)$$,'%DSB_ITEM_NAME_TAKEN%','never the name of an item');

-- Joining it.
select lives_ok($$select set_item_group(pg_temp.id('shop'),pg_temp.id('cream'),pg_temp.id('group'),false)$$,'an item with the same price joins');
select is(array[pg_temp.price('cream','retail',2),pg_temp.price('cream','wholesale',2),pg_temp.price('cream','wholesale',1)],array[500,450,null]::bigint[],'its carton of 144 is not the packet of 12: no price is put on it');
select throws_like($$select set_item_group(pg_temp.id('shop'),pg_temp.id('marie'),pg_temp.id('group'),false)$$,'%DSB_GROUP_PRICE%','another price is refused');
select lives_ok($$select set_item_group(pg_temp.id('shop'),pg_temp.id('marie'),pg_temp.id('group'),true)$$,'unless the group''s price is taken');
select is(pg_temp.price('marie','retail',2),500::bigint,'and then it has it');
select throws_like($$select set_item_group(pg_temp.id('shop'),pg_temp.id('soap'),pg_temp.id('group'),true)$$,'%DSB_GROUP_GST%','another GST rate is refused');
select throws_like($$select set_item_group(pg_temp.id('shop'),pg_temp.id('sugar'),pg_temp.id('group'),true)$$,'%DSB_GROUP_UNIT%','another smallest unit is refused');
select throws_like($$select set_item_group(pg_temp.id('shop'),pg_temp.id('group'),pg_temp.id('group'),true)$$,'%DSB_GROUP%','a group is in no group');
select throws_like($$update items set group_id=null where id=pg_temp.id('cream')$$,'%DSB_ITEM_EDIT%','the app cannot write the group itself');
select throws_like($$insert into items(tenant_id,name,unit1,is_group,client_id) values(current_tenant_id(),'Fake','PC',true,'bg-fake')$$,'%DSB_ITEM_EDIT%','nor make one');
select throws_like($$select pg_temp.buy('group',5,400)$$,'%DSB_GROUP_STOCK%','a group is not bought');
select throws_like($$select update_item(pg_temp.id('group'),'{"conv1":"10"}'::jsonb,false,gen_random_uuid(),gen_random_uuid()::text)$$,'%DSB_GROUP_UNITS%','its pack does not change under the items');

-- Billing it: 5 packets, ₹270 at wholesale.
select pg_temp.tick();
select throws_like($$select pg_temp.sell('bg-s0',66000,pg_temp.line('group',1,11))$$,'%insufficient stock%','not more than the items have together');
select lives_ok($$select set_config('bg.sale1',post_sale(pg_temp.id('shop'),null,pg_temp.day(),0,0,'bg-s1',jsonb_build_array(pg_temp.line('group',1,5)||'{"price_kind":"wholesale"}'),
 '[{"amount_paise":27000,"mode":"cash"}]',null)::text,false)$$,'5 packets are billed');
select results_eq($$select item_id,item_name_snapshot,trim_scale(base_qty),line_total_paise from sale_invoice_items where sale_invoice_id=pg_temp.id('sale1')$$,
 $$values (pg_temp.id('group'),'Biscuits 5',60::numeric,27000::bigint)$$,'one line on the bill');
select is(pg_temp.three(),60::numeric,'60 of the 120 are left');
select ok(least(pg_temp.has('butter'),pg_temp.has('cream'),pg_temp.has('marie'))>=10,'taken evenly, not all from one');
select is((select count(*)::int from stock_current where item_id=pg_temp.id('group')),0,'the group has no stock of its own');
select is((select count(*)::int from stock_movements m join sale_invoice_items l on l.id=m.sale_line_id where l.sale_invoice_id=pg_temp.id('sale1') and m.item_id<>pg_temp.id('group')),
 (select count(*)::int from stock_movements where source_id=pg_temp.id('sale1')),'every movement names its bill line');
select ok((check_invariants()->>'ok')::boolean,'invariants');
select is(pg_temp.sum('grossProfitPaise'),27000-pg_temp.sum('costOfGoodsPaise'),'profit is the bill less the cost');
select is(pg_temp.sum('itemCount'),1::bigint,'the group is one row in the profit report');

-- The count: 22, 18, 17. 63 gone, 60 billed, 3 missing.
select pg_temp.tick();
select throws_like($$select post_group_count(pg_temp.id('shop'),pg_temp.id('group'),jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('butter'),'expected_base',pg_temp.has('butter'),'counted_base',22)),0,0,null,'bg-c0')$$,
 '%DSB_GROUP_MEMBERS%','every item of the group is counted');
select throws_like($$select post_group_count(pg_temp.id('shop'),pg_temp.id('group'),jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('butter'),'expected_base',99,'counted_base',22),
 jsonb_build_object('item_id',pg_temp.id('cream'),'expected_base',pg_temp.has('cream'),'counted_base',18),jsonb_build_object('item_id',pg_temp.id('marie'),'expected_base',pg_temp.has('marie'),'counted_base',17)),0,0,null,'bg-c0')$$,
 '%DSB_STOCK_CHANGED%','against the stock that was shown');
select set_config('bg.count1',pg_temp.count3('bg-c1',22,18,17)::text,false);
select is(array[pg_temp.has('butter'),pg_temp.has('cream'),pg_temp.has('marie')],array[22,18,17]::numeric[],'the stock is what was counted');
select is(array[pg_temp.sold(current_setting('bg.count1')::jsonb,'butter'),pg_temp.sold(current_setting('bg.count1')::jsonb,'cream'),pg_temp.sold(current_setting('bg.count1')::jsonb,'marie')],
 array[18,12,30]::numeric[],'and says what was sold of each: 60 together');
select is((current_setting('bg.count1')::jsonb->>'lostBase')::numeric,3::numeric,'3 are missing');
select is(pg_temp.count3('bg-c1',22,18,17)->>'stockCountId',current_setting('bg.count1')::jsonb->>'stockCountId','sent twice it is one count');
select is(pg_temp.three(),57::numeric,'with one effect');
select throws_like($$select pg_temp.count3('bg-c1',22,18,16)$$,'%DSB_PAYLOAD_MISMATCH%','another count under the same id is refused');
select is((select count(*)::int from sale_invoices where tenant_id=current_tenant_id() and status='FINALIZED'),1,'no second sale: the biscuits were sold once');
select is(pg_temp.sum('netRevenuePaise'),27000::bigint,'and the money is what was received');
select is(pg_temp.sum('stockLossPaise'),900::bigint,'3 missing Marie at the ₹3 they cost');
select is(pg_temp.sum('profitAfterLossPaise'),pg_temp.sum('grossProfitPaise')-900,'profit after the loss');
-- Nothing is lost or invented: cost of what was sold + loss + what is left = what was paid (₹160 + ₹120 + ₹150).
select is(pg_temp.sum('costOfGoodsPaise')+pg_temp.sum('stockLossPaise')+pg_temp.worth('butter',22)+pg_temp.worth('cream',18)+pg_temp.worth('marie',17),43000::numeric,'every rupee paid is sold, lost or on the shelf');
select ok((check_invariants()->>'ok')::boolean,'invariants after the count');

-- Two of them turn up again: the loss goes down, never into a gain.
select pg_temp.tick();
savepoint found;
select set_config('bg.count2',pg_temp.count3('bg-c2',22,18,19)::text,false);
select is(pg_temp.sum('stockLossPaise'),300::bigint,'two found again: one is still lost');
select pg_temp.tick();
select set_config('bg.count3',pg_temp.count3('bg-c3',22,18,29)::text,false);
select is(pg_temp.sum('stockLossPaise'),0::bigint,'more found than was lost is no profit');
rollback to found;

-- Selling one by name when the split says there are fewer.
select pg_temp.tick();
select lives_ok($$select set_config('bg.sale2',pg_temp.sell('bg-s2',10000,pg_temp.line('marie',2,20))::text,false)$$,'20 Marie are sold although the split said 17');
select is(array[pg_temp.has('marie'),pg_temp.three()],array[0,37]::numeric[],'the other biscuits give the difference, the total is right');
select throws_like($$select pg_temp.sell('bg-s3',19000,pg_temp.line('marie',2,38))$$,'%insufficient stock%','not more than all have');
select throws_like($$select pg_temp.sell('bg-s4',19000,pg_temp.line('marie',2,18),pg_temp.line('group',2,20))$$,'%insufficient stock%','one bill with the group and an item of it is checked together');
select lives_ok($$select set_config('bg.sale5',pg_temp.sell('bg-s5',18500,pg_temp.line('marie',2,17),pg_temp.line('group',2,20))::text,false)$$,'and sold together up to the last one');
select is(pg_temp.three(),0::numeric,'all gone');
select ok((check_invariants()->>'ok')::boolean,'invariants after covering');
select is(pg_temp.sum('grossProfitPaise'),pg_temp.sum('netRevenuePaise')-pg_temp.sum('costOfGoodsPaise'),'profit still adds up');
select is(pg_temp.sum('estimatedCostPaise'),0::bigint,'moving pieces between the items keeps their real cost');

-- Cancelling and returning.
select pg_temp.tick();
select lives_ok($$select void_sale(pg_temp.id('sale5'),'bg-v5')$$,'a bill with a group line is cancelled');
select is(pg_temp.three(),37::numeric,'and everything is back');
select ok((check_invariants()->>'ok')::boolean,'invariants after the cancel');
select set_config('bg.line1',(select id::text from sale_invoice_items where sale_invoice_id=pg_temp.id('sale1')),false);
select lives_ok($$select set_config('bg.ret1',post_return('SALE',pg_temp.id('sale1'),pg_temp.day(),'bg-r1',jsonb_build_array(jsonb_build_object('sale_invoice_item_id',pg_temp.id('line1'),'qty',2,'disposition','RETURN_TO_SELLABLE')),null)::text,false)$$,'2 packets come back');
select is(pg_temp.three(),61::numeric,'24 pieces are back');
select lives_ok($$select post_return('SALE',pg_temp.id('sale1'),pg_temp.day(),'bg-r2',jsonb_build_array(jsonb_build_object('sale_invoice_item_id',pg_temp.id('line1'),'qty',3,'disposition','RETURN_TO_SELLABLE')),null)$$,'and the other 3');
select is((select sum(qty_base) from stock_movements where sale_line_id=pg_temp.id('line1')),0::numeric,'never more to an item than was taken from it');
select lives_ok($$select void_return('SALE',pg_temp.id('ret1'),'bg-vr1')$$,'a return is cancelled');
select is(pg_temp.three(),73::numeric,'and its 24 are gone again');
select ok((check_invariants()->>'ok')::boolean,'invariants after returns');

-- Missing, but sold without a bill.
select pg_temp.tick();
select set_config('bg.count5',pg_temp.count3('bg-c5',30,20,13,6,3000)::text,false);
select is(array[(current_setting('bg.count5')::jsonb->>'lostBase')::numeric,(current_setting('bg.count5')::jsonb->>'soldBase')::numeric],array[4,6]::numeric[],'10 missing: 6 sold without a bill, 4 lost');
select is((select total_paise from sale_invoices where id=(current_setting('bg.count5')::jsonb->>'saleInvoiceId')::uuid),3000::bigint,'the 6 are one sale of ₹30');
select is(array[pg_temp.has('butter'),pg_temp.has('cream'),pg_temp.has('marie')],array[30,20,13]::numeric[],'stock as counted');
select ok((check_invariants()->>'ok')::boolean,'invariants');

-- The other ways to change stock.
select throws_like($$select post_stock_close(pg_temp.id('shop'),jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('butter'),'expected_base',30,'counted_base',10,'amount_paise',10000)),null,'bg-close')$$,
 '%DSB_GROUP_MEMBER%','Stock close does not sell a group''s item a second time');
select throws_like($$select create_stock_count(pg_temp.id('shop'),pg_temp.day(),jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('butter'),'counted_qty',10,'reason','physical count')),null,'bg-sc1')$$,
 '%DSB_GROUP_MEMBER%','nor is one item counted alone');
select throws_like($$select create_stock_count(pg_temp.id('shop'),pg_temp.day(),jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('group'),'counted_qty',10,'reason','physical count')),null,'bg-sc2')$$,
 '%DSB_GROUP_STOCK%','nor the group');
select set_config('bg.loss0',round(pg_temp.sum('stockLossPaise')+pg_temp.worth('butter',2))::bigint::text,false);
select lives_ok($$select post_stock_count(create_stock_count(pg_temp.id('shop'),pg_temp.day(),jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('butter'),'taken_off',2,'reason','damaged')),null,'bg-sc3'))$$,'2 torn butter packets are taken out');
select is(pg_temp.sum('stockLossPaise'),current_setting('bg.loss0')::bigint,'and cost what they cost');
select lives_ok($$select post_stock_count(create_stock_count(pg_temp.id('shop'),pg_temp.day(),jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('plain'),'counted_qty',8,'reason','entry mistake')),null,'bg-sc4'))$$,'a typing mistake put right');
select is(pg_temp.sum('stockLossPaise'),current_setting('bg.loss0')::bigint,'is no loss');
select lives_ok($$select post_stock_count(create_stock_count(pg_temp.id('shop'),pg_temp.day(),jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('plain'),'counted_qty',7,'reason','physical count')),null,'bg-sc5'))$$,'an item in no group, counted one short');
select is(pg_temp.sum('stockLossPaise'),current_setting('bg.loss0')::bigint+400,'is a loss too');
select is(pg_temp.three(),61::numeric,'61 biscuits');

-- A count written on the supplier's bill: "12 left before this delivery".
select pg_temp.tick();
select set_config('bg.bill1',pg_temp.buy('butter',40,400,'ca920000-0000-4000-8000-0000000000b1',12)::text,false);
select is(pg_temp.has('butter'),68::numeric,'the bill adds what came; the count waits');
select is(pg_temp.buy('butter',40,400,'ca920000-0000-4000-8000-0000000000b1',12),pg_temp.id('bill1'),'sent twice it is one bill');
select throws_like($$select pg_temp.buy('butter',40,400,'ca920000-0000-4000-8000-0000000000b1',13)$$,'%DSB_PAYLOAD_MISMATCH%','another count is another bill');
select is((select count(*)::int from group_counts),1,'one count is kept');
select is((select (c->>'forwardBase')::numeric from jsonb_array_elements(get_group_stock(pg_temp.id('shop'))->'groups') g,jsonb_array_elements(g->'items') i,jsonb_path_query(i,'$.count') c where (i->>'id')::uuid=pg_temp.id('butter')),
 52::numeric,'12 before + 40 = 52 on the shelf now');
select pg_temp.tick();
select lives_ok($$select pg_temp.sell('bg-s6',2500,pg_temp.line('butter',2,5))$$,'5 butter are sold by name');
select lives_ok($$select pg_temp.sell('bg-s7',5000,pg_temp.line('group',2,10))$$,'and 10 through the group');
select pg_temp.tick();
create function pg_temp.fwd() returns numeric language sql as $$
 select (i->'count'->>'forwardBase')::numeric from jsonb_array_elements(get_group_stock(pg_temp.id('shop'))->'groups') g,jsonb_array_elements(g->'items') i where (i->>'id')::uuid=pg_temp.id('butter') $$;
select is(pg_temp.fwd(),47::numeric,'sold by name counts down; what the group sold is not known yet');
-- 61+40-5-10 = 86 in the books. Butter 47 (some of the 10 may be butter), cream 20, Marie 13: 80. 6 missing for sure.
select throws_like($$select post_group_count(pg_temp.id('shop'),pg_temp.id('group'),jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('butter'),'expected_base',pg_temp.has('butter'),'counted_base',50,'remembered',true),
 jsonb_build_object('item_id',pg_temp.id('cream'),'expected_base',pg_temp.has('cream'),'counted_base',20),jsonb_build_object('item_id',pg_temp.id('marie'),'expected_base',pg_temp.has('marie'),'counted_base',13)),0,0,null,'bg-c6')$$,
 '%DSB_STOCK_CHANGED%','a remembered count is the one on the server');
savepoint s1;
select set_config('bg.count6',post_group_count(pg_temp.id('shop'),pg_temp.id('group'),jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('butter'),'expected_base',pg_temp.has('butter'),'counted_base',47,'remembered',true),
 jsonb_build_object('item_id',pg_temp.id('cream'),'expected_base',pg_temp.has('cream'),'counted_base',20),jsonb_build_object('item_id',pg_temp.id('marie'),'expected_base',pg_temp.has('marie'),'counted_base',13)),0,0,null,'bg-c6')::text,false);
select is((current_setting('bg.count6')::jsonb->>'lostBase')::numeric,6::numeric,'6 are missing');
select is(pg_temp.fwd(),null::numeric,'a count is used once');
rollback to s1;
-- Butter 47, cream 25, Marie 14: the 86 that should be there.
select set_config('bg.count7',post_group_count(pg_temp.id('shop'),pg_temp.id('group'),jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('butter'),'expected_base',pg_temp.has('butter'),'counted_base',47,'remembered',true),
 jsonb_build_object('item_id',pg_temp.id('cream'),'expected_base',pg_temp.has('cream'),'counted_base',25),jsonb_build_object('item_id',pg_temp.id('marie'),'expected_base',pg_temp.has('marie'),'counted_base',14)),0,0,null,'bg-c7')::text,false);
select is(array[pg_temp.has('butter'),pg_temp.has('cream'),pg_temp.has('marie')],array[47,25,14]::numeric[],'exactly right: nothing lost or found');
select pg_temp.tick();
-- The bill is cancelled later: the count before the delivery still stands.
select set_config('bg.bill2',pg_temp.buy('cream',10,400,gen_random_uuid(),25)::text,false);
select pg_temp.tick();
select lives_ok($$select pg_temp.sell('bg-s8',3000,pg_temp.line('group',2,6))$$,'6 more through the group');
select lives_ok($$select void_purchase(pg_temp.id('bill2'),'bg-vp2')$$,'the bill is cancelled');
select pg_temp.tick();
select is((select (i->'count'->>'forwardBase')::numeric from jsonb_array_elements(get_group_stock(pg_temp.id('shop'))->'groups') g,jsonb_array_elements(g->'items') i where (i->>'id')::uuid=pg_temp.id('cream')),25::numeric,'25 cream are still 25');
-- Books 80. Butter 45, cream 25 (counted before the 6 were sold), Marie 14: 84. 4 of the 6 were cream.
select set_config('bg.count8',post_group_count(pg_temp.id('shop'),pg_temp.id('group'),jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('butter'),'expected_base',pg_temp.has('butter'),'counted_base',45),
 jsonb_build_object('item_id',pg_temp.id('cream'),'expected_base',pg_temp.has('cream'),'counted_base',25,'remembered',true),jsonb_build_object('item_id',pg_temp.id('marie'),'expected_base',pg_temp.has('marie'),'counted_base',14)),0,0,null,'bg-c8')::text,false);
select is(array[pg_temp.has('butter'),pg_temp.has('cream'),pg_temp.has('marie')],array[45,21,14]::numeric[],'the older count gives way, nothing is "found"');
select is((current_setting('bg.count8')::jsonb->>'foundBase')::numeric,0::numeric,'none found');
select lives_ok($$select pg_temp.buy('plain',5,400,gen_random_uuid(),3)$$,'a count on an item in no group never stops a bill');
select throws_like($$select pg_temp.buy('butter',5,400,gen_random_uuid(),-3)$$,'%DSB_INVALID_COUNT%','a count below zero is refused');

-- Taking stock out of an item whose split is short.
select pg_temp.tick();
select lives_ok($$select pg_temp.sell('bg-s9',10500,pg_temp.line('cream',2,21))$$,'cream is at 0');
select lives_ok($$select post_return('PURCHASE',(select b.id from purchase_bills b join purchase_bill_items l on l.purchase_bill_id=b.id where l.item_id=pg_temp.id('cream') and b.status='POSTED' limit 1),pg_temp.day(),'bg-pr1',
 jsonb_build_array(jsonb_build_object('purchase_bill_item_id',(select l.id from purchase_bill_items l join purchase_bills b on b.id=l.purchase_bill_id where l.item_id=pg_temp.id('cream') and b.status='POSTED' limit 1),'qty',4,'disposition','SUPPLIER_RETURN')),null)$$,'4 cream go back to the supplier');
select is(pg_temp.three(),55::numeric,'55 left');
select lives_ok($$select post_repack(pg_temp.id('shop'),pg_temp.id('cream'),5,pg_temp.id('plain'),5,null,'bg-rp1')$$,'5 cream are packed as something else');
select ok((select cost_known and cost_total_paise between 1500 and 2000 from repacks where client_id='bg-rp1'),'at what they cost');
select is(pg_temp.three(),50::numeric,'50 left');
select ok((check_invariants()->>'ok')::boolean,'invariants');

-- Prices: the group's for all; an item with its own price leaves.
select set_item_price(pg_temp.id('group'),pg_temp.id('shop'),'retail',2::smallint,550,'bg-gp1');
select is(array[pg_temp.price('butter','retail',2),pg_temp.price('cream','retail',2),pg_temp.price('marie','retail',2)],array[550,550,550]::bigint[],'one price change for all');
select is(array[pg_temp.grp('butter'),pg_temp.grp('cream'),pg_temp.grp('marie')],array[pg_temp.id('group'),pg_temp.id('group'),pg_temp.id('group')],'nobody left');
select set_item_price(pg_temp.id('cream'),pg_temp.id('shop'),'retail',1::smallint,70000,'bg-cp1');
select is(pg_temp.grp('cream'),pg_temp.id('group'),'the price of a carton of 144 is its own');
select set_item_price(pg_temp.id('cream'),pg_temp.id('shop'),'retail',2::smallint,600,'bg-cp2');
select is(pg_temp.grp('cream'),null::uuid,'another price per piece: it leaves the group');
select is((select count(*)::int from items where group_id=pg_temp.id('group')),2,'the others stay');
select lives_ok($$select set_item_group(pg_temp.id('shop'),pg_temp.id('cream'),pg_temp.id('group'),true)$$,'and comes back at the group''s price');

-- Item changes.
select throws_like($$select set_item_tax_rate(pg_temp.id('group'),1200)$$,'%DSB_GROUP_UNITS%','the GST of a group with items stays');
select lives_ok($$select set_item_tax_rate(pg_temp.id('cream'),1200)$$,'an item gets another GST rate');
select is(pg_temp.grp('cream'),null::uuid,'and leaves');
select lives_ok($$select archive_master('items',pg_temp.id('marie'))$$,'an item is archived');
select is(pg_temp.grp('marie'),null::uuid,'and leaves');
insert into items(tenant_id,name,unit1,unit2,conv1,tax_rate_bp,client_id) values(current_tenant_id(),'Fresh biscuit','PKT','PC',10,500,'bg-fresh');
select set_config('bg.fresh',(select id::text from items where client_id='bg-fresh'),false),set_config('bg.fresh2',gen_random_uuid()::text,false);
select set_item_group(pg_temp.id('shop'),pg_temp.id('fresh'),pg_temp.id('group'),false);
select lives_ok($$select update_item(pg_temp.id('fresh'),'{"conv1":"12"}'::jsonb,false,pg_temp.id('fresh2'),gen_random_uuid()::text)$$,'a new item''s pack is put right');
select results_eq($$select group_id,trim_scale(conv1) from items where id=pg_temp.id('fresh2')$$,$$values (pg_temp.id('group'),12::numeric)$$,'and it stays in the group');
select is(pg_temp.price('fresh2','retail',2),550::bigint,'with the group''s price');

-- Reports, phone and copy.
select is((select on_hand from get_low_stock_report(pg_temp.id('shop')) where item_id=pg_temp.id('group')),null::numeric,'a group with stock is not low');
select is((select count(*)::int from get_stock_valuation(pg_temp.id('shop')) where item_id=pg_temp.id('group')),0,'and is not valued a second time');
select register_device('bg-dev','test');
select pg_sleep(greatest(0,1.2-extract(epoch from clock_timestamp()-now())));   -- a phone is told what is more than a second old
select ok((phase5_sync_pull('bg-dev',pg_temp.id('shop'),1,'{}')->'items'->0) ?& array['is_group','group_id'],'the phone is told the groups');
create function pg_temp.sync(p_client text,p_total bigint,p_lines jsonb) returns jsonb language sql as $$
 select sp_sync_post_sale('bg-dev',1,pg_temp.id('shop'),null,pg_temp.day(),0,0,p_client,p_lines,jsonb_build_array(jsonb_build_object('amount_paise',p_total,'mode','cash')),null,'gst_included',false,p_total) $$;
select set_config('bg.sync1',pg_temp.sync('bg-sy1',1100,jsonb_build_array(pg_temp.line('group',2,2)||'{"expected_unit_price_paise":550}'))::text,false);
select ok((select count(*)>=2 and bool_and((x->>'item_id')::uuid<>pg_temp.id('group')) from jsonb_array_elements(current_setting('bg.sync1')::jsonb->'stock') x),'a bill sent by the phone answers with the stock of the items');
select ok(phase6_export_tenant(pg_temp.id('shop')) ? 'groupCounts','the counts are in the copy');
select ok((select bool_and(stockcount_ok) from (select l.group_item_id=pg_temp.id('group') stockcount_ok from stock_count_lines l join stock_counts c on c.id=l.stock_count_id where c.kind='group') q),'a count says of which group it was');
select ok((check_invariants()->>'ok')::boolean,'invariants at the end');

-- One bill with the group and one of its items by name: what moves between the items moves before anything is taken, so its cost is the one
-- the report finds again. 10 bought at 2 and 10 at 3 of the first, 2 at 5 of the second: 10 of the group and 5 of the second are sold.
savepoint cost;
select set_config('bg.cogs0',pg_temp.sum('costOfGoodsPaise')::text,false);
insert into items(tenant_id,name,unit1,unit2,conv1,tax_rate_bp,client_id) select current_tenant_id(),n,'PKT','PC',12,0,'bg-'||n from unnest(array['ca','cb']) n;
select set_config('bg.'||substr(client_id,4),id::text,false),set_item_price(id,pg_temp.id('shop'),'retail',2::smallint,500,'bg-r-'||name) from items where client_id in ('bg-ca','bg-cb');
select set_config('bg.cg',gen_random_uuid()::text,false);
select create_billing_group(pg_temp.id('shop'),pg_temp.id('ca'),'Cost group',null,null,'[]',pg_temp.id('cg'),gen_random_uuid()::text);
select set_item_group(pg_temp.id('shop'),pg_temp.id('cb'),pg_temp.id('cg'));
select pg_temp.buy('ca',10,200); select pg_temp.tick(); select pg_temp.buy('ca',10,300); select pg_temp.buy('cb',2,500); select pg_temp.tick();
select lives_ok($$select pg_temp.sell('bg-cost',7500,pg_temp.line('cg',1,10),pg_temp.line('cb',2,5))$$,'the group and an item of it on one bill');
select is(array[pg_temp.has('ca'),pg_temp.has('cb')],array[7,0]::numeric[],'10 of the first are billed as the group, 3 moved to the second');
select is(pg_temp.sum('costOfGoodsPaise')-current_setting('bg.cogs0')::bigint+pg_temp.worth('ca',7),6000::numeric,'sold and left cost what was paid');
rollback to cost;

-- Staff bill a group, but do not make or change one.
reset role;
insert into tenant_users(tenant_id,user_id,role,shop_ids,status,client_id) values
 (pg_temp.id('tenant'),'ca920000-0000-0000-0000-000000000002','cashier',array[pg_temp.id('shop')],'active','bg-staff');
set role authenticated;
select pg_temp.act('2');
select lives_ok($$select pg_temp.sell('bg-staff1',1100,pg_temp.line('group',2,2))$$,'staff bill the group at its price');
select throws_like($$select create_billing_group(pg_temp.id('shop'),pg_temp.id('soap'),'Soaps',null,null,'[]',gen_random_uuid(),gen_random_uuid()::text)$$,'%not permitted%','staff cannot make a group');
select throws_like($$select set_item_group(pg_temp.id('shop'),pg_temp.id('butter'),null)$$,'%not permitted%','nor take an item out');
select pg_temp.act('1');

-- A group is given up: its items stay as they are.
select set_config('bg.before',pg_temp.has('butter')::text,false);
select lives_ok($$select archive_master('items',pg_temp.id('group'))$$,'the group is archived');
select is((select count(*)::int from items where group_id is not null),0,'its items are free');
select is(pg_temp.has('butter'),current_setting('bg.before')::numeric,'with their stock');

-- Who may.
select pg_temp.act('3');
select create_tenant('Other BG','other-bg','Other Shop','bg-other');
select throws_ok(format('select get_group_stock(%L::uuid)',pg_temp.id('shop')),null,null,'another business cannot read them');
select throws_ok(format('select set_item_group(%L::uuid,%L::uuid,null,false)',pg_temp.id('shop'),pg_temp.id('butter')),null,null,'nor change them');
select is((select count(*)::int from group_counts),0,'nor the counts');
select * from finish();
rollback;
