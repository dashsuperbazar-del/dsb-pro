begin;
create extension if not exists pgtap with schema extensions;
select plan(44);
insert into auth.users(id) values
 ('a1060000-0000-0000-0000-000000000001'),('a1060000-0000-0000-0000-000000000002'),
 ('a1060000-0000-0000-0000-000000000003'),('a1060000-0000-0000-0000-000000000004');
create function pg_temp.act(p_user text) returns void language sql as
 $$ select set_config('request.jwt.claims',json_build_object('sub','a1060000-0000-0000-0000-00000000000'||p_user,'role','authenticated')::text,true) $$;
create function pg_temp.id(p_key text) returns uuid language sql as $$ select current_setting('ie.'||p_key)::uuid $$;
create function pg_temp.units(p_key text) returns text language sql as
 $$ select concat_ws('|',name,unit1,coalesce(unit2,'-'),coalesce(unit3,'-'),coalesce(trim_scale(conv1)::text,'-'),coalesce(trim_scale(conv2)::text,'-'),trim_scale(min_stock)) from items where id=pg_temp.id(p_key) $$;
create function pg_temp.item(p_key text,p_name text,p_u1 text,p_u2 text default null,p_c1 numeric default null) returns void language plpgsql as $$
declare v_id uuid:=gen_random_uuid(); begin
 perform create_item_v2(v_id,v_id::text,jsonb_build_object('name',p_name,'unit1',p_u1,'unit2',p_u2,'conv1',p_c1));
 perform set_config('ie.'||p_key,v_id::text,false);
end $$;

select has_function('public','update_item',array['uuid','jsonb','boolean'],'update_item exists');
select ok(not has_function_privilege('anon','public.update_item(uuid,jsonb,boolean)','execute'),'anon cannot run it');
select has_trigger('public','items','items_edit_guard','direct writes are guarded');

