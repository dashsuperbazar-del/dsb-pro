-- Packet AI1 (mig 0097): AI key writes purchase drafts only; owner links a bill posted with client_id = draft id.
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);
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

select ok(exists(select 1 from pg_class where relname='purchase_drafts' and relrowsecurity) and
 exists(select 1 from pg_class where relname='purchase_draft_lines' and relrowsecurity) and
 exists(select 1 from pg_class where relname='ai_keys' and relrowsecurity),'RLS on all AI tables');
select pg_temp.act('2');
select throws_like($$select create_ai_key(current_setting('ai.shop')::uuid)$$,'%not permitted%','manager cannot create a key');
select pg_temp.act('1');
select set_config('ai.k1',(create_ai_key(pg_temp.id('shop'))->>'key'),false);
select set_config('ai.k',(create_ai_key(pg_temp.id('shop'))->>'key'),false);
select is((select count(*)::int from ai_keys where revoked_at is null),1,'one active key per shop (new key revokes old)');
select throws_like($$select key_hash from ai_keys$$,'%permission denied%','key hash is not readable');
select ok((select expires_at between now()+interval '89 days' and now()+interval '91 days' from ai_keys where revoked_at is null),'expires in 90 days');

set role anon;
select pg_temp.ai(current_setting('ai.k1'));
select throws_like($$select ai_suppliers('ram')$$,'%DSB_AI_KEY_INVALID%','revoked key refused');
select pg_temp.ai('dsbai_'||repeat('0',64));
select throws_like($$select ai_suppliers('ram')$$,'%DSB_AI_KEY_INVALID%','unknown key refused');
select set_config('request.headers','{}',true);
select throws_like($$select ai_suppliers('ram')$$,'%DSB_AI_KEY_INVALID%','no key refused');
select pg_temp.ai(current_setting('ai.k'));
select is(jsonb_array_length(ai_suppliers('ram')),1,'AI sees supplier names');
select ok(ai_suppliers('ram')->0 ? 'name' and not (ai_suppliers('ram')->0 ? 'phone'),'supplier: id + name only');
select is(jsonb_array_length(ai_catalog('sugar')),1,'AI sees only its tenant items');
select throws_like($$select post_purchase(current_setting('ai.shop')::uuid,current_setting('ai.party')::uuid,'X','2026-12-01',0,0,gen_random_uuid()::text,'[]',null)$$,'%permission denied%','AI cannot post a purchase');
select throws_like($$select * from purchase_drafts$$,'%permission denied%','AI cannot read tables directly');
select throws_like($$select link_purchase_draft(gen_random_uuid(),1,gen_random_uuid())$$,'%permission denied%','AI cannot link/approve');
select ok(ai_draft_upsert(jsonb_build_object('client_id','x','supplier_id',current_setting('ai.party'),
 'lines',jsonb_build_array(jsonb_build_object('item_id',current_setting('ai.oitem'),'qty',1,'unit_price_paise',100))))->>'error' like '%item not found%','other tenant item refused');
select throws_like($$select count(*) from ai_calls$$,'%permission denied%','AI cannot read the call log');
select set_config('ai.d',(ai_draft_upsert(jsonb_build_object('client_id','bill-1','supplier_id',current_setting('ai.party'),'bill_no','B-7',
 'bill_date','2026-12-15','printed_total_paise',20000,'lines',jsonb_build_array(
  jsonb_build_object('item_id',current_setting('ai.item'),'qty',2,'unit_price_paise',5000,'printed_line_total_paise',10000),
  jsonb_build_object('proposed_item_name','Toor Dal','qty',1,'unit_price_paise',10000,'received_qty',0,
    'proposed_item',jsonb_build_object('retail_paise',12000,'wholesale_paise',11000))))) ->>'id'),false);
select is((ai_draft_upsert(jsonb_build_object('client_id','bill-1','proposed_supplier_name','x','lines',jsonb_build_array(jsonb_build_object('proposed_item_name','y','qty',1,'unit_price_paise',1))))->>'id')::uuid,
 pg_temp.id('d'),'same client_id replays, no second draft');
