-- Packet pricecheck (mig 0087): staff typed price only when unpriced AND >= last cost; owner/manager never blocked
-- but flagged below cost; flags written with the sale; verify rules; RLS; no client writes.
begin;
create extension if not exists pgtap with schema extensions;
select plan(35);
insert into auth.users(id) values
 ('e8700000-0000-0000-0000-000000000001'),('e8700000-0000-0000-0000-000000000002'),
 ('e8700000-0000-0000-0000-000000000003'),('e8700000-0000-0000-0000-000000000004');
create function pg_temp.act(p_user text) returns void language sql as
 $$ select set_config('request.jwt.claims',json_build_object('sub','e8700000-0000-0000-0000-00000000000'||p_user,'role','authenticated')::text,true) $$;
create function pg_temp.id(p_key text) returns uuid language sql as $$ select current_setting('pc.'||p_key)::uuid $$;
set role authenticated;
select pg_temp.act('1');
select create_tenant('PC Co','pc-co','PC Shop','pc-tenant');
select register_device('pc-dev-1','test');
select set_config('pc.tenant',current_tenant_id()::text,false);
select set_config('pc.shop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
insert into items(tenant_id,name,unit1,unit2,conv1,client_id) values
 (current_tenant_id(),'Priced','piece',null,null,'pc-a'),(current_tenant_id(),'Unpriced','piece',null,null,'pc-b'),
 (current_tenant_id(),'Boxed','box','pc',10,'pc-c'),(current_tenant_id(),'Never bought','piece',null,null,'pc-d');
select set_config('pc.'||substr(client_id,4),id::text,false) from items where client_id like 'pc-_';
select set_item_price(pg_temp.id('a'),pg_temp.id('shop'),'retail',1::smallint,1000::bigint,'pc-price-a');
select post_purchase(pg_temp.id('shop'),null,'PC-SEED','2026-09-01',0,0,'pc-seed',jsonb_build_array(
 jsonb_build_object('item_id',pg_temp.id('a'),'unit_level',1,'qty',100,'unit_price_paise',500),
 jsonb_build_object('item_id',pg_temp.id('b'),'unit_level',1,'qty',100,'unit_price_paise',500),
 jsonb_build_object('item_id',pg_temp.id('c'),'unit_level',1,'qty',10,'unit_price_paise',1000)),null);
reset role;
update shops set allow_negative_stock=true where id=pg_temp.id('shop');
insert into tenant_users(tenant_id,user_id,role,shop_ids,status,client_id) values
 (pg_temp.id('tenant'),'e8700000-0000-0000-0000-000000000002','manager',array[pg_temp.id('shop')],'active','pc-mgr'),
 (pg_temp.id('tenant'),'e8700000-0000-0000-0000-000000000003','cashier',array[pg_temp.id('shop')],'active','pc-cash'),
 (pg_temp.id('tenant'),'e8700000-0000-0000-0000-000000000004','manager',array[pg_temp.id('shop')],'active','pc-mgr2');
set role authenticated;
select pg_temp.act('2'); select register_device('pc-dev-2','test');
select pg_temp.act('3'); select register_device('pc-dev-3','test');
select pg_temp.act('4'); select register_device('pc-dev-4','test');

create function pg_temp.sell(p_user text,p_client text,p_item text,p_level int,p_manual bigint) returns jsonb language plpgsql as $$
begin
 perform pg_temp.act(p_user);
 return sp_sync_post_sale('pc-dev-'||p_user,1,pg_temp.id('shop'),null,'2026-09-20',0,0,p_client,
   jsonb_build_array(jsonb_build_object('item_id',pg_temp.id(p_item),'unit_level',p_level,'qty','1','price_kind','retail','discount_paise',0,
     'manual_unit_price_paise',p_manual)),
   jsonb_build_array(jsonb_build_object('amount_paise',p_manual,'mode','cash')),null,'gst_included',false,p_manual);
end $$;
-- Read as the owner (flags are owner/manager-only under RLS).
create function pg_temp.flag(p_client text) returns sale_price_flags language plpgsql as $$
declare r sale_price_flags; c text:=current_setting('request.jwt.claims',true);
begin
 perform pg_temp.act('1');
 select f.* into r from sale_price_flags f join sale_invoices s on s.id=f.sale_invoice_id where s.client_id=p_client;
 perform set_config('request.jwt.claims',c,true);
 return r;
end $$;

-- price_check (asked before the sale)
select pg_temp.act('3');
select is(price_check(pg_temp.id('shop'),pg_temp.id('a'),'retail',1,900),'has_price','staff: an existing price cannot be overridden');
select is(price_check(pg_temp.id('shop'),pg_temp.id('b'),'retail',1,499),'no_price','0088: purchase cost ignored');
select is(price_check(pg_temp.id('shop'),pg_temp.id('b'),'retail',1,500),'no_price','staff: at cost is allowed');
select is(price_check(pg_temp.id('shop'),pg_temp.id('c'),'retail',2,99),'no_price','0088: per-pc cost ignored');
select is(price_check(pg_temp.id('shop'),pg_temp.id('c'),'retail',2,100),'no_price','100 per pc is not below');
select is(price_check(pg_temp.id('shop'),pg_temp.id('d'),'retail',1,1),'no_price','no cost known: nothing to compare');
select pg_temp.act('1');
select is(price_check(pg_temp.id('shop'),pg_temp.id('a'),'retail',1,300),'ok','owner: no cost prompt (0088)');
select ok(not has_function_privilege('anon','price_check(uuid,uuid,text,int,bigint)','execute'),'anon cannot check prices');

-- Staff sales
select throws_like($$select pg_temp.sell('3','s-over','a',1,900)$$,'%DSB_PRICE_OVERRIDE_NOT_PERMITTED%','staff cannot type over an existing price');
select is(price_check(pg_temp.id('shop'),pg_temp.id('b'),'retail',1,1),'ok','0088: staff may type any price on an unpriced item');
select is(price_check(pg_temp.id('shop'),pg_temp.id('c'),'retail',2,1),'ok','0088: any per-pc price allowed');
-- 0089: staff cannot sell an item with no sale price at all.
select throws_like($$select pg_temp.sell('3','s-ok','b',1,600)$$,'%DSB_NO_SALE_PRICE%','0089: staff cannot sell an unpriced item');
select is((select count(*) from sale_invoices where client_id='s-ok'),0::bigint,'0089: refused staff sale writes nothing');
select pg_temp.act('3');
select is(price_check(pg_temp.id('shop'),pg_temp.id('b'),'retail',1,600),'no_price','0089: staff price check says no price');
-- Flags made before 0089 (staff typed prices) stay verifiable: the owner rings the sales up and the old flags are seeded.
select lives_ok($$select pg_temp.sell('1','s-ok','b',1,600)$$,'owner prices an unpriced item');
select lives_ok($$select pg_temp.sell('1','s-pc','c',2,100)$$,'owner prices per pc');
reset role;
insert into sale_price_flags(tenant_id,shop_id,sale_invoice_id,sale_invoice_item_id,item_id,item_name,doc_no,unit_level,price_kind,unit_price_paise,reason,created_by,client_id)
 select s.tenant_id,s.shop_id,s.id,l.id,l.item_id,'x',s.doc_no,l.unit_level,'retail',l.unit_price_paise,'staff_typed_price',
  'e8700000-0000-0000-0000-000000000003'::uuid,s.client_id||':flag:1'
 from sale_invoices s join sale_invoice_items l on l.sale_invoice_id=s.id where s.client_id in ('s-ok','s-pc');
set role authenticated;
select is((pg_temp.flag('s-ok')).unit_price_paise,600::bigint,'legacy flag carries the sold price');

-- Review fixes: a line discount cannot take a staff typed price below cost; no bill discount on it;
-- a later pack-size change does not move the cost (purchase line's own base qty is used).
select is(price_check(pg_temp.id('shop'),pg_temp.id('b'),'retail',1,400),'ok','0088: no cost floor for line discounts');
select throws_like(format($q$select pg_temp.act('3'); select sp_sync_post_sale('pc-dev-3',1,%L,null,'2026-09-20',200,0,'s-billdisc',
  jsonb_build_array(jsonb_build_object('item_id',%L,'unit_level',1,'qty','1','price_kind','retail','discount_paise',0,'manual_unit_price_paise',600)),
  jsonb_build_array(jsonb_build_object('amount_paise',400,'mode','cash')),null,'gst_included',false,400)$q$,pg_temp.id('shop'),pg_temp.id('b')),
  '%DSB_NO_SALE_PRICE%','0089: staff typed price refused before any discount rule');
reset role;
update items set conv1=20 where id=pg_temp.id('c');
set role authenticated;
select pg_temp.act('3');
select is(price_check(pg_temp.id('shop'),pg_temp.id('c'),'retail',2,99),'no_price','0089: staff, unpriced');
select pg_temp.act('1');
select set_item_price(pg_temp.id('d'),pg_temp.id('shop'),'cost_last',1::smallint,800::bigint,'pc-cost-d');
select pg_temp.act('3');
select is(price_check(pg_temp.id('shop'),pg_temp.id('d'),'retail',1,799),'no_price','0089: staff, unpriced (cost irrelevant)');

-- Owner/manager: never blocked; below cost flagged; above cost not flagged
select lives_ok($$select pg_temp.sell('1','o-below','a',1,300)$$,'owner sells below cost');
select is((select count(*) from pg_temp.flag('o-below') where id is not null),0::bigint,'0088: owner low price not flagged');
select lives_ok($$select pg_temp.sell('2','m-below','a',1,300)$$,'manager sells below cost');
select lives_ok($$select pg_temp.sell('2','m-above','a',1,800)$$,'manager typed price above cost');
select is((select count(*) from pg_temp.flag('m-above') where id is not null),0::bigint,'above cost by a manager is not flagged');

-- RLS + no client writes
select pg_temp.act('3');
select is((select count(*) from sale_price_flags),0::bigint,'staff cannot read flags');
select pg_temp.act('1');
select is((select count(*) from sale_price_flags),2::bigint,'owner reads all flags');
select throws_like($$update sale_price_flags set verified_at=now()$$,'%permission denied%','no client update');
select throws_like($$delete from sale_price_flags$$,'%permission denied%','no client delete');

-- Verify rules
select pg_temp.act('3');
select throws_like(format('select verify_price_flag(%L,false,%L)',(pg_temp.flag('s-ok')).id,'v-cash'),'%not permitted%','staff cannot verify');
select pg_temp.act('2');
select is((select count(*) from pg_temp.flag('m-below') where id is not null),0::bigint,'0088: a manager low price makes no flag');
select lives_ok(format('select verify_price_flag(%L,true,%L)',(pg_temp.flag('s-ok')).id,'v-mgr'),'a manager verifies staff flag and saves the price');
select is((select price_paise from item_prices where item_id=pg_temp.id('b') and kind='retail' and unit_level=1 and effective_to is null),600::bigint,'saved as the item price');
select pg_temp.act('1');
select lives_ok(format('select verify_price_flag(%L,false,%L)',(pg_temp.flag('s-pc')).id,'v-own'),'the owner verifies a staff flag');

select * from finish();
rollback;
