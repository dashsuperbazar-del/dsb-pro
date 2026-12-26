-- 0112 billreader (owner, 26 Dec: "a button that starts the Claude bill entry"): the photographed bills that wait are read
-- when the owner taps Read now, not only at the next 4-hour check. The tap starts the owner's own bill reading task at
-- Claude, over its fixed address, with the private token the owner made for that one task.
-- Risks this guards against:
--  * The token leaking. It is kept in the database's encrypted store (Vault) and is never returned, logged, exported or
--    sent to a phone. It can start that one task and nothing else.
--  * The database being used to call another address. Only the task's id is stored; the address is written here.
--  * The plan being used up by repeated taps. Only when a bill waits, and not again while the bills of the last start are
--    still being read (5 minutes, one more for each further bill). No clear answer counts as started, because a second
--    start would be a second run.
--  * A start that failed looking like one that worked. Every refusal comes back with its reason and is kept; without a
--    working AI key (0097) the task could read nothing, so it is not started at all.
--  * One bill read twice, by the tap and by the 4-hour check: both fill the same draft (0104), as before.
-- Nothing here touches a bill, stock, a balance or a draft.

-- Supabase's live servers put this extension in "extensions" whatever a migration asks for (supautils), so nothing else works
-- there. It can call any address: the API serves only public and graphql_public, and one function here uses it.
create extension if not exists http with schema extensions;
do $$ declare v_schema text; begin
 select n.nspname into v_schema from pg_extension e join pg_namespace n on n.oid=e.extnamespace where e.extname='http';
 if v_schema is distinct from 'extensions' then raise exception 'the http extension is in schema "%", not in "extensions"',coalesce(v_schema,'none'); end if;
end $$;

create table bill_readers(
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references tenants(id),
 shop_id uuid not null references shops(id) unique,
 routine_id text not null check(routine_id ~ '^trig_[A-Za-z0-9]{10,60}$'),
 secret_id uuid not null,
 last_started_at timestamptz,
 next_start_at timestamptz,
 last_problem text check(last_problem in ('key','token','paused','gone','limit','down','unknown')),
 created_by uuid default auth.uid(), created_at timestamptz not null default now(),
 updated_at bigint not null default 0, deleted_at bigint, client_id text
);
create trigger bill_readers_set_updated_at before insert or update on bill_readers for each row execute function set_updated_at();
create trigger audit_bill_readers after insert or update on bill_readers for each row execute function audit_row_change();
alter table bill_readers enable row level security;
revoke all on bill_readers from public,anon,authenticated;
grant select(id,tenant_id,shop_id,last_started_at,next_start_at,last_problem,created_by,created_at,updated_at,deleted_at,client_id) on bill_readers to authenticated;
create policy bill_readers_read on bill_readers for select
 using(tenant_id=current_tenant_id() and "current_role"() in ('owner','manager'));

-- Owner only: the address and the token that claude.ai shows for the task. A new token replaces the old one.
create function set_bill_reader(p_shop_id uuid,p_address text,p_token text) returns void
language plpgsql security definer set search_path=public as $$
declare v_routine text; v_token text:=btrim(coalesce(p_token,''),E' \t\r\n'); v_r bill_readers%rowtype; v_secret uuid;
begin
 if coalesce("current_role"(),'')<>'owner' then raise exception 'not permitted'; end if;
 perform phase3_assert_shop(p_shop_id);
 v_routine:=substring(btrim(coalesce(p_address,''),E' \t\r\n') from '^(?:https://api\.anthropic\.com/v1/claude_code/routines/)?(trig_[A-Za-z0-9]{10,60})(?:/fire)?$');
 if v_routine is null then raise exception 'DSB_READER_INVALID: this is not the link Claude shows for the task'; end if;
 if v_token !~ '^sk-ant-oat[0-9]{2}-[A-Za-z0-9_-]+$' or char_length(v_token) not between 30 and 500 then raise exception 'DSB_READER_INVALID: this is not a token for the task'; end if;
 perform pg_advisory_xact_lock(hashtextextended('bill-reader:'||p_shop_id,0));
 select * into v_r from bill_readers where shop_id=p_shop_id for update;
 if found and exists(select 1 from vault.secrets where id=v_r.secret_id) then
   v_secret:=v_r.secret_id; perform vault.update_secret(v_secret,v_token);
 else v_secret:=vault.create_secret(v_token,null,'DSB Pro: starts the bill reading task'); end if;
 insert into bill_readers(tenant_id,shop_id,routine_id,secret_id) values (current_tenant_id(),p_shop_id,v_routine,v_secret)
 on conflict(shop_id) do update set routine_id=excluded.routine_id,secret_id=excluded.secret_id,last_started_at=null,next_start_at=null,last_problem=null,deleted_at=null;
