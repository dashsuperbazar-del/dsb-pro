-- Packet AI1 (mig 0097, design docs/AI_ENTRIES_DESIGN.md, owner decisions 18 Dec 2026): purchase drafts written by
-- an AI key. The AI can only read item/supplier names + last costs and write its own drafts. Only the OWNER turns a
-- draft into a purchase, through the existing post_purchase (idempotent client_id = draft id). Drafts touch no ledger.
-- The key is sent as the HTTP header x-dsb-ai-key (never a parameter), stored as sha256 only, shop-bound, 90 days,
-- one active key per shop, revocable. Rate limits: 60 calls/minute and 200 new drafts/day per key.

create table ai_keys(
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references tenants(id),
 shop_id uuid not null references shops(id),
 key_hash text not null unique check(key_hash ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz not null, revoked_at timestamptz, last_used_at timestamptz,
 created_by uuid not null default auth.uid(), created_at timestamptz not null default now(),
 updated_at bigint not null default 0, deleted_at bigint, client_id text not null,
 unique(tenant_id,client_id)
);
create unique index ai_keys_one_active on ai_keys(shop_id) where revoked_at is null;
create trigger ai_keys_set_updated_at before insert or update on ai_keys for each row execute function set_updated_at();
create trigger audit_ai_keys after insert or update on ai_keys for each row execute function audit_row_change();
alter table ai_keys enable row level security;
revoke all on ai_keys from public,anon,authenticated;
-- key_hash is never readable by any client.
grant select(id,tenant_id,shop_id,expires_at,revoked_at,last_used_at,created_by,created_at,updated_at,deleted_at,client_id) on ai_keys to authenticated;
create policy ai_keys_read on ai_keys for select using(tenant_id=current_tenant_id() and "current_role"()='owner');

create table ai_calls(
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references tenants(id),
 key_id uuid not null references ai_keys(id),
 fn text not null check(char_length(fn) between 1 and 40),
 created_by uuid default auth.uid(), created_at timestamptz not null default now(),
 updated_at bigint not null default 0, deleted_at bigint, client_id text
);
create index ai_calls_key_time on ai_calls(key_id,created_at);
create trigger ai_calls_set_updated_at before insert or update on ai_calls for each row execute function set_updated_at();
alter table ai_calls enable row level security;
revoke all on ai_calls from public,anon,authenticated;
grant select on ai_calls to authenticated;
create policy ai_calls_read on ai_calls for select using(tenant_id=current_tenant_id() and "current_role"()='owner');

create table purchase_drafts(
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references tenants(id),
 shop_id uuid not null references shops(id),
 source text not null default 'ai' check(source='ai'),
 ai_key_id uuid not null, -- no FK: ai_keys is not exported, restored drafts keep the id as history
 supplier_id uuid references parties(id),
 proposed_supplier_name text check(char_length(proposed_supplier_name)<=120),
 bill_no text check(char_length(bill_no)<=60),
 bill_date date,
 printed_total_paise bigint check(printed_total_paise between 0 and 100000000000),
 paid_cash_marked boolean not null default false,
 ai_note text check(char_length(ai_note)<=1000),
 photo_path text check(char_length(photo_path)<=300),
 status text not null default 'ai_draft' check(status in ('ai_draft','in_review','posted','rejected')),
 version integer not null default 1 check(version>=1),
 purchase_bill_id uuid references purchase_bills(id),
 reviewer_id uuid, review_note text check(char_length(review_note)<=1000),
 review jsonb,
 created_by uuid default auth.uid(), created_at timestamptz not null default now(),
 updated_at bigint not null default 0, deleted_at bigint, client_id text not null,
 unique(tenant_id,client_id),
 check((status='posted')=(purchase_bill_id is not null))
);
create index purchase_drafts_status on purchase_drafts(tenant_id,shop_id,status,created_at);
create trigger purchase_drafts_set_updated_at before insert or update on purchase_drafts for each row execute function set_updated_at();
create trigger audit_purchase_drafts after insert or update on purchase_drafts for each row execute function audit_row_change();
alter table purchase_drafts enable row level security;
revoke all on purchase_drafts from public,anon,authenticated;
grant select on purchase_drafts to authenticated;
create policy purchase_drafts_read on purchase_drafts for select
 using(tenant_id=current_tenant_id() and "current_role"() in ('owner','manager'));

-- Lines are kept per draft version (an AI edit adds a new version's lines; nothing is deleted).
create table purchase_draft_lines(
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references tenants(id),
 draft_id uuid not null references purchase_drafts(id),
 draft_version integer not null,
 line_no integer not null check(line_no between 1 and 200),
 item_id uuid references items(id),
 proposed_item_name text check(char_length(proposed_item_name)<=120),
 unit_level smallint not null default 1 check(unit_level between 1 and 3),
 qty numeric(18,6) not null check(qty>0 and qty<=1000000),
 unit_price_paise bigint not null check(unit_price_paise between 0 and 10000000000),
 printed_line_total_paise bigint check(printed_line_total_paise between 0 and 100000000000),
 source_text text check(char_length(source_text)<=200),
 confidence smallint check(confidence between 0 and 100),
 flags text[] not null default '{}' check(cardinality(flags)<=10),
 received_qty numeric(18,6) check(received_qty>=0),
 proposed_item jsonb check(proposed_item is null or (jsonb_typeof(proposed_item)='object' and pg_column_size(proposed_item)<=2000)),
 created_by uuid default auth.uid(), created_at timestamptz not null default now(),
 updated_at bigint not null default 0, deleted_at bigint, client_id text,
 unique(draft_id,draft_version,line_no),
 check(item_id is not null or proposed_item_name is not null)
);
create trigger purchase_draft_lines_set_updated_at before insert or update on purchase_draft_lines for each row execute function set_updated_at();
alter table purchase_draft_lines enable row level security;
revoke all on purchase_draft_lines from public,anon,authenticated;
grant select on purchase_draft_lines to authenticated;
create policy purchase_draft_lines_read on purchase_draft_lines for select
 using(tenant_id=current_tenant_id() and "current_role"() in ('owner','manager'));

-- Every ai_* function starts here: key from the header only; tenant/shop from the key only; rate limit; call log.
create or replace function dsb_ai_auth(p_fn text) returns ai_keys
language plpgsql security definer set search_path=public as $$
declare v_raw text; v_key ai_keys%rowtype;
begin
 if auth.uid() is not null then raise exception 'DSB_AI_KEY_INVALID: AI calls do not use a staff login'; end if;
 begin v_raw:=nullif(current_setting('request.headers',true),'')::jsonb->>'x-dsb-ai-key';
 exception when others then v_raw:=null; end;
 if v_raw is null or v_raw !~ '^dsbai_[0-9a-f]{64}$' then raise exception 'DSB_AI_KEY_INVALID: missing or bad AI key'; end if;
 select * into v_key from ai_keys where key_hash=encode(extensions.digest(v_raw,'sha256'),'hex') for update;
 if not found or v_key.revoked_at is not null or v_key.expires_at<=now() or v_key.deleted_at is not null
 then raise exception 'DSB_AI_KEY_INVALID: AI key unknown, revoked or expired'; end if;
 if not exists(select 1 from tenants t where t.id=v_key.tenant_id and t.status='active')
 then raise exception 'DSB_AI_KEY_INVALID: shop not active'; end if;
 if (select count(*) from ai_calls where key_id=v_key.id and created_at>now()-interval '1 minute')>=60
 then raise exception 'DSB_AI_RATE_LIMIT: too many calls, wait a minute'; end if;
 insert into ai_calls(tenant_id,key_id,fn) values (v_key.tenant_id,v_key.id,p_fn);
 update ai_keys set last_used_at=now() where id=v_key.id;
 return v_key;
end $$;
revoke all on function dsb_ai_auth(text) from public,anon,authenticated;

create or replace function ai_catalog(p_q text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_key ai_keys%rowtype; v_q text;
begin
 v_key:=dsb_ai_auth('ai_catalog');
 begin
 v_q:=btrim(coalesce(p_q,''));
 if char_length(v_q) not between 1 and 60 then raise exception 'DSB_AI_INVALID: search 1 to 60 characters'; end if;
 return coalesce((select jsonb_agg(x order by x->>'name') from (
  select jsonb_build_object('id',i.id,'name',i.name,'unit1',i.unit1,'unit2',i.unit2,'unit3',i.unit3,'conv1',i.conv1,'conv2',i.conv2,
   'aliases',coalesce((select jsonb_agg(a.alias) from item_aliases a where a.tenant_id=i.tenant_id and a.item_id=i.id and a.deleted_at is null),'[]'::jsonb),
   'lastCosts',coalesce((select jsonb_agg(jsonb_build_object('unitLevel',l.unit_level,'unitPricePaise',l.unit_price_paise::text)) from (
      select distinct on (pi.unit_level) pi.unit_level,pi.unit_price_paise from purchase_bill_items pi
      join purchase_bills pb on pb.id=pi.purchase_bill_id
      where pi.tenant_id=i.tenant_id and pi.item_id=i.id and pb.shop_id=v_key.shop_id and pb.voided_at is null
      order by pi.unit_level,pb.business_date desc,pb.created_at desc) l),'[]'::jsonb)) x
  from items i
  where i.tenant_id=v_key.tenant_id and i.deleted_at is null and i.is_active
    and (strpos(lower(i.name),lower(v_q))>0 or exists(select 1 from item_aliases a where a.tenant_id=i.tenant_id and a.item_id=i.id
         and a.deleted_at is null and strpos(a.alias,lower(v_q))>0))
  limit 50) s),'[]'::jsonb);
 exception when others then
   return jsonb_build_object('error',left(SQLERRM,300));
 end;
end $$;

create or replace function ai_suppliers(p_q text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_key ai_keys%rowtype; v_q text;
begin
 v_key:=dsb_ai_auth('ai_suppliers');
 begin
 v_q:=btrim(coalesce(p_q,''));
 if char_length(v_q) not between 1 and 60 then raise exception 'DSB_AI_INVALID: search 1 to 60 characters'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name) order by p.name) from (
  select id,name from parties where tenant_id=v_key.tenant_id and deleted_at is null and strpos(lower(name),lower(v_q))>0 limit 50) p),'[]'::jsonb);
 exception when others then
   return jsonb_build_object('error',left(SQLERRM,300));
 end;
