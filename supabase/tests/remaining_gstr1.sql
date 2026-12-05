-- Packet K8 (mig 0092): GSTR-1 lines, buyer GSTIN snapshot (survives customer edit/erasure), filed-month drift.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);
insert into auth.users(id) values ('e9200000-0000-0000-0000-000000000001'),('e9200000-0000-0000-0000-000000000002');
create function pg_temp.act(p_user text) returns void language sql as
 $$ select set_config('request.jwt.claims',json_build_object('sub','e9200000-0000-0000-0000-00000000000'||p_user,'role','authenticated')::text,true) $$;
create function pg_temp.id(p_key text) returns uuid language sql as $$ select current_setting('g1.'||p_key)::uuid $$;
set role authenticated;
select pg_temp.act('1');
select create_tenant('G1 Co','g1-co','G1 Shop','g1-tenant');
select set_config('g1.shop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
insert into items(tenant_id,name,unit1,hsn,client_id) values (current_tenant_id(),'Oil','ltr','1512','g1-oil');
select set_config('g1.oil',(select id::text from items where client_id='g1-oil'),false);
select set_item_tax_rate(pg_temp.id('oil'),500);
select set_item_price(pg_temp.id('oil'),pg_temp.id('shop'),'retail',1::smallint,10500::bigint,'g1-price');
select post_purchase(pg_temp.id('shop'),null,'G1-SEED','2026-09-01',0,0,'g1-seed',jsonb_build_array(
 jsonb_build_object('item_id',pg_temp.id('oil'),'unit_level',1,'qty',50,'unit_price_paise',9000)),null);
insert into customers(tenant_id,name,gstin,client_id) values (current_tenant_id(),'Hotel Raj',' 21abcde1234f1z5 ','g1-hotel');
select set_config('g1.hotel',(select id::text from customers where client_id='g1-hotel'),false);
select post_sale(pg_temp.id('shop'),pg_temp.id('hotel'),'2026-09-10',0,0,'g1-b2b',jsonb_build_array(
 jsonb_build_object('item_id',pg_temp.id('oil'),'unit_level',1,'qty',2,'price_kind','retail')),
 jsonb_build_array(jsonb_build_object('amount_paise',21000,'mode','cash')),null);
select post_sale(pg_temp.id('shop'),null,'2026-09-11',0,0,'g1-b2c',jsonb_build_array(
 jsonb_build_object('item_id',pg_temp.id('oil'),'unit_level',1,'qty',1,'price_kind','retail')),
 jsonb_build_array(jsonb_build_object('amount_paise',10500,'mode','cash')),null);

select is((select gstin from sale_buyer_gstin),'21ABCDE1234F1Z5','buyer GSTIN snapshotted, trimmed, upper');
select is((select count(*)::int from sale_buyer_gstin),1,'walk-in sale has no snapshot');
create temp table l1 as select * from get_gstr1_lines(pg_temp.id('shop'),'2026-09-01','2026-09-30');
select is((select count(*)::int from l1 where kind='sale'),2,'two sale lines');
select is((select taxable_paise+tax_paise from l1 where buyer_gstin is not null),21000::bigint,'taxable+tax = line gross');
select is((select taxable_paise from l1 where buyer_gstin is null),10000::bigint,'5% inclusive taxable');
select is((select hsn||'/'||unit_name||'/'||rate_bp from l1 where buyer_gstin is null),'1512/ltr/500','hsn, unit, rate snapshots');
-- Owner edits the customer's GSTIN afterwards: the filed classification must not move.
update customers set gstin=null where id=pg_temp.id('hotel');
select is((select buyer_gstin from get_gstr1_lines(pg_temp.id('shop'),'2026-09-01','2026-09-30') where kind='sale' and buyer_name='Hotel Raj'),'21ABCDE1234F1Z5','edit after sale keeps snapshot');
select lives_ok($$select mark_gstr1_filed(current_setting('g1.shop')::uuid,'2026-09','g1-file')$$,'owner marks filed');
select is((select changed from get_gstr1_filings(pg_temp.id('shop'))),false,'no drift right after filing');
select post_return('SALE',(select id from sale_invoices where client_id='g1-b2b'),'2026-09-20','g1-cn',jsonb_build_array(jsonb_build_object(
 'sale_invoice_item_id',(select id from sale_invoice_items where sale_invoice_id=(select id from sale_invoices where client_id='g1-b2b')),'qty',1,'disposition','RETURN_TO_SELLABLE')),null);
select is((select changed from get_gstr1_filings(pg_temp.id('shop'))),true,'later credit note in filed month flagged');
select is((select orig_doc_no||':'||buyer_gstin from get_gstr1_lines(pg_temp.id('shop'),'2026-09-01','2026-09-30') where kind='credit_note'),
 (select doc_no from sale_invoices where client_id='g1-b2b')||':21ABCDE1234F1Z5','credit note links original invoice and GSTIN');
select throws_like($$select mark_gstr1_filed(current_setting('g1.shop')::uuid,'2026-13','g1-bad')$$,'%DSB_GSTR1_PERIOD%','bad period refused');
select pg_temp.act('2');
select is((select count(*)::int from gstr1_filings)+(select count(*)::int from sale_buyer_gstin),0,'other tenant sees nothing');
reset role;
select ok(not has_function_privilege('anon','get_gstr1_lines(uuid,date,date)','execute'),'anon cannot read');
select * from finish();
rollback;
