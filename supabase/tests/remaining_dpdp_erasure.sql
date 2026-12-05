-- Packet K6 (mig 0090): owner-only DPDP erasure anonymises the customer profile and its audit history;
-- sales, payments and balances are untouched.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);
insert into auth.users(id) values ('e9000000-0000-0000-0000-000000000001'),('e9000000-0000-0000-0000-000000000002');
create function pg_temp.act(p_user text) returns void language sql as
 $$ select set_config('request.jwt.claims',json_build_object('sub','e9000000-0000-0000-0000-00000000000'||p_user,'role','authenticated')::text,true) $$;
create function pg_temp.id(p_key text) returns uuid language sql as $$ select current_setting('dp.'||p_key)::uuid $$;
set role authenticated;
select pg_temp.act('1');
select create_tenant('DP Co','dp-co','DP Shop','dp-tenant');
select register_device('dp-dev-1','test');
select set_config('dp.tenant',current_tenant_id()::text,false);
select set_config('dp.shop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
insert into items(tenant_id,name,unit1,client_id) values (current_tenant_id(),'Rice','piece','dp-item');
select set_config('dp.item',(select id::text from items where client_id='dp-item'),false);
select set_item_price(pg_temp.id('item'),pg_temp.id('shop'),'retail',1::smallint,1000::bigint,'dp-price');
insert into customers(tenant_id,name,phone,address,gstin,notes,client_id)
 values(current_tenant_id(),'Ravi Kumar','98765 43210','12 Main Rd','29ABCDE1234F1Z5','likes rice','dp-cust');
select set_config('dp.cust',(select id::text from customers where client_id='dp-cust'),false);
update customers set address='14 Main Rd' where id=pg_temp.id('cust');
reset role;
update shops set allow_negative_stock=true where id=pg_temp.id('shop');
insert into tenant_users(tenant_id,user_id,role,shop_ids,status,client_id) values
 (pg_temp.id('tenant'),'e9000000-0000-0000-0000-000000000002','manager',array[pg_temp.id('shop')],'active','dp-mgr');
set role authenticated;
select pg_temp.act('2'); select register_device('dp-dev-2','test');
select pg_temp.act('1');
select post_sale(pg_temp.id('shop'),pg_temp.id('cust'),'2026-09-08',0,0,'dp-sale',
 jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('item'),'unit_level',1,'qty',3,'price_kind','retail','discount_paise',0)),
 jsonb_build_array(jsonb_build_object('amount_paise',1000,'mode','cash')),null);
reset role;
create temp table before_money as
 select (select count(*) from sale_invoices where customer_id=pg_temp.id('cust')) n_sales,
        (select coalesce(sum(total_paise),0) from sale_invoices where customer_id=pg_temp.id('cust')) total,
        (select count(*) from payments where customer_id=pg_temp.id('cust')) n_pay;
grant select on before_money to authenticated;
set role authenticated;

select pg_temp.act('2');
select throws_like($$select erase_customer_personal_data(current_setting('dp.cust')::uuid,'customer asked')$$,'%DSB_OWNER_ONLY%','manager cannot erase');
select pg_temp.act('1');
select throws_like($$select erase_customer_personal_data(current_setting('dp.cust')::uuid,' ')$$,'%DSB_ERASE_REASON%','a reason is required');
select lives_ok($$select erase_customer_personal_data(current_setting('dp.cust')::uuid,'customer asked by phone')$$,'owner erases');
select is((select name from customers where id=pg_temp.id('cust')),'Erased customer '||pg_temp.id('cust')::text,'name anonymised');
select ok((select phone is null and address is null and gstin is null and notes is null and erased_at is not null from customers where id=pg_temp.id('cust')),'contact fields cleared');
select throws_like($$update customers set phone='9999999999' where id=current_setting('dp.cust')::uuid$$,'%DSB_CUSTOMER_ERASED%','erased customer cannot get personal data back');
select throws_like($$select erase_customer_personal_data(current_setting('dp.cust')::uuid,'again please')$$,'%DSB_ALREADY_ERASED%','second erase refused');
reset role;
select is((select count(*)::int from audit_log where table_name='customers' and row_id=pg_temp.id('cust')
  and (coalesce(before::text,'')||coalesce(after::text,'')) ~ '(Ravi|98765|Main Rd|ABCDE|likes rice)'),0,'no personal data left in audit history');
select ok((select count(*) from audit_log where table_name='customers' and row_id=pg_temp.id('cust') and action='INSERT')=1,'audit rows kept (not deleted)');
select ok(exists(select 1 from audit_log where row_id=pg_temp.id('cust') and after->>'dpdp_erasure'='true' and after->>'reason'='customer asked by phone'),'erasure recorded with reason');
select is((select count(*) from sale_invoices where customer_id=pg_temp.id('cust')),(select n_sales from before_money),'sales kept');
select is((select coalesce(sum(total_paise),0) from sale_invoices where customer_id=pg_temp.id('cust')),(select total from before_money),'sale totals unchanged');
select is((select count(*) from payments where customer_id=pg_temp.id('cust')),(select n_pay from before_money),'payments kept');
select ok(not has_function_privilege('anon','erase_customer_personal_data(uuid,text)','execute'),'anon cannot erase');
select ok(not has_function_privilege('authenticated','dpdp_redact_json(jsonb,text[])','execute'),'redact helper not callable by clients');
select * from finish();
rollback;