end $$;

-- Create (no id) or edit (id) the key's own draft while it is still ai_draft. Returns {id, version}.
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
   select * into v_d from purchase_drafts where id=(p_draft->>'id')::uuid and tenant_id=v_key.tenant_id and shop_id=v_key.shop_id and ai_key_id=v_key.id for update;
   if not found then raise exception 'DSB_AI_INVALID: draft not found'; end if;
   if v_d.status<>'ai_draft' then raise exception 'DSB_AI_DRAFT_LOCKED: the owner is reviewing or has closed this draft'; end if;
   v_id:=v_d.id; v_ver:=v_d.version+1;
   update purchase_drafts set version=v_ver,supplier_id=v_supplier,proposed_supplier_name=nullif(btrim(p_draft->>'proposed_supplier_name'),''),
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

create or replace function ai_drafts_mine(p_status text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_key ai_keys%rowtype;
begin
 v_key:=dsb_ai_auth('ai_drafts_mine');
 begin
 if p_status is not null and p_status not in ('ai_draft','in_review','posted','rejected') then raise exception 'DSB_AI_INVALID: status'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'status',d.status,'version',d.version,'billNo',d.bill_no,
   'billDate',d.bill_date,'supplierId',d.supplier_id,'printedTotalPaise',d.printed_total_paise::text,'reviewNote',d.review_note,
   'lines',(select jsonb_agg(jsonb_build_object('lineNo',l.line_no,'itemId',l.item_id,'proposedItemName',l.proposed_item_name,
      'unitLevel',l.unit_level,'qty',l.qty,'unitPricePaise',l.unit_price_paise::text) order by l.line_no)
      from purchase_draft_lines l where l.draft_id=d.id and l.draft_version=d.version)) order by d.created_at desc)
  from (select * from purchase_drafts where ai_key_id=v_key.id and (p_status is null or status=p_status)
        order by created_at desc limit 50) d),'[]'::jsonb);
 exception when others then
   return jsonb_build_object('error',left(SQLERRM,300));
 end;
