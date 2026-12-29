-- 0114 aierrmask: what is wrong with a draft is said in plain words, line and field; the database's own words never leave it.
begin;
create extension if not exists pgtap with schema extensions;
select plan(53);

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
select set_config('m.key',(create_ai_key(current_setting('m.shop')::uuid)->>'key'),false);
reset role;

-- Who may call what
select ok(not has_function_privilege('anon','public.'||f,'execute') and not has_function_privilege('authenticated','public.'||f,'execute'),'nobody outside: '||f)
 from unnest(array['dsb_client_error(text,text)','dsb_draft_text(jsonb,text,text,integer)','dsb_draft_number(jsonb,text,text,numeric,numeric,integer,boolean)',
  'dsb_draft_id(jsonb,text,text)','dsb_draft_day(jsonb,text)','dsb_draft_yes(jsonb,text)','dsb_draft_lines(uuid,uuid,integer,jsonb)']) f;
select ok((select bool_and(has_function_privilege('anon',p.oid,'execute')) and count(*)=7 from pg_proc p where p.pronamespace='public'::regnamespace
   and p.proname in ('ai_catalog','ai_draft_photo','ai_draft_upsert','ai_drafts_mine','ai_hint_save','ai_learned','ai_suppliers')),'Claude''s way in stays as it was');
-- send_bill_scan reads its own signal out of sqlerrm and never returns it.
select is((select coalesce(string_agg(p.proname,',' order by p.proname),'') from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f'
   and p.prosrc ~* 'sqlerrm' and p.prosrc !~ 'dsb_client_error'),'send_bill_scan','no other function hands on the text of an error');

-- What is not foreseen
select is(dsb_client_error('P0001','DSB_AI_INVALID: search 1 to 60 characters'),'DSB_AI_INVALID: search 1 to 60 characters','our own words pass');
select is(dsb_client_error('23514','new row for relation "x" violates check constraint "y"'),
  'DSB_INTERNAL: the server could not do this (code 23514), please try again later','the database''s do not: only a code');
select is(dsb_client_error(s,'deadlock detected'),'DSB_BUSY: the server was busy, please try again','worth sending again: '||s)
 from unnest(array['40001','40P01','55P03','53300','57014','23505']) s;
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
 ('{"unit_price_paise":11666.5}','unit_price_paise must be whole paise, not 11666.5: round it, the amount stays in printed_line_total_paise'),
 ('{"unit_price_paise":null}','unit_price_paise is missing'),
 ('{"unit_price_paise":-100}','unit_price_paise must be 0 to 10000000000, not -100'),
 ('{"unit_price_paise":"1,400"}','unit_price_paise must be a plain number, not "1,400"'),
 ('{"qty":0}','qty must be 0.000001 to 1000000, not 0'),
 ('{"qty":0.0000001}','qty must be 0.000001 to 1000000, not 0.0000001'),
 ('{"qty":""}','qty is missing'),
 ('{"qty":"NaN"}','qty must be a plain number, not "NaN"'),
 ('{"qty":"१२"}','qty must be a plain number, not "१२"'),
 ('{"unit_level":4}','unit_level must be 1 to 3, not 4'),
 ('{"unit_level":1.5}','unit_level must be a whole number, not 1.5'),
 ('{"printed_line_total_paise":100000000001}','printed_line_total_paise must be 0 to 100000000000, not 100000000001'),
 ('{"confidence":0.9}','confidence must be a whole number, not 0.9'),
 ('{"received_qty":-1}','received_qty must be 0 to 1000000, not -1'),
 ('{"item_id":"8f3c-12"}','item_id is not an id from the lists: "8f3c-12"'),
 ('{"flags":"check"}','flags must be a list'),
 ('{"flags":["a","b","c","d","e","f","g","h","i","j","k"]}','at most 10 flags, not 11')) t(w,says);
select is(pg_temp.send(pg_temp.line(jsonb_build_object('proposed_item_name',repeat('n',121)))),'DSB_AI_INVALID: line 2: proposed_item_name has 121 characters, at most 120','line: a long name');
select is(pg_temp.send(pg_temp.line(jsonb_build_object('proposed_item',jsonb_build_object('unit1',(select string_agg(md5(i::text),'') from generate_series(1,80) i))))),
  'DSB_AI_INVALID: line 2: proposed_item is too large','line: a long item');
select is(pg_temp.send('{"lines":[{"qty":1,"unit_price_paise":100}]}'),'DSB_AI_INVALID: line 1 has no item name','line: no name');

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
select is(pg_temp.send(pg_temp.head(jsonb_build_object('ai_note',repeat('n',1001)))),'DSB_AI_INVALID: ai_note has 1001 characters, at most 1000','bill: a long note');

-- Nothing else is refused, and nothing is changed on the way in
select ok(pg_temp.send('{"client_id":"good","bill_no":3610,"bill_date":"2026-12-05","printed_total_paise":2333300.0,"paid_cash_marked":true,"ai_note":" a note ",
  "lines":[{"proposed_item_name":"Soap","qty":"2.5","unit_price_paise":14000.0,"printed_line_total_paise":35000,"flags":null,"confidence":null,"unit_level":""}]}') like 'saved %','a good draft');
select is((select jsonb_build_array(d.bill_no,d.bill_date,d.printed_total_paise,d.paid_cash_marked,d.ai_note,l.qty,l.unit_price_paise,l.printed_line_total_paise,l.unit_level,l.flags,l.confidence)
   from purchase_drafts d join purchase_draft_lines l on l.draft_id=d.id where d.client_id like 'ai:%:good'),
  '["3610","2026-12-05",2333300,true,"a note",2.500000,14000,35000,1,[],null]'::jsonb,'is kept as it was sent');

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
select is(ai_draft_photo((select id from purchase_drafts where client_id like 'ai:%:good'),'image/png','***')->>'error','DSB_AI_INVALID: the photo is not valid base64','a photo that is no base64');

select finish();
rollback;
