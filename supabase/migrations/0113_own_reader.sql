-- 0113 ownreader: the app reads a photographed bill itself, on the owner's phone (owner, 27 Dec 2026). It fills the same drafts
-- Claude does and remembers from what was posted. No photo goes anywhere new. Nothing is posted: the owner checks and posts.

-- Who read a bill: Claude or the app on the owner's phone. Null: not read yet, or read before this.
alter table purchase_drafts add column read_by text check(read_by in ('claude','phone'));
-- When a bill was given back to Claude. Null: it waits since it was sent.
alter table purchase_drafts add column scan_since timestamptz;
alter table purchase_drafts drop constraint purchase_drafts_ai_key_check;
alter table purchase_drafts add constraint purchase_drafts_ai_key_check
 check(ai_key_id is not null or read_by is not distinct from 'phone' or status in ('scan','rejected'));

-- A smaller cut-out (left and right, in %) and the quarter turns that put a photo upright. Left out when they make no sense.
create or replace function dsb_photo_strip_more(p_strip jsonb) returns jsonb
language plpgsql immutable set search_path=public as $$
declare v_out jsonb:='{}';
begin
 if jsonb_typeof(p_strip->'left')='number' and jsonb_typeof(p_strip->'right')='number' and (p_strip->>'left')::numeric>=0
  and (p_strip->>'right')::numeric<=100 and (p_strip->>'left')::numeric<(p_strip->>'right')::numeric
 then v_out:=jsonb_build_object('left',round((p_strip->>'left')::numeric,2),'right',round((p_strip->>'right')::numeric,2)); end if;
 if jsonb_typeof(p_strip->'turn')='number' and (p_strip->>'turn')::numeric in (1,2,3)
 then v_out:=v_out||jsonb_build_object('turn',(p_strip->>'turn')::numeric::int); end if;
 return v_out;
end $$;

-- The lines of one reading, whoever read: the rules are the same for Claude and for the phone.
create or replace function dsb_draft_lines(p_tenant uuid,p_draft_id uuid,p_version int,p_lines jsonb) returns void
language plpgsql security definer set search_path=public as $$
declare v_l jsonb; v_n int:=0; v_item uuid; v_flags text[]; v_new jsonb; v_strip jsonb;
begin
 for v_l in select e from jsonb_array_elements(p_lines) e loop
   v_n:=v_n+1;
   if jsonb_typeof(v_l)<>'object' then raise exception 'DSB_AI_INVALID: line % must be an object',v_n; end if;
   v_item:=nullif(v_l->>'item_id','')::uuid;
   if v_item is not null and not exists(select 1 from items where id=v_item and tenant_id=p_tenant and deleted_at is null)
   then raise exception 'DSB_AI_INVALID: line % item not found',v_n; end if;
   select coalesce(array_agg(left(f,40)),'{}') into v_flags from jsonb_array_elements_text(coalesce(v_l->'flags','[]'::jsonb)) f;
   v_new:=case when jsonb_typeof(v_l->'proposed_item')='object' then v_l->'proposed_item' end;
   -- An unclear name is never an item on the bill: the reader's best guess is only offered to the owner.
   if 'name_unclear'=any(v_flags) and v_item is not null then
     v_new:=coalesce(v_new,'{}'::jsonb)||jsonb_build_object('guess_item_id',v_item); v_item:=null;
   end if;
   -- Where the line is on the photo: these numbers and nothing else. A wrong one is left out, never a refusal.
   v_strip:=case when dsb_photo_strip_ok(v_l->'strip') then jsonb_build_object('page',(v_l->'strip'->>'page')::numeric::int,
     'top',round((v_l->'strip'->>'top')::numeric,2),'bottom',round((v_l->'strip'->>'bottom')::numeric,2))
     ||dsb_photo_strip_more(v_l->'strip') end;
   insert into purchase_draft_lines(tenant_id,draft_id,draft_version,line_no,item_id,proposed_item_name,unit_level,qty,unit_price_paise,
     printed_line_total_paise,source_text,confidence,flags,received_qty,proposed_item,photo_strip)
   values (p_tenant,p_draft_id,p_version,v_n,v_item,nullif(btrim(v_l->>'proposed_item_name'),''),coalesce((v_l->>'unit_level')::smallint,1),
     (v_l->>'qty')::numeric,(v_l->>'unit_price_paise')::bigint,(v_l->>'printed_line_total_paise')::bigint,
     left(v_l->>'source_text',200),(v_l->>'confidence')::smallint,v_flags,
     (v_l->>'received_qty')::numeric,v_new,v_strip);
 end loop;
end $$;

