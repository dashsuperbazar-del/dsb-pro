-- Packet aierrmask (mig 0114): AI RPCs must not leak raw Postgres error text (F1 / CWE-209).
-- Intentional 'DSB_...' validation errors still reach the caller; any other (internal) error is
-- replaced by a single generic message and logged server-side.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users(id) values ('c1000000-0000-0000-0000-000000000001');

create function pg_temp.ai(p_key text) returns void language sql as
 $$ select set_config('request.jwt.claims','{"role":"anon"}',true),
           set_config('request.headers',json_build_object('x-dsb-ai-key',p_key)::text,true) $$;
grant execute on function pg_temp.ai(text) to anon;

-- owner sets up a tenant, a supplier and one active AI key
select set_config('request.jwt.claims',
  json_build_object('sub','c1000000-0000-0000-0000-000000000001','role','authenticated')::text,true);
set role authenticated;
select create_tenant('Mask Co','mask-co','Mask Shop','mask-tenant');
select set_config('m.shop',(select id::text from shops where tenant_id=current_tenant_id() and is_default limit 1),false);
insert into parties(tenant_id,name,client_id) values (current_tenant_id(),'Sup','mask-sup');
select set_config('m.party',(select id::text from parties where client_id='mask-sup'),false);
select set_config('m.key',(create_ai_key(current_setting('m.shop')::uuid)->>'key'),false);
reset role;

-- the masking helper exists, is locked down, and is not directly callable by anon
select ok(to_regprocedure('public.dsb_client_error(text,text)') is not null,
  'dsb_client_error(text,text) exists');
select ok(not has_function_privilege('anon',
  to_regprocedure('public.dsb_client_error(text,text)'),'execute'),
  'anon cannot execute dsb_client_error directly');

-- every AI RPC that used to leak now routes its handler through the helper (drift guard)
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.prokind='f'
     and p.proname in ('ai_catalog','ai_draft_photo','ai_draft_upsert','ai_drafts_mine',
                       'ai_hint_save','ai_learned','ai_suppliers')
     and position('dsb_client_error' in p.prosrc) > 0), 7,
  'all 7 AI RPCs mask errors via dsb_client_error');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.prokind='f' and p.prosrc ~ 'left\(SQLERRM, ?300\)'), 0,
  'no AI RPC returns raw left(SQLERRM,300) any more');

-- helper logic in isolation
select is(dsb_client_error('P0001','DSB_AI_INVALID: search 1 to 60 characters'),
  'DSB_AI_INVALID: search 1 to 60 characters', 'DSB_ messages pass through unchanged');
select is(dsb_client_error('22P02','invalid input syntax for type bigint: "oops"'),
  'DSB_INTERNAL: something went wrong, please try again', 'internal error text is masked');

-- end to end as the AI key: validation error surfaces, internal cast error is masked
select pg_temp.ai(current_setting('m.key'));
set role anon;
select is((ai_catalog('')->>'error'),
  'DSB_AI_INVALID: search 1 to 60 characters',
  'intentional DSB_ validation error still reaches the AI caller');
select is((ai_draft_upsert(jsonb_build_object(
    'client_id','mask-1','supplier_id',current_setting('m.party'),'bill_date','notadate',
    'lines',jsonb_build_array(jsonb_build_object('proposed_item_name','x','qty',1,'unit_price_paise',100))
  ))->>'error'),
  'DSB_INTERNAL: something went wrong, please try again',
  'internal cast error is masked (no raw Postgres text leaks to the AI caller)');
reset role;

select finish();
rollback;
