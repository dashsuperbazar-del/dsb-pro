-- 0116 lowstock: with 10,000 items the low-stock list still comes, and it says what it said before.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users(id) values ('c6000000-0000-0000-0000-000000000001'),('c6000000-0000-0000-0000-000000000002');
create function pg_temp.as_user(n int) returns void language sql as
 $$ select set_config('request.jwt.claims',json_build_object('sub','c6000000-0000-0000-0000-00000000000'||n,'role','authenticated')::text,true) $$;
select pg_temp.as_user(2); set role authenticated;
select create_tenant('Other Co','low-other','Other Shop','low-other-tenant');
select pg_temp.as_user(1);
select create_tenant('Low Co','low-co','Low Shop','low-tenant');
reset role;
create temp table w as select t.id tenant,s.id shop from tenants t join shops s on s.tenant_id=t.id where t.slug='low-co';
create temp table o as select t.id tenant,s.id shop from tenants t join shops s on s.tenant_id=t.id where t.slug='low-other';
grant select on w,o to authenticated;
create function pg_temp.i(n int) returns uuid language sql as $$ select ('d6000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid $$;

alter table items disable trigger user; alter table stock_current disable trigger user;
insert into items(id,tenant_id,name,unit1,min_stock,created_by,client_id)
 select pg_temp.i(n),tenant,'Item '||lpad(n::text,5,'0'),'pc',case when n>100 then 5 else 0 end,'c6000000-0000-0000-0000-000000000001','low-'||n from w,generate_series(1,10000) n;
insert into stock_current(tenant_id,shop_id,item_id,on_hand,reserved,updated_at) select tenant,shop,pg_temp.i(n),100,0,1 from w,generate_series(1,10000) n where n not between 1 and 3;
-- 1 and 2 are groups. 11, 12 are in group 1; 13 left it uncounted; 21 is in group 2 and has a minimum of its own.
update items set is_group=true,min_stock=30 where id in (pg_temp.i(1),pg_temp.i(2));
update items set group_id=pg_temp.i(1) where id in (pg_temp.i(11),pg_temp.i(12));
update items set left_group_id=pg_temp.i(1) where id=pg_temp.i(13);
update items set group_id=pg_temp.i(2),min_stock=6 where id=pg_temp.i(21);
update items set min_stock=2 where id=pg_temp.i(3);                                                     -- never bought: no stock row
update stock_current set on_hand=v from (values (11,4),(12,3),(13,2),(21,5),(500,5),(501,6)) x(n,v) where item_id=pg_temp.i(n);
-- Another shop of the same business, and another business, have plenty of the same.
insert into shops(tenant_id,name,is_default,client_id,created_by) select tenant,'Second',false,'low-second','c6000000-0000-0000-0000-000000000001' from w;
insert into stock_current(tenant_id,shop_id,item_id,on_hand,reserved,updated_at) select w.tenant,s.id,pg_temp.i(n),900,0,1 from w join shops s on s.tenant_id=w.tenant and not s.is_default,unnest(array[3,11,500]) n;
alter table items enable trigger user; alter table stock_current enable trigger user;

select ok(not has_function_privilege('anon','get_low_stock_report(uuid)','execute'),'a stranger cannot read it');
set role authenticated;
-- The server stops at 8 s; the one before took 20 on this shop. First with tables the server has not counted yet, as after
-- a big import or a restore, then counted.
set local statement_timeout='1s';
select lives_ok($$create temp table low as select row_number() over() n,* from get_low_stock_report((select shop from w))$$,'10,000 items, not counted yet: it answers');
select lives_ok($$create temp table worth as select * from get_stock_valuation((select shop from w))$$,'and so does the stock value');
reset role; set local statement_timeout=0; analyze items; analyze stock_current; set role authenticated;
set local statement_timeout='1s';
select is((select count(*) from get_low_stock_report((select shop from w))),(select count(*) from low),'counted: it answers the same');
select is((select count(*) from (select * from get_stock_valuation((select shop from w)) except all select * from worth) z)+(select 10000-2-count(*) from worth),0::bigint,'and the stock value too, for every item but the two groups');
set local statement_timeout=0;
select is((select string_agg(item_name||' '||on_hand::float||'/'||min_stock::float||' '||shortfall::float,', ' order by n) from low),
 'Item 00002 5/30 25, Item 00001 9/30 21, Item 00003 0/2 2, Item 00021 5/6 1, Item 00500 5/5 0','the worst first, then by name');
select is((select on_hand from low where item_id=pg_temp.i(1)),9::numeric,'a group: its items and the one that left uncounted together');
select is((select count(*) from low where item_id in (pg_temp.i(11),pg_temp.i(12),pg_temp.i(13))),0::bigint,'an item of a group without a minimum of its own is not listed');
select is((select on_hand from low where item_id=pg_temp.i(3)),0::numeric,'never bought: nothing there, whatever the other shop has');
select is((select count(*) from low where item_id=pg_temp.i(501)),0::bigint,'one more than the minimum is not low');
select throws_ok($$select * from get_low_stock_report((select shop from o))$$,null,'shop not in tenant','not that of another business');
select pg_temp.as_user(2);
select is((select count(*) from get_low_stock_report((select shop from o))),0::bigint,'and the other business sees nothing of this one');
select * from finish();
rollback;
