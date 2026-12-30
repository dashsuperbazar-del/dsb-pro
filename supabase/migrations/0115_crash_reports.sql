-- 0115 crashlog (owner, 30 Dec: "build the crash reports, saved in our own database"): when the app breaks on a phone, it says
-- where, so it is found without the owner sending a picture. Kept: what kind of error, the place in the program, the page, the
-- app's version, the kind of phone and the time. Kept for 30 days.
-- Risks this guards against:
--  * A customer's name, an amount or the words of a bill in an error's text. The phone never sends that text: only phrases from
--    a list of its own (apps/admin/src/lib/crashSend.ts). The rules here keep out other scripts, signs for money, an address with a
--    key in it (/join/...) and, for `place`, anything but files with a line and a column. Plain English words in `what` they cannot
--    tell apart: a member of the shop who calls the function by hand can write some, so whoever reads it takes it as data.
--  * A copy that outlives the 30 days. No audit trigger, and not in the shop's export; the nightly job deletes, and so does the next report.
--  * A phone that breaks all the time: the same fault within a day is one report with a count; at most 100 a day for one shop, 20 at
--    once. Over that it is refused, not dropped: the phone keeps it for later.
--  * A report counted twice because the answer was lost: its id is made on the phone.
-- Nothing here touches a bill, stock, a balance or a draft.

create table crash_reports(
 id uuid primary key,
 tenant_id uuid not null references tenants(id),
 kind text not null check(kind in ('page','background','shown','load','reader','closed')),
 what text not null default '' check(what ~ '^[A-Za-z0-9_ ;-]{0,200}$'),
 place text not null default '' check(char_length(place)<=900 and place ~ '^([A-Za-z0-9_.-]+[.](m?js|css):[0-9]{1,7}:[0-9]{1,7}( |$))*$'),
 page text not null default '/' check(page ~ '^/[a-z-]{0,40}$'),
 app_version text not null default 'dev' check(app_version ~ '^[A-Za-z0-9._-]{1,40}$'),
 phone text not null default '' check(phone ~ '^[A-Za-z0-9 ._-]{0,80}$'),
 times integer not null default 1 check(times between 1 and 1000),
 happened_at timestamptz not null,
 created_by uuid, -- always empty: the owner was told what is kept, and who held the phone is not part of it
 created_at timestamptz not null default now(),
 updated_at bigint not null default 0, deleted_at bigint, client_id text
);
create index crash_reports_newest on crash_reports(tenant_id,created_at desc);
create trigger crash_reports_set_updated_at before insert or update on crash_reports for each row execute function set_updated_at();
alter table crash_reports enable row level security;
revoke all on crash_reports from public,anon,authenticated;
grant select on crash_reports to authenticated;
create policy crash_reports_read on crash_reports for select
 using(tenant_id=current_tenant_id() and "current_role"() in ('owner','manager') and happened_at>now()-interval '30 days');

-- A whole number within its limits; anything else is p_else.
create function dsb_crash_number(p_text text,p_else int,p_max int) returns int
language sql immutable set search_path=public as $$
 select case when p_text ~ '^[0-9]{1,18}$' then greatest(p_else,least(p_text::bigint,p_max))::int else p_else end $$;
revoke all on function dsb_crash_number(text,int,int) from public,anon,authenticated;

-- Any signed-in phone of the shop. Returns how many were new; one it sent before only gets the higher count. A report that does
-- not have the fixed form is left out, so the phone can forget all it sent.
create function report_crashes(p_reports jsonb) returns integer
language plpgsql security definer set search_path=public as $$
declare v_t uuid:=current_tenant_id(); r jsonb; v_room int; v_new int:=0; v_is_new boolean;
begin
 if auth.uid() is null or v_t is null then raise exception 'not permitted'; end if;
 if jsonb_typeof(p_reports) is distinct from 'array' or jsonb_array_length(p_reports)>20 then raise exception 'invalid reports'; end if;
 perform pg_advisory_xact_lock(hashtextextended('crash-reports:'||v_t,0));
 delete from crash_reports where tenant_id=v_t and happened_at<=now()-interval '30 days';
 select 100-count(*) into v_room from crash_reports where tenant_id=v_t and created_at>now()-interval '1 day';
 for r in select value from jsonb_array_elements(p_reports) loop
   continue when jsonb_typeof(r)<>'object' or coalesce(r->>'id','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
   begin
     insert into crash_reports(id,tenant_id,kind,what,place,page,app_version,phone,times,happened_at)
     values ((r->>'id')::uuid,v_t,r->>'kind',coalesce(r->>'what',''),coalesce(r->>'place',''),coalesce(r->>'page','/'),coalesce(r->>'version','dev'),
       coalesce(r->>'phone',''),dsb_crash_number(r->>'times',1,1000),now()-dsb_crash_number(r->>'ago',0,2592000)*interval '1 second')
     on conflict(id) do update set times=excluded.times where crash_reports.tenant_id=v_t and crash_reports.times<excluded.times
     returning xmax=0 into v_is_new;
     if v_is_new then v_new:=v_new+1; end if;
   exception when check_violation or not_null_violation then null;
   end;
 end loop;
 if v_new>v_room then raise exception 'enough reports for today'; end if;
 return v_new;
end $$;
revoke all on function report_crashes(jsonb) from public,anon;
grant execute on function report_crashes(jsonb) to authenticated;

-- Claude, with the shop's AI key: what broke in the last days, newest first.
create function ai_crash_reports(p_days integer default 2) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_key ai_keys%rowtype;
begin
 v_key:=dsb_ai_auth('ai_crash_reports');
 begin
 return coalesce((select jsonb_agg(jsonb_build_object('at',c.happened_at,'arrived',c.created_at,'kind',c.kind,'what',c.what,'place',c.place,'page',c.page,'version',c.app_version,
   'phone',c.phone,'times',c.times) order by c.created_at desc,c.happened_at desc) from (
   select * from crash_reports where tenant_id=v_key.tenant_id and created_at>now()-least(greatest(coalesce(p_days,2),1),30)*interval '1 day' and happened_at>now()-interval '30 days'
   order by created_at desc,happened_at desc limit 50) c),'[]'::jsonb);
 exception when others then
   return jsonb_build_object('error',dsb_client_error(sqlstate,SQLERRM));
 end;
end $$;
revoke all on function ai_crash_reports(integer) from public,authenticated;
grant execute on function ai_crash_reports(integer) to anon;
