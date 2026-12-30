-- 0115 crashlog: what broke on a phone, kept 30 days; no names, amounts or words of a bill; nobody reads another shop's.
begin;
create extension if not exists pgtap with schema extensions;
select plan(66);

insert into auth.users(id) select ('c5000000-0000-0000-0000-00000000000'||n)::uuid from generate_series(1,5) n;
create function pg_temp.as_user(n int) returns void language sql as
 $$ select set_config('request.jwt.claims',json_build_object('sub','c5000000-0000-0000-0000-00000000000'||n,'role','authenticated')::text,true),
           set_config('request.headers','{}',true) $$;
create function pg_temp.ai(p_key text) returns void language sql as
 $$ select set_config('request.jwt.claims','{"role":"anon"}',true),
           set_config('request.headers',json_build_object('x-dsb-ai-key',p_key)::text,true) $$;
create function pg_temp.one(p_id text,p_more jsonb default '{}') returns jsonb language sql as
 $$ select jsonb_build_array(jsonb_build_object('id',p_id,'kind','page','what','TypeError; Cannot read properties of undefined',
    'place','index-AbC_1-23.js:1:2345 workScreens-x.js:2:9','page','/purchases','version','8de889a6386719dc42857d32f23cb1d859a81029',
    'phone','Android 14 Chrome 131 installed 4 GB','times',2,'ago',120)||p_more) $$;

-- The table: read by RLS only, written by the function only
select has_table('public','crash_reports','the table is there');
select ok((select relrowsecurity from pg_class where oid='crash_reports'::regclass),'RLS is on');
select ok(not has_table_privilege('anon','crash_reports','select'),'a stranger cannot read');
select ok(has_table_privilege('authenticated','crash_reports','select'),'staff read through RLS');
select ok(not has_table_privilege('authenticated','crash_reports',p),'staff cannot '||p||' the table') from unnest(array['insert','update','delete']) p;
select ok(not has_function_privilege('anon','report_crashes(jsonb)','execute'),'a stranger cannot report');
select ok(has_function_privilege('authenticated','report_crashes(jsonb)','execute'),'staff can report');
select ok(has_function_privilege('anon','ai_crash_reports(integer)','execute'),'Claude comes in with its key only');
select is((select count(*) from pg_trigger where tgrelid='crash_reports'::regclass and tgfoid='audit_row_change()'::regprocedure),0::bigint,'no copy stays behind in the audit log');

select pg_temp.as_user(1); set role authenticated;
select create_tenant('Crash Co','crash-co','Crash Shop','crash-tenant');
select set_config('c.shop',(select id::text from shops where tenant_id=current_tenant_id() limit 1),false),set_config('c.tenant',current_tenant_id()::text,false);
select set_config('c.key',(create_ai_key(current_setting('c.shop')::uuid)->>'key'),false);
reset role;
select pg_temp.as_user(2); set role authenticated;
select create_tenant('Other Co','crash-other','Other Shop','crash-other');
select set_config('c.key2',(create_ai_key((select id from shops where tenant_id=current_tenant_id() limit 1))->>'key'),false);
reset role;
insert into tenant_users(tenant_id,user_id,role) values (current_setting('c.tenant')::uuid,'c5000000-0000-0000-0000-000000000003','cashier'),
 (current_setting('c.tenant')::uuid,'c5000000-0000-0000-0000-000000000004','manager');

-- A cashier's phone reports, once however often it is sent
select pg_temp.as_user(3); set role authenticated;
select is(report_crashes(pg_temp.one('d5000000-0000-0000-0000-000000000001')),1,'a cashier''s phone reports');
select is(report_crashes(pg_temp.one('d5000000-0000-0000-0000-000000000001','{"times":9}')),0,'the same report sent again is not a second one');
select is((select count(*) from crash_reports),0::bigint,'a cashier does not read them');
reset role;
select is((select times from crash_reports where id='d5000000-0000-0000-0000-000000000001'),9,'but it carries the higher count');
select pg_temp.as_user(3); set role authenticated;
select is(report_crashes(pg_temp.one('d5000000-0000-0000-0000-000000000001','{"times":3,"what":"RangeError"}')),0,'an older answer that comes late'); reset role;
select is((select times||what from crash_reports where id='d5000000-0000-0000-0000-000000000001'),'9TypeError; Cannot read properties of undefined','lowers nothing and changes nothing');
select ok((select created_by is null from crash_reports where id='d5000000-0000-0000-0000-000000000001'),'who held the phone is not kept');
select ok((select happened_at between now()-interval '121 seconds' and now()-interval '119 seconds' from crash_reports where id='d5000000-0000-0000-0000-000000000001'),'the time is the server''s, less how long ago');

-- Who reads
select pg_temp.as_user(1); set role authenticated;
select is((select count(*) from crash_reports),1::bigint,'the owner reads it');
select throws_ok($$insert into crash_reports(id,tenant_id,kind,happened_at) values (gen_random_uuid(),current_tenant_id(),'page',now())$$,'42501',null,'the owner cannot write past the function');
select throws_ok($$delete from crash_reports$$,'42501',null,'nor delete');
reset role;
select pg_temp.as_user(4); set role authenticated;
select is((select count(*) from crash_reports),1::bigint,'the manager reads it'); reset role;
select pg_temp.as_user(2); set role authenticated;
select is((select count(*) from crash_reports),0::bigint,'another business does not');
select is(report_crashes(pg_temp.one('d5000000-0000-0000-0000-000000000001','{"times":99}')),0,'nor writes over it with the same id'); reset role;
select is((select times from crash_reports where id='d5000000-0000-0000-0000-000000000001'),9,'not even its count');
select pg_temp.as_user(5); set role authenticated;
select throws_ok($$select report_crashes(pg_temp.one('d5000000-0000-0000-0000-000000000009'))$$,'P0001','not permitted','a login without a shop cannot report'); reset role;

