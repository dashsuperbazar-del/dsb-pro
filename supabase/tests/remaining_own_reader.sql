begin;
create extension if not exists pgtap with schema extensions;
select plan(48);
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
insert into items(tenant_id,name,unit1,unit2,conv1,client_id) values (current_tenant_id(),'Tea','ctn','pkt',20,'ai-tea');
select set_config('ai.tea',(select id::text from items where client_id='ai-tea'),false);
create function pg_temp.read(p_note text,p_lines jsonb,p_version int default 1) returns jsonb language sql as $$ select jsonb_build_object('scan_note',p_note,'version',p_version,'printed_total_paise',87000,
 'supplier_id',current_setting('ai.party'),'bill_no','77','ai_note','Date not read','lines',p_lines) $$;
create function pg_temp.said(p_text text,p_item text,p_amount bigint,p_qty numeric default 1,p_flags text default '[]') returns jsonb language sql as
 $$ select jsonb_build_object('source_text',p_text,'item_id',current_setting('ai.'||p_item,true),'qty',p_qty,'unit_price_paise',0,'printed_line_total_paise',p_amount,'flags',p_flags::jsonb) $$;

-- Who may call what
select ok(has_function_privilege('authenticated','public.'||f,'execute') and not has_function_privilege('anon','public.'||f,'execute'),'signed-in only: '||f)
 from unnest(array['fill_bill_scan(uuid,jsonb)','leave_bill_to_claude(uuid)','bill_reader_memory(uuid)']) f;
select ok(not has_function_privilege('authenticated','public.'||f,'execute') and not has_function_privilege('anon','public.'||f,'execute'),'nobody outside: '||f)
 from unnest(array['dsb_draft_lines(uuid,uuid,int,jsonb)','dsb_photo_strip_more(jsonb)']) f;
select ok(has_function_privilege('anon','ai_draft_upsert(jsonb)','execute') and not has_function_privilege('authenticated','ai_draft_upsert(jsonb)','execute'),'Claude''s way in stays as it was');

