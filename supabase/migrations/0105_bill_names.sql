-- 0105 billnames (owner, 24 Dec: "it stops me on every second bill, most are handwritten"). On a handwritten bill the figures
-- can be read and check themselves (quantity x rate = amount, lines = total); the names cannot. So the owner says who the
-- bill is from while scanning, may say the item names, and a name nobody can read becomes a line to pick, not a refusal.
-- Silent-corruption risks handled here:
--  * a bill landing in the wrong supplier's balance: the supplier the owner picked always beats the one that was read;
--  * a guessed item taking stock and cost: a line marked name_unclear never carries an item, only a suggestion;
--  * names typed for one bill changing a bill that was read meanwhile: they are only taken while it still waits;
--  * phones still on the old app: send_bill_scan (0104) stays as it is, the new send calls it.

alter table purchase_drafts add column scan_supplier_id uuid references parties(id);
alter table purchase_drafts add column scan_supplier_name text check(char_length(scan_supplier_name) between 1 and 120);
alter table purchase_drafts add column scan_note text check(char_length(scan_note) between 1 and 1000);
alter table purchase_draft_lines drop constraint purchase_draft_lines_check;
alter table purchase_draft_lines add constraint purchase_draft_lines_check
 check(item_id is not null or proposed_item_name is not null or 'name_unclear'=any(flags));

-- {page, top, bottom}: the band of the photo a line is written in, in % of the picture's height.
create or replace function dsb_photo_strip_ok(p_strip jsonb) returns boolean
language plpgsql immutable set search_path=public as $$
begin
 if p_strip is null or jsonb_typeof(p_strip)<>'object' or jsonb_typeof(p_strip->'page') is distinct from 'number'
  or jsonb_typeof(p_strip->'top') is distinct from 'number' or jsonb_typeof(p_strip->'bottom') is distinct from 'number' then return false; end if;
 return (p_strip->>'page')::numeric in (1,2,3,4,5,6,7,8,9,10) and (p_strip->>'top')::numeric>=0
  and (p_strip->>'bottom')::numeric<=100 and (p_strip->>'top')::numeric<(p_strip->>'bottom')::numeric;
end $$;
revoke all on function dsb_photo_strip_ok(jsonb) from public,anon,authenticated;
alter table purchase_draft_lines add column photo_strip jsonb check(photo_strip is null or jsonb_typeof(photo_strip)='object');

-- Owner/manager: who the bill is from and what is written on it. Also on a bill that could not be read: it is then read again.
-- p_about = {supplier_id | supplier_name, note}; what is left out is cleared.
create or replace function set_bill_scan_about(p_draft_id uuid,p_about jsonb) returns void
language plpgsql security definer set search_path=public as $$
declare v_d purchase_drafts%rowtype; v_party uuid; v_name text; v_note text;
begin
 if coalesce("current_role"(),'') not in ('owner','manager') then raise exception 'not permitted'; end if;
 select * into v_d from purchase_drafts where id=p_draft_id and tenant_id=current_tenant_id() for update;
 if not found then raise exception 'draft not found'; end if;
 perform phase3_assert_shop(v_d.shop_id);
 if v_d.status<>'scan' then raise exception 'DSB_SCAN_READ: this bill has just been read; it is under AI drafts now'; end if;
 if p_about is null or jsonb_typeof(p_about)<>'object' then raise exception 'DSB_SCAN_INVALID: supplier or names expected'; end if;
 -- A supplier merged into another since (this phone's list can be older) is that other one.
 -- What is left out stays: another phone may have said it meanwhile.
 if p_about ? 'supplier_id' or p_about ? 'supplier_name' then
   v_party:=dsb_party_canonical(nullif(p_about->>'supplier_id','')::uuid);
   v_name:=case when v_party is null then nullif(btrim(p_about->>'supplier_name'),'') end;
   if v_party is not null and not exists(select 1 from parties where id=v_party and tenant_id=v_d.tenant_id and deleted_at is null)
   then raise exception 'DSB_SCAN_INVALID: this supplier is no longer in your list'; end if;
 else v_party:=v_d.scan_supplier_id; v_name:=v_d.scan_supplier_name; end if;
 v_note:=case when p_about ? 'note' then nullif(btrim(p_about->>'note'),'') else v_d.scan_note end;
 if char_length(v_name)>120 then raise exception 'DSB_SCAN_INVALID: supplier name up to 120 letters'; end if;
 if char_length(v_note)>1000 then raise exception 'DSB_SCAN_INVALID: names up to 1000 letters'; end if;
 update purchase_drafts set scan_supplier_id=v_party,scan_supplier_name=v_name,scan_note=v_note,scan_problem=null where id=v_d.id;
end $$;

-- Owner/manager: send_bill_scan with the supplier and the names, in one step. Same answer.
create or replace function send_bill_scan_about(p_shop_id uuid,p_client_id text,p_pages jsonb,p_about jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_sent jsonb;
begin
 v_sent:=send_bill_scan(p_shop_id,p_client_id,p_pages);
 -- 'photo' is another bill, nothing was stored: its details are not touched.
 if v_sent->>'status'='scan' and v_sent->>'match' in ('none','send') then
   perform set_bill_scan_about((v_sent->>'id')::uuid,coalesce(p_about,'{}'::jsonb));
 end if;
 return v_sent;
end $$;

-- Re-issued from 0104: a waiting bill comes with what the owner said about it.
create or replace function ai_scans() returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_key ai_keys%rowtype; v_out jsonb;
begin
 v_key:=dsb_ai_auth('ai_scans');
 select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'sent_at',s.created_at,'supplier_id',p.id,'supplier',coalesce(p.name,s.scan_supplier_name),'note',s.scan_note,'pages',
   (select coalesce(jsonb_agg(f.id order by f.page),'[]') from purchase_draft_photos f where f.draft_id=s.id and f.deleted_at is null)) order by s.created_at,s.id),'[]')
  into v_out from (select id,created_at,scan_supplier_id,scan_supplier_name,scan_note from purchase_drafts where tenant_id=v_key.tenant_id and shop_id=v_key.shop_id
   and status='scan' and scan_problem is null and deleted_at is null order by created_at,id limit 20) s
   left join parties p on p.id=dsb_party_canonical(s.scan_supplier_id) and p.tenant_id=v_key.tenant_id and p.deleted_at is null;
 return v_out;
