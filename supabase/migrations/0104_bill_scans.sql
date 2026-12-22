-- 0104 billscan (owner, 22 Dec: "scan bill at ₹0"): the owner photographs a supplier bill in the app; the photo waits here
-- until a Claude session on the owner's own plan reads it with the shop's AI key and fills the SAME draft. No paid AI key.
-- A waiting scan is a purchase draft with status 'scan': it has photos and no lines, touches no stock or money, and
-- becomes an ordinary AI draft (0097) once it is read.
-- Silent-corruption risks handled here:
--  * a bill of several pages read with a page missing: all pages arrive in one transaction, or none;
--  * one photo sent twice becoming two bills: the same photo of an open or posted draft answers with that draft, also after
--    the picture itself has been cleaned up (its hash stays); a voided bill's photo may be sent again;
--  * a page that never reached the bill being cleaned up: only photos the device says it has kept may go;
--  * a retry after a lost answer: same client_id, same scan;
--  * a photo that cannot be read vanishing: it stays listed with the reason until a person removes it.

alter table purchase_drafts alter column ai_key_id drop not null;
alter table purchase_drafts add column scan_problem text check(char_length(scan_problem) between 1 and 300);
alter table purchase_drafts drop constraint purchase_drafts_status_check;
alter table purchase_drafts add constraint purchase_drafts_status_check
 check(status in ('scan','ai_draft','in_review','posted','rejected'));
-- Only a scan nobody has read yet (or one removed unread) has no AI key.
alter table purchase_drafts add constraint purchase_drafts_ai_key_check check(ai_key_id is not null or status in ('scan','rejected'));
-- What was photographed, kept when the pictures themselves are cleaned up.
alter table purchase_drafts add column photo_hashes text[] not null default '{}' check(cardinality(photo_hashes)<=10);
alter table purchase_draft_photos add column page smallint not null default 1 check(page between 1 and 10);
-- Set when the device says it has kept this photo for the bill: only such photos may be cleaned up after posting.
alter table purchase_draft_photos add column handed_at timestamptz;
-- Until now the app was given exactly the photo in photo_path when a draft was opened.
update purchase_draft_photos p set handed_at=now() from purchase_drafts d
 where d.id=p.draft_id and d.tenant_id=p.tenant_id and d.status in ('in_review','posted') and d.photo_path='db:'||p.id;

-- The one place that decides what a bill photo is. Returns the bytes or raises.
create or replace function dsb_bill_photo_bytes(p_mime text,p_base64 text) returns bytea
language plpgsql immutable set search_path=public as $$
declare v_bytes bytea;
begin
 if p_mime is null or p_mime not in ('image/jpeg','image/png','image/webp') then raise exception 'DSB_SCAN_INVALID: photo must be jpeg, png or webp'; end if;
 if p_base64 is null or char_length(p_base64)>5400000 then raise exception 'DSB_SCAN_INVALID: photo too large (4 MB)'; end if;
 begin v_bytes:=decode(p_base64,'base64');
 exception when others then raise exception 'DSB_SCAN_INVALID: the photo did not arrive whole'; end;
 if octet_length(v_bytes) not between 1 and 4000000 then raise exception 'DSB_SCAN_INVALID: photo too large (4 MB)'; end if;
 if not ((p_mime='image/jpeg' and substring(v_bytes from 1 for 3)='\xffd8ff'::bytea)
      or (p_mime='image/png' and substring(v_bytes from 1 for 8)='\x89504e470d0a1a0a'::bytea)
      or (p_mime='image/webp' and substring(v_bytes from 1 for 4)='RIFF'::bytea and substring(v_bytes from 9 for 4)='WEBP'::bytea))
 then raise exception 'DSB_SCAN_INVALID: the file is not a % image',p_mime; end if;
 return v_bytes;
end $$;
revoke all on function dsb_bill_photo_bytes(text,text) from public,anon,authenticated;