set role authenticated;
select pg_temp.act('1');
select create_tenant('Edit Co','edit-co','Edit Shop','ie-tenant');
select set_config('ie.tenant',current_tenant_id()::text,false);
select set_config('ie.shop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
select pg_temp.item('vim','Vim Bar 5/-','ctn');
select pg_temp.item('soap','Soap','box','pcs',12);
select pg_temp.item('salt','Salt','pcs');
select pg_temp.act('3');
select create_tenant('Other Edit','other-edit','Other Shop','ie-other');
select pg_temp.item('theirs','Theirs','kg');
reset role;
insert into tenant_users(tenant_id,user_id,role,shop_ids,status,client_id) values
 (pg_temp.id('tenant'),'a1060000-0000-0000-0000-000000000002','manager',array[pg_temp.id('shop')],'active','ie-mgr'),
 (pg_temp.id('tenant'),'a1060000-0000-0000-0000-000000000004','cashier',array[pg_temp.id('shop')],'active','ie-staff');
update items set min_stock=2 where id=pg_temp.id('vim');
set role authenticated;

-- An item nothing was ever counted in: anything can be corrected.
select pg_temp.act('1');
select is(update_item(pg_temp.id('vim'),'{"unit2":"pcs","conv1":"144"}')->>'changed','true','a pack is added to an unused item');
select is(pg_temp.units('vim'),'Vim Bar 5/-|ctn|pcs|-|144|-|288','the unit and size are in, and a minimum of 2 ctn stays 2 ctn');
select is(update_item(pg_temp.id('vim'),'{"unit2":"pcs","conv1":"144"}')->>'changed','false','the same edit again changes nothing (a lost answer is safe)');
select is(update_item(pg_temp.id('vim'),'{"conv1":"120"}')->>'changed','true','a wrong pack size is corrected');
select is(pg_temp.units('vim'),'Vim Bar 5/-|ctn|pcs|-|120|-|288','only the sent field changes; the minimum is already in pcs');
select is(update_item(pg_temp.id('salt'),'{"unit1":"ctn","unit2":"pcs","conv1":24}')->>'changed','true','a single unit becomes a pack');
select is(pg_temp.units('salt'),'Salt|ctn|pcs|-|24|-|0','pcs is now the small unit');
select is(update_item(pg_temp.id('salt'),'{"unit1":"pcs","unit2":null,"conv1":null}')->>'changed','true','and back');
select ok(exists(select 1 from audit_log where table_name='items' and row_id=pg_temp.id('vim') and action ilike 'update'),'the edit is in the activity log');

-- Names
select throws_like(format('select update_item(%L,%L)',pg_temp.id('vim'),'{"name":" soap "}'),'%DSB_ITEM_NAME_TAKEN%','a name in use is refused');
select is(update_item(pg_temp.id('vim'),'{"name":"  Vim Bar 5 "}')->>'changed','true','a name is corrected');
select is((select name from items where id=pg_temp.id('vim')),'Vim Bar 5','and trimmed');
select is(update_item(pg_temp.id('vim'),'{"name":"VIM Bar 5"}')->>'changed','true','its own name in other letters is allowed');

-- Bad input
select throws_like(format('select update_item(%L,%L)',pg_temp.id('vim'),'{"name":" "}'),'%DSB_INVALID_ITEM%','an empty name is refused');
select throws_like(format('select update_item(%L,%L)',pg_temp.id('vim'),'{"conv1":"0"}'),'%DSB_INVALID_ITEM%','a pack of 0 is refused');
select throws_like(format('select update_item(%L,%L)',pg_temp.id('vim'),'{"conv1":"NaN"}'),'%DSB_INVALID_ITEM%','NaN is refused');
select throws_like(format('select update_item(%L,%L)',pg_temp.id('vim'),'{"unit2":null}'),'%DSB_INVALID_ITEM%','a size without its unit is refused');
select throws_like(format('select update_item(%L,%L)',pg_temp.id('salt'),'{"unit3":"pc","conv2":5}'),'%DSB_INVALID_ITEM%','a piece without a small unit is refused');
select throws_like(format('select update_item(%L,%L)',pg_temp.id('vim'),'{"tax_rate_bp":5}'),'%DSB_INVALID_ITEM%','other fields are refused, not ignored');
select throws_like(format('select update_item(%L,%L)',pg_temp.id('vim'),'{}'),'%DSB_INVALID_ITEM%','an empty edit is refused');

-- A waiting AI bill was read in the item's units
select pg_temp.item('oil','Oil','pcs');
reset role;
insert into ai_keys(id,tenant_id,shop_id,key_hash,expires_at,created_by,client_id) values
 ('a1060000-0000-0000-0000-0000000000aa',pg_temp.id('tenant'),pg_temp.id('shop'),repeat('a',64),now()+interval '1 day','a1060000-0000-0000-0000-000000000001','ie-key');
insert into purchase_drafts(id,tenant_id,shop_id,status,version,ai_key_id,client_id) values
 ('a1060000-0000-0000-0000-0000000000dd',pg_temp.id('tenant'),pg_temp.id('shop'),'ai_draft',2,'a1060000-0000-0000-0000-0000000000aa','ie-draft');
insert into purchase_draft_lines(tenant_id,draft_id,draft_version,line_no,item_id,unit_level,qty,unit_price_paise) values
 (pg_temp.id('tenant'),'a1060000-0000-0000-0000-0000000000dd',2,1,pg_temp.id('oil'),1,24,500);
set role authenticated;
select throws_like(format('select update_item(%L,%L)',pg_temp.id('oil'),'{"unit1":"ctn","unit2":"pcs","conv1":24}'),'%DSB_ITEM_IN_USE%waiting AI bill per pcs%','24 pcs on a waiting bill never become 24 ctn');
select is(update_item(pg_temp.id('oil'),'{"unit2":"ml","conv1":500}')->>'changed','true','a unit below the one it was read in is fine');
reset role;
update purchase_drafts set version=3 where id='a1060000-0000-0000-0000-0000000000dd';
set role authenticated;
select is(update_item(pg_temp.id('oil'),'{"unit1":"box","unit2":"pcs","conv1":24}')->>'changed','true','a line of an older reading does not hold the item');
-- A price or barcode belongs to its unit
select set_item_price(pg_temp.id('salt'),pg_temp.id('shop'),'retail',1::smallint,500,'ie-price');
select throws_like(format('select update_item(%L,%L)',pg_temp.id('salt'),'{"unit1":"ctn","unit2":"pcs","conv1":24}'),'%DSB_ITEM_IN_USE%per pcs%','a piece price never becomes a carton price');
select is(update_item(pg_temp.id('salt'),'{"unit2":"gm","conv1":1000}')->>'changed','true','a unit below the priced one is fine');

-- Used items: the pack is fixed, a unit's name needs a clear yes, the item's name is free.
reset role;
insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id,created_by)
 values(pg_temp.id('tenant'),pg_temp.id('shop'),pg_temp.id('soap'),'ADJUSTMENT',gen_random_uuid(),60,'ie-open','a1060000-0000-0000-0000-000000000001');