end $$;

-- Re-issued from 0104: the owner's supplier stands, no supplier is no refusal, an unclear name is a line without an item.
create or replace function ai_draft_upsert(p_draft jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_key ai_keys%rowtype; v_d purchase_drafts%rowtype; v_id uuid; v_client text; v_supplier uuid; v_lines jsonb;
 v_l jsonb; v_n int:=0; v_item uuid; v_flags text[]; v_ver int; v_name text; v_new jsonb; v_strip jsonb; v_party uuid;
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
 v_name:=nullif(btrim(p_draft->>'proposed_supplier_name'),'');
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
   values (v_key.tenant_id,v_key.shop_id,v_key.id,v_supplier,v_name,
     nullif(btrim(p_draft->>'bill_no'),''),(p_draft->>'bill_date')::date,(p_draft->>'printed_total_paise')::bigint,
     coalesce((p_draft->>'paid_cash_marked')::boolean,false),nullif(btrim(p_draft->>'ai_note'),''),'ai:'||v_key.id||':'||v_client)
   returning id,version into v_id,v_ver;
 else
   select * into v_d from purchase_drafts where id=(p_draft->>'id')::uuid and tenant_id=v_key.tenant_id and shop_id=v_key.shop_id
    and (ai_key_id=v_key.id or status='scan') for update;
   if not found then raise exception 'DSB_AI_INVALID: draft not found'; end if;
   if v_d.status not in ('ai_draft','scan') then raise exception 'DSB_AI_DRAFT_LOCKED: the owner is reviewing or has closed this draft'; end if;
   -- Reading takes minutes. Names the owner gave meanwhile are not lost: the reader is told, and reads with them.
   if v_d.status='scan' and coalesce(btrim(regexp_replace(v_d.scan_note,'\s+',' ','g')),'') is distinct from coalesce(btrim(regexp_replace(p_draft->>'scan_note','\s+',' ','g')),'')
   then raise exception 'DSB_AI_CHANGED: the owner changed the names since you read it; now: %',coalesce(left(v_d.scan_note,200),'none'); end if;
   v_id:=v_d.id; v_ver:=v_d.version+1;
   v_party:=dsb_party_canonical(v_d.scan_supplier_id);
   -- Who the bill is from is the owner's word, never the reader's: a supplier picked while scanning always stands.
   if v_party is not null and exists(select 1 from parties where id=v_party and tenant_id=v_key.tenant_id and deleted_at is null)
   then v_supplier:=v_party;
   elsif v_d.scan_supplier_name is not null then v_supplier:=null; v_name:=v_d.scan_supplier_name; end if;
   update purchase_drafts set version=v_ver,status='ai_draft',ai_key_id=v_key.id,scan_problem=null,supplier_id=v_supplier,proposed_supplier_name=v_name,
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
   v_new:=case when jsonb_typeof(v_l->'proposed_item')='object' then v_l->'proposed_item' end;
   -- An unclear name is never an item on the bill: the reader's best guess is only offered to the owner.
   if 'name_unclear'=any(v_flags) and v_item is not null then
     v_new:=coalesce(v_new,'{}'::jsonb)||jsonb_build_object('guess_item_id',v_item); v_item:=null;
   end if;
   -- Where the line is on the photo: these three numbers and nothing else. A wrong one is left out, never a refusal.
   v_strip:=case when dsb_photo_strip_ok(v_l->'strip') then jsonb_build_object('page',(v_l->'strip'->>'page')::numeric::int,
     'top',round((v_l->'strip'->>'top')::numeric,2),'bottom',round((v_l->'strip'->>'bottom')::numeric,2)) end;
   insert into purchase_draft_lines(tenant_id,draft_id,draft_version,line_no,item_id,proposed_item_name,unit_level,qty,unit_price_paise,
     printed_line_total_paise,source_text,confidence,flags,received_qty,proposed_item,photo_strip)
   values (v_key.tenant_id,v_id,v_ver,v_n,v_item,nullif(btrim(v_l->>'proposed_item_name'),''),coalesce((v_l->>'unit_level')::smallint,1),
     (v_l->>'qty')::numeric,(v_l->>'unit_price_paise')::bigint,(v_l->>'printed_line_total_paise')::bigint,
     left(v_l->>'source_text',200),(v_l->>'confidence')::smallint,v_flags,
     (v_l->>'received_qty')::numeric,v_new,v_strip);
 end loop;
 return jsonb_build_object('id',v_id,'version',v_ver);
 exception when others then
   return jsonb_build_object('error',left(SQLERRM,300));
 end;
end $$;

do $$ declare f text; begin
 foreach f in array array['set_bill_scan_about(uuid,jsonb)','send_bill_scan_about(uuid,text,jsonb,jsonb)'] loop
   execute format('revoke all on function %s from public,anon',f);
   execute format('grant execute on function %s to authenticated',f);
 end loop;
 foreach f in array array['ai_scans()','ai_draft_upsert(jsonb)'] loop
   execute format('revoke all on function %s from public,authenticated',f);
   execute format('grant execute on function %s to anon',f);
 end loop;
end $$;