-- Owner/manager: send one bill (1 to 6 pages, [{mime,data}]) to be read. Returns {id, status, match}: match 'none' = stored now,
-- 'send' = this very send had arrived before, 'photo' = one of its photos belongs to an earlier bill and NOTHING was stored.
create or replace function send_bill_scan(p_shop_id uuid,p_client_id text,p_pages jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_tenant uuid; v_client text; v_id uuid; v_photo uuid; v_first uuid; v_p jsonb; v_n int:=0; v_bytes bytea; v_sha text; v_hashes text[]:='{}';
begin
 if coalesce("current_role"(),'') not in ('owner','manager') then raise exception 'not permitted'; end if;
 v_tenant:=phase3_assert_shop(p_shop_id);
 v_client:=btrim(coalesce(p_client_id,''));
 if char_length(v_client) not between 1 and 100 then raise exception 'DSB_SCAN_INVALID: client_id required'; end if;
 if p_pages is null or jsonb_typeof(p_pages)<>'array' or jsonb_array_length(p_pages) not between 1 and 6
 then raise exception 'DSB_SCAN_INVALID: send 1 to 6 photos of one bill'; end if;
 -- One at a time per shop, so two taps cannot both pass the checks below.
 perform pg_advisory_xact_lock(hashtextextended('bill-scan:'||p_shop_id,0));
 select id into v_id from purchase_drafts where tenant_id=v_tenant and client_id='scan:'||v_client;
 if found then return (select jsonb_build_object('id',id,'status',status,'match','send') from purchase_drafts where id=v_id); end if;
 if (select count(*) from purchase_drafts where shop_id=p_shop_id and client_id like 'scan:%' and created_at>now()-interval '1 day')>=100
 then raise exception 'DSB_SCAN_LIMIT: 100 scanned bills a day'; end if;
 insert into purchase_drafts(tenant_id,shop_id,status,client_id) values (v_tenant,p_shop_id,'scan','scan:'||v_client) returning id into v_id;
 for v_p in select e from jsonb_array_elements(p_pages) e loop
   v_n:=v_n+1;
   v_bytes:=dsb_bill_photo_bytes(v_p->>'mime',v_p->>'data');
   v_sha:=encode(extensions.digest(v_bytes,'sha256'),'hex');
   -- The same photo is already waiting, open or posted: answer with that draft and store nothing.
   -- A bill that was voided does not count (followed through its corrections, linked to the draft or not yet): its
   -- paper bill may be entered again. The bill of a draft always carries the draft's id as its client_id (0097).
   select d.id into v_photo from purchase_drafts d
    where d.tenant_id=v_tenant and d.shop_id=p_shop_id and d.status<>'rejected' and d.id<>v_id
     and (d.photo_hashes @> array[v_sha] or exists(select 1 from purchase_draft_photos p where p.draft_id=d.id and p.sha256=v_sha))
     and not exists(with recursive chain as (
        select b.id,b.voided_at,b.replaced_by_id from purchase_bills b where b.tenant_id=v_tenant and b.client_id=d.id::text
        union select n.id,n.voided_at,n.replaced_by_id from chain c join purchase_bills n on n.id=c.replaced_by_id and n.tenant_id=v_tenant)
       select 1 from chain where voided_at is not null and replaced_by_id is null) limit 1;
   if found then raise exception using errcode='P0D01',message=v_photo::text; end if;
   insert into purchase_draft_photos(tenant_id,draft_id,mime,bytes,sha256,page,client_id)
   values (v_tenant,v_id,v_p->>'mime',v_bytes,v_sha,v_n,'scan:'||v_id||':'||v_n) returning id into v_photo;
   v_first:=coalesce(v_first,v_photo); v_hashes:=v_hashes||v_sha;
 end loop;
 if (select coalesce(sum(octet_length(p.bytes)),0) from purchase_draft_photos p where p.tenant_id=v_tenant)>150000000
 then raise exception 'DSB_SCAN_LIMIT: the space for bill photos is full (150 MB). It frees up 7 days after bills are posted; until then enter this bill by hand'; end if;
 update purchase_drafts set photo_path='db:'||v_first,photo_hashes=v_hashes where id=v_id;
 return jsonb_build_object('id',v_id,'status','scan','match','none');
exception when sqlstate 'P0D01' then
 return (select jsonb_build_object('id',id,'status',status,'match','photo') from purchase_drafts where id=sqlerrm::uuid);
end $$;

-- Owner/manager: every photo of a draft, in page order, for the New Bill screen.
create or replace function purchase_draft_photo_pages(p_draft_id uuid) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare v_d purchase_drafts%rowtype; v_out jsonb;
begin
 if coalesce("current_role"(),'') not in ('owner','manager') then raise exception 'not permitted'; end if;
 select * into v_d from purchase_drafts where id=p_draft_id and tenant_id=current_tenant_id();
 if not found then raise exception 'draft not found'; end if;
 perform phase3_assert_shop(v_d.shop_id);
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'mime',mime,'sha256',sha256,'data',encode(bytes,'base64')) order by page,created_at,id),'[]')
  into v_out from purchase_draft_photos where draft_id=v_d.id and deleted_at is null;
 return v_out;