end $$;

do $$ declare f text; begin
 foreach f in array array['ai_catalog(text)','ai_suppliers(text)','ai_draft_upsert(jsonb)','ai_drafts_mine(text)'] loop
   execute format('revoke all on function %s from public,authenticated',f);
   execute format('grant execute on function %s to anon',f);
 end loop;
end $$;

-- Owner: create a key (shown once), revoke it.
create or replace function create_ai_key(p_shop_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_tenant uuid; v_raw text; v_id uuid; v_exp timestamptz:=now()+interval '90 days';
begin
 if coalesce("current_role"(),'')<>'owner' then raise exception 'not permitted'; end if;
 v_tenant:=phase3_assert_shop(p_shop_id);
 update ai_keys set revoked_at=now() where shop_id=p_shop_id and revoked_at is null;
 v_raw:='dsbai_'||encode(extensions.gen_random_bytes(32),'hex');
 insert into ai_keys(tenant_id,shop_id,key_hash,expires_at,client_id)
 values (v_tenant,p_shop_id,encode(extensions.digest(v_raw,'sha256'),'hex'),v_exp,gen_random_uuid()::text) returning id into v_id;
 return jsonb_build_object('id',v_id,'key',v_raw,'expiresAt',v_exp);
end $$;

create or replace function revoke_ai_key(p_key_id uuid) returns void
language plpgsql security definer set search_path=public as $$
begin
 if coalesce("current_role"(),'')<>'owner' then raise exception 'not permitted'; end if;
 update ai_keys set revoked_at=now() where id=p_key_id and tenant_id=current_tenant_id() and revoked_at is null;
 if not found then raise exception 'AI key not found or already revoked'; end if;
end $$;

-- Owner/manager opens a draft: the AI can no longer edit it.
create or replace function start_purchase_draft_review(p_draft_id uuid) returns integer
language plpgsql security definer set search_path=public as $$
declare v_d purchase_drafts%rowtype;
begin
 if coalesce("current_role"(),'') not in ('owner','manager') then raise exception 'not permitted'; end if;
 select * into v_d from purchase_drafts where id=p_draft_id and tenant_id=current_tenant_id() for update;
 if not found then raise exception 'draft not found'; end if;
 perform phase3_assert_shop(v_d.shop_id);
 if v_d.status='ai_draft' then update purchase_drafts set status='in_review',reviewer_id=auth.uid() where id=v_d.id; end if;
 return v_d.version;
end $$;

create or replace function reject_purchase_draft(p_draft_id uuid,p_note text) returns void
language plpgsql security definer set search_path=public as $$
declare v_d purchase_drafts%rowtype;
begin
 if coalesce("current_role"(),'') not in ('owner','manager') then raise exception 'not permitted'; end if;
 if char_length(btrim(coalesce(p_note,''))) not between 1 and 1000 then raise exception 'DSB_DRAFT_NOTE_REQUIRED: say why'; end if;
 select * into v_d from purchase_drafts where id=p_draft_id and tenant_id=current_tenant_id() for update;
 if not found then raise exception 'draft not found'; end if;
 perform phase3_assert_shop(v_d.shop_id);
 if v_d.status='rejected' then return; end if;
 if v_d.status not in ('ai_draft','in_review') then raise exception 'DSB_DRAFT_CLOSED: already posted'; end if;
 if exists(select 1 from purchase_bills where tenant_id=v_d.tenant_id and client_id=v_d.id::text)
 then raise exception 'DSB_DRAFT_CLOSED: a bill was already recorded from this draft'; end if;
 update purchase_drafts set status='rejected',reviewer_id=auth.uid(),review_note=btrim(p_note) where id=v_d.id;
end $$;

-- Owner only (owner 18 Dec). The owner records the draft in the normal New Bill screen, pre-filled from the draft, so
-- every New Bill feature applies (new item + retail/wholesale price, units/packs, items pending, short received,
-- total check) and the money goes through post_purchase alone. The bill MUST be posted with client_id = draft id,
-- so a retry or double tap can never post twice; this links it and freezes the draft.
create or replace function link_purchase_draft(p_draft_id uuid,p_expected_version integer,p_purchase_bill_id uuid) returns void
language plpgsql security definer set search_path=public as $$
declare v_d purchase_drafts%rowtype; v_b purchase_bills%rowtype;
begin
 if not has_perm('POST_PURCHASES') or coalesce("current_role"(),'')<>'owner' then raise exception 'not permitted'; end if;
 select * into v_d from purchase_drafts where id=p_draft_id and tenant_id=current_tenant_id() for update;
 if not found then raise exception 'draft not found'; end if;
 perform phase3_assert_shop(v_d.shop_id);
 if v_d.status='posted' then
   if v_d.purchase_bill_id=p_purchase_bill_id then return; end if;
   raise exception 'DSB_DRAFT_CLOSED: already recorded as another bill';
 end if;
-- 'rejected' accepted: a manager may reject while the owner is posting; the bill that exists is the truth.
 if v_d.status not in ('in_review','rejected') then raise exception 'DSB_DRAFT_CLOSED: open the draft for review first'; end if;
 if p_expected_version is distinct from v_d.version then raise exception 'DSB_DRAFT_CHANGED: the draft changed after you opened it, reload'; end if;
 select * into v_b from purchase_bills where id=p_purchase_bill_id and tenant_id=v_d.tenant_id;
 if not found or v_b.shop_id<>v_d.shop_id or v_b.client_id is distinct from v_d.id::text or v_b.voided_at is not null
 then raise exception 'DSB_DRAFT_BILL_MISMATCH: bill was not recorded from this draft'; end if;
 update purchase_drafts set status='posted',purchase_bill_id=v_b.id,reviewer_id=auth.uid() where id=v_d.id;
end $$;

do $$ declare f text; begin
 foreach f in array array['create_ai_key(uuid)','revoke_ai_key(uuid)','start_purchase_draft_review(uuid)',
   'reject_purchase_draft(uuid,text)','link_purchase_draft(uuid,integer,uuid)'] loop
   execute format('revoke all on function %s from public,anon',f);
   execute format('grant execute on function %s to authenticated',f);
 end loop;
end $$;

-- Backup/export: re-issued whole from 0096 with purchase drafts added (ai_keys/ai_calls excluded: secrets/rate log).
create or replace function phase6_export_tenant(p_shop_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare v_base jsonb; v_tenant uuid;
begin
 v_base:=phase6_export_tenant_v4_base(p_shop_id); v_tenant:=(v_base->>'tenantId')::uuid;
 return v_base || jsonb_build_object(
  'schemaVersion',4,
  'saleReturns',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from sale_returns where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'saleReturnLines',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from sale_return_items where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'purchaseReturns',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from purchase_returns where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'purchaseReturnLines',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from purchase_return_items where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'accountOpenings',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from account_openings where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'openingSettlements',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from opening_settlements where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'financialRequests',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from financial_requests where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'shopFinancialHistory',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from shop_financial_history where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'supplierPaymentSchedules',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from supplier_payment_schedules where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'partyMerges',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from party_merges where tenant_id=v_tenant) x),'[]'::jsonb),
  'purchaseCharges',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from purchase_bill_charges where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'purchaseImages',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from purchase_bill_images where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'documentRemarks',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from document_remarks where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'documentRemarkEvents',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.version,x.id) from (select * from document_remark_events where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'storefrontSettings',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from storefront_settings where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'storefrontItems',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from storefront_items where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'orders',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from orders where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'orderItems',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select oi.* from order_items oi join orders o on o.id=oi.order_id where oi.tenant_id=v_tenant and o.shop_id=p_shop_id) x),'[]'::jsonb),
  'orderEvents',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select oe.* from order_events oe join orders o on o.id=oe.order_id where oe.tenant_id=v_tenant and o.shop_id=p_shop_id) x),'[]'::jsonb),
  'stockReservations',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from stock_reservations where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'salePriceFlags',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from sale_price_flags where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'itemExpiryMarks',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from item_expiry_marks where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'saleBuyerGstin',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from sale_buyer_gstin where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'gstr1Filings',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from gstr1_filings where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'repacks',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from repacks where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'itemAliases',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from item_aliases where tenant_id=v_tenant) x),'[]'::jsonb),
  'purchaseDrafts',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from purchase_drafts where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'purchaseDraftLines',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select l.* from purchase_draft_lines l join purchase_drafts d on d.id=l.draft_id where l.tenant_id=v_tenant and d.shop_id=p_shop_id) x),'[]'::jsonb)
 );
end $$;
