-- MIG 0103 dbguard (full audit, 22 Dec). Nothing here changes a bill, a ledger, stock or a price.
--  1. Signed-in and anonymous API roles held TRUNCATE, REFERENCES and TRIGGER on older tables (Supabase default
--     grants). The API cannot send those commands, but TRUNCATE ignores row security, so the right itself goes.
--  2. The AI's bill photos stayed in the database for ever, up to 4 MB each. The nightly job drops the photo the app
--     handed to New Bill once the bill holds photos of its own in Storage, and photos of drafts rejected long ago.
--  3. The owner can see how much space is used before the plan's limit is passed.

do $grants$
declare t record;
begin
 for t in select c.oid::regclass as name from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in ('r','p','v','m') loop
   execute format('revoke truncate,references,trigger on %s from public,anon,authenticated',t.name);
   if current_setting('server_version_num')::int>=170000 then
     execute format('revoke maintain on %s from public,anon,authenticated',t.name);
   end if;
 end loop;
 alter default privileges in schema public revoke truncate,references,trigger on tables from anon,authenticated;
 if current_setting('server_version_num')::int>=170000 then
   execute 'alter default privileges in schema public revoke maintain on tables from anon,authenticated';
 end if;
end $grants$;

-- Operator only (nightly workflow). Opening a draft hands the app its NEWEST photo only (0098), so only that one can
-- be in the bill: it goes a week after the bill was posted, when at least as many photo files of the bill are really
-- in Storage as the draft had photos. An older photo of the same draft may be a page the bill never got: it stays.
-- A rejected draft's photos go after 30 days unless a bill was posted from that draft all the same. An open draft
-- never loses a photo.
create or replace function purge_ai_draft_photos() returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_now bigint:=(extract(epoch from now())*1000)::bigint; v_rows int; v_bytes bigint;
begin
 with gone as (
   delete from purchase_draft_photos p using purchase_drafts d
   where d.id=p.draft_id and d.tenant_id=p.tenant_id and (
     (d.status='rejected' and d.updated_at<v_now-30*86400000::bigint
       and not exists(select 1 from purchase_bills b where b.tenant_id=d.tenant_id and b.client_id=d.id::text))
     or (d.status='posted' and d.photo_path='db:'||p.id and d.updated_at<v_now-7*86400000::bigint
       and (select count(*) from purchase_bill_images i
            where i.purchase_bill_id=d.purchase_bill_id and i.tenant_id=d.tenant_id and i.deleted_at is null
              and exists(select 1 from storage.objects o where o.bucket_id='bill-documents' and o.name=i.storage_path))
        >=(select count(*) from purchase_draft_photos a where a.draft_id=d.id)))
   returning octet_length(p.bytes) as n)
 select count(*),coalesce(sum(n),0) into v_rows,v_bytes from gone;
 return jsonb_build_object('photos',v_rows,'bytes',v_bytes);
end $$;
revoke all on function purge_ai_draft_photos() from public,anon,authenticated;

-- Owner/manager: bytes used by the whole database and by this shop's stored files.
create or replace function get_space_usage() returns jsonb
language plpgsql stable security definer set search_path=public as $$
begin
 if current_tenant_id() is null or coalesce("current_role"(),'') not in ('owner','manager') then raise exception 'not permitted'; end if;
 return jsonb_build_object('databaseBytes',pg_database_size(current_database()),
   'fileBytes',(select coalesce(sum((metadata->>'size')::bigint),0) from storage.objects
     where split_part(name,'/',1)=current_tenant_id()::text));
end $$;
revoke all on function get_space_usage() from public,anon;
grant execute on function get_space_usage() to authenticated;
