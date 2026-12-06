-- Packet quick bill (mig 0094): a total-only bill posts to the supplier ledger now (no stock); items come later by
-- edit, and the edit must keep the total ("ledger total wins").
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);
insert into auth.users(id) values ('e9400000-0000-0000-0000-000000000001');
create function pg_temp.id(p_key text) returns uuid language sql as $$ select current_setting('qb.'||p_key)::uuid $$;
create function pg_temp.bal() returns numeric language sql as $$
 select coalesce((select (e->>'netLedgerBalance')::numeric from jsonb_array_elements(get_supplier_outstanding(pg_temp.id('shop'))->'parties') e
   where e->>'partyId'=pg_temp.id('s')::text),0) $$;
create function pg_temp.q(p_client text,p_type text,p_total bigint) returns jsonb language sql as $$
 select post_quick_purchase(pg_temp.id('shop'),p_client,jsonb_build_object('party_id',pg_temp.id('s'),'bill_no','Q-1',
   'payment_type',p_type,'total_paise',p_total)) $$;
set role authenticated;
select set_config('request.jwt.claims',json_build_object('sub','e9400000-0000-0000-0000-000000000001','role','authenticated')::text,true);
select create_tenant('QB Co','qb-co','QB Shop','qb-tenant');
select set_config('qb.shop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
insert into items(tenant_id,name,unit1,tax_rate_bp,client_id) values (current_tenant_id(),'QB Oil','tin',0,'qb-a');
select set_config('qb.a',(select id::text from items where client_id='qb-a'),false);
insert into parties(tenant_id,name,client_id) values(current_tenant_id(),'Sunil Jain','qb-s');
select set_config('qb.s',(select id::text from parties where client_id='qb-s'),false);

select ok(has_function_privilege('authenticated','post_quick_purchase(uuid,text,jsonb)','execute')
  and not has_function_privilege('anon','post_quick_purchase(uuid,text,jsonb)','execute'),'authenticated only');
select throws_like($$select post_quick_purchase(current_setting('qb.shop')::uuid,'e9400000-0000-0000-0000-0000000000a0',
  '{"payment_type":"credit","total_paise":1000}'::jsonb)$$,'%DSB_QUICK_BILL_NEEDS_SUPPLIER%','needs a supplier');
select throws_like($$select pg_temp.q('e9400000-0000-0000-0000-0000000000a0','credit',0)$$,'%DSB_QUICK_BILL_TOTAL%','total must be > 0');

select set_config('qb.b1',pg_temp.q('e9400000-0000-0000-0000-0000000000a1','credit',480000)->>'billId',false);
select is(pg_temp.bal(),480000::numeric,'supplier owes-to balance moves by the total now');
select is((select row(subtotal_paise,extra_charges_paise,total_paise,status)::text from purchase_bills where id=pg_temp.id('b1')),
  '(0,480000,480000,POSTED)','posted with the total as one charge');
select is((select label from purchase_bill_charges where purchase_bill_id=pg_temp.id('b1')),'Items pending (quick bill)','charge names it');
select is((select count(*)::int from stock_movements where source_id=pg_temp.id('b1')),0,'no stock moves');
select is(pg_temp.q('e9400000-0000-0000-0000-0000000000a1','credit',480000)->>'billId',current_setting('qb.b1'),'replay returns the same bill');
select throws_like($$select pg_temp.q('e9400000-0000-0000-0000-0000000000a1','credit',490000)$$,'%','reused id with another total refused');
select is((select count(*)::int from purchase_bills where tenant_id=current_tenant_id()),1,'still one bill');

-- Cash quick bill pays at once.
select set_config('qb.b2',pg_temp.q('e9400000-0000-0000-0000-0000000000a2','cash',10000)->>'billId',false);
select is(pg_temp.bal(),480000::numeric,'cash quick bill is paid: balance unchanged');

-- Items later: an edit that changes the total is refused; one that keeps it posts and moves stock.
select throws_like($$select edit_purchase_bill(current_setting('qb.b1')::uuid,'e9400000-0000-0000-0000-0000000000e1',
  jsonb_build_object('party_id',current_setting('qb.s'),'payment_type','credit','total_paise',475000,'round_off_paise',0,
  'lines',jsonb_build_array(jsonb_build_object('item_id',current_setting('qb.a'),'qty','5','unit_price_paise',95000,
  'discount_bp',0,'gst_bp',null,'line_total_paise',475000))))$$,'%DSB_QUICK_BILL_TOTAL_LOCKED%','edit changing the total refused');
select is(pg_temp.bal(),480000::numeric,'refused edit leaves the ledger');
select set_config('qb.e2',edit_purchase_bill(pg_temp.id('b1'),'e9400000-0000-0000-0000-0000000000e2',
  jsonb_build_object('party_id',pg_temp.id('s'),'payment_type','credit','total_paise',480000,'round_off_paise',0,
  'lines',jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('a'),'qty','4','unit_price_paise',120000,
  'discount_bp',0,'gst_bp',null,'line_total_paise',480000))))->>'billId',false);
select is(pg_temp.bal(),480000::numeric,'itemized: ledger total unchanged');
select is((select on_hand from stock_current where item_id=pg_temp.id('a')),4::numeric,'itemized: stock arrives');
select is((select count(*)::int from purchase_bill_items where purchase_bill_id=pg_temp.id('e2')),1,'itemized bill has its line');
select * from finish();
