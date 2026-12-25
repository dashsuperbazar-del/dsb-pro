begin;
create extension if not exists pgtap with schema extensions;
select plan(64);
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
-- One edit with its own new id and request id, as the app sends it; the key then points at the item that is live.
create function pg_temp.edit(p_key text,p_changes jsonb,p_relabel boolean default false) returns jsonb language plpgsql as $$
declare v_id uuid:=gen_random_uuid(); v_out jsonb; begin
 v_out:=update_item(pg_temp.id(p_key),p_changes,p_relabel,v_id,v_id::text);
 perform set_config('ie.'||p_key||'.was',current_setting('ie.'||p_key),false);
 perform set_config('ie.'||p_key,v_out->>'itemId',false);
 return v_out-'itemId';
end $$;

select has_function('public','update_item',array['uuid','jsonb','boolean','uuid','text'],'update_item exists');
select ok(not has_function_privilege('anon','public.update_item(uuid,jsonb,boolean,uuid,text)','execute'),'anon cannot run it');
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

-- An item nothing refers to: the corrected one takes its place, the wrong one is archived, never changed.
select pg_temp.act('1');
select is(pg_temp.edit('vim','{"unit2":"pcs","conv1":"144"}'),'{"changed":true,"replaced":true,"pricesLeft":0}'::jsonb,'a pack is added to an unused item');
select is(pg_temp.units('vim'),'Vim Bar 5/-|ctn|pcs|-|144|-|288','the unit and size are in, and a minimum of 2 ctn stays 2 ctn');
reset role;
select is((select concat_ws('|',name,unit1,coalesce(unit2,'-'),deleted_at is not null) from items where id=pg_temp.id('vim.was')),'Vim Bar 5/-|ctn|-|t','the wrong item keeps its units and is archived');
set role authenticated;
select throws_like(format($q$select post_purchase(%L,null,'B-1',(now() at time zone 'Asia/Kolkata')::date,0,0,'ie-old',jsonb_build_array(jsonb_build_object('item_id',%L::uuid,'unit_level',1,'qty',24,'unit_price_paise',500)),null)$q$,pg_temp.id('shop'),pg_temp.id('vim.was')),'%item not in tenant%','a bill still naming the wrong item is refused, never read in the new units');
select is(pg_temp.edit('vim','{"conv1":"120"}')->>'replaced','true','a wrong pack size is corrected');
select is(pg_temp.units('vim'),'Vim Bar 5/-|ctn|pcs|-|120|-|240','only the sent field changes; the minimum is still 2 ctn');
select is(pg_temp.edit('salt','{"unit1":"ctn","unit2":"pcs","conv1":24}')->>'replaced','true','a single unit becomes a pack');
select is(pg_temp.units('salt'),'Salt|ctn|pcs|-|24|-|0','pcs is now the small unit');
select is(pg_temp.edit('salt','{"unit1":"pcs","unit2":null,"conv1":null}')->>'replaced','true','and back');
select is(pg_temp.edit('salt','{"unit1":"pc"}')->>'replaced','true','so is a wrong unit name on an item nothing refers to');
select is(pg_temp.edit('salt','{"unit1":"pcs"}')->>'replaced','true','and back again');
select ok(exists(select 1 from audit_log where table_name='items' and row_id=pg_temp.id('vim.was') and action ilike 'update'),'archiving is in the activity log');
-- A lost answer: the same request again finds the same new item.
select set_config('ie.req',gen_random_uuid()::text,false);
select set_config('ie.lost',pg_temp.id('salt')::text,false);
select is(update_item(pg_temp.id('lost'),'{"unit2":"gm","conv1":1000}',false,pg_temp.id('req'),pg_temp.id('req')::text)->>'itemId',current_setting('ie.req'),'the edit makes the new item');
select is(update_item(pg_temp.id('lost'),'{"unit2":"gm","conv1":1000}',false,pg_temp.id('req'),pg_temp.id('req')::text)->>'itemId',current_setting('ie.req'),'the retry is the same item');
select is((select count(*)::int from items where name='Salt' and deleted_at is null),1,'and there is only one Salt');
select throws_like(format('select update_item(%L,%L,false,%L,%L)',pg_temp.id('lost'),'{"unit2":"gm","conv1":500}',gen_random_uuid(),pg_temp.id('req')::text),'%DSB_PAYLOAD_MISMATCH%','a request id is one item');
select throws_like(format('select update_item(%L,%L,false,%L,%L)',pg_temp.id('lost'),'{"unit2":"gm","conv1":500}',pg_temp.id('req'),pg_temp.id('req')::text),'%DSB_PAYLOAD_MISMATCH%already saved with other figures%','the same request with another pack is never answered as saved');
select throws_like(format('select update_item(%L,%L,false,gen_random_uuid(),gen_random_uuid()::text)',pg_temp.id('lost'),'{"unit2":"gm","conv1":500}'),'%DSB_ITEM_NOT_FOUND%','another phone still showing the wrong item cannot correct it again');
select throws_like(format('select update_item(%L,%L)',pg_temp.id('vim'),'{"conv1":"100"}'),'%DSB_INVALID_ITEM%new item id%','other units need an id for the new item');
select set_config('ie.salt',current_setting('ie.req'),false);
select is(pg_temp.edit('salt','{"unit2":null,"conv1":null}')->>'replaced','true','Salt is per pcs again');

