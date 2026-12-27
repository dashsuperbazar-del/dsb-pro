-- 0112 billreader: the owner's Read now button starts the bill reading task at Claude. The call itself is replaced here, so
-- no test ever reaches Claude.
begin;
create extension if not exists pgtap with schema extensions;
select plan(55);
insert into auth.users(id) select ('ab120000-0000-0000-0000-00000000000'||n)::uuid from generate_series(1,4) n;
create function pg_temp.act(p_user text) returns void language sql as
 $$ select set_config('request.jwt.claims',json_build_object('sub','ab120000-0000-0000-0000-00000000000'||p_user,'role','authenticated')::text,true) $$;
create function pg_temp.id(p_key text) returns uuid language sql as $$ select current_setting('br.'||p_key)::uuid $$;
select set_config('br.t1','sk-ant-oat01-'||repeat('Ab3_-',12),false),set_config('br.t2','sk-ant-oat01-'||repeat('Zz9_-',12),false);
create temp table calls(routine text,token text,ms int);
grant select on calls to authenticated;
select set_config('br.answer','200',false);

select ok(position('https://api.anthropic.com/v1/claude_code/routines/' in prosrc)>0 and not has_function_privilege('authenticated',oid,'execute')
 and not has_function_privilege('anon',oid,'execute'),'the address is fixed in the function, and no client can call it') from pg_proc where proname='dsb_start_reader';
-- The whole definition, so that a body the server has already parsed (begin atomic) is read too; Supabase's own schemas are left out.
select is((select array_agg(n.nspname||'.'||p.proname) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.prokind in ('f','p')
  and n.nspname not in ('pg_catalog','information_schema','extensions','supabase_functions','net')
  and case when p.prokind in ('f','p') then pg_get_functiondef(p.oid) end ~* '\mhttp(_[a-z_]+)?\s*\('),array['public.dsb_start_reader'],
 'no other function hands anything to the add-on');
create or replace function dsb_start_reader(p_routine text,p_token text,p_ms integer) returns integer language plpgsql security definer set search_path=public as $$
begin insert into pg_temp.calls values(p_routine,p_token,p_ms); return current_setting('br.answer')::int; end $$;
select ok(not has_function_privilege('anon','public.'||f,'execute') and has_function_privilege('authenticated','public.'||f,'execute'),'signed-in only: '||f)
 from unnest(array['set_bill_reader(uuid,text,text)','remove_bill_reader(uuid)','start_bill_reading(uuid)']) f;
select ok((select relrowsecurity from pg_class where oid='public.bill_readers'::regclass),'RLS is on');
select ok(not has_schema_privilege(r,s,'usage'),s||' is closed to '||r) from unnest(array['anon','authenticated']) r,unnest(array['vault']) s;
select ok(to_regtype('extensions.http_request') is not null,'the add-on sits where Supabase''s live servers put it');
select ok(not has_table_privilege('authenticated','bill_readers','insert,update,delete') and not has_column_privilege('authenticated','bill_readers','secret_id','select')
 and not has_column_privilege('authenticated','bill_readers','routine_id','select'),'the app reads neither the task nor where its token is, and writes nothing');