end $$;

-- Owner/manager: these photos are now kept on the device with the bill. Only they may be cleaned up after posting.
create or replace function purchase_draft_photos_kept(p_draft_id uuid,p_photo_ids uuid[]) returns void
language plpgsql security definer set search_path=public as $$
declare v_d purchase_drafts%rowtype;
begin
 if coalesce("current_role"(),'') not in ('owner','manager') then raise exception 'not permitted'; end if;
 select * into v_d from purchase_drafts where id=p_draft_id and tenant_id=current_tenant_id();
 if not found then raise exception 'draft not found'; end if;
 perform phase3_assert_shop(v_d.shop_id);
 update purchase_draft_photos set handed_at=now() where draft_id=v_d.id and id=any(p_photo_ids) and handed_at is null;
end $$;

-- Owner/manager: take back a bill that has not been read. One that was read meanwhile is left alone.
create or replace function remove_bill_scan(p_draft_id uuid) returns void
language plpgsql security definer set search_path=public as $$
declare v_d purchase_drafts%rowtype;
begin
 if coalesce("current_role"(),'') not in ('owner','manager') then raise exception 'not permitted'; end if;
 select * into v_d from purchase_drafts where id=p_draft_id and tenant_id=current_tenant_id() for update;
 if not found then raise exception 'draft not found'; end if;
 perform phase3_assert_shop(v_d.shop_id);
 if v_d.status='rejected' then return; end if;
 if v_d.status<>'scan' then raise exception 'DSB_SCAN_READ: this bill has just been read; it is under AI drafts now'; end if;
 update purchase_drafts set status='rejected',reviewer_id=auth.uid(),review_note='Removed before reading' where id=v_d.id;
end $$;

-- AI: bills waiting to be read, oldest first. Only this key's shop.
create or replace function ai_scans() returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_key ai_keys%rowtype; v_out jsonb;
begin
 v_key:=dsb_ai_auth('ai_scans');
 select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'sent_at',s.created_at,'pages',
   (select coalesce(jsonb_agg(p.id order by p.page),'[]') from purchase_draft_photos p where p.draft_id=s.id and p.deleted_at is null)) order by s.created_at,s.id),'[]')
  into v_out from (select id,created_at from purchase_drafts where tenant_id=v_key.tenant_id and shop_id=v_key.shop_id
   and status='scan' and scan_problem is null and deleted_at is null order by created_at,id limit 20) s;
 return v_out;
end $$;