set role authenticated;
select pg_temp.act('1');
select throws_like(format('select update_item(%L,%L)',pg_temp.id('soap'),'{"conv1":"10"}'),'%DSB_ITEM_IN_USE%','the pack size of a used item is fixed');
select throws_like(format('select update_item(%L,%L)',pg_temp.id('soap'),'{"unit3":"gm","conv2":"100"}'),'%DSB_ITEM_IN_USE%','no smaller unit under a used item');
select throws_like(format('select update_item(%L,%L,true)',pg_temp.id('soap'),'{"conv1":"10"}'),'%DSB_ITEM_IN_USE%','the yes for a unit name does not open the pack');
select throws_like(format('select update_item(%L,%L)',pg_temp.id('soap'),'{"unit1":"ctn"}'),'%DSB_ITEM_RELABEL%','a new unit name on a used item asks first');
select is(pg_temp.units('soap'),'Soap|box|pcs|-|12|-|0','nothing was changed by the refusals');
select is(update_item(pg_temp.id('soap'),'{"unit1":"ctn"}',true)->>'changed','true','after the yes it is renamed');
select is((select sum(qty_base)::int from stock_movements where item_id=pg_temp.id('soap')),60,'the stock ledger is untouched');
select is(update_item(pg_temp.id('soap'),'{"name":"Soap Blue"}')->>'changed','true','the name of a used item can change');

-- Who
select pg_temp.act('2');
select is(update_item(pg_temp.id('vim'),'{"name":"Vim Bar"}')->>'changed','true','a manager can edit');
select throws_like(format('select update_item(%L,%L)',pg_temp.id('theirs'),'{"name":"Mine"}'),'%DSB_ITEM_NOT_FOUND%','another business''s item is not found');
select pg_temp.act('4');
select throws_like(format('select update_item(%L,%L)',pg_temp.id('vim'),'{"name":"X"}'),'%not permitted%','a cashier cannot edit');

-- Direct writes
select pg_temp.act('1');
select throws_like(format('update items set conv1=10 where id=%L',pg_temp.id('soap')),'%DSB_ITEM_EDIT%','a direct pack change is refused');
select throws_like(format('update items set name=%L where id=%L','X',pg_temp.id('soap')),'%DSB_ITEM_EDIT%','a direct rename is refused');
select lives_ok(format('update items set min_stock=5 where id=%L',pg_temp.id('soap')),'minimum stock still saves directly');
select lives_ok(format('update items set image_path=%L,name=name where id=%L','a/b.webp',pg_temp.id('soap')),'a photo still saves directly');
reset role;
update items set deleted_at=1 where id=pg_temp.id('vim');
set role authenticated;
select throws_like(format('select update_item(%L,%L)',pg_temp.id('vim'),'{"name":"Y"}'),'%DSB_ITEM_NOT_FOUND%','a deleted item is not edited');
select * from finish();
rollback;
