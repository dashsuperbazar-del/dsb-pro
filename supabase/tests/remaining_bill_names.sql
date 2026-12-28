begin;
create extension if not exists pgtap with schema extensions;
select plan(40);
insert into auth.users(id) values
 ('a1000000-0000-0000-0000-000000000001'),('a1000000-0000-0000-0000-000000000002'),('a1000000-0000-0000-0000-000000000003'),('a1000000-0000-0000-0000-000000000004');
create function pg_temp.act(p_user text) returns void language sql as
 $$ select set_config('request.jwt.claims',json_build_object('sub','a1000000-0000-0000-0000-00000000000'||p_user,'role','authenticated')::text,true) $$;
create function pg_temp.ai(p_key text) returns void language sql as
 $$ select set_config('request.jwt.claims','{"role":"anon"}',true), set_config('request.headers',json_build_object('x-dsb-ai-key',p_key)::text,true) $$;
create function pg_temp.id(p_key text) returns uuid language sql as $$ select current_setting('ai.'||p_key)::uuid $$;
grant execute on function pg_temp.ai(text) to anon; grant execute on function pg_temp.id(text) to anon;

set role authenticated;
select pg_temp.act('1');
select create_tenant('AI Co','ai-co','AI Shop','ai-tenant');
select set_config('ai.tenant',current_tenant_id()::text,false);
select set_config('ai.shop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
insert into items(tenant_id,name,unit1,client_id) values (current_tenant_id(),'Sugar','kg','ai-sugar');
select set_config('ai.item',(select id::text from items where client_id='ai-sugar'),false);
insert into parties(tenant_id,name,client_id) values (current_tenant_id(),'Ram Traders','ai-ram');
select set_config('ai.party',(select id::text from parties where client_id='ai-ram'),false);
insert into parties(tenant_id,name,client_id) values (current_tenant_id(),'Shyam Stores','ai-shyam');
select set_config('ai.party2',(select id::text from parties where client_id='ai-shyam'),false);
-- other tenant
select pg_temp.act('3');
select create_tenant('Other Co','other-co','Other Shop','ai-other');
select set_config('ai.oshop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
insert into items(tenant_id,name,unit1,client_id) values (current_tenant_id(),'Sugar Secret','kg','ai-osugar');
insert into parties(tenant_id,name,client_id) values (current_tenant_id(),'Other Party','ai-op');
select set_config('ai.oparty',(select id::text from parties where client_id='ai-op'),false);
select set_config('ai.oitem',(select id::text from items where client_id='ai-osugar'),false);
reset role;
insert into tenant_users(tenant_id,user_id,role,shop_ids,status,client_id) values
 (pg_temp.id('tenant'),'a1000000-0000-0000-0000-000000000002','manager',array[pg_temp.id('shop')],'active','ai-mgr');
insert into tenant_users(tenant_id,user_id,role,shop_ids,status,client_id) values
 (pg_temp.id('tenant'),'a1000000-0000-0000-0000-000000000004','cashier',array[pg_temp.id('shop')],'active','ai-staff');
set role authenticated;



select pg_temp.act('1');
select set_config('ai.k',(create_ai_key(pg_temp.id('shop'))->>'key'),false);
select set_config('ai.a',encode('\x89504e470d0a1a0a0000000d49484452'::bytea,'base64'),false);
select set_config('ai.b',encode('\xffd8ffe000104a464946'::bytea,'base64'),false);
select set_config('ai.c',encode('\xffd8ffe000104a464947'::bytea,'base64'),false);
create function pg_temp.pg(p_mime text,p_key text) returns jsonb language sql as $$ select jsonb_build_object('mime',p_mime,'data',current_setting('ai.'||p_key)) $$;
create function pg_temp.line() returns jsonb language sql as
 $$ select jsonb_build_array(jsonb_build_object('item_id',current_setting('ai.item'),'qty',1,'unit_price_paise',100)) $$;
grant execute on function pg_temp.line() to anon;

create function pg_temp.d(p_key text) returns purchase_drafts language sql as $$ select d from purchase_drafts d where id=pg_temp.id(p_key) $$;

-- Sending with the supplier and the names
select set_config('ai.s',send_bill_scan_about(pg_temp.id('shop'),'n1',jsonb_build_array(pg_temp.pg('image/png','a')),
  jsonb_build_object('supplier_id',current_setting('ai.party'),'supplier_name','ignored','note','  toy 20 wala, teddy 80 wala '))->>'id',false);
select is((select (d).status||'|'||(d).scan_supplier_id||'|'||coalesce((d).scan_supplier_name,'-')||'|'||(d).scan_note from pg_temp.d('s') d),
  'scan|'||current_setting('ai.party')||'|-|toy 20 wala, teddy 80 wala','a bill is sent with its supplier and names; a picked supplier needs no typed name');
select is(send_bill_scan_about(pg_temp.id('shop'),'n2',jsonb_build_array(pg_temp.pg('image/png','a')),jsonb_build_object('supplier_id',current_setting('ai.party2')))->>'match','photo','the photo of another bill is refused');
select is((select (d).scan_supplier_id from pg_temp.d('s') d),pg_temp.id('party'),'and that bill keeps its supplier');
select throws_like($$select send_bill_scan_about(pg_temp.id('shop'),'n3',jsonb_build_array(pg_temp.pg('image/jpeg','b')),jsonb_build_object('supplier_id',current_setting('ai.oparty')))$$,'%no longer in your list%','another tenant''s supplier is refused');
select is((select count(*) from purchase_drafts where tenant_id=pg_temp.id('tenant')),1::bigint,'and nothing is left half sent');
select throws_like($$select set_bill_scan_about(pg_temp.id('s'),jsonb_build_object('note',repeat('x',1001)))$$,'%up to 1000%','the names have a limit');
select set_config('ai.u',send_bill_scan(pg_temp.id('shop'),'old',jsonb_build_array(pg_temp.pg('image/jpeg','b')))->>'id',false);
select is((select (d).status||coalesce((d).scan_note,'') from pg_temp.d('u') d),'scan','a phone on the old app still sends, with nothing said');
select pg_temp.act('4');
select throws_like($$select set_bill_scan_about(pg_temp.id('s'),'{}')$$,'%not permitted%','staff cannot change it');
select throws_like($$select send_bill_scan_about(pg_temp.id('shop'),'n4',jsonb_build_array(pg_temp.pg('image/jpeg','c')),'{}')$$,'%not permitted%','nor send one');
select pg_temp.act('3');
select throws_like($$select set_bill_scan_about(pg_temp.id('s'),'{}')$$,'%draft not found%','nor can another tenant');

-- The reader gets them
create function pg_temp.waiting(p_key text) returns jsonb language sql as $$ select e from jsonb_array_elements(ai_scans()) e where e->>'id'=current_setting('ai.'||p_key) $$;
grant execute on function pg_temp.waiting(text) to anon;
reset role; set role anon;
select pg_temp.ai(current_setting('ai.k'));
select is(pg_temp.waiting('s')->>'supplier','Ram Traders','the reader is told who the bill is from');
select is(pg_temp.waiting('s')->>'note','toy 20 wala, teddy 80 wala','and the names');
select throws_like($$select set_bill_scan_about(current_setting('ai.s')::uuid,'{}')$$,'%permission denied%','but cannot change them');

-- Not readable, then answered: it waits again
select ai_scan_problem(pg_temp.id('u'),'Names not clear');
select is(jsonb_array_length(ai_scans()),1,'an unreadable bill is not offered');
reset role; set role authenticated;
select pg_temp.act('1');
select lives_ok($$select set_bill_scan_about(pg_temp.id('u'),jsonb_build_object('supplier_name',' Titly ','note','toy'))$$,'the owner answers it');
select lives_ok($$select set_bill_scan_about(pg_temp.id('u'),'{"note":"toy"}')$$,'names alone are saved');
select is((select (d).scan_supplier_name||':'||(d).scan_note from pg_temp.d('u') d),'Titly:toy','the supplier said before stays');
select lives_ok($$select set_bill_scan_about(pg_temp.id('u'),'{"supplier_name":"Titly"}')$$,'a supplier alone is saved');
select is((select (d).scan_supplier_name||':'||(d).scan_note from pg_temp.d('u') d),'Titly:toy','the names said before stay');
select is((select (d).scan_supplier_name||coalesce((d).scan_problem,'') from pg_temp.d('u') d),'Titly','the problem is gone, a new supplier is kept by name');
reset role; set role anon;
select pg_temp.ai(current_setting('ai.k'));
select is(jsonb_array_length(ai_scans()),2,'and it is offered to be read again');

-- Names given while the bill was being read
select alike(ai_draft_upsert(jsonb_build_object('id',current_setting('ai.s'),'scan_note','toy 20 wala','lines',pg_temp.line()))->>'error','%changed the names%teddy 80 wala%','a reading that missed the newer names is refused, and told them');
select is(pg_temp.waiting('s')->>'note','toy 20 wala, teddy 80 wala','the bill still waits');
select alike(ai_draft_upsert(jsonb_build_object('id',current_setting('ai.s'),'scan_note',null,'lines',pg_temp.line()))->>'error','%changed the names%','a reading from before any names too');

-- Reading: the owner's supplier stands, an unclear name is a line, not a refusal
select is(ai_draft_upsert(jsonb_build_object('id',current_setting('ai.s'),'scan_note','toy 20 wala, teddy 80 wala','supplier_id',current_setting('ai.party2'),'proposed_supplier_name','Shyam','printed_total_paise',560000,'lines',jsonb_build_array(
   jsonb_build_object('item_id',current_setting('ai.item'),'flags',jsonb_build_array('name_unclear'),'source_text','TAARAA toy 20-00','qty',20,'unit_price_paise',14000,'printed_line_total_paise',280000,'strip',jsonb_build_object('page',1,'top',14.5,'bottom',19,'junk',repeat('x',5000))),
   jsonb_build_object('flags',jsonb_build_array('name_unclear','qty_from_amount'),'source_text','TAAY toy 80-00','qty',20,'unit_price_paise',14000,'printed_line_total_paise',280000,'strip',jsonb_build_object('page',1,'top',24,'bottom',19)))))->>'version','2','a bill with two unclear names is filled');
select alike(ai_draft_upsert(jsonb_build_object('id',current_setting('ai.u'),'scan_note','toy','lines',jsonb_build_array(jsonb_build_object('qty',1,'unit_price_paise',100))))->>'error','%DSB_AI_INVALID: line 1 has no item name%','a line with no name must say so');
select alike(ai_draft_upsert(jsonb_build_object('id',current_setting('ai.u'),'lines',pg_temp.line()))->>'error','%changed the names%','a reading that does not say which names it used is refused');
select is(ai_draft_upsert(jsonb_build_object('id',current_setting('ai.u'),'scan_note',E' toy\n','supplier_id',current_setting('ai.party2'),'lines',pg_temp.line()))->>'version','2','the second bill is filled: spacing is no difference');
select set_config('ai.n',ai_draft_upsert(jsonb_build_object('client_id','none','lines',pg_temp.line()))->>'id',false);
select isnt(current_setting('ai.n'),'','a bill with no supplier on it is no refusal either');
reset role; set role authenticated;
select pg_temp.act('1');
select is((select (d).supplier_id from pg_temp.d('s') d),pg_temp.id('party'),'the supplier the owner picked beats the one that was read');
select is((select coalesce((d).supplier_id::text,'none')||':'||(d).proposed_supplier_name from pg_temp.d('u') d),'none:Titly','a supplier typed by the owner is never swapped for a near match');
select is((select jsonb_agg(jsonb_build_object('i',item_id,'g',proposed_item->>'guess_item_id','s',photo_strip) order by line_no) from purchase_draft_lines where draft_id=pg_temp.id('s') and draft_version=2),
  jsonb_build_array(jsonb_build_object('i',null,'g',current_setting('ai.item'),'s',jsonb_build_object('page',1,'top',14.5,'bottom',19)),jsonb_build_object('i',null,'g',null,'s',null)),
  'an unclear name never carries an item, only a guess; an upside-down strip is left out');
select throws_like($$select set_bill_scan_about(pg_temp.id('s'),'{"note":"late"}')$$,'%has just been read%','names said after the reading are refused, not lost in silence');
select is(send_bill_scan_about(pg_temp.id('shop'),'n1',jsonb_build_array(pg_temp.pg('image/png','a')),'{"note":"late"}')->>'status','ai_draft','a late retry of the send says it was read');

reset role;
update parties set deleted_at=1 where id=pg_temp.id('party');
set role anon;
select pg_temp.ai(current_setting('ai.k'));
select is(ai_draft_upsert(jsonb_build_object('id',current_setting('ai.s'),'supplier_id',current_setting('ai.party2'),'lines',pg_temp.line()))->>'version','3','a picked supplier that was deleted since does not block the bill');
reset role;
select is((select (d).supplier_id from pg_temp.d('s') d),pg_temp.id('party2'),'the one that was read is used then');
update parties set deleted_at=null where id=pg_temp.id('party');
set role authenticated;
select pg_temp.act('1');
-- The picked supplier was merged into another before the bill was read
select set_config('ai.m',send_bill_scan_about(pg_temp.id('shop'),'n5',jsonb_build_array(pg_temp.pg('image/jpeg','c')),jsonb_build_object('supplier_id',current_setting('ai.party')))->>'id',false);
select merge_parties(pg_temp.id('party'),pg_temp.id('party2'),'ai-merge');
reset role; set role anon;
select pg_temp.ai(current_setting('ai.k'));
select is(pg_temp.waiting('m')->>'supplier','Shyam Stores','a supplier merged since is the one it was merged into');
select is(ai_draft_upsert(jsonb_build_object('id',current_setting('ai.m'),'proposed_supplier_name','Ram','lines',pg_temp.line()))->>'version','2','that bill is filled');
reset role;
select is((select (d).supplier_id from pg_temp.d('m') d),pg_temp.id('party2'),'for the supplier it was merged into');
select ok(not has_function_privilege('anon','set_bill_scan_about(uuid,jsonb)','execute') and not has_function_privilege('anon','send_bill_scan_about(uuid,text,jsonb,jsonb)','execute')
  and not has_function_privilege('authenticated','ai_draft_upsert(jsonb)','execute') and not has_function_privilege('authenticated','dsb_photo_strip_ok(jsonb)','execute'),'each side only has its own functions');
select * from finish();
rollback;