end $$;

-- Owner only: Read now is switched off and the token is gone from the store.
create function remove_bill_reader(p_shop_id uuid) returns void
language plpgsql security definer set search_path=public as $$
declare v_r bill_readers%rowtype;
begin
 if coalesce("current_role"(),'')<>'owner' then raise exception 'not permitted'; end if;
 perform phase3_assert_shop(p_shop_id);
 update bill_readers set deleted_at=(extract(epoch from now())*1000)::bigint where shop_id=p_shop_id and deleted_at is null returning * into v_r;
 if found then delete from vault.secrets where id=v_r.secret_id; end if;
end $$;

-- The call itself: the answer's status, or 0 when there was no clear answer. Never called by a client.
create function dsb_start_reader(p_routine text,p_token text,p_ms integer) returns integer
language plpgsql security definer set search_path=public as $$
declare v_status integer;
begin
 perform extensions.http_set_curlopt('CURLOPT_CONNECTTIMEOUT_MS',least(p_ms,4000)::text),extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS',p_ms::text);
 select status into v_status from extensions.http((
   'POST','https://api.anthropic.com/v1/claude_code/routines/'||p_routine||'/fire',
   array[extensions.http_header('Authorization','Bearer '||p_token),extensions.http_header('anthropic-version','2023-06-01'),
     extensions.http_header('anthropic-beta','experimental-cc-routine-2026-04-01')],
   'application/json','{}')::extensions.http_request);
 return coalesce(v_status,0);
-- What the extension raises when the connection fails or ends early. Anything else is a fault here and must be seen.
exception when internal_error then return 0;
end $$;
revoke all on function dsb_start_reader(text,text,integer) from public,anon,authenticated;