-- Re-issued from 0105: the lines go through dsb_draft_lines, and the draft says Claude read it.
create or replace function ai_draft_upsert(p_draft jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_key ai_keys%rowtype; v_d purchase_drafts%rowtype; v_id uuid; v_client text; v_supplier uuid; v_lines jsonb;
 v_ver int; v_name text; v_party uuid;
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
     paid_cash_marked,ai_note,read_by,client_id)
   values (v_key.tenant_id,v_key.shop_id,v_key.id,v_supplier,v_name,
     nullif(btrim(p_draft->>'bill_no'),''),(p_draft->>'bill_date')::date,(p_draft->>'printed_total_paise')::bigint,
     coalesce((p_draft->>'paid_cash_marked')::boolean,false),nullif(btrim(p_draft->>'ai_note'),''),'claude','ai:'||v_key.id||':'||v_client)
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
   update purchase_drafts set version=v_ver,status='ai_draft',ai_key_id=v_key.id,read_by='claude',scan_problem=null,supplier_id=v_supplier,proposed_supplier_name=v_name,
     bill_no=nullif(btrim(p_draft->>'bill_no'),''),bill_date=(p_draft->>'bill_date')::date,printed_total_paise=(p_draft->>'printed_total_paise')::bigint,
     paid_cash_marked=coalesce((p_draft->>'paid_cash_marked')::boolean,false),ai_note=nullif(btrim(p_draft->>'ai_note'),'')
   where id=v_id;
 end if;

 perform dsb_draft_lines(v_key.tenant_id,v_id,v_ver,v_lines);
 return jsonb_build_object('id',v_id,'version',v_ver);
 exception when others then
   return jsonb_build_object('error',left(SQLERRM,300));
 end;
end $$;

-- Owner/manager: what the app read from a waiting bill on this phone. The same draft Claude would make; whoever is first counts.
create or replace function fill_bill_scan(p_draft_id uuid,p_draft jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_d purchase_drafts%rowtype; v_lines jsonb; v_supplier uuid; v_name text; v_party uuid; v_ver int;
begin
 if coalesce("current_role"(),'') not in ('owner','manager') then raise exception 'not permitted'; end if;
 select * into v_d from purchase_drafts where id=p_draft_id and tenant_id=current_tenant_id() for update;
 if not found then raise exception 'draft not found'; end if;
 perform phase3_assert_shop(v_d.shop_id);
 if v_d.status<>'scan' then raise exception 'DSB_SCAN_READ: this bill has just been read; it is under AI drafts now'; end if;
 if p_draft is null or jsonb_typeof(p_draft)<>'object' then raise exception 'DSB_SCAN_INVALID: nothing was read'; end if;
 -- Read and given back to Claude while a slower phone was still reading: that phone does not undo it.
 if (p_draft->>'version')::int is distinct from v_d.version then raise exception 'DSB_SCAN_READ: this bill was read meanwhile'; end if;
 v_lines:=p_draft->'lines';
 if v_lines is null or jsonb_typeof(v_lines)<>'array' or jsonb_array_length(v_lines) not between 1 and 200
 then raise exception 'DSB_SCAN_INVALID: 1 to 200 lines'; end if;
 if (p_draft->>'bill_date')::date>shop_business_date(v_d.shop_id) then raise exception 'DSB_SCAN_INVALID: bill date in the future'; end if;
 -- A supplier or names said on another phone while this one was reading are not lost: it reads again with them. The items
 -- were looked for among what this supplier sold before.
 if nullif(p_draft->>'scan_supplier_id','')::uuid is distinct from v_d.scan_supplier_id
   or nullif(btrim(p_draft->>'scan_supplier_name'),'') is distinct from nullif(btrim(v_d.scan_supplier_name),'')
   or coalesce(btrim(regexp_replace(v_d.scan_note,'\s+',' ','g')),'') is distinct from coalesce(btrim(regexp_replace(p_draft->>'scan_note','\s+',' ','g')),'')
 then raise exception 'DSB_SCAN_CHANGED: the names on this bill were changed meanwhile, read it again'; end if;
 v_supplier:=dsb_party_canonical(nullif(p_draft->>'supplier_id','')::uuid);
 if v_supplier is not null and not exists(select 1 from parties where id=v_supplier and tenant_id=v_d.tenant_id and deleted_at is null) then v_supplier:=null; end if;
 v_name:=nullif(btrim(p_draft->>'proposed_supplier_name'),'');
 v_party:=dsb_party_canonical(v_d.scan_supplier_id);
 -- Who the bill is from is the owner's word, never the reader's: a supplier picked while scanning always stands.
 if v_party is not null and exists(select 1 from parties where id=v_party and tenant_id=v_d.tenant_id and deleted_at is null)
 then v_supplier:=v_party;
 elsif v_d.scan_supplier_name is not null then v_supplier:=null; v_name:=v_d.scan_supplier_name; end if;
 v_ver:=v_d.version+1;
 update purchase_drafts set version=v_ver,status='ai_draft',ai_key_id=null,read_by='phone',scan_problem=null,supplier_id=v_supplier,proposed_supplier_name=v_name,
   bill_no=nullif(btrim(p_draft->>'bill_no'),''),bill_date=(p_draft->>'bill_date')::date,printed_total_paise=(p_draft->>'printed_total_paise')::bigint,
   paid_cash_marked=false,ai_note=nullif(btrim(p_draft->>'ai_note'),'')
 where id=v_d.id;
 perform dsb_draft_lines(v_d.tenant_id,v_d.id,v_ver,v_lines);
 return jsonb_build_object('id',v_d.id,'version',v_ver);
end $$;

-- Owner/manager: the app read this bill badly; it waits for Claude again. Only before it was opened: an opened one is being entered.
create or replace function leave_bill_to_claude(p_draft_id uuid) returns void
language plpgsql security definer set search_path=public as $$
declare v_d purchase_drafts%rowtype;
begin
 if coalesce("current_role"(),'') not in ('owner','manager') then raise exception 'not permitted'; end if;
 select * into v_d from purchase_drafts where id=p_draft_id and tenant_id=current_tenant_id() for update;
 if not found then raise exception 'draft not found'; end if;
 perform phase3_assert_shop(v_d.shop_id);
 if v_d.status='scan' then return; end if;
 if v_d.status<>'ai_draft' or v_d.read_by is distinct from 'phone' then raise exception 'DSB_DRAFT_OPENED: this bill was opened or closed meanwhile'; end if;
 if not exists(select 1 from purchase_draft_photos where draft_id=v_d.id and deleted_at is null) then raise exception 'DSB_DRAFT_NO_PHOTO: its photo is gone, scan the bill again'; end if;
 update purchase_drafts set status='scan',scan_since=now(),read_by=null,supplier_id=null,proposed_supplier_name=null,bill_no=null,bill_date=null,printed_total_paise=null,ai_note=null
 where id=v_d.id;
end $$;

-- Re-issued from 0112: a bill given back to Claude waits from then on, so it is not taken for one of the run before.
create or replace function start_bill_reading(p_shop_id uuid) returns jsonb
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
   and deleted_at is null and coalesce(scan_since,created_at)<=v_r.last_started_at) then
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

