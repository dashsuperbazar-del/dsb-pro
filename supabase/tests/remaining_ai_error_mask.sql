-- 0114 aierrmask: what is wrong with a draft is said in plain words, line and field; the database's own words never leave it.
begin;
create extension if not exists pgtap with schema extensions;
select plan(75);

insert into auth.users(id) values ('c1000000-0000-0000-0000-000000000001');
create function pg_temp.ai(p_key text) returns void language sql as
 $$ select set_config('request.jwt.claims','{"role":"anon"}',true),
           set_config('request.headers',json_build_object('x-dsb-ai-key',p_key)::text,true) $$;
select set_config('request.jwt.claims',json_build_object('sub','c1000000-0000-0000-0000-000000000001','role','authenticated')::text,true);
set role authenticated;
select create_tenant('Mask Co','mask-co','Mask Shop','mask-tenant');
select set_config('m.shop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
insert into items(tenant_id,name,unit1,client_id) values (current_tenant_id(),'Tea','pkt','mask-tea');
select set_config('m.item',(select id::text from items where client_id='mask-tea'),false);
insert into parties(tenant_id,name,client_id) values (current_tenant_id(),'Seller','mask-seller');
select set_config('m.party',(select id::text from parties where client_id='mask-seller'),false);
select set_config('m.scan',send_bill_scan_about(current_setting('m.shop')::uuid,'mask-scan',jsonb_build_array(jsonb_build_object('mime','image/png','data',encode('\x89504e470d0a1a0a0000000d49484452'::bytea,'base64'))),'{}')->>'id',false);
select set_config('m.key',(create_ai_key(current_setting('m.shop')::uuid)->>'key'),false);
reset role;
insert into auth.users(id) values ('c1000000-0000-0000-0000-000000000002');
select set_config('request.jwt.claims',json_build_object('sub','c1000000-0000-0000-0000-000000000002','role','authenticated')::text,true);
set role authenticated;
select create_tenant('Other Co','other-co','Other Shop','other-tenant');
insert into parties(tenant_id,name,client_id) values (current_tenant_id(),'Theirs','other-seller');
select set_config('m.other',(select id::text from parties where client_id='other-seller'),false);
select set_config('m.key2',(create_ai_key((select id from shops where tenant_id=current_tenant_id() limit 1))->>'key'),false);
reset role;

-- Who may call what
select ok(not has_function_privilege('anon','public.'||f,'execute') and not has_function_privilege('authenticated','public.'||f,'execute'),'nobody outside: '||f)
 from unnest(array['dsb_client_error(text,text)','dsb_draft_text(jsonb,text,text,integer)','dsb_draft_number(jsonb,text,text,numeric,numeric,integer,boolean)',
  'dsb_draft_id(jsonb,text,text)','dsb_draft_day(jsonb,text)','dsb_draft_yes(jsonb,text)','dsb_draft_lines(uuid,uuid,integer,jsonb)']) f;
select ok((select bool_and(has_function_privilege('anon',p.oid,'execute')) and count(*)=10 from pg_proc p where p.pronamespace='public'::regnamespace
   and p.proname in ('ai_catalog','ai_draft_photo','ai_draft_upsert','ai_drafts_mine','ai_hint_save','ai_learned','ai_suppliers','ai_scans','ai_scan_photo','ai_scan_problem')),'Claude''s way in stays as it was');
-- send_bill_scan reads its own signal out of sqlerrm and never returns it.
select is((select coalesce(string_agg(p.proname,',' order by p.proname),'') from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f'
   and p.prosrc ~* 'sqlerrm' and p.prosrc !~ 'dsb_client_error'),'send_bill_scan','no other function hands on the text of an error');

-- What is not foreseen
select is(dsb_client_error('P0001','DSB_AI_INVALID: search 1 to 60 characters'),'DSB_AI_INVALID: search 1 to 60 characters','our own words pass');
select is(dsb_client_error('23514','new row for relation "x" violates check constraint "y"'),
  'DSB_INTERNAL: the server could not do this (code 23514), please try again later','the database''s do not: only a code');
select is(dsb_client_error(s,'deadlock detected'),'DSB_BUSY: the server was busy, please try again','worth sending again: '||s)
 from unnest(array['40001','40P01','55P03','53300','23505']) s;
select ok((select prosrc ~ 'raise log [^;]*p_sqlstate[^;]*p_message' from pg_proc where oid='dsb_client_error(text,text)'::regprocedure),'the text itself goes to the log');
select is(dsb_client_error(null,null),'DSB_INTERNAL: the server could not do this (code unknown), please try again later','nothing known is still an answer');

-- Every mistake a reader can make, by the name of the field
create function pg_temp.send(p_draft jsonb) returns text language plpgsql as $$
declare v jsonb;
begin
 delete from ai_calls;
 v:=ai_draft_upsert(jsonb_build_object('client_id',gen_random_uuid())||p_draft);
 return coalesce(v->>'error','saved '||(v->>'id'));
end $$;
create function pg_temp.line(p_with jsonb) returns jsonb language sql as
 $$ select jsonb_build_object('lines',jsonb_build_array(jsonb_build_object('proposed_item_name','Salt','qty',1,'unit_price_paise',100),
   jsonb_build_object('proposed_item_name','Soap','qty',2,'unit_price_paise',14000)||p_with)) $$;
create function pg_temp.head(p_with jsonb) returns jsonb language sql as $$ select pg_temp.line('{}')||p_with $$;
select pg_temp.ai(current_setting('m.key'));

select is(pg_temp.send(pg_temp.line(w::jsonb)),'DSB_AI_INVALID: line 2: '||says,'line: '||says) from (values
 ('{"unit_price_paise":11666.5}','unit_price_paise must be whole paise (Rs 116.67 is 11667), not 11666.5; when qty x rate is not exactly the amount, send 0 and the amount in printed_line_total_paise'),
 ('{"unit_price_paise":null}','unit_price_paise is missing'),
 ('{"unit_price_paise":-100}','unit_price_paise must be 0 to 10000000000, not -100'),
 ('{"unit_price_paise":"1,400"}','unit_price_paise must be a plain number, not "1,400"'),
 ('{"qty":0}','qty must be 0.000001 to 1000000, not 0'),
 ('{"qty":0.0000001}','qty must be 0.000001 to 1000000, not 0.0000001'),
 ('{"qty":""}','qty is missing'),
 ('{"qty":"NaN"}','qty must be a plain number, not "NaN"'),
 ('{"qty":"१२"}','qty must be a plain number, not "१२"'),
 ('{"unit_level":4}','unit_level must be 1 to 3, not 4'),
 ('{"unit_level":1.5}','unit_level must be a whole number, 1 to 3, not 1.5'),
 ('{"printed_line_total_paise":100000000001}','printed_line_total_paise must be 0 to 100000000000, not 100000000001'),
 ('{"printed_line_total_paise":233.34}','printed_line_total_paise must be whole paise (Rs 116.67 is 11667), not 233.34'),
 ('{"confidence":0.9}','confidence must be a whole number, 0 to 100, not 0.9'),
 ('{"proposed_item":"Pkt of 50"}','proposed_item must be an object'),
 ('{"received_qty":-1}','received_qty must be 0 to 1000000, not -1'),
 ('{"item_id":"8f3c-12"}','item_id is not an id from the lists: "8f3c-12"'),
 ('{"flags":"check"}','flags must be a list'),
 ('{"flags":["a","b","c","d","e","f","g","h","i","j","k"]}','at most 10 flags, not 11')) t(w,says);
select is(pg_temp.send(pg_temp.line(jsonb_build_object('proposed_item_name',repeat('n',121)))),'DSB_AI_INVALID: line 2: proposed_item_name has 121 characters, at most 120','line: a long name');
select is(pg_temp.send(pg_temp.line(jsonb_build_object('proposed_item',jsonb_build_object('unit1',(select string_agg(md5(i::text),'') from generate_series(1,80) i))))),
  'DSB_AI_INVALID: line 2: proposed_item is too large','line: a long item');
select is(pg_temp.send('{"lines":[{"qty":1,"unit_price_paise":100}]}'),'DSB_AI_INVALID: line 1 has no item name','line: no name');
select is(pg_temp.send('{"lines":[{"qty":1,"unit_price_paise":100,"flags":[null]}]}'),'DSB_AI_INVALID: line 1 has no item name','line: an empty flag is none');

select is(pg_temp.send(pg_temp.head(w::jsonb)),'DSB_AI_INVALID: '||says,'bill: '||says) from (values
 -- 12 May to a server that puts the month first: a wrong day in the books, and nothing said.
 ('{"bill_date":"05/12/2026"}','bill_date must be YYYY-MM-DD, not "05/12/2026"'),
 ('{"bill_date":"-infinity"}','bill_date must be YYYY-MM-DD, not "-infinity"'),
 ('{"bill_date":"2026-11-31"}','bill_date is not a real day: 2026-11-31'),
 ('{"bill_date":"0026-12-27"}','bill_date is before 2000: 0026-12-27'),
 ('{"printed_total_paise":"20,100"}','printed_total_paise must be a plain number, not "20,100"'),
 ('{"paid_cash_marked":"maybe"}','paid_cash_marked must be true or false, not "maybe"'),
 ('{"supplier_id":"Ram"}','supplier_id is not an id from the lists: "Ram"'),
 ('{"id":"7"}','id is not an id from the lists: "7"'),
 ('{"bill_no":{"no":7}}','bill_no must be text')) t(w,says);
select is(pg_temp.send(pg_temp.head(jsonb_build_object('bill_date',current_date+2))),'DSB_AI_INVALID: bill date in the future','bill: the day after tomorrow');
select ok(pg_temp.send(pg_temp.head(jsonb_build_object('bill_date',current_date+1))) like 'saved %','bill: tomorrow, which is today in India before half past five');
select is(pg_temp.send(pg_temp.head(jsonb_build_object('ai_note',repeat('n',1001)))),'DSB_AI_INVALID: ai_note has 1001 characters, at most 1000','bill: a long note');

-- Nothing else is refused, and nothing is changed on the way in
select ok(pg_temp.send('{"client_id":"good","bill_no":4711,"bill_date":"2026-12-05","printed_total_paise":2333300.0,"paid_cash_marked":true,"ai_note":" a note ",
  "lines":[{"proposed_item_name":"Soap","qty":"2.5","unit_price_paise":14000.0,"printed_line_total_paise":35000,"flags":null,"confidence":null,"unit_level":""}]}') like 'saved %','a good draft');
select is((select jsonb_build_array(d.bill_no,d.bill_date,d.printed_total_paise,d.paid_cash_marked,d.ai_note,l.qty,l.unit_price_paise,l.printed_line_total_paise,l.unit_level,l.flags,l.confidence)
   from purchase_drafts d join purchase_draft_lines l on l.draft_id=d.id where d.client_id like 'ai:%:good'),
  '["4711","2026-12-05",2333300,true,"a note",2.500000,14000,35000,1,[],null]'::jsonb,'is kept as it was sent');

-- A waiting photo is for the key of its own shop
select set_config('m.page',ai_scans()->0->'pages'->>0,false);
select ok(ai_scan_photo(current_setting('m.page')::uuid)->>'data' is not null,'the photo for its own shop');
select pg_temp.ai(current_setting('m.key2'));
select is(ai_scan_photo(current_setting('m.page')::uuid),'{"error":"DSB_AI_INVALID: this photo is not waiting to be read"}'::jsonb,'none for another''s key');
select is(ai_scan_problem(current_setting('m.scan')::uuid,'x'),'{"error":"DSB_AI_INVALID: this bill is not waiting to be read"}'::jsonb,'nor may it mark the bill');
select pg_temp.ai(current_setting('m.key'));
select is(ai_scan_problem(current_setting('m.scan')::uuid,'  Too dark ')->>'id',current_setting('m.scan'),'its own may');
select is((select scan_problem from purchase_drafts where id=current_setting('m.scan')::uuid),'Too dark','in its own words');

-- The way every photographed bill goes: it fills the waiting bill, and corrects it later
create function pg_temp.kept() returns jsonb language sql as $$ select jsonb_build_array(d.status,d.version,d.supplier_id=current_setting('m.party')::uuid,d.bill_no,d.bill_date,d.printed_total_paise,d.paid_cash_marked,d.ai_note,
   l.item_id=current_setting('m.item')::uuid,l.unit_level,l.qty,l.unit_price_paise,l.printed_line_total_paise,l.confidence,l.received_qty,char_length(l.source_text),l.flags,l.proposed_item,l.photo_strip)
  from purchase_drafts d join purchase_draft_lines l on l.draft_id=d.id and l.draft_version=d.version where d.id=current_setting('m.scan')::uuid $$;
create function pg_temp.full(p_with jsonb) returns text language sql as $$ select pg_temp.send(jsonb_build_object('id',current_setting('m.scan'),'scan_note',null,'supplier_id',current_setting('m.party'),
  'bill_no','B-77','bill_date','2026-12-05','printed_total_paise',0,'paid_cash_marked',true,'ai_note','Rate not clear',
  'lines',jsonb_build_array(jsonb_build_object('item_id',current_setting('m.item'),'unit_level',2,'qty',0.333333,'unit_price_paise',0,'printed_line_total_paise',333300,'confidence',88,'received_qty',0.25,
    'source_text',repeat('x',250),'flags',jsonb_build_array('check'),'proposed_item',jsonb_build_object('holds',50,'holds_unit','Kg'),'strip',jsonb_build_object('page',1,'top',10,'bottom',14))))||p_with) $$;
select is(pg_temp.full(jsonb_build_object('supplier_id',current_setting('m.other'))),'DSB_AI_INVALID: supplier not found','another business''s supplier is none');
select is(pg_temp.full('{"bill_date":"05/12/2026"}'),'DSB_AI_INVALID: bill_date must be YYYY-MM-DD, not "05/12/2026"','a wrong one leaves the bill waiting');
select is((select status||' '||version from purchase_drafts where id=current_setting('m.scan')::uuid),'scan 1','as it was');
select is(pg_temp.full('{}'),'saved '||current_setting('m.scan'),'the corrected one fills it');
select is(pg_temp.kept(),'["ai_draft",2,true,"B-77","2026-12-05",0,true,"Rate not clear",true,2,0.333333,0,333300,88,0.250000,200,["check"],{"holds":50,"holds_unit":"Kg"},{"page":1,"top":10.00,"bottom":14.00}]'::jsonb,
  'every field as it was sent');
select is(pg_temp.full('{"bill_no":null,"bill_date":"2026-12-06","printed_total_paise":333300,"paid_cash_marked":false,"ai_note":null}'),'saved '||current_setting('m.scan'),'and is corrected');
select is((select jsonb_build_array(version,bill_no,bill_date,printed_total_paise,paid_cash_marked,ai_note) from purchase_drafts where id=current_setting('m.scan')::uuid),'[3,null,"2026-12-06",333300,false,null]'::jsonb,'every field again');

-- Junk in every field: always a plain answer that names the field, never the database's words
create function pg_temp.junk() returns text language plpgsql as $$
declare f text; j jsonb; v text; n int:=0;
 v_junk jsonb:=jsonb_build_array('abc','-1','NaN','Infinity','1e5','0x10','05/12/2026','१२',-1,0.5,1e30,true,'{}'::jsonb,'[1]'::jsonb,'{"a":{"b":1}}'::jsonb,repeat('x',5000),repeat('9',400),E'a\nb','%s %','''; drop table items; --');
begin
 for j in select e from jsonb_array_elements(v_junk) e loop
  foreach f in array array['qty','unit_price_paise','printed_line_total_paise','unit_level','confidence','received_qty','item_id','proposed_item_name','flags','proposed_item','strip','source_text',
    'supplier_id','bill_date','printed_total_paise','paid_cash_marked','ai_note','bill_no','proposed_supplier_name','id','lines'] loop
   v:=pg_temp.send(case when f in ('supplier_id','bill_date','printed_total_paise','paid_cash_marked','ai_note','bill_no','proposed_supplier_name','id','lines')
     then pg_temp.head(jsonb_build_object(f,j)) else pg_temp.line(jsonb_build_object(f,j)) end);
   n:=n+1;
   if v !~ '^saved ' and (v !~ '^DSB_AI_INVALID: ' or char_length(v)>300 or (position(f in v)=0 and v !~ 'not found|flags|item name|must be an object|1 to 200 lines')) then return f||' '||left(j::text,40)||' => '||v; end if;
  end loop;
 end loop;
 return n||' tried';
end $$;
select is(pg_temp.junk(),'420 tried','junk in every field');

-- The other ways in: our words, or none
create function pg_temp.others() returns text language plpgsql as $$
declare v jsonb; q text; t text; n int:=0;
begin
 foreach t in array array['',' ',repeat('x',5000),E'a\nb','%s %','%','\','१२','''; drop table items; --'] loop
  foreach q in array array['ai_catalog(%L)','ai_suppliers(%L)','ai_learned(%L)','ai_drafts_mine(%L)','ai_draft_photo(gen_random_uuid(),%L,%L)','ai_draft_photo(gen_random_uuid(),''image/png'',%L)',
    'ai_hint_save(jsonb_build_object(''written'',%L,''means'',%L))','ai_hint_save(jsonb_build_object(''written'',jsonb_build_object(''a'',%L),''means'',5))','ai_scan_problem(gen_random_uuid(),%L)'] loop
   delete from ai_calls;
   begin execute 'select to_jsonb('||format(q,t,t)||')' into v;
   exception when others then return q||' '||left(t,20)||' raised '||sqlerrm; end;
   n:=n+1;
   if jsonb_typeof(v)='object' and v ? 'error' and v->>'error' !~ '^DSB_(AI_[A-Z_]+): ' then return q||' '||left(t,20)||' => '||(v->>'error'); end if;
  end loop;
 end loop;
 return n||' tried';
end $$;
select is(pg_temp.others(),'81 tried','junk into every other function of the AI key');

-- A photo that is none
select is(ai_draft_photo((select id from purchase_drafts where client_id like 'ai:%:good'),'image/png',b)->>'error','DSB_AI_INVALID: the photo is empty','an empty photo') from unnest(array['',' ',null]) b;
select is(ai_draft_photo((select id from purchase_drafts where client_id like 'ai:%:good'),'image/png','***')->>'error','DSB_AI_INVALID: the photo is not valid base64','a photo that is no base64');

-- A fault nobody foresaw, in each of the ten: a table that is not as they know it
create function pg_temp.broken() returns text language plpgsql as $$
declare q text; v jsonb; n int:=0;
begin
 foreach q in array array['ai_catalog(''tea'')','ai_suppliers(''sel'')','ai_learned('''')','ai_drafts_mine(null)','ai_scans()','ai_scan_photo(gen_random_uuid())','ai_scan_problem(gen_random_uuid(),''why'')',
   'ai_draft_photo(gen_random_uuid(),''image/png'',''iVBORw0KGgoAAAANSUhEUg=='')','ai_hint_save(''{"written":"a","means":"b"}'')','ai_draft_upsert(''{"client_id":"z","lines":[{"proposed_item_name":"a","qty":1,"unit_price_paise":1}]}'')'] loop
  delete from ai_calls;
  begin execute 'select to_jsonb('||q||')' into v; exception when others then return q||' raised '||sqlerrm; end;
  if v->>'error' is distinct from 'DSB_INTERNAL: the server could not do this (code 42703), please try again later' then return q||' => '||v::text; end if;
  n:=n+1;
 end loop;
 return n||' say only a code';
end $$;
savepoint whole;
alter table purchase_drafts rename column tenant_id to zz; alter table purchase_drafts rename column status to zz1;
alter table items rename column deleted_at to zz; alter table parties rename column deleted_at to zz; alter table ai_hints rename column means to zz;
select pg_temp.broken() as said \gset
rollback to savepoint whole;
select is(:'said'::text,'10 say only a code','a fault nobody foresaw');

-- Nor in the check of the key, which comes before them
create function pg_temp.before() returns text language plpgsql as $$
declare d text; begin perform ai_scans(); return 'nothing raised';
exception when others then get stacked diagnostics d=pg_exception_detail; return sqlerrm||'|'||coalesce(d,''); end $$;
savepoint whole;
alter table ai_calls add constraint zz_not_this check (fn<>'ai_scans') not valid;
select pg_temp.before() as said \gset
rollback to savepoint whole;
select is(:'said'::text,'DSB_INTERNAL: the server could not do this (code 23514), please try again later|','a fault in the check of the key');

select finish();
rollback;
