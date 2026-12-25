-- MIG 0102 stockclose (owner 19 Dec): before sales billing goes live, a shelf count closes the period — sold =
-- system stock − counted − damaged, posted as ONE summary sale (no customer, no payment, out of GST/day book/
-- counter reconciliation) at the owner's amounts; damaged and found stock are adjustments with no money.
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);
insert into auth.users(id) values ('ec000000-0000-0000-0000-000000000001');
create function pg_temp.id(p_key text) returns uuid language sql as $$ select current_setting('sc.'||p_key)::uuid $$;
create function pg_temp.d(p_off int) returns date language sql as $$ select (now() at time zone 'Asia/Kolkata')::date+p_off $$;
set role authenticated;
select set_config('request.jwt.claims',json_build_object('sub','ec000000-0000-0000-0000-000000000001','role','authenticated')::text,true);
select create_tenant('SC Co','sc-co','SC Shop','sc-tenant');
select set_config('sc.shop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
insert into items(tenant_id,name,unit1,client_id) values
 (current_tenant_id(),'Sugar loose','kg','sc-sugar'),(current_tenant_id(),'Tea 250g','pkt','sc-tea');
insert into items(tenant_id,name,unit1,unit2,conv1,client_id) values
 (current_tenant_id(),'Prime Salt 1kg','Bag','Pkt',25,'sc-salt');
select set_config('sc.'||substr(client_id,4),id::text,false) from items where client_id like 'sc-%';
select post_purchase(pg_temp.id('shop'),null,'SC-1',pg_temp.d(-1),0,0,'sc-buy',jsonb_build_array(
 jsonb_build_object('item_id',pg_temp.id('sugar'),'unit_level',1,'qty',10,'unit_price_paise',4000),
 jsonb_build_object('item_id',pg_temp.id('salt'),'unit_level',1,'qty',2,'unit_price_paise',19000),
 jsonb_build_object('item_id',pg_temp.id('tea'),'unit_level',1,'qty',5,'unit_price_paise',5000)),null);

create function pg_temp.lines(p_sugar_expected numeric default 10) returns jsonb language sql as $$
 select jsonb_build_array(
  jsonb_build_object('item_id',pg_temp.id('sugar'),'expected_base',p_sugar_expected,'counted_base',3,'damaged_base',1,'amount_paise',27000,'estimated',true),
  jsonb_build_object('item_id',pg_temp.id('salt'),'expected_base',50,'counted_base',20,'damaged_base',0,'amount_paise',29999,'estimated',false),
  jsonb_build_object('item_id',pg_temp.id('tea'),'expected_base',5,'counted_base',7,'damaged_base',0,'amount_paise',0,'estimated',true)) $$;

-- Guards first: nothing is written by a refused close.
select throws_like($$ select post_stock_close(pg_temp.id('shop'),pg_temp.lines(9),null,'sc-stale') $$,
 '%DSB_STOCK_CHANGED%','stock moved since the count was shown: refused, recount');
select throws_like($$ select post_stock_close(pg_temp.id('shop'),jsonb_build_array(
 jsonb_build_object('item_id',pg_temp.id('sugar'),'expected_base',10,'counted_base',4,'damaged_base',0,'amount_paise',0)),null,'sc-free') $$,
 '%DSB_STOCK_CLOSE_INVALID%','sold stock needs an amount');
select throws_like($$ select post_stock_close(pg_temp.id('shop'),jsonb_build_array(
 jsonb_build_object('item_id',pg_temp.id('tea'),'expected_base',5,'counted_base',5,'damaged_base',0,'amount_paise',100)),null,'sc-amt') $$,
 '%DSB_STOCK_CLOSE_INVALID%','an amount with nothing sold is refused');
select throws_like($$ select post_stock_close(pg_temp.id('shop'),jsonb_build_array(
 jsonb_build_object('item_id',pg_temp.id('tea'),'expected_base',5,'counted_base',5,'damaged_base',0,'amount_paise',0),
 jsonb_build_object('item_id',pg_temp.id('tea'),'expected_base',5,'counted_base',4,'damaged_base',0,'amount_paise',500)),null,'sc-dup') $$,
 '%DSB_STOCK_CLOSE_INVALID%','an item twice is refused');
select throws_like($$ select post_stock_close(pg_temp.id('shop'),jsonb_build_array(
 jsonb_build_object('item_id',pg_temp.id('tea'),'expected_base',5,'counted_base',-1,'damaged_base',0,'amount_paise',0)),null,'sc-neg') $$,
 '%DSB_STOCK_CLOSE_INVALID%','a negative count is refused');
select throws_like($$ select post_stock_close(pg_temp.id('shop'),jsonb_build_array(
 jsonb_build_object('item_id',pg_temp.id('tea'),'expected_base',5,'counted_base',4,'damaged_base',3,'amount_paise',0)),null,'sc-dmg') $$,
 '%DSB_STOCK_CLOSE_INVALID%','damaged above the shortfall is refused');
select is((select count(*) from stock_counts where client_id like 'sc-%'),0::bigint,'refused closes wrote nothing');

-- The close: sugar 10 → counted 3, 1 damaged → 6 sold for ₹270; salt 50 pkt → 20 → 30 sold for ₹299.99;
-- tea 5 → counted 7: nothing sold, 2 found.
select set_config('sc.close',(post_stock_close(pg_temp.id('shop'),pg_temp.lines(),'December catch-up','sc-close')->>'stockCountId'),false);
select set_config('sc.sale',(select sale_invoice_id::text from stock_counts where id=pg_temp.id('close')),false);
select is((select array_agg(on_hand order by item_id) from stock_current where item_id in (pg_temp.id('sugar'),pg_temp.id('salt'),pg_temp.id('tea'))),
 (select array_agg(q order by i) from (values (pg_temp.id('sugar'),3.000000::numeric),(pg_temp.id('salt'),20.000000),(pg_temp.id('tea'),7.000000)) v(i,q)),
 'stock now equals the shelf count');
select is((select summary_kind from sale_invoices where id=pg_temp.id('sale')),'stock_close','one summary sale');
select is((select total_paise from sale_invoices where id=pg_temp.id('sale')),56999::bigint,'sale total = the owner''s amounts');
select ok((select customer_id is null and business_date=shop_business_date(pg_temp.id('shop')) from sale_invoices where id=pg_temp.id('sale')),
 'no customer, dated the shop day');
select is((select count(*) from payments where source_sale_invoice_id=pg_temp.id('sale')),0::bigint,'no payment: the cash was handled outside');
select is((select array_agg(line_total_paise order by line_no) from sale_invoice_items where sale_invoice_id=pg_temp.id('sale')),
 array[27000,29999]::bigint[],'each line is exactly its amount (₹299.99 over 30 pkt rounds via a line discount)');
select is((select qty||' '||unit_name_snapshot from sale_invoice_items where sale_invoice_id=pg_temp.id('sale') and item_id=pg_temp.id('salt')),
 '30.000000 Pkt','sold in the smallest unit');
select is((select array_agg(qty_base order by item_id) from stock_movements where source_id=pg_temp.id('close') and source_type='ADJUSTMENT'),
 (select array_agg(q order by i) from (values (pg_temp.id('sugar'),-1.000000::numeric),(pg_temp.id('tea'),2.000000)) v(i,q)),
 'damaged −1 sugar and found +2 tea are adjustments; salt needs none');
select is((select sold_qty||'/'||damaged_qty||'/'||amount_paise||'/'||amount_estimated from stock_count_lines where stock_count_id=pg_temp.id('close') and item_id=pg_temp.id('sugar')),
 '6.000000/1.000000/27000/true','the count keeps sold, damaged, amount and the estimate mark');
select is((select kind||' '||status from stock_counts where id=pg_temp.id('close')),'close POSTED','recorded as a posted close');
select ok((check_invariants()->>'ok')::boolean,'invariants hold');

-- Out of the counter money and GST; in the profit report.
select is((select sales_paise from get_day_book(pg_temp.id('shop'),pg_temp.d(0),pg_temp.d(0))),0::bigint,'day book sales leave it out');
select is((get_shop_day_reconciliation(pg_temp.id('shop'),null)->>'salesTotalPaise')::bigint,0::bigint,'counter reconciliation leaves it out');
select is((select count(*) from get_gstr1_lines(pg_temp.id('shop'),pg_temp.d(0),pg_temp.d(0)) where doc_id=pg_temp.id('sale')),0::bigint,'GSTR-1 export leaves it out');
select ok((select doc_no like 'CLOSE-%' from sale_invoices where id=pg_temp.id('sale')),'own CLOSE- number, not a tax-invoice number');
select is((select coalesce(sum(gross_sales_paise),0)::bigint from get_gst_summary(pg_temp.id('shop'),pg_temp.d(0),pg_temp.d(0))),0::bigint,'GST summary leaves it out');
reset role;
select is((select known_cost from profit_line_costs((select tenant_id from shops where id=pg_temp.id('shop')),pg_temp.id('shop'),pg_temp.d(0),pg_temp.d(0))
 where item_id=pg_temp.id('sugar') and kind='sale'),24000::bigint,'profit uses FIFO cost of the 6 kg sold (6 × ₹40)');
set role authenticated;

-- Retry returns the first close; the summary sale cannot be returned or voided.
select is(post_stock_close(pg_temp.id('shop'),pg_temp.lines(),null,'sc-close')->>'stockCountId',pg_temp.id('close')::text,'retry returns the same close');
select is((select count(*) from stock_movements where source_id in (pg_temp.id('close'),pg_temp.id('sale'))),4::bigint,'retry added no movements (2 adjustments + 2 sale lines)');
select throws_like($$ select post_return('SALE',pg_temp.id('sale'),pg_temp.d(0),'sc-ret',jsonb_build_array(jsonb_build_object(
 'sale_invoice_item_id',(select id from sale_invoice_items where sale_invoice_id=pg_temp.id('sale') and line_no=1),'qty',1,'disposition','RETURN_TO_SELLABLE'))) $$,
 '%DSB_STOCK_CLOSE_SALE%','a stock-close sale cannot be returned');
reset role;
select throws_like($$ update sale_invoices set status='VOID',voided_at=now() where id=pg_temp.id('sale') $$,
 '%DSB_STOCK_CLOSE_SALE%','a stock-close sale cannot be voided');
select ok(not has_function_privilege('anon','public.post_stock_close(uuid,jsonb,text,text)','execute'),'anon cannot close stock');
select * from finish();
rollback;
