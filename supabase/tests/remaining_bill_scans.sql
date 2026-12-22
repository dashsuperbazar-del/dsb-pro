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
-- other tenant
select pg_temp.act('3');
select create_tenant('Other Co','other-co','Other Shop','ai-other');
select set_config('ai.oshop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
insert into items(tenant_id,name,unit1,client_id) values (current_tenant_id(),'Sugar Secret','kg','ai-osugar');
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

-- Sending
select set_config('ai.s',send_bill_scan(pg_temp.id('shop'),'c1',jsonb_build_array(pg_temp.pg('image/png','a'),pg_temp.pg('image/jpeg','b')))->>'id',false);
select is((select status||':'||coalesce(ai_key_id::text,'none') from purchase_drafts where id=pg_temp.id('s')),'scan:none','a sent bill waits, with no AI key yet');
select is(send_bill_scan(pg_temp.id('shop'),'c1',jsonb_build_array(pg_temp.pg('image/png','a'))),
  jsonb_build_object('id',pg_temp.id('s'),'status','scan','match','send'),'a retry of the same send is the same scan');
select is(send_bill_scan(pg_temp.id('shop'),'c2',jsonb_build_array(pg_temp.pg('image/jpeg','c'),pg_temp.pg('image/jpeg','b'))),
  jsonb_build_object('id',pg_temp.id('s'),'status','scan','match','photo'),'a photo already waiting never makes a second bill, and the answer says so');
select is((select count(*) from purchase_drafts where tenant_id=pg_temp.id('tenant')),1::bigint,'and leaves nothing behind');
select throws_like($$select send_bill_scan(pg_temp.id('shop'),'c3',jsonb_build_array(pg_temp.pg('image/jpeg','c'),pg_temp.pg('image/jpeg','a')))$$,'%not a image/jpeg%','one bad page refuses the bill');
select is((select count(*) from purchase_drafts where tenant_id=pg_temp.id('tenant')),1::bigint,'no half-sent bill stays');
select throws_like($$select send_bill_scan(pg_temp.id('shop'),'c4','[]')$$,'%1 to 6 photos%','a bill needs a photo');
select throws_like($$select send_bill_scan(pg_temp.id('oshop'),'c5',jsonb_build_array(pg_temp.pg('image/jpeg','c')))$$,'%shop%','not into another tenant''s shop');
select pg_temp.act('4');
select throws_like($$select send_bill_scan(pg_temp.id('shop'),'c6',jsonb_build_array(pg_temp.pg('image/jpeg','c')))$$,'%not permitted%','staff cannot send bills');
select pg_temp.act('1');
select throws_like($$select start_purchase_draft_review(pg_temp.id('s'))$$,'%not been read yet%','an unread bill cannot be opened');
select pg_temp.act('3');
select set_config('ai.ok',(create_ai_key(pg_temp.id('oshop'))->>'key'),false);

-- Another shop's key sees nothing
reset role; set role anon;
select pg_temp.ai(current_setting('ai.ok'));
select is(ai_scans(),'[]'::jsonb,'another shop''s key sees no waiting bill');
select alike(ai_draft_upsert(jsonb_build_object('id',current_setting('ai.s'),'proposed_supplier_name','X','lines',pg_temp.line()))->>'error','%draft not found%','nor can it fill one');
select alike(ai_scan_problem(pg_temp.id('s'),'x')->>'error','%not waiting%','nor mark one');

-- Reading
select pg_temp.ai(current_setting('ai.k'));
select is(jsonb_array_length(ai_scans()->0->'pages'),2,'the key sees the bill with both pages');
select set_config('ai.p1',ai_scans()->0->'pages'->>0,false);
select is(ai_scan_photo(pg_temp.id('p1'))->>'data',current_setting('ai.a'),'page 1 is the first photo, byte for byte');
select throws_like($$select purchase_draft_photo_pages(current_setting('ai.s')::uuid)$$,'%permission denied%','the staff reader is closed to the AI');
select throws_like($$select send_bill_scan(gen_random_uuid(),'x','[]')$$,'%permission denied%','and so is sending');
select is(ai_scan_problem(pg_temp.id('s'),'  Too dark  ')->>'id',current_setting('ai.s'),'an unreadable bill is marked');
select is(ai_scans(),'[]'::jsonb,'and is not offered again');
select is(ai_draft_upsert(jsonb_build_object('id',current_setting('ai.s'),'supplier_id',current_setting('ai.party'),'lines',pg_temp.line())),
  jsonb_build_object('id',pg_temp.id('s'),'version',2),'reading fills the same draft');
select alike(ai_scan_photo(pg_temp.id('p1'))->>'error','%not waiting%','a read bill''s photo is no longer given out');
reset role; set role authenticated;
select pg_temp.act('1');
select is((select status||':'||(ai_key_id is not null)||':'||coalesce(scan_problem,'none') from purchase_drafts where id=pg_temp.id('s')),'ai_draft:true:none','it is an ordinary AI draft now');
select is((select jsonb_agg(e->>'mime') from jsonb_array_elements(purchase_draft_photo_pages(pg_temp.id('s'))) e),'["image/png","image/jpeg"]'::jsonb,'New Bill gets every page, in order');
select is(start_purchase_draft_review(pg_temp.id('s')),2,'and can open it');
select pg_temp.act('3');
select throws_like($$select purchase_draft_photo_pages(current_setting('ai.s')::uuid)$$,'%draft not found%','another tenant cannot read the pages');

-- Once opened, the AI is out
reset role; set role anon;
select pg_temp.ai(current_setting('ai.k'));
select alike(ai_draft_upsert(jsonb_build_object('id',current_setting('ai.s'),'proposed_supplier_name','X','lines',pg_temp.line()))->>'error','%LOCKED%','the AI cannot change an opened bill');
reset role; set role authenticated;
select pg_temp.act('1');

-- Removing, then sending the same photo again
select set_config('ai.r',send_bill_scan(pg_temp.id('shop'),'c7',jsonb_build_array(pg_temp.pg('image/jpeg','c')))->>'id',false);
select lives_ok($$select remove_bill_scan(pg_temp.id('r'))$$,'a waiting bill can be removed');
select is(send_bill_scan(pg_temp.id('shop'),'c7',jsonb_build_array(pg_temp.pg('image/jpeg','c')))->>'status','rejected','sending that same bill again says it was removed');
select throws_like($$select remove_bill_scan(pg_temp.id('s'))$$,'%has just been read%','Remove never touches a bill that was read');
select isnt(send_bill_scan(pg_temp.id('shop'),'c8',jsonb_build_array(pg_temp.pg('image/jpeg','c')))->>'id',current_setting('ai.r'),'and the photo sent again as a new one');

-- Cleaning up: posted 8 days ago, the bill holds two pictures, but the device kept only page 1 of this draft
select set_config('ai.p2',(select e->>'id' from jsonb_array_elements(purchase_draft_photo_pages(pg_temp.id('s'))) with ordinality x(e,n) where n=2),false);
select purchase_draft_photos_kept(pg_temp.id('s'),array[pg_temp.id('p1')]);
select pg_temp.act('3');
select throws_like($$select purchase_draft_photos_kept(pg_temp.id('s'),array[pg_temp.id('p2')])$$,'%draft not found%','another tenant cannot mark photos');
reset role;
set session_replication_role=replica;
insert into purchase_bills(id,tenant_id,shop_id,business_date,subtotal_paise,total_paise,client_id,bill_code,created_by)
 values ('a1000000-0000-0000-0000-0000000000b1',pg_temp.id('tenant'),pg_temp.id('shop'),current_date,0,0,current_setting('ai.s'),'37XA-MMUP','a1000000-0000-0000-0000-000000000001');
update purchase_drafts set status='posted',purchase_bill_id='a1000000-0000-0000-0000-0000000000b1',updated_at=(extract(epoch from now())*1000)::bigint-8*86400000::bigint where id=pg_temp.id('s');
insert into purchase_bill_images(tenant_id,shop_id,purchase_bill_id,sort_order,storage_path,created_by,client_id)
 select pg_temp.id('tenant'),pg_temp.id('shop'),'a1000000-0000-0000-0000-0000000000b1',n,concat_ws('/',current_setting('ai.tenant'),current_setting('ai.shop'),current_setting('ai.s'),current_setting('ai.s')||case n when 1 then '.webp' else '.pdf' end),
  'a1000000-0000-0000-0000-000000000001','bsi-'||n from generate_series(1,2) n;
insert into storage.objects(bucket_id,name) select 'bill-documents',storage_path from purchase_bill_images where client_id like 'bsi-%';
set session_replication_role=origin;
select is((purge_ai_draft_photos()->>'photos')::int,1,'only the page the device kept is dropped');
select is((select id from purchase_draft_photos where draft_id=pg_temp.id('s')),pg_temp.id('p2'),'the page the bill never got stays, however many pictures the bill has');
update purchase_draft_photos set handed_at=now() where id=pg_temp.id('p2');
set session_replication_role=replica;
update purchase_drafts set updated_at=(extract(epoch from now())*1000)::bigint-8*86400000::bigint where id=pg_temp.id('s');
set session_replication_role=origin;
select is((purge_ai_draft_photos()->>'photos')::int,1,'once both are kept, both are dropped');
set role authenticated;
select pg_temp.act('1');
select is(send_bill_scan(pg_temp.id('shop'),'c9',jsonb_build_array(pg_temp.pg('image/png','a')))->>'match','photo','the photo of a posted bill is still known after its picture is gone');
reset role;
set session_replication_role=replica;
insert into purchase_bills(id,tenant_id,shop_id,business_date,subtotal_paise,total_paise,client_id,bill_code,created_by,edited_from_id)
 values ('a1000000-0000-0000-0000-0000000000b2',pg_temp.id('tenant'),pg_temp.id('shop'),current_date,0,0,'bs-corrected','38XA-MMUP','a1000000-0000-0000-0000-000000000001','a1000000-0000-0000-0000-0000000000b1');
update purchase_bills set status='VOID',voided_at=now(),replaced_by_id='a1000000-0000-0000-0000-0000000000b2' where id='a1000000-0000-0000-0000-0000000000b1';
set session_replication_role=origin;
set role authenticated;
select pg_temp.act('1');
select is(send_bill_scan(pg_temp.id('shop'),'c11',jsonb_build_array(pg_temp.pg('image/png','a')))->>'match','photo','a corrected bill still counts: its photo is refused');
reset role;
set session_replication_role=replica;
update purchase_bills set status='VOID',voided_at=now() where id='a1000000-0000-0000-0000-0000000000b2';
update purchase_drafts set status='in_review',purchase_bill_id=null where id=pg_temp.id('s');
set session_replication_role=origin;
set role authenticated;
select pg_temp.act('1');
select is(send_bill_scan(pg_temp.id('shop'),'c10',jsonb_build_array(pg_temp.pg('image/png','a')))->>'match','none','once the correction is voided too, it can be scanned again, linked to its draft or not');
reset role;
select throws_like($$update purchase_drafts set ai_key_id=null where id=pg_temp.id('s')$$,'%purchase_drafts_ai_key_check%','only an unread scan may lack its key');
select is((select count(*) from stock_movements where tenant_id=pg_temp.id('tenant')),0::bigint,'no stock moves from any of this');
select ok(not has_function_privilege('authenticated','ai_scans()','execute') and not has_function_privilege('anon','send_bill_scan(uuid,text,jsonb)','execute'),'each side only has its own functions');
select * from finish();
rollback;