-- The app reads a waiting bill
select set_config('ai.s',send_bill_scan_about(pg_temp.id('shop'),'n1',jsonb_build_array(pg_temp.pg('image/png','a')),'{"note":"tea, sugar"}')->>'id',false);
select pg_temp.act('4');
select throws_like($$select fill_bill_scan(pg_temp.id('s'),pg_temp.read('tea, sugar',jsonb_build_array(pg_temp.said('x','tea',100))))$$,'%not permitted%','staff cannot fill it');
select throws_like($$select bill_reader_memory(pg_temp.id('shop'))$$,'%not permitted%','nor see what was paid');
select pg_temp.act('3');
select throws_like($$select fill_bill_scan(pg_temp.id('s'),pg_temp.read('tea, sugar',jsonb_build_array(pg_temp.said('x','tea',100))))$$,'%draft not found%','nor another shop''s owner');
select throws_like($$select bill_reader_memory(pg_temp.id('shop'))$$,'%shop%','who sees nothing of this shop');
select throws_like($$select leave_bill_to_claude(pg_temp.id('s'))$$,'%draft not found%','and moves nothing');
select pg_temp.act('2');
select throws_like($$select fill_bill_scan(pg_temp.id('s'),pg_temp.read('tea',jsonb_build_array(pg_temp.said('x','tea',100))))$$,'%DSB_SCAN_CHANGED%','names changed meanwhile: read again');
-- The items are looked for among what the supplier sold before: said on another phone meanwhile, the bill is read again.
select set_bill_scan_about(pg_temp.id('s'),jsonb_build_object('supplier_id',current_setting('ai.party2')));
select throws_like($$select fill_bill_scan(pg_temp.id('s'),pg_temp.read('tea, sugar',jsonb_build_array(pg_temp.said('x','tea',100))))$$,'%DSB_SCAN_CHANGED%','so does a supplier said meanwhile');
select set_bill_scan_about(pg_temp.id('s'),'{"supplier_name":"New One"}');
select throws_like($$select fill_bill_scan(pg_temp.id('s'),pg_temp.read('tea, sugar',jsonb_build_array(pg_temp.said('x','tea',100)))||jsonb_build_object('scan_supplier_id',current_setting('ai.party2')))$$,'%DSB_SCAN_CHANGED%','or one changed to a new name');
select throws_like($$select fill_bill_scan(pg_temp.id('s'),pg_temp.read('tea, sugar',jsonb_build_array(pg_temp.said('x','oitem',100)))||'{"scan_supplier_name":" New One "}')$$,'%item not found%','read with the one that is there it goes on');
select set_bill_scan_about(pg_temp.id('s'),'{"supplier_id":null}');
select throws_like($$select fill_bill_scan(pg_temp.id('s'),pg_temp.read('tea, sugar','[]'))$$,'%1 to 200 lines%','nothing read is no draft');
select throws_like($$select fill_bill_scan(pg_temp.id('s'),pg_temp.read('tea, sugar',jsonb_build_array(pg_temp.said('x','oitem',100))))$$,'%item not found%','another shop''s item is refused');
select throws_like($$select fill_bill_scan(pg_temp.id('s'),pg_temp.read('tea, sugar',jsonb_build_array(pg_temp.said('x','tea',100)))||jsonb_build_object('bill_date',(shop_business_date(pg_temp.id('shop'))+1)::text))$$,'%future%','tomorrow''s date is refused');
select throws_like($$select fill_bill_scan(pg_temp.id('s'),pg_temp.read('tea, sugar',jsonb_build_array(pg_temp.said('x','tea',100)),2))$$,'%DSB_SCAN_READ%','a reading of another version is refused');
select throws_like($$select fill_bill_scan(pg_temp.id('s'),pg_temp.read('tea, sugar',jsonb_build_array(pg_temp.said('x','tea',100)))-'version')$$,'%DSB_SCAN_READ%','or of none');
select is((select (d).status||(d).version from pg_temp.d('s') d),'scan1','after every refusal it still waits');
select is(fill_bill_scan(pg_temp.id('s'),pg_temp.read(' tea,  sugar',jsonb_build_array(
  pg_temp.said('Tee 20 x3','tea',54000,3)||'{"strip":{"page":1,"top":10.123,"bottom":20,"left":5,"right":60.5,"turn":3,"x":"y"}}',
  pg_temp.said('Sgr','item',33000,1,'["name_unclear"]')||'{"strip":{"page":1,"top":20,"bottom":30,"left":70,"right":60,"turn":9}}')))->>'version','2','a manager''s phone fills it');
select is((select (d).status||'|'||(d).read_by||'|'||coalesce((d).ai_key_id::text,'-')||'|'||(d).supplier_id||'|'||(d).bill_no||'|'||(d).printed_total_paise||'|'||(d).ai_note from pg_temp.d('s') d),
 'ai_draft|phone|-|'||current_setting('ai.party')||'|77|87000|Date not read','a draft like Claude''s, and it says who read it');
select is((select photo_strip from purchase_draft_lines where draft_id=pg_temp.id('s') and line_no=1),'{"page":1,"top":10.12,"bottom":20.00,"left":5.00,"right":60.50,"turn":3}'::jsonb,'the cut-out has its sides and its turn, and nothing else');
select is((select photo_strip from purchase_draft_lines where draft_id=pg_temp.id('s') and line_no=2),'{"page":1,"top":20.00,"bottom":30.00}'::jsonb,'sides that make no sense are left out');
select is((select coalesce(item_id::text,'-')||'|'||(proposed_item->>'guess_item_id') from purchase_draft_lines where draft_id=pg_temp.id('s') and line_no=2),'-|'||current_setting('ai.item'),'an unclear name is only a guess');
select throws_like($$select fill_bill_scan(pg_temp.id('s'),pg_temp.read('tea, sugar',jsonb_build_array(pg_temp.said('x','tea',100))))$$,'%has just been read%','a second reading never writes over the first');