select is((ai_draft_upsert(jsonb_build_object('id',current_setting('ai.d'),'supplier_id',current_setting('ai.party'),'bill_no','B-7','bill_date','2026-12-15',
 'printed_total_paise',20000,'lines',jsonb_build_array(jsonb_build_object('item_id',current_setting('ai.item'),'qty',4,'unit_price_paise',5000)))))->>'version','2','edit bumps version');
select is(jsonb_array_length(ai_drafts_mine('ai_draft')),1,'AI lists its own drafts');
reset role; set role authenticated;

select pg_temp.act('3');
select is((select count(*)::int from purchase_drafts),0,'other tenant cannot see drafts');
select pg_temp.act('1');
select is((select count(*)::int from purchase_draft_lines where draft_id=pg_temp.id('d')),3,'old version lines kept (nothing deleted)');
select is((select proposed_item->>'retail_paise' from purchase_draft_lines where draft_id=pg_temp.id('d') and draft_version=1 and line_no=2),'12000','new item prices kept');
select throws_like($$update purchase_drafts set status='posted'$$,'%permission denied%','no client update');
select throws_like($$delete from purchase_draft_lines$$,'%permission denied%','no client delete');
select is(start_purchase_draft_review(pg_temp.id('d')),2,'review returns version');
set role anon;
select pg_temp.ai(current_setting('ai.k'));
select ok(ai_draft_upsert(jsonb_build_object('id',current_setting('ai.d'),'supplier_id',current_setting('ai.party'),'lines',jsonb_build_array(jsonb_build_object('item_id',current_setting('ai.item'),'qty',1,'unit_price_paise',1))))->>'error' like '%DSB_AI_DRAFT_LOCKED%','AI cannot edit while owner reviews');
reset role; set role authenticated;
select pg_temp.act('1');
select set_config('ai.other_bill',post_purchase(pg_temp.id('shop'),pg_temp.id('party'),'Z','2026-12-15',0,0,gen_random_uuid()::text,
 jsonb_build_array(jsonb_build_object('item_id',current_setting('ai.item'),'qty',1,'unit_price_paise',100)),null)::text,false);
select throws_like($$select link_purchase_draft(current_setting('ai.d')::uuid,2,current_setting('ai.other_bill')::uuid)$$,'%DSB_DRAFT_BILL_MISMATCH%','bill not from this draft refused');
select set_config('ai.bill',post_purchase(pg_temp.id('shop'),pg_temp.id('party'),'B-7','2026-12-15',0,0,current_setting('ai.d'),
 jsonb_build_array(jsonb_build_object('item_id',current_setting('ai.item'),'qty',4,'unit_price_paise',5000)),null)::text,false);
select throws_like($$select link_purchase_draft(current_setting('ai.d')::uuid,1,current_setting('ai.bill')::uuid)$$,'%DSB_DRAFT_CHANGED%','stale version refused');
select pg_temp.act('2');
select throws_like($$select link_purchase_draft(current_setting('ai.d')::uuid,2,current_setting('ai.bill')::uuid)$$,'%not permitted%','manager cannot record');
select pg_temp.act('1');
select pg_temp.act('2');
select throws_like($$select reject_purchase_draft(current_setting('ai.d')::uuid,'no')$$,'%already recorded%','cannot reject once a bill exists');
select pg_temp.act('1');
select lives_ok($$select link_purchase_draft(current_setting('ai.d')::uuid,2,current_setting('ai.bill')::uuid)$$,'owner links the bill');
select is((select count(*)::int from ai_calls where fn='ai_draft_upsert'),5,'failed AI calls are still logged (count toward rate limit)');
select lives_ok($$select link_purchase_draft(current_setting('ai.d')::uuid,2,current_setting('ai.bill')::uuid)$$,'replay is harmless');
select * from finish();
rollback;
