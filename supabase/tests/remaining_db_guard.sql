-- MIG 0103 dbguard: no API role may truncate; AI photo copies go only when the bill has its own; space gauge.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);
select is((select count(*) from information_schema.role_table_grants where table_schema='public'
  and grantee in ('anon','authenticated','PUBLIC') and privilege_type in ('TRUNCATE','REFERENCES','TRIGGER')),0::bigint,
  'no API role holds TRUNCATE, REFERENCES or TRIGGER on any table');
create table zz_guard_new(id int);
select ok(not has_table_privilege('authenticated','zz_guard_new','TRUNCATE') and not has_table_privilege('anon','zz_guard_new','TRUNCATE'),
  'a table made later does not get them back');
select is((select count(*) from pg_class c, aclexplode(c.relacl) a where c.oid='zz_guard_new'::regclass
  and a.grantee in ('anon'::regrole,'authenticated'::regrole) and a.privilege_type in ('TRUNCATE','REFERENCES','TRIGGER','MAINTAIN')),0::bigint,
  'nor MAINTAIN, on servers that have it');
select ok(has_table_privilege('authenticated','items','SELECT') and has_table_privilege('authenticated','items','INSERT'),
  'the rights the app uses are untouched');
select ok(not has_function_privilege('authenticated','purge_ai_draft_photos()','execute')
  and not has_function_privilege('anon','purge_ai_draft_photos()','execute'),'only the operator can drop photos');

insert into auth.users(id) values ('ec300000-0000-0000-0000-000000000001'),('ec300000-0000-0000-0000-000000000002');
set role authenticated;
select set_config('request.jwt.claims','{"sub":"ec300000-0000-0000-0000-000000000001","role":"authenticated"}',true);
select create_tenant('DG Co','dg-co','DG Shop','dg-tenant');
select set_config('dg.t',current_tenant_id()::text,false),set_config('dg.s',(select id::text from shops where tenant_id=current_tenant_id() limit 1),false);
select ok((get_space_usage()->>'databaseBytes')::bigint>0,'the owner sees the database size');
reset role;
insert into tenant_users(tenant_id,user_id,role,status) values (current_setting('dg.t')::uuid,'ec300000-0000-0000-0000-000000000002','cashier','active');
insert into storage.objects(bucket_id,name,metadata) values ('item-images',current_setting('dg.t')||'/items/a.webp','{"size":1234}'),
 ('item-images','00000000-0000-0000-0000-000000000000/items/b.webp','{"size":999999}');
set role authenticated;
select is((get_space_usage()->>'fileBytes')::bigint,1234::bigint,'only this shop''s files are counted');
select set_config('request.jwt.claims','{"sub":"ec300000-0000-0000-0000-000000000002","role":"authenticated"}',true);
select throws_like('select get_space_usage()','%not permitted%','a cashier does not');
reset role;

-- Drafts: 1 posted long ago with the bill's own photo; 2 posted long ago, its file missing; 3 posted yesterday;
-- 4 still open; 5 rejected long ago; 6 two photos but the bill holds one; 7 two photos and the bill holds two, but the
-- app only ever got the newer one (the other bill photo is a picture the owner added); 8 rejected, yet a bill was posted.
set session_replication_role=replica;
create function pg_temp.d(n int) returns uuid language sql as $$ select ('ec300000-0000-0000-0000-0000000001'||lpad(n::text,2,'0'))::uuid $$;
create function pg_temp.f(n int) returns text language sql as $$ select concat_ws('/',current_setting('dg.t'),current_setting('dg.s'),pg_temp.d(n),pg_temp.d(n)||'.webp') $$;
create function pg_temp.b(n int) returns uuid language sql as $$ select ('ec300000-0000-0000-0000-0000000002'||lpad(n::text,2,'0'))::uuid $$;
insert into purchase_drafts(id,tenant_id,shop_id,ai_key_id,proposed_supplier_name,status,purchase_bill_id,client_id,updated_at)
 select pg_temp.d(n),current_setting('dg.t')::uuid,current_setting('dg.s')::uuid,gen_random_uuid(),'X',st,
  case when st='posted' then pg_temp.b(n) end,'dg-'||n,(extract(epoch from now())*1000)::bigint-days*86400000::bigint
 from (values (1,'posted',8),(2,'posted',8),(3,'posted',1),(4,'in_review',90),(5,'rejected',31),(6,'posted',8),(7,'posted',8),(8,'rejected',31)) v(n,st,days);