-- Back to Claude
select lives_ok($$select leave_bill_to_claude(pg_temp.id('s'))$$,'read badly: it goes back');
select is((select (d).status||'|'||coalesce((d).read_by,'-')||'|'||coalesce((d).supplier_id::text,'-')||'|'||coalesce((d).bill_no,'-')||'|'||(d).scan_note from pg_temp.d('s') d),'scan|-|-|-|tea, sugar','what the app read is gone, what the owner said stays');
select lives_ok($$select leave_bill_to_claude(pg_temp.id('s'))$$,'twice is no error');
select throws_like($$select fill_bill_scan(pg_temp.id('s'),pg_temp.read('tea, sugar',jsonb_build_array(pg_temp.said('x','tea',100))))$$,'%DSB_SCAN_READ%','a slower phone does not undo it');
select is((select (d).status||'|'||((d).scan_since is not null) from pg_temp.d('s') d),'scan|true','it waits for Claude from now on');
reset role; set role anon;
select pg_temp.ai(current_setting('ai.k'));
select is(jsonb_array_length(ai_scans()),1,'Claude finds it');
select is(ai_draft_upsert(jsonb_build_object('id',current_setting('ai.s'),'scan_note','tea, sugar','lines',jsonb_build_array(jsonb_build_object('item_id',current_setting('ai.tea'),'qty',3,'unit_price_paise',18000,'source_text','Tea 20 x3',
  'strip','{"page":1,"top":1,"bottom":2}'::jsonb))))->>'version','3','and reads it into the same draft');
reset role; set role authenticated;
select pg_temp.act('1');
select is((select (d).read_by from pg_temp.d('s') d),'claude','which now says Claude read it');
select is((select photo_strip from purchase_draft_lines where draft_id=pg_temp.id('s') and draft_version=3),'{"page":1,"top":1.00,"bottom":2.00}'::jsonb,'Claude''s cut-outs are as before');
select throws_like($$select leave_bill_to_claude(pg_temp.id('s'))$$,'%DSB_DRAFT_OPENED%','what Claude read does not go back');

-- Remembering
select set_config('ai.t',send_bill_scan_about(pg_temp.id('shop'),'n2',jsonb_build_array(pg_temp.pg('image/jpeg','b')),'{}')->>'id',false);
select fill_bill_scan(pg_temp.id('t'),pg_temp.read(null,jsonb_build_array(pg_temp.said('Tee 20 x3','tea',54000,3,'["name_unclear"]'),pg_temp.said('Sgr 5','item',33000,5,'["name_unclear"]'),pg_temp.said('smudge','item',1000,1,'["name_unclear"]'))));
select is(jsonb_array_length(bill_reader_memory(pg_temp.id('shop'))->'written'),0,'nothing is learnt before the bill is posted');
select start_purchase_draft_review(pg_temp.id('t'));
select throws_like($$select leave_bill_to_claude(pg_temp.id('t'))$$,'%DSB_DRAFT_OPENED%','an opened draft stays: it is being entered');
-- Posted with the lines in another order and one more: the amounts say which is which.
select set_config('ai.bill',post_purchase(pg_temp.id('shop'),pg_temp.id('party'),'B-1',current_date,0,0,current_setting('ai.t'),
 jsonb_build_array(jsonb_build_object('item_id',current_setting('ai.item'),'unit_level',1,'qty',5,'unit_price_paise',6600),
  jsonb_build_object('item_id',current_setting('ai.tea'),'unit_level',2,'qty',3,'unit_price_paise',18000)),null)::text,false);