-- Owner/manager: read the waiting bills now. {state: started | running | none | failed, waiting, since, next, problem}
create function start_bill_reading(p_shop_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_r bill_readers%rowtype; v_token text; v_waiting int; v_status int; v_problem text; v_started boolean:=false; v_next timestamptz;
begin
 if coalesce("current_role"(),'') not in ('owner','manager') then raise exception 'not permitted'; end if;
 perform phase3_assert_shop(p_shop_id);
 -- Two taps, or two phones: the second waits here and then finds it running.
 select * into v_r from bill_readers where shop_id=p_shop_id and deleted_at is null for update;
 if found then select decrypted_secret into v_token from vault.decrypted_secrets where id=v_r.secret_id; end if;
 if v_token is null then raise exception 'DSB_READER_NOT_SET: Read now is not set up yet'; end if;
 select count(*) into v_waiting from purchase_drafts where shop_id=p_shop_id and status='scan' and scan_problem is null and deleted_at is null;
 if v_waiting=0 then return jsonb_build_object('state','none','waiting',0); end if;
 -- Bills of the last start are still waiting. When only newer ones wait, that run is over.
 if v_r.next_start_at>now() and exists(select 1 from purchase_drafts where shop_id=p_shop_id and status='scan' and scan_problem is null
   and deleted_at is null and created_at<=v_r.last_started_at) then
   return jsonb_build_object('state','running','waiting',v_waiting,'since',v_r.last_started_at,'next',v_r.next_start_at);
 end if;
 if not exists(select 1 from ai_keys where shop_id=p_shop_id and revoked_at is null and deleted_at is null and expires_at>now()) then
   v_problem:='key';
 else
   -- The server ends a request after 8 seconds and would forget the start: time spent waiting for another phone is taken off.
   v_status:=dsb_start_reader(v_r.routine_id,v_token,
     least(6500,greatest(1000,7500-extract(epoch from clock_timestamp()-statement_timestamp())*1000))::int);
   -- 503 says "not now". Any other failure at Claude's side may have come after the start.
   v_problem:=case when v_status between 200 and 299 then null when v_status in (401,403) then 'token' when v_status=404 then 'gone'
     when v_status=429 then 'limit' when v_status between 400 and 499 then 'paused' when v_status=503 then 'down' else 'unknown' end;
   v_started:=v_problem is null or v_problem='unknown';
 end if;
 v_next:=now()+least(4+v_waiting,20)*interval '1 minute';
 update bill_readers set last_problem=v_problem,last_started_at=case when v_started then now() else last_started_at end,
   next_start_at=case when v_started then v_next end where id=v_r.id;
 return jsonb_strip_nulls(jsonb_build_object('state',case when v_started then 'started' else 'failed' end,'waiting',v_waiting,
   'since',case when v_started then now() end,'next',case when v_started then v_next end,'problem',v_problem));
end $$;

revoke all on function set_bill_reader(uuid,text,text),remove_bill_reader(uuid),start_bill_reading(uuid) from public,anon;
grant execute on function set_bill_reader(uuid,text,text),remove_bill_reader(uuid),start_bill_reading(uuid) to authenticated;

-- Re-issued from 0085: a shop deleted for good takes its token along. The delete runs without triggers, and the token is not
-- in a table of the shop.
create or replace function purge_due_resets() returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_t uuid; v_tbl text; v_n bigint; v_total bigint; v_out jsonb:='[]'::jsonb;
begin
 set local session_replication_role = replica;
 for v_t in select unnest(shop_reset_due_tenants()) loop
   -- In use again, or photos not yet removed by the workflow: skip it (logged), never abort the others.
   if exists(select 1 from tenant_users where tenant_id=v_t) or (select status from tenants where id=v_t) is distinct from 'archived' then
     v_out:=v_out||jsonb_build_object('tenant',v_t,'skipped','in use'); continue;
   end if;
   if exists(select 1 from storage.objects where bucket_id in ('bill-documents','item-images') and split_part(name,'/',1)=v_t::text) then
     v_out:=v_out||jsonb_build_object('tenant',v_t,'skipped','photos still stored'); continue;
   end if;
   v_total:=0;
   delete from vault.secrets where id in (select secret_id from bill_readers where tenant_id=v_t);
   for v_tbl in select c.table_name from information_schema.columns c join information_schema.tables t
       on t.table_schema=c.table_schema and t.table_name=c.table_name
       where c.table_schema='public' and c.column_name='tenant_id' and t.table_type='BASE TABLE' and c.table_name<>'tenant_resets'
       order by c.table_name loop
     execute format('delete from public.%I where tenant_id=$1',v_tbl) using v_t;
     get diagnostics v_n = row_count; v_total:=v_total+v_n;
   end loop;
   delete from tenants where id=v_t;
   update tenant_resets set status='purged',purged_at=now() where archived_tenant=v_t and status='archived';
   update tenant_resets set members='[]'::jsonb,counts='{}'::jsonb where archived_tenant=v_t;
   v_out:=v_out||jsonb_build_object('tenant',v_t,'rows',v_total,
     'eraseBackups',coalesce((select bool_or(erase_backups) from tenant_resets where archived_tenant=v_t),false));
 end loop;
 return v_out;
end $$;
revoke all on function purge_due_resets() from public,anon,authenticated,service_role;
