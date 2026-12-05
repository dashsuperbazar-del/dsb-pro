-- Packet K7 (mig 0091): expiry per purchase line is metadata only; near-expiry list; RLS; no client writes.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);
insert into auth.users(id) values ('e9100000-0000-0000-0000-000000000001'),('e9100000-0000-0000-0000-000000000002');
create function pg_temp.act(p_user text) returns void language sql as
 $$ select set_config('request.jwt.claims',json_build_object('sub','e9100000-0000-0000-0000-00000000000'||p_user,'role','authenticated')::text,true) $$;
create function pg_temp.id(p_key text) returns uuid language sql as $$ select current_setting('ex.'||p_key)::uuid $$;
set role authenticated;
select pg_temp.act('1');
select create_tenant('EX Co','ex-co','EX Shop','ex-tenant');
select register_device('ex-dev-1','test');
select set_config('ex.shop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
insert into items(tenant_id,name,unit1,client_id) values (current_tenant_id(),'Milk','piece','ex-milk'),(current_tenant_id(),'Curd','piece','ex-curd');
select set_config('ex.milk',(select id::text from items where client_id='ex-milk'),false);
select set_config('ex.curd',(select id::text from items where client_id='ex-curd'),false);
select set_config('ex.today',shop_business_date(pg_temp.id('shop'))::text,false);
select post_purchase(pg_temp.id('shop'),null,'EX-1',current_setting('ex.today')::date,0,0,'ex-bill',jsonb_build_array(
 jsonb_build_object('item_id',pg_temp.id('milk'),'unit_level',1,'qty',10,'unit_price_paise',500),
 jsonb_build_object('item_id',pg_temp.id('curd'),'unit_level',1,'qty',5,'unit_price_paise',300)),null);
select set_config('ex.l_milk',(select id::text from purchase_bill_items where item_id=pg_temp.id('milk')),false);
select set_config('ex.l_curd',(select id::text from purchase_bill_items where item_id=pg_temp.id('curd')),false);
create temp table cost_before as select item_id,on_hand from stock_current where item_id in (pg_temp.id('milk'),pg_temp.id('curd'));

select lives_ok($$select set_purchase_line_expiry(current_setting('ex.l_milk')::uuid,current_setting('ex.today')::date+3,'ex-m1')$$,'set expiry');
select lives_ok($$select set_purchase_line_expiry(current_setting('ex.l_curd')::uuid,current_setting('ex.today')::date+60,'ex-c1')$$,'set far expiry');
select lives_ok($$select set_purchase_line_expiry(current_setting('ex.l_milk')::uuid,current_setting('ex.today')::date+2,'ex-m2')$$,'correction updates');
select is((select count(*)::int from item_expiry_marks where purchase_bill_item_id=pg_temp.id('l_milk')),1,'one mark per line');
select is((select array_agg(item_name) from get_near_expiry(pg_temp.id('shop'),7)),array['Milk'],'only near expiry listed');
select is((select days_left from get_near_expiry(pg_temp.id('shop'),7)),2,'days left from business date');
select is((select count(*)::int from get_near_expiry(pg_temp.id('shop'),90)),2,'wider window lists both');
select throws_like($$select set_purchase_line_expiry(current_setting('ex.l_milk')::uuid,null,'ex-m3')$$,'%DSB_EXPIRY_INVALID%','null expiry refused');
select throws_like($$insert into item_expiry_marks(tenant_id,shop_id,item_id,purchase_bill_item_id,expiry_date,client_id) values(current_tenant_id(),current_setting('ex.shop')::uuid,current_setting('ex.milk')::uuid,current_setting('ex.l_milk')::uuid,'2030-01-01','x')$$,'%permission denied%','no client insert');
select is((select count(*)::int from stock_current s join cost_before c using(item_id) where s.on_hand<>c.on_hand),0,'stock unchanged');
select pg_temp.act('2');
select is((select count(*)::int from item_expiry_marks),0,'other tenant sees nothing');
reset role;
select ok(not has_function_privilege('anon','get_near_expiry(uuid,integer)','execute'),'anon cannot read');
select * from finish();
rollback;