-- Nothing but the fixed form gets in, and one bad report does not hold up the others
select pg_temp.as_user(1); set role authenticated;
select throws_ok($$select report_crashes('{}'::jsonb)$$,'P0001','invalid reports','a list only');
select throws_ok($$select report_crashes(null)$$,'P0001','invalid reports','not nothing');
select throws_ok($$select report_crashes((select jsonb_agg(1) from generate_series(1,21)))$$,'P0001','invalid reports','at most 20 at a time');
select is(report_crashes(pg_temp.one('d5000000-0000-0000-0000-0000000000a1',x)),0,'refused: '||x::text) from unnest(array[
 '{"id":"x"}','{"id":null}','{"kind":"other"}','{"kind":null}','{"what":"राम का बिल"}','{"what":"total ₹500"}','{"place":"a (b)"}','{"place":"please call 9812345678"}','{"place":"index.js:1"}','{"place":"index.js:1:2 and more"}','{"page":"/join/Abc123"}','{"page":"purchases?x=1"}',
 '{"version":"<b>"}','{"phone":"a,b"}']::jsonb[]) x;
select is(report_crashes(pg_temp.one('d5000000-0000-0000-0000-0000000000a5','{"kind":"shown","place":""}')),1,'a fault that was only shown, without a place');
select is(report_crashes(pg_temp.one('d5000000-0000-0000-0000-0000000000a6','{"kind":"load","what":"preload CSS","place":"rareScreens-AbCdEf12.css:1:1"}')),1,'a style file that did not come');
select is(report_crashes('[1,null,"x",[]]'::jsonb||pg_temp.one('d5000000-0000-0000-0000-0000000000a2')),1,'the good one among bad ones is kept');
select is(report_crashes(pg_temp.one('d5000000-0000-0000-0000-0000000000a3','{"times":"many","ago":"-5","what":null,"place":null}')),1,'an odd number does not lose the report');
select ok((select times=1 and happened_at=now() and what='' from crash_reports where id='d5000000-0000-0000-0000-0000000000a3'),'it counts as once, now');
select is(report_crashes(pg_temp.one('d5000000-0000-0000-0000-0000000000a4',jsonb_build_object('ago',999999999999999,'times',999999999999))),1,'nor does a huge one');
reset role;
select ok((select times=1000 and happened_at=now()-interval '30 days' from crash_reports where id='d5000000-0000-0000-0000-0000000000a4'),'both have a limit');
reset role;

-- 100 a day for one shop; what is over it stays on the phone
create function pg_temp.many(n int) returns jsonb language sql volatile as $$ select jsonb_agg(pg_temp.one(gen_random_uuid()::text)->0) from generate_series(1,n) $$;
select pg_temp.as_user(1); set role authenticated;
select is((select sum(report_crashes(pg_temp.many(20))) from generate_series(1,4) g),80::bigint,'eighty more in a day');
select throws_ok($$select report_crashes(pg_temp.many(16))$$,'P0001','enough reports for today','over 100 all are refused, so the phone keeps them');
select is((select count(*) from crash_reports),85::bigint,'none of them came in');
select is(report_crashes(pg_temp.many(15)),15,'up to 100 they do');
select throws_ok($$select report_crashes(pg_temp.many(1))$$,'P0001','enough reports for today','not one more');
select is(report_crashes(pg_temp.one('d5000000-0000-0000-0000-000000000001','{"times":64}')),0,'a known one still gets its count');
reset role;
select is((select times from crash_reports where id='d5000000-0000-0000-0000-000000000001'),64,'it did');

-- 30 days from when it happened, however late it came
update crash_reports set happened_at=now()-interval '31 days' where id='d5000000-0000-0000-0000-0000000000a2';
select pg_temp.as_user(1); set role authenticated;
select is((select count(*) from crash_reports where id='d5000000-0000-0000-0000-0000000000a2'),0::bigint,'after 30 days it is not shown');
reset role; select pg_temp.ai(current_setting('c.key')); set role anon;
select is((select count(*) from jsonb_array_elements(ai_crash_reports(30)) x where (x->>'at')::timestamptz<now()-interval '30 days'),0::bigint,'nor told to Claude, though it came today');
reset role;
update crash_reports set happened_at=now()-interval '3 days',created_at=now()+interval '1 second',phone='late one' where id='d5000000-0000-0000-0000-0000000000a5';
select pg_temp.ai(current_setting('c.key')); set role anon;
select is((select count(*) from jsonb_array_elements(ai_crash_reports(1)) x where x->>'phone'='late one'),1::bigint,'one that waited three days for a signal is new to Claude');
reset role; select pg_temp.as_user(1); set role authenticated;
select report_crashes('[]'); reset role;
select is((select count(*) from crash_reports where id='d5000000-0000-0000-0000-0000000000a2'),0::bigint,'and gone with the next report');

-- Claude
select pg_temp.ai(current_setting('c.key')); set role anon;
select is(jsonb_array_length(ai_crash_reports(30)),50,'Claude reads the newest 50');
select is((select string_agg(k,',' order by k) from jsonb_object_keys(ai_crash_reports(30)->0) k),'arrived,at,kind,page,phone,place,times,version,what','and only what the owner was told');
select pg_temp.ai(current_setting('c.key2'));
select is(ai_crash_reports(30),'[]'::jsonb,'another shop''s key reads none of them');
select pg_temp.ai('dsbai_'||repeat('0',64));
select throws_like($$select ai_crash_reports(30)$$,'DSB_AI_KEY_INVALID%','a wrong key reads nothing');
reset role;

select * from finish();
rollback;