insert into purchase_draft_photos(tenant_id,draft_id,mime,bytes,sha256,client_id)
 select current_setting('dg.t')::uuid,pg_temp.d(n),'image/jpeg','\xffd8ff'::bytea,repeat(k::text,64),'dgp-'||n||'-'||k
 from (values (1,1),(2,1),(3,1),(4,1),(5,1),(6,1),(6,2),(7,1),(7,2),(8,1)) v(n,k);
update purchase_drafts d set photo_path='db:'||(select p.id from purchase_draft_photos p where p.draft_id=d.id order by p.client_id desc limit 1)
 where d.tenant_id=current_setting('dg.t')::uuid;
-- Since 0104 the device says which photo it kept (here: the one in photo_path).
update purchase_draft_photos p set handed_at=now() from purchase_drafts d where d.id=p.draft_id and d.photo_path='db:'||p.id;
insert into purchase_bill_images(tenant_id,shop_id,purchase_bill_id,sort_order,storage_path,created_by,client_id)
 select current_setting('dg.t')::uuid,current_setting('dg.s')::uuid,pg_temp.b(n),1,pg_temp.f(n),'ec300000-0000-0000-0000-000000000001','dgi-'||n
 from generate_series(1,8) n where n in (1,2,3,6,7);
insert into purchase_bill_images(tenant_id,shop_id,purchase_bill_id,sort_order,storage_path,created_by,client_id)
 values (current_setting('dg.t')::uuid,current_setting('dg.s')::uuid,pg_temp.b(7),2,replace(pg_temp.f(7),'.webp','.pdf'),'ec300000-0000-0000-0000-000000000001','dgi-7b');
insert into purchase_bills(tenant_id,shop_id,business_date,subtotal_paise,total_paise,client_id,bill_code,created_by)
 values (current_setting('dg.t')::uuid,current_setting('dg.s')::uuid,current_date,0,0,pg_temp.d(8)::text,'37XA-MMUP','ec300000-0000-0000-0000-000000000001');
insert into storage.objects(bucket_id,name) select 'bill-documents',pg_temp.f(n) from generate_series(1,8) n where n in (1,3,6,7)
 union all select 'bill-documents',replace(pg_temp.f(7),'.webp','.pdf');
set session_replication_role=origin;
select is(purge_ai_draft_photos(),'{"photos":3,"bytes":9}'::jsonb,'three copies are dropped');
select is((select count(*) from purchase_draft_photos where draft_id=pg_temp.d(1)),0::bigint,'posted a week ago and the bill has its photo: gone');
select is((select count(*) from purchase_draft_photos where draft_id=pg_temp.d(5)),0::bigint,'rejected a month ago: gone');
select is((select array_agg(client_id) from purchase_draft_photos where draft_id=pg_temp.d(7)),array['dgp-7-1'],
 'two pages sent, the app got the newer one: the older page is never dropped, however many photos the bill has');
select is((select array_agg(distinct right(draft_id::text,1) order by right(draft_id::text,1)) from purchase_draft_photos where tenant_id=current_setting('dg.t')::uuid),
 array['2','3','4','6','7','8'],'kept: file missing in Storage, posted yesterday, still open, a page the bill lacks, rejected but posted');
select is((select count(*) from purchase_drafts where tenant_id=current_setting('dg.t')::uuid),8::bigint,'the drafts themselves stay');
select is(purge_ai_draft_photos(),'{"photos":0,"bytes":0}'::jsonb,'running it again drops nothing');
select * from finish();
rollback;