-- Names
select throws_like(format('select update_item(%L,%L)',pg_temp.id('vim'),'{"name":" soap "}'),'%DSB_ITEM_NAME_TAKEN%','a name in use is refused');
select is(pg_temp.edit('vim','{"name":"  Vim Bar 5 "}')->>'changed','true','a name is corrected');
select is(pg_temp.id('vim'),pg_temp.id('vim.was'),'a rename keeps the item');
select is((select name from items where id=pg_temp.id('vim')),'Vim Bar 5','and trimmed');
select is(pg_temp.edit('vim','{"name":"VIM Bar 5"}')->>'changed','true','its own name in other letters is allowed');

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
select throws_like(format('select update_item(%L,%L)',pg_temp.id('oil'),'{"unit1":"ctn"}'),'%DSB_ITEM_RELABEL%','24 pcs on a waiting bill never read 24 ctn without a yes');
select is(pg_temp.edit('oil','{"unit1":"ctn","unit2":"pcs","conv1":24}')->>'replaced','true','another pack makes a new item');
reset role;
select is((select i.unit1||'|'||(i.deleted_at is not null) from purchase_draft_lines l join items i on i.id=l.item_id where l.tenant_id=pg_temp.id('tenant')),'pcs|true','the waiting line still names the archived item in pcs: the app asks for the item');
set role authenticated;

-- A price or a barcode belongs to its unit
select set_item_price(pg_temp.id('salt'),pg_temp.id('shop'),'retail',1::smallint,500,'ie-price');
select throws_like(format('select update_item(%L,%L)',pg_temp.id('salt'),'{"unit1":"ctn"}'),'%DSB_ITEM_RELABEL%','a piece price never becomes a carton price without a yes');
reset role;
insert into item_barcodes(tenant_id,item_id,barcode,unit_level,client_id,created_by) values
 (pg_temp.id('tenant'),pg_temp.id('salt'),'8901234567890',1,'ie-code','a1060000-0000-0000-0000-000000000001');
insert into item_aliases(tenant_id,item_id,alias,client_id,created_by) values
 (pg_temp.id('tenant'),pg_temp.id('salt'),'namak','ie-alias','a1060000-0000-0000-0000-000000000001');
set role authenticated;
select throws_like(format('select update_item(%L,%L,false,gen_random_uuid(),gen_random_uuid()::text)',pg_temp.id('salt'),'{"unit1":"ctn","unit2":"box","conv1":24}'),'%DSB_ITEM_IN_USE%barcode 8901234567890%','a barcode whose unit is gone refuses the edit');
select is((select deleted_at from items where id=pg_temp.id('salt')),null,'and nothing was archived by it');
reset role;
update items set min_stock=48 where id=pg_temp.id('salt');
insert into item_prices(tenant_id,item_id,shop_id,kind,unit_level,price_paise,client_id,created_by) values
 (pg_temp.id('tenant'),pg_temp.id('salt'),pg_temp.id('shop'),'cost_last',1,400,'ie-cost','a1060000-0000-0000-0000-000000000001');
insert into storefront_items(tenant_id,shop_id,item_id,published,client_id,created_by) values
 (pg_temp.id('tenant'),pg_temp.id('shop'),pg_temp.id('salt'),true,'ie-list','a1060000-0000-0000-0000-000000000001');
set role authenticated;
select is(pg_temp.edit('salt','{"unit1":"ctn","unit2":"PCS","conv1":24}'),'{"changed":true,"replaced":true,"pricesLeft":1}'::jsonb,'a priced item is replaced too, and the answer says a price stays behind');
select is((select count(*)::int from item_prices where item_id=pg_temp.id('salt') and deleted_at is null),0,'the new item has no price: ₹5 per pcs is never ₹5 per ctn');
select is((select unit_level::int from item_barcodes where barcode='8901234567890' and item_id=pg_temp.id('salt')),2,'the barcode goes to the unit of the same name');
select is((select item_id from item_aliases where alias='namak' and tenant_id=pg_temp.id('tenant')),pg_temp.id('salt'),'and the names learned for it move along');
select is(pg_temp.units('salt'),'Salt|ctn|PCS|-|24|-|48','a minimum of 48 pcs stays 48 pcs under a carton');
select is(update_item(pg_temp.id('salt.was'),'{"unit1":"ctn","unit2":"PCS","conv1":24}',false,pg_temp.id('salt'),pg_temp.id('salt')::text)->>'pricesLeft','1','a retry says it too');
reset role;
select is((select item_id from storefront_items where client_id='ie-list'),pg_temp.id('salt'),'its online shop listing moves along');
set role authenticated;

-- Used items: the pack is fixed, a unit's name needs a clear yes, the item's name is free.
reset role;
insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id,created_by)
 values(pg_temp.id('tenant'),pg_temp.id('shop'),pg_temp.id('soap'),'ADJUSTMENT',gen_random_uuid(),60,'ie-open','a1060000-0000-0000-0000-000000000001');
set role authenticated;
select pg_temp.act('1');
select throws_like(format('select update_item(%L,%L)',pg_temp.id('soap'),'{"conv1":"10"}'),'%DSB_ITEM_IN_USE%','the pack size of a used item is fixed');
select throws_like(format('select update_item(%L,%L)',pg_temp.id('soap'),'{"unit3":"gm","conv2":"100"}'),'%DSB_ITEM_IN_USE%','no smaller unit under a used item');
select throws_like(format('select update_item(%L,%L,true,gen_random_uuid(),gen_random_uuid()::text)',pg_temp.id('soap'),'{"conv1":"10"}'),'%DSB_ITEM_IN_USE%','the yes for a unit name does not open the pack');
select throws_like(format('select update_item(%L,%L)',pg_temp.id('soap'),'{"unit1":"ctn"}'),'%DSB_ITEM_RELABEL%','a new unit name on a used item asks first');
select is(pg_temp.units('soap'),'Soap|box|pcs|-|12|-|0','nothing was changed by the refusals');
select is(pg_temp.edit('soap','{"unit1":"ctn"}',true),'{"changed":true,"replaced":false,"pricesLeft":0}'::jsonb,'after the yes it is renamed, the same item');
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