-- AI: one page of a bill that is still waiting. A photo of any other draft is never given out.
create or replace function ai_scan_photo(p_photo_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_key ai_keys%rowtype; v_p purchase_draft_photos%rowtype;
begin
 v_key:=dsb_ai_auth('ai_scan_photo');
 select p.* into v_p from purchase_draft_photos p join purchase_drafts d on d.id=p.draft_id
  where p.id=p_photo_id and p.deleted_at is null and d.tenant_id=v_key.tenant_id and d.shop_id=v_key.shop_id and d.status='scan' and d.deleted_at is null;
 if not found then return jsonb_build_object('error','DSB_AI_INVALID: this photo is not waiting to be read'); end if;
 return jsonb_build_object('mime',v_p.mime,'page',v_p.page,'data',encode(v_p.bytes,'base64'));
end $$;

-- AI: the photo cannot be read. It stays listed in the app with the reason; the owner takes it again or removes it.
create or replace function ai_scan_problem(p_draft_id uuid,p_reason text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_key ai_keys%rowtype;
begin
 v_key:=dsb_ai_auth('ai_scan_problem');
 if char_length(btrim(coalesce(p_reason,''))) not between 1 and 300 then return jsonb_build_object('error','DSB_AI_INVALID: say why in 1 to 300 characters'); end if;
 update purchase_drafts set scan_problem=btrim(p_reason) where id=p_draft_id and tenant_id=v_key.tenant_id and shop_id=v_key.shop_id and status='scan' and deleted_at is null;
 if not found then return jsonb_build_object('error','DSB_AI_INVALID: this bill is not waiting to be read'); end if;
 return jsonb_build_object('id',p_draft_id);
end $$;

-- Re-issued from 0097: a waiting scan may be filled by the shop's current key and becomes that key's draft.
create or replace function ai_draft_upsert(p_draft jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_key ai_keys%rowtype; v_d purchase_drafts%rowtype; v_id uuid; v_client text; v_supplier uuid; v_lines jsonb;
 v_l jsonb; v_n int:=0; v_item uuid; v_flags text[]; v_ver int;
begin
 v_key:=dsb_ai_auth('ai_draft_upsert');
 begin
 if p_draft is null or jsonb_typeof(p_draft)<>'object' then raise exception 'DSB_AI_INVALID: draft must be an object'; end if;
 v_lines:=p_draft->'lines';
 if v_lines is null or jsonb_typeof(v_lines)<>'array' or jsonb_array_length(v_lines) not between 1 and 200
 then raise exception 'DSB_AI_INVALID: 1 to 200 lines'; end if;
 v_supplier:=nullif(p_draft->>'supplier_id','')::uuid;
 if v_supplier is not null and not exists(select 1 from parties where id=v_supplier and tenant_id=v_key.tenant_id and deleted_at is null)
 then raise exception 'DSB_AI_INVALID: supplier not found'; end if;
 if v_supplier is null and nullif(btrim(p_draft->>'proposed_supplier_name'),'') is null
 then raise exception 'DSB_AI_INVALID: supplier_id or proposed_supplier_name required'; end if;
 if (p_draft->>'bill_date')::date>current_date+1 then raise exception 'DSB_AI_INVALID: bill date in the future'; end if;

 if nullif(p_draft->>'id','') is null then
   v_client:=btrim(coalesce(p_draft->>'client_id',''));
   if char_length(v_client) not between 1 and 100 then raise exception 'DSB_AI_INVALID: client_id required'; end if;
   select * into v_d from purchase_drafts where tenant_id=v_key.tenant_id and client_id='ai:'||v_key.id||':'||v_client;
   if found then return jsonb_build_object('id',v_d.id,'version',v_d.version); end if;
   if (select count(*) from purchase_drafts where ai_key_id=v_key.id and created_at>now()-interval '1 day')>=200
   then raise exception 'DSB_AI_RATE_LIMIT: 200 drafts a day'; end if;
   insert into purchase_drafts(tenant_id,shop_id,ai_key_id,supplier_id,proposed_supplier_name,bill_no,bill_date,printed_total_paise,
     paid_cash_marked,ai_note,client_id)
   values (v_key.tenant_id,v_key.shop_id,v_key.id,v_supplier,nullif(btrim(p_draft->>'proposed_supplier_name'),''),
     nullif(btrim(p_draft->>'bill_no'),''),(p_draft->>'bill_date')::date,(p_draft->>'printed_total_paise')::bigint,
     coalesce((p_draft->>'paid_cash_marked')::boolean,false),nullif(btrim(p_draft->>'ai_note'),''),'ai:'||v_key.id||':'||v_client)
   returning id,version into v_id,v_ver;
 else
   select * into v_d from purchase_drafts where id=(p_draft->>'id')::uuid and tenant_id=v_key.tenant_id and shop_id=v_key.shop_id
    and (ai_key_id=v_key.id or status='scan') for update;
   if not found then raise exception 'DSB_AI_INVALID: draft not found'; end if;
   if v_d.status not in ('ai_draft','scan') then raise exception 'DSB_AI_DRAFT_LOCKED: the owner is reviewing or has closed this draft'; end if;
   v_id:=v_d.id; v_ver:=v_d.version+1;
   update purchase_drafts set version=v_ver,status='ai_draft',ai_key_id=v_key.id,scan_problem=null,supplier_id=v_supplier,proposed_supplier_name=nullif(btrim(p_draft->>'proposed_supplier_name'),''),
     bill_no=nullif(btrim(p_draft->>'bill_no'),''),bill_date=(p_draft->>'bill_date')::date,printed_total_paise=(p_draft->>'printed_total_paise')::bigint,
     paid_cash_marked=coalesce((p_draft->>'paid_cash_marked')::boolean,false),ai_note=nullif(btrim(p_draft->>'ai_note'),'')
   where id=v_id;
 end if;

 for v_l in select e from jsonb_array_elements(v_lines) e loop
   v_n:=v_n+1;
   if jsonb_typeof(v_l)<>'object' then raise exception 'DSB_AI_INVALID: line % must be an object',v_n; end if;
   v_item:=nullif(v_l->>'item_id','')::uuid;
   if v_item is not null and not exists(select 1 from items where id=v_item and tenant_id=v_key.tenant_id and deleted_at is null)
   then raise exception 'DSB_AI_INVALID: line % item not found',v_n; end if;
   select coalesce(array_agg(left(f,40)),'{}') into v_flags from jsonb_array_elements_text(coalesce(v_l->'flags','[]'::jsonb)) f;
   insert into purchase_draft_lines(tenant_id,draft_id,draft_version,line_no,item_id,proposed_item_name,unit_level,qty,unit_price_paise,
     printed_line_total_paise,source_text,confidence,flags,received_qty,proposed_item)
   values (v_key.tenant_id,v_id,v_ver,v_n,v_item,nullif(btrim(v_l->>'proposed_item_name'),''),coalesce((v_l->>'unit_level')::smallint,1),
     (v_l->>'qty')::numeric,(v_l->>'unit_price_paise')::bigint,(v_l->>'printed_line_total_paise')::bigint,
     left(v_l->>'source_text',200),(v_l->>'confidence')::smallint,v_flags,
     (v_l->>'received_qty')::numeric,case when jsonb_typeof(v_l->'proposed_item')='object' then v_l->'proposed_item' end);
 end loop;
 return jsonb_build_object('id',v_id,'version',v_ver);
 exception when others then
   return jsonb_build_object('error',left(SQLERRM,300));
 end;
end $$;

-- Re-issued from 0097: a waiting scan cannot be opened before it is read.
create or replace function start_purchase_draft_review(p_draft_id uuid) returns integer
language plpgsql security definer set search_path=public as $$
declare v_d purchase_drafts%rowtype;
begin
 if coalesce("current_role"(),'') not in ('owner','manager') then raise exception 'not permitted'; end if;
 select * into v_d from purchase_drafts where id=p_draft_id and tenant_id=current_tenant_id() for update;
 if not found then raise exception 'draft not found'; end if;
 perform phase3_assert_shop(v_d.shop_id);
 if v_d.status='scan' then raise exception 'DSB_DRAFT_NOT_READ: this bill has not been read yet'; end if;
 if v_d.status='ai_draft' then update purchase_drafts set status='in_review',reviewer_id=auth.uid() where id=v_d.id; end if;
 return v_d.version;
end $$;

-- Re-issued from 0103: every photo the device kept for the bill is dropped after posting, and no other.
create or replace function purge_ai_draft_photos() returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_now bigint:=(extract(epoch from now())*1000)::bigint; v_rows int; v_bytes bigint;
begin
 with gone as (
   delete from purchase_draft_photos p using purchase_drafts d
   where d.id=p.draft_id and d.tenant_id=p.tenant_id and (
     (d.status='rejected' and d.updated_at<v_now-30*86400000::bigint
       and not exists(select 1 from purchase_bills b where b.tenant_id=d.tenant_id and b.client_id=d.id::text))
     or (d.status='posted' and p.handed_at is not null and d.updated_at<v_now-7*86400000::bigint
       and (select count(*) from purchase_bill_images i
            where i.purchase_bill_id=d.purchase_bill_id and i.tenant_id=d.tenant_id and i.deleted_at is null
              and exists(select 1 from storage.objects o where o.bucket_id='bill-documents' and o.name=i.storage_path))
        >=(select count(*) from purchase_draft_photos a where a.draft_id=d.id)))
   returning octet_length(p.bytes) as n)
 select count(*),coalesce(sum(n),0) into v_rows,v_bytes from gone;
 return jsonb_build_object('photos',v_rows,'bytes',v_bytes);
end $$;
revoke all on function purge_ai_draft_photos() from public,anon,authenticated;

do $$ declare f text; begin
 foreach f in array array['send_bill_scan(uuid,text,jsonb)','purchase_draft_photo_pages(uuid)','purchase_draft_photos_kept(uuid,uuid[])',
   'remove_bill_scan(uuid)','start_purchase_draft_review(uuid)'] loop
   execute format('revoke all on function %s from public,anon',f);
   execute format('grant execute on function %s to authenticated',f);
 end loop;
 foreach f in array array['ai_scans()','ai_scan_photo(uuid)','ai_scan_problem(uuid,text)','ai_draft_upsert(jsonb)'] loop
   execute format('revoke all on function %s from public,authenticated',f);
   execute format('grant execute on function %s to anon',f);
 end loop;
end $$;
