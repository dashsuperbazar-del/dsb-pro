begin;
create extension if not exists pgtap with schema extensions;
select plan(13);
insert into auth.users(id) values
 ('a1000000-0000-0000-0000-000000000001'),('a1000000-0000-0000-0000-000000000002'),('a1000000-0000-0000-0000-000000000003');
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
set role authenticated;


select pg_temp.act('1');
select set_config('ai.k',(create_ai_key(pg_temp.id('shop'))->>'key'),false);
set role anon;
select pg_temp.ai(current_setting('ai.k'));
select set_config('ai.d',(ai_draft_upsert(jsonb_build_object('client_id','p1','supplier_id',current_setting('ai.party'),
  'lines',jsonb_build_array(jsonb_build_object('item_id',current_setting('ai.item'),'qty',1,'unit_price_paise',100))))->>'id'),false);
-- a tiny real PNG header + bytes; a JPEG header; text pretending to be an image
select set_config('ai.png',encode('\x89504e470d0a1a0a0000000d49484452'::bytea,'base64'),false);
select ok(ai_draft_photo(pg_temp.id('d'),'image/png',current_setting('ai.png')) ? 'id','AI attaches a photo to its draft');
select is(ai_draft_photo(pg_temp.id('d'),'image/png',current_setting('ai.png'))->>'id',
  ai_draft_photo(pg_temp.id('d'),'image/png',current_setting('ai.png'))->>'id','same photo again: same id, no copy');
select alike(ai_draft_photo(pg_temp.id('d'),'image/jpeg',encode('hello world'::bytea,'base64'))->>'error','%not a image/jpeg%','text posing as a photo refused');
select alike(ai_draft_photo(pg_temp.id('d'),'application/pdf',current_setting('ai.png'))->>'error','%jpeg, png or webp%','other types refused');
select alike(ai_draft_photo(gen_random_uuid(),'image/png',current_setting('ai.png'))->>'error','%draft not found%','unknown draft refused');
select throws_like($$select purchase_draft_photo(current_setting('ai.d')::uuid)$$,'%permission denied%','AI cannot read photos back');
select throws_like($$select * from purchase_draft_photos$$,'%permission denied%','no direct table read for AI');
select pg_temp.act('1');
set role authenticated;
select pg_temp.act('1');
select throws_like($$select bytes from purchase_draft_photos$$,'%permission denied%','no direct table read for staff');
select is(decode(purchase_draft_photo(pg_temp.id('d'))->>'data','base64'),'\x89504e470d0a1a0a0000000d49484452'::bytea,'owner gets the exact bytes');
select is(purchase_draft_photo(pg_temp.id('d'))->>'mime','image/png','with its type');
select pg_temp.act('3');
select throws_like($$select purchase_draft_photo(current_setting('ai.d')::uuid)$$,'%draft not found%','other tenant cannot read it');
select pg_temp.act('1');
select start_purchase_draft_review(pg_temp.id('d'));
set role anon;
select pg_temp.ai(current_setting('ai.k'));
select alike(ai_draft_photo(pg_temp.id('d'),'image/png',current_setting('ai.png'))->>'error','%already opened%','no photo once the owner opened the draft');
reset role;
select ok(exists(select 1 from pg_class where relname='purchase_draft_photos' and relrowsecurity),'RLS on photos');
select * from finish();
rollback;