set role authenticated;
select pg_temp.act('3'); select create_tenant('Other','br-other','Other Shop','br-other');
select set_config('br.oshop',(select id::text from shops where tenant_id=current_tenant_id() limit 1),false);
select pg_temp.act('1'); select create_tenant('BR Co','br-co','BR Shop','br-tenant');
select set_config('br.tenant',current_tenant_id()::text,false);
select set_config('br.shop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
reset role;
insert into tenant_users(tenant_id,user_id,role,shop_ids,status,client_id) values
 (pg_temp.id('tenant'),'ab120000-0000-0000-0000-000000000002','manager',array[pg_temp.id('shop')],'active','br-mgr'),
 (pg_temp.id('tenant'),'ab120000-0000-0000-0000-000000000004','cashier',array[pg_temp.id('shop')],'active','br-staff');
set role authenticated;

-- Setting it up
select pg_temp.act('2');
select throws_like($$select set_bill_reader(pg_temp.id('shop'),'trig_01AbCdEfGhIjKlMnOp',current_setting('br.t1'))$$,'%not permitted%','a manager cannot store the token');
select pg_temp.act('1');
select throws_like($$select set_bill_reader(pg_temp.id('oshop'),'trig_01AbCdEfGhIjKlMnOp',current_setting('br.t1'))$$,'%shop%','not for another shop');
select throws_like($$select set_bill_reader(pg_temp.id('shop'),'https://evil.example/v1/claude_code/routines/trig_01AbCdEfGhIjKlMnOp/fire',current_setting('br.t1'))$$,'%DSB_READER_INVALID%','another address is refused');
select throws_like($$select set_bill_reader(pg_temp.id('shop'),'trig_01AbCdEfGhIjKlMnOp/../../x',current_setting('br.t1'))$$,'%DSB_READER_INVALID%','a task id with a path in it is refused');
select throws_like($$select set_bill_reader(pg_temp.id('shop'),'trig_01AbCdEfGhIjKlMnOp','my password')$$,'%DSB_READER_INVALID: this is not a token%','what is not a token is refused');
select throws_like($$select set_bill_reader(pg_temp.id('shop'),'trig_01AbCdEfGhIjKlMnOp',current_setting('br.t1')||E'\r\nX-Other: 1')$$,'%DSB_READER_INVALID%','a token cannot add a line to the request');
select throws_like($$select start_bill_reading(pg_temp.id('shop'))$$,'%DSB_READER_NOT_SET%','not set up yet: said, not silent');
select lives_ok($$select set_bill_reader(pg_temp.id('shop'),' https://api.anthropic.com/v1/claude_code/routines/trig_01AbCdEfGhIjKlMnOp/fire ',current_setting('br.t1'))$$,'the address as Claude shows it');
select is((select count(*)::int from bill_readers),1,'the owner sees that it is set up');
select throws_like($$select secret_id from bill_readers$$,'%permission denied%','but not where the token is');

-- Reading
select is(start_bill_reading(pg_temp.id('shop')),'{"state":"none","waiting":0}'::jsonb,'no bill waits: nothing is started');
select is((select count(*)::int from calls),0,'and Claude is not called');
select set_config('br.s',send_bill_scan(pg_temp.id('shop'),'c1',jsonb_build_array(jsonb_build_object('mime','image/jpeg','data',encode('\xffd8ffe000104a464946'::bytea,'base64'))))->>'id',false);
select set_config('br.s2',send_bill_scan(pg_temp.id('shop'),'c2',jsonb_build_array(jsonb_build_object('mime','image/jpeg','data',encode('\xffd8ffe000104a464947'::bytea,'base64'))))->>'id',false);
select pg_temp.act('4');
select throws_like($$select start_bill_reading(pg_temp.id('shop'))$$,'%not permitted%','staff cannot start it');
select is((select count(*)::int from bill_readers),0,'and do not see it');
select pg_temp.act('3');
select throws_like($$select start_bill_reading(pg_temp.id('shop'))$$,'%shop%','nor can another shop');
select is((select count(*)::int from bill_readers),0,'which does not see it either');
-- Without a working AI key the task could read nothing: it is not started, and that is said.
select pg_temp.act('2');
select is(start_bill_reading(pg_temp.id('shop')),'{"state":"failed","waiting":2,"problem":"key"}'::jsonb,'no AI key: not started');
select pg_temp.act('1'); select create_ai_key(pg_temp.id('shop')) is not null;
reset role; update ai_keys set expires_at=now()-interval '1 second' where shop_id=pg_temp.id('shop'); set role authenticated;
select is(start_bill_reading(pg_temp.id('shop'))->>'problem','key','an AI key that has run out: not started');
select is((select count(*)::int from calls),0,'and Claude is not called for it');
reset role; update ai_keys set expires_at=now()+interval '1 day' where shop_id=pg_temp.id('shop'); set role authenticated;
-- A refusal is told, kept, and does not block the next tap.
select pg_temp.act('2');
select is((select string_agg(a||'='||(select start_bill_reading(pg_temp.id('shop'))->>'problem' from (select set_config('br.answer',a,true)) x),' ' order by a) from unnest(array['400','401','403','404','422','429','503']) a),
 '400=paused 401=token 403=token 404=gone 422=paused 429=limit 503=down','each refusal has its reason');
select is((select last_started_at is null and next_start_at is null and last_problem='down' from bill_readers),true,'the last one is kept, and nothing counts as started');
select set_config('br.answer','200',false);
select is(start_bill_reading(pg_temp.id('shop'))-'since'-'next','{"state":"started","waiting":2}'::jsonb,'a manager starts it');
select is((select next_start_at-last_started_at from bill_readers),interval '6 minutes','two bills get 6 minutes');
select ok((select ms between 6000 and 6500 from calls order by ctid desc limit 1),'the call ends before the server ends the request');
select is((select row(routine,token)::text from calls order by ctid desc limit 1),(select row('trig_01AbCdEfGhIjKlMnOp',current_setting('br.t1'))::text),'the stored task and token are used');
select is((select last_problem from bill_readers),null,'the old problem is cleared');
select is(start_bill_reading(pg_temp.id('shop'))->>'state','running','a second tap finds it running');
select is((select count(*)::int from calls),8,'and starts no second run');
reset role; update purchase_drafts set created_at=now()+interval '1 second' where id in (pg_temp.id('s'),pg_temp.id('s2')); set role authenticated;
select is(start_bill_reading(pg_temp.id('shop'))->>'state','started','when only bills sent after the last start wait, that run is over: a new one starts');
reset role; update purchase_drafts set created_at=now() where id in (pg_temp.id('s'),pg_temp.id('s2')); set role authenticated;
select is(start_bill_reading(pg_temp.id('shop'))->>'state','running','with an older one waiting it is not');
reset role; update purchase_drafts set scan_since=now()+interval '1 second' where id in (pg_temp.id('s'),pg_temp.id('s2')); set role authenticated;
select is(start_bill_reading(pg_temp.id('shop'))->>'state','started','bills given back to Claude since (0113) are newer ones too');
reset role; update purchase_drafts set scan_since=null where id in (pg_temp.id('s'),pg_temp.id('s2')); set role authenticated;
reset role; update bill_readers set next_start_at=now(); set role authenticated;
select set_config('br.answer','502',false);
select is(start_bill_reading(pg_temp.id('shop'))->>'problem','unknown','a gateway error may have come after the start');
select is(start_bill_reading(pg_temp.id('shop'))->>'state','running','so it counts as started');
reset role; update bill_readers set next_start_at=now(); set role authenticated;
select set_config('br.answer','0',false);
select is(start_bill_reading(pg_temp.id('shop'))-'since'-'next','{"state":"started","waiting":2,"problem":"unknown"}'::jsonb,'no clear answer: it may have started, and that is said');
select is(start_bill_reading(pg_temp.id('shop'))->>'state','running','so the next tap does not start another');
-- A bill nobody could read waits for its names, not for another try.
reset role; update bill_readers set next_start_at=null; update purchase_drafts set scan_problem='unreadable' where id in (pg_temp.id('s'),pg_temp.id('s2')); set role authenticated;
select is(start_bill_reading(pg_temp.id('shop'))->>'state','none','bills that could not be read start nothing');
select lives_ok($$select set_bill_scan_about(pg_temp.id('s'),'{"note":"2 tea"}')$$,'names are given');
select set_config('br.answer','200',false);
select is(start_bill_reading(pg_temp.id('shop'))-'since'-'next','{"state":"started","waiting":1}'::jsonb,'and that bill is read again');

-- A new token replaces the old one; switching off removes it.
select pg_temp.act('1');
select set_bill_reader(pg_temp.id('shop'),'trig_01ZzZzZzZzZzZz',current_setting('br.t2'));
reset role;
select is((select count(*)::int||':'||min(decrypted_secret) from vault.decrypted_secrets where id in (select secret_id from bill_readers) or decrypted_secret=current_setting('br.t1')),'1:'||current_setting('br.t2'),'one token is kept, the new one');
select is((select count(*)::int from audit_log a where to_jsonb(a)::text like '%sk-ant-%'),0,'the token is not in the history');
set role authenticated;
select pg_temp.act('2');
select throws_like($$select remove_bill_reader(pg_temp.id('shop'))$$,'%not permitted%','a manager cannot switch it off');
select pg_temp.act('1');
select remove_bill_reader(pg_temp.id('shop'));
select throws_like($$select start_bill_reading(pg_temp.id('shop'))$$,'%DSB_READER_NOT_SET%','switched off');
reset role;
select is((select count(*)::int from vault.decrypted_secrets where decrypted_secret like 'sk-ant-oat01-%' and description='DSB Pro: starts the bill reading task' and decrypted_secret in (current_setting('br.t1'),current_setting('br.t2'))),0,'and the token is gone');
set role authenticated;
select lives_ok($$select set_bill_reader(pg_temp.id('shop'),'trig_01AbCdEfGhIjKlMnOp',current_setting('br.t1'))$$,'it can be set up again');
select is(start_bill_reading(pg_temp.id('shop'))->>'state','started','and works again');
reset role;
select * from finish();
rollback;
