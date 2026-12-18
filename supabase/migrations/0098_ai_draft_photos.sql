-- 0098 aiphoto: the bill photo travels with an AI draft (owner, 18 Dec: "do the bill photo too").
-- The AI key cannot write to Storage (it has no staff login), so the photo is kept here, beside the draft, and the
-- owner's device copies it into the normal New Bill photo flow when the draft is opened. When the bill posts, that
-- copy is uploaded to the bill documents bucket exactly like a photo taken in the shop. Nothing is deleted: a newer
-- photo for the same draft simply wins. Photos are never exported (the posted bill carries its own copy).

create table purchase_draft_photos(
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references tenants(id),
 draft_id uuid not null references purchase_drafts(id),
 mime text not null check(mime in ('image/jpeg','image/png','image/webp')),
 bytes bytea not null check(octet_length(bytes) between 1 and 4000000),
 sha256 text not null check(sha256 ~ '^[0-9a-f]{64}$'),
 created_by uuid default auth.uid(), created_at timestamptz not null default now(),
 updated_at bigint not null default 0, deleted_at bigint, client_id text not null,
 unique(tenant_id,client_id)
);
create index purchase_draft_photos_draft on purchase_draft_photos(draft_id,created_at);
create trigger purchase_draft_photos_set_updated_at before insert or update on purchase_draft_photos
 for each row execute function set_updated_at();
alter table purchase_draft_photos enable row level security;
-- No direct reads (bytes go through purchase_draft_photo below); no client writes.
revoke all on purchase_draft_photos from public,anon,authenticated;
create policy purchase_draft_photos_none on purchase_draft_photos for select using(false);

-- AI: attach a photo to one of this key's drafts while it is still an AI draft. Returns {id} or {error}.
create or replace function ai_draft_photo(p_draft_id uuid,p_mime text,p_base64 text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_key ai_keys%rowtype; v_d purchase_drafts%rowtype; v_bytes bytea; v_sha text; v_id uuid;
begin
 v_key:=dsb_ai_auth('ai_draft_photo');
 begin
 select * into v_d from purchase_drafts where id=p_draft_id and tenant_id=v_key.tenant_id and shop_id=v_key.shop_id
   and ai_key_id=v_key.id for update;
 if not found then raise exception 'DSB_AI_INVALID: draft not found'; end if;
 if v_d.status<>'ai_draft' then raise exception 'DSB_AI_INVALID: the owner has already opened this draft'; end if;
 if p_mime is null or p_mime not in ('image/jpeg','image/png','image/webp') then raise exception 'DSB_AI_INVALID: photo must be jpeg, png or webp'; end if;
 if p_base64 is null or char_length(p_base64)>5400000 then raise exception 'DSB_AI_INVALID: photo too large (4 MB)'; end if;
 v_bytes:=decode(p_base64,'base64');
 if octet_length(v_bytes) not between 1 and 4000000 then raise exception 'DSB_AI_INVALID: photo too large (4 MB)'; end if;
 -- The bytes must really be the declared image type (magic numbers), not text or a script.
 if not ((p_mime='image/jpeg' and substring(v_bytes from 1 for 3)='\xffd8ff'::bytea)
      or (p_mime='image/png' and substring(v_bytes from 1 for 8)='\x89504e470d0a1a0a'::bytea)
      or (p_mime='image/webp' and substring(v_bytes from 1 for 4)='RIFF'::bytea and substring(v_bytes from 9 for 4)='WEBP'::bytea))
 then raise exception 'DSB_AI_INVALID: the file is not a % image',p_mime; end if;
 v_sha:=encode(extensions.digest(v_bytes,'sha256'),'hex');
 -- A resend of a stored photo is answered first, so a retry never trips the limits below.
 select id into v_id from purchase_draft_photos where draft_id=v_d.id and sha256=v_sha;
 if found then return jsonb_build_object('id',v_id); end if;
 if (select count(*) from purchase_draft_photos where draft_id=v_d.id)>=10 then raise exception 'DSB_AI_INVALID: 10 photos per draft'; end if;
 -- Storage caps (a leaked or runaway key cannot fill the database): 100 MB a day per key, 2 GB per shop in all.
 if (select coalesce(sum(octet_length(p.bytes)),0) from purchase_draft_photos p join purchase_drafts d on d.id=p.draft_id
     where d.ai_key_id=v_key.id and p.created_at>now()-interval '1 day')+octet_length(v_bytes)>100000000
 then raise exception 'DSB_AI_RATE_LIMIT: 100 MB of photos a day'; end if;
 if (select coalesce(sum(octet_length(p.bytes)),0) from purchase_draft_photos p join purchase_drafts d on d.id=p.draft_id
     where d.shop_id=v_key.shop_id)+octet_length(v_bytes)>2000000000
 then raise exception 'DSB_AI_RATE_LIMIT: the shop''s photo space (2 GB) is full'; end if;
 insert into purchase_draft_photos(tenant_id,draft_id,mime,bytes,sha256,client_id)
 values (v_key.tenant_id,v_d.id,p_mime,v_bytes,v_sha,'ai:'||v_key.id||':'||v_d.id||':'||v_sha)
 returning id into v_id;
 update purchase_drafts set photo_path='db:'||v_id where id=v_d.id;
 return jsonb_build_object('id',v_id);
 exception when others then
   return jsonb_build_object('error',left(SQLERRM,300));
 end;
end $$;
comment on column purchase_drafts.photo_path is 'db:<purchase_draft_photos.id> = photo kept in the database (0098), not a Storage path';
revoke all on function ai_draft_photo(uuid,text,text) from public,authenticated;
grant execute on function ai_draft_photo(uuid,text,text) to anon;

-- Owner/manager: the draft's newest photo as base64 (null when it has none).
create or replace function purchase_draft_photo(p_draft_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_d purchase_drafts%rowtype; v_p purchase_draft_photos%rowtype;
begin
 if coalesce("current_role"(),'') not in ('owner','manager') then raise exception 'not permitted'; end if;
 select * into v_d from purchase_drafts where id=p_draft_id and tenant_id=current_tenant_id();
 if not found then raise exception 'draft not found'; end if;
 perform phase3_assert_shop(v_d.shop_id);
 select * into v_p from purchase_draft_photos where draft_id=v_d.id and deleted_at is null order by created_at desc,id desc limit 1;
 if not found then return null; end if;
 return jsonb_build_object('id',v_p.id,'mime',v_p.mime,'sha256',v_p.sha256,'data',encode(v_p.bytes,'base64'));
end $$;
revoke all on function purchase_draft_photo(uuid) from public,anon;
grant execute on function purchase_draft_photo(uuid) to authenticated;
