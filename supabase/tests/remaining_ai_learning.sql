begin;
create extension if not exists pgtap with schema extensions;
select plan(17);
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
select ok(ai_hint_save('{"supplier":"Banti  Klash","written":"Atta 1KG","means":"Sarvottam Atta 1kg"}') ? 'id','AI saves an owner hint');
select is(ai_hint_save('{"supplier":"banti klash","written":"atta 1kg","means":"Sarvottam Atta 1kg"}')->>'id',
  ai_hint_save('{"supplier":"Banti Klash","written":"Atta 1kg","means":"Sarvottam Atta 1kg"}')->>'id','same hint again: no copy (case/space ignored)');
select ai_hint_save('{"supplier":"banti klash","written":"atta 1kg","means":"Sarvottam Atta 1kg (new pack)"}');
select is(ai_learned('banti')->'hints'->0->>'means','Sarvottam Atta 1kg (new pack)','newest hint wins');
select ai_hint_save('{"supplier":"banti klash","written":"atta 1kg","means":"Sarvottam Atta 1kg"}');
select is(ai_learned('banti')->'hints'->0->>'means','Sarvottam Atta 1kg','re-teaching an older meaning wins again');
select ok(ai_hint_save('{"written":"","means":"x"}') ? 'error','empty hint refused');
select set_config('ai.d',(ai_draft_upsert(jsonb_build_object('client_id','l1','proposed_supplier_name','Banti Klash',
  'lines',jsonb_build_array(jsonb_build_object('proposed_item_name','1KG PRIME','qty',4,'unit_price_paise',5000))))->>'id'),false);
select is(jsonb_array_length(ai_learned('banti')->'posted'),0,'an unposted draft teaches nothing');
select throws_like($$select * from ai_hints$$,'%permission denied%','AI cannot read the table directly');
select pg_temp.act('1');
set role authenticated;
select pg_temp.act('1');
select start_purchase_draft_review(pg_temp.id('d'));
select set_config('ai.bill',post_purchase(pg_temp.id('shop'),pg_temp.id('party'),'B-1','2026-12-15',0,0,current_setting('ai.d'),
 jsonb_build_array(jsonb_build_object('item_id',current_setting('ai.item'),'qty',4,'unit_price_paise',5000)),null)::text,false);
select link_purchase_draft(pg_temp.id('d'),1,current_setting('ai.bill')::uuid);
select is((select count(*)::int from ai_hints),3,'owner sees the hints');
set role anon;
select pg_temp.ai(current_setting('ai.k'));
select is(ai_learned('banti')->'posted'->0->>'party','Ram Traders','learned: bill text → the party the owner recorded');
select is(ai_learned('ram')->'posted'->0->'lines'->0->>'item','Sugar','learned: written line → recorded item');
select is(ai_learned('ram')->'posted'->0->'lines'->0->>'written','1KG PRIME','with the written text');
select is(ai_learned('ram')->'posted'->0->'lines'->0->>'unitName','kg','learned: the unit the owner recorded');
select is(ai_learned('ram')->'posted'->0->>'billNo','B-1','learned: bill no. and totals as recorded');
-- 0100: the owner edits the posted bill (5 instead of 4): learning follows the edit.
select pg_temp.act('1');
set role authenticated;
select pg_temp.act('1');
select edit_purchase_bill(current_setting('ai.bill')::uuid,gen_random_uuid()::text,jsonb_build_object('party_id',current_setting('ai.party'),
  'payment_type','credit','total_paise',25000,'round_off_paise',0,'lines',jsonb_build_array(jsonb_build_object('item_id',current_setting('ai.item'),
  'qty','5','unit_price_paise',5000,'discount_bp',0,'gst_bp',null,'line_total_paise',25000))));
set role anon;
select pg_temp.ai(current_setting('ai.k'));
select is((ai_learned('ram')->'posted'->0->'recorded'->0->>'qty')::numeric,5::numeric,'learned from the edited bill (as it stands now)');
select is(ai_learned('ram')->'posted'->0->>'totalPaise','25000','with the edited total');
-- voided with no replacement: nothing to learn
select pg_temp.act('1');
set role authenticated;
select pg_temp.act('1');
select void_purchase((select id from purchase_bills where edited_from_id=current_setting('ai.bill')::uuid),'test void');
set role anon;
select pg_temp.ai(current_setting('ai.k'));
select is(jsonb_array_length(ai_learned('ram')->'posted'),0,'a voided bill teaches nothing');
select pg_temp.act('3');
set role authenticated;
select pg_temp.act('3');
select is((select count(*)::int from ai_hints),0,'other tenant sees no hints');
select * from finish();
rollback;