-- Owner/manager: all the app reads bills with. The writing that became an item on a posted bill, what each item cost last from
-- each supplier, and the short forms saved for Claude. Lists, not objects: a phone keeps this for reading without a signal.
create or replace function bill_reader_memory(p_shop_id uuid) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare v_tenant uuid:=current_tenant_id(); v_costs boolean;
begin
 if coalesce("current_role"(),'') not in ('owner','manager') then raise exception 'not permitted'; end if;
 perform phase3_assert_shop(p_shop_id);
 v_costs:=coalesce(has_perm('POST_PURCHASES'),false) or coalesce(has_perm('VIEW_REPORTS'),false);
 return jsonb_build_object(
  -- [supplier, writing, item, unit]
  'written',coalesce((select jsonb_agg(jsonb_build_array(w.party_id,w.txt,w.item_id,w.unit_level)) from (select * from (
    with bill as (
      -- An edited bill is void with its replacement: learn from the bill as it stands now.
      select d.id,d.version,pb.id as bill_id,dsb_party_canonical(pb.party_id) as party_id,pb.business_date,pb.created_at from purchase_drafts d
      join lateral (with recursive c(id,hops) as (select d.purchase_bill_id,0 union all
          select b.replaced_by_id,c.hops+1 from c join purchase_bills b on b.id=c.id and b.tenant_id=d.tenant_id where b.replaced_by_id is not null and c.hops<50)
        select id from c order by hops desc limit 1) cur on true
      join purchase_bills pb on pb.id=cur.id and pb.tenant_id=d.tenant_id and pb.shop_id=d.shop_id and pb.voided_at is null and pb.status='POSTED' and pb.deleted_at is null
      where d.tenant_id=v_tenant and d.shop_id=p_shop_id and d.status='posted' order by pb.business_date desc,pb.created_at desc limit 400),
    said as (select *,count(*) over(partition by bill_id) n,row_number() over(partition by bill_id order by line_no) rn,count(*) over(partition by bill_id,amount) alike from (
      select b.bill_id,b.party_id,b.business_date,b.created_at,l.line_no,l.item_id,l.received_qty,
       -- Written there because nobody could read it: it says nothing about which line this became.
       case when l.flags && array['qty_unclear','qty_from_amount'] then null else l.qty end qty,left(coalesce(l.source_text,l.proposed_item_name),120) txt,
       coalesce(l.printed_line_total_paise,round(l.qty*l.unit_price_paise)::bigint) amount
      from bill b join purchase_draft_lines l on l.draft_id=b.id and l.draft_version=b.version and l.deleted_at is null) x),
    paid as (select *,count(*) over(partition by bill_id) n,row_number() over(partition by bill_id order by line_no) rn,count(*) over(partition by bill_id,amount) alike from (
      select b.bill_id,i.line_no,i.item_id,i.qty,i.unit_level,i.line_total_paise amount,i.unit_name_snapshot unit
      from bill b join purchase_bill_items i on i.purchase_bill_id=b.bill_id and i.deleted_at is null) x)
    -- A line became the one with its amount, when only one on each side has it; or the one in its place that agrees with it.
    select distinct on (s.party_id,lower(s.txt)) s.party_id,s.txt,it.id item_id,p.unit_level,s.business_date from said s join paid p on p.bill_id=s.bill_id
     and ((s.amount>0 and s.amount=p.amount and s.alike=1 and p.alike=1)
       or (s.n=p.n and s.rn=p.rn and (s.amount=p.amount or p.qty=coalesce(s.received_qty,s.qty) or p.item_id=s.item_id)))
    -- An item whose units were corrected (0106) is a new one of the same name: the writing means that one, in the same unit.
    join items o on o.id=p.item_id
    -- Looked for only when the item is gone: going through every item for each line took seconds in a large shop.
    cross join lateral (select case when o.deleted_at is null then o.id else (select n.id from items n where n.tenant_id=o.tenant_id and n.deleted_at is null
        and lower(n.name)=lower(o.name) and p.unit=case p.unit_level when 1 then n.unit1 when 2 then n.unit2 else n.unit3 end
      order by n.created_at desc,n.id limit 1) end as id) it
    where s.txt is not null and it.id is not null
    order by s.party_id,lower(s.txt),(s.amount=p.amount) desc,s.business_date desc,s.created_at desc) u
    -- The newest writing first, should there ever be more than a phone needs.
    order by u.business_date desc limit 3000) w),'[]'::jsonb),
  -- [item, supplier, unit, paise for one]
  'bought',case when v_costs then coalesce((select jsonb_agg(jsonb_build_array(b.item_id,b.party_id,b.unit_level,b.paise)) from (select * from (
    -- The supplier a merged one became is worked out once for each supplier, not for each line.
    with who as materialized (select id,dsb_party_canonical(id) as party_id from parties where tenant_id=v_tenant),
    pb as materialized (select b.id,w.party_id,b.business_date,b.created_at from purchase_bills b left join who w on w.id=b.party_id
      where b.tenant_id=v_tenant and b.shop_id=p_shop_id and b.voided_at is null and b.status='POSTED' and b.deleted_at is null)
    select distinct on (i.item_id,pb.party_id,i.unit_level,i.conv1_snapshot) i.item_id,pb.party_id,i.unit_level,
      round(i.line_total_paise/i.qty)::bigint as paise,pb.business_date
    from purchase_bill_items i join pb on pb.id=i.purchase_bill_id
     join items it on it.id=i.item_id and it.deleted_at is null
    where i.tenant_id=v_tenant and i.deleted_at is null and i.line_total_paise>0
    order by i.item_id,pb.party_id,i.unit_level,i.conv1_snapshot,pb.business_date desc,pb.created_at desc) u
    order by u.business_date desc limit 6000) b),'[]'::jsonb) else '[]'::jsonb end,
  -- [supplier words, writing, what it means]
  'hints',coalesce((select jsonb_agg(jsonb_build_array(h.supplier_text,h.written,h.means)) from (select distinct on (supplier_text,written) supplier_text,written,means
    from ai_hints where shop_id=p_shop_id and tenant_id=v_tenant and deleted_at is null order by supplier_text,written,created_at desc,id desc limit 500) h),'[]'::jsonb));
end $$;

do $$ declare f text; begin
 foreach f in array array['fill_bill_scan(uuid,jsonb)','leave_bill_to_claude(uuid)','bill_reader_memory(uuid)'] loop
   execute format('revoke all on function %s from public,anon',f);
   execute format('grant execute on function %s to authenticated',f);
 end loop;
 foreach f in array array['dsb_photo_strip_more(jsonb)','dsb_draft_lines(uuid,uuid,int,jsonb)'] loop
   execute format('revoke all on function %s from public,anon,authenticated',f);
 end loop;
 revoke all on function ai_draft_upsert(jsonb) from public,authenticated;
 grant execute on function ai_draft_upsert(jsonb) to anon;
end $$;