select link_purchase_draft(pg_temp.id('t'),2,pg_temp.id('bill'));
select is((select jsonb_object_agg(e->>1,(e->>2)||'|'||(e->>3)||'|'||(e->>0)) from jsonb_array_elements(bill_reader_memory(pg_temp.id('shop'))->'written') e),
 jsonb_build_object('Tee 20 x3',current_setting('ai.tea')||'|2|'||current_setting('ai.party'),'Sgr 5',current_setting('ai.item')||'|1|'||current_setting('ai.party')),
 'the writing is learnt from the posted bill by its amount; a line the owner dropped teaches nothing');
select is((select jsonb_object_agg(e->>0,(e->>2)||'|'||(e->>3)||'|'||(e->>1)) from jsonb_array_elements(bill_reader_memory(pg_temp.id('shop'))->'bought') e),
 jsonb_build_object(current_setting('ai.tea'),'2|18000|'||current_setting('ai.party'),current_setting('ai.item'),'1|6600|'||current_setting('ai.party')),'what each item cost, from whom, in which unit');
select pg_temp.act('2');
select is(jsonb_array_length(bill_reader_memory(pg_temp.id('shop'))->'written'),2,'a manager who scans has the same memory');
select pg_temp.act('1');
reset role; update items set deleted_at=1 where id=pg_temp.id('tea'); set role authenticated;
select is(jsonb_array_length(bill_reader_memory(pg_temp.id('shop'))->'written'),1,'an archived item is not offered');
select is(jsonb_array_length(bill_reader_memory(pg_temp.id('shop'))->'bought'),1,'nor its cost');
insert into items(tenant_id,name,unit1,unit2,conv1,client_id) values (current_tenant_id(),'TEA','ctn','pkt',24,'ai-tea2');
select is((select e->>2 from jsonb_array_elements(bill_reader_memory(pg_temp.id('shop'))->'written') e where e->>1='Tee 20 x3'),(select id::text from items where client_id='ai-tea2'),'unless its units were corrected: then the new one is meant');
-- A quantity nobody could read is written as 1. The owner put another item there, once: that is not what the writing means.
select set_config('ai.u',send_bill_scan_about(pg_temp.id('shop'),'n3',jsonb_build_array(pg_temp.pg('image/jpeg','c')),'{}')->>'id',false);
select fill_bill_scan(pg_temp.id('u'),pg_temp.read(null,jsonb_build_array(pg_temp.said('Blur A','zzz',null,1,'["name_unclear","qty_unclear"]'),pg_temp.said('Blur B','zzz',null,1,'["name_unclear"]'))));
select start_purchase_draft_review(pg_temp.id('u'));
select set_config('ai.bill2',post_purchase(pg_temp.id('shop'),pg_temp.id('party'),'B-2',current_date,0,0,current_setting('ai.u'),
 jsonb_build_array(jsonb_build_object('item_id',current_setting('ai.item'),'unit_level',1,'qty',1,'unit_price_paise',700),
  jsonb_build_object('item_id',current_setting('ai.item'),'unit_level',1,'qty',1,'unit_price_paise',800)),null)::text,false);
select link_purchase_draft(pg_temp.id('u'),2,pg_temp.id('bill2'));
select is((select string_agg(e->>1,',' order by e->>1) from jsonb_array_elements(bill_reader_memory(pg_temp.id('shop'))->'written') e where e->>1 like 'Blur%'),'Blur B','a quantity that was not read teaches nothing');
reset role;
select ok(phase6_export_tenant(pg_temp.id('shop'))::text like '%"read_by": "phone"%' or phase6_export_tenant(pg_temp.id('shop'))::text like '%"read_by":"phone"%','the backup keeps who read a bill') from set_config('request.jwt.claims','{"sub":"a1000000-0000-0000-0000-000000000001","role":"authenticated"}',true);
select throws_ok($$update purchase_drafts set read_by=null where id=pg_temp.id('t')$$,'23514',null,'a read draft always says who read it');
select * from finish();
rollback;
