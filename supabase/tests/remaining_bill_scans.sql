begin;
create extension if not exists pgtap with schema extensions;
select plan(33);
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
  jsonb_build_object('id',pg_temp.id('s'),'already',true,'status','scan'),'a retry of the same send is the same scan');
select is(send_bill_scan(pg_temp.id('shop'),'c2',jsonb_build_array(pg_temp.pg('image/jpeg','b')))->>'id',current_setting('ai.s'),'a photo already waiting never makes a second bill');
select is((select count(*) from purchase_drafts where tenant_id=pg_temp.id('tenant')),1::bigint,'and leaves nothing behind');
select throws_like($$select send_bill_scan(pg_temp.id('shop'),'c3',jsonb_build_array(pg_temp.pg('image/jpeg','c'),pg_temp.pg('image/jpeg','a')))$$,'%not a image/jpeg%','one bad page refuses the bill');
select is((select count(*) from purchase_drafts where tenant_id=pg_temp.id('tenant')),1::bigint,'no half-sent bill stays');
select throws_like($$select send_bill_scan(pg_temp.id('shop'),'c4','[]')$$,'%1 to 6 photos%','a bill needs a photo');
select throws_like($$select send_bill_scan(pg_temp.id('oshop'),'c5',jsonb_build_array(pg_temp.pg('image/jpeg','c')))$$,'%','not into another tenant''s shop');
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
select lives_ok($$select reject_purchase_draft(pg_temp.id('r'),'Removed')$$,'a waiting bill can be removed');
select isnt(send_bill_scan(pg_temp.id('shop'),'c8',jsonb_build_array(pg_temp.pg('image/jpeg','c')))->>'id',current_setting('ai.r'),'and the photo sent again as a new one');

-- Cleaning up
reset role;
select is((select count(*) from purchase_draft_photos where draft_id=pg_temp.id('s') and handed_at is not null),2::bigint,'both pages are marked as given to the app');
select is((purge_ai_draft_photos()->>'photos')::int,0,'nothing recent is cleaned');
select throws_like($$update purchase_drafts set ai_key_id=null where id=pg_temp.id('s')$$,'%purchase_drafts_ai_key_check%','only an unread scan may lack its key');
select is((select count(*) from purchase_bills where tenant_id=pg_temp.id('tenant'))+(select count(*) from stock_movements where tenant_id=pg_temp.id('tenant')),0::bigint,'no bill and no stock from any of this');
select ok(not has_function_privilege('authenticated','ai_scans()','execute') and not has_function_privilege('anon','send_bill_scan(uuid,text,jsonb)','execute'),'each side only has its own functions');
select * from finish();
rollback;
