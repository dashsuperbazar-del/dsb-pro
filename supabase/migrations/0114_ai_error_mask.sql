-- 0114 aierrmask: the functions of the AI key hand on no error text of the database's own (names of columns and rules, CWE-209),
-- and what is wrong with a draft is said in plain words instead: the line, the field and the value that was sent.
--  1. Every field of a draft is checked before it is written (dsb_draft_*). Claude corrects its draft by these words: a bill
--     whose fault it cannot see stays unread.
--  2. Whatever is not foreseen, in the check of the key or in any of the ten, goes through dsb_client_error: the log gets the
--     text, the caller a code.
--  3. A bill date is YYYY-MM-DD only. This server puts the month first, so "05/12/2026" was kept as 12 May without a word.
--  4. set_sale_prices: a price that can never be saved is an 'invalid price', which the app does not offer to send again.
-- No table, column or row changes. The functions are those of 0097-0113 with only these lines changed.

create or replace function dsb_client_error(p_sqlstate text,p_message text) returns text
language plpgsql set search_path=public as $$
begin
 if left(p_message,4)='DSB_' then return left(p_message,300); end if;
 raise log 'dsb_client_error: sqlstate=% message=%',p_sqlstate,left(p_message,500);
 -- Two at once, a lock, no room: the same request can pass the next time. (A time limit is never caught: it ends the call.)
 if left(p_sqlstate,2) in ('40','53','55') or p_sqlstate='23505' then return 'DSB_BUSY: the server was busy, please try again'; end if;
 return 'DSB_INTERNAL: the server could not do this (code '||coalesce(p_sqlstate,'unknown')||'), please try again later';
end $$;

-- One field of a draft each. p_at says where it stands ('line 2: ' or nothing). Absent, null and blank are the same: null.
create or replace function dsb_draft_text(p_from jsonb,p_key text,p_at text,p_max int) returns text
language plpgsql immutable set search_path=public as $$
declare v text:=nullif(btrim(p_from->>p_key),'');
begin
 if jsonb_typeof(p_from->p_key) in ('object','array') then raise exception 'DSB_AI_INVALID: % must be text',p_at||p_key; end if;
 if char_length(v)>p_max then raise exception 'DSB_AI_INVALID: % has % characters, at most %',p_at||p_key,char_length(v),p_max; end if;
 return v;
end $$;

-- p_scale: decimals that are kept. 0 = a whole number, and then nothing is rounded here: the reader is asked to.
create or replace function dsb_draft_number(p_from jsonb,p_key text,p_at text,p_min numeric,p_max numeric,p_scale int,p_need boolean) returns numeric
language plpgsql immutable set search_path=public as $$
declare v text:=nullif(btrim(p_from->>p_key),''); n numeric;
begin
 if v is null then
   if p_need then raise exception 'DSB_AI_INVALID: % is missing',p_at||p_key; end if;
   return null;
 end if;
 if char_length(v)>60 or v !~ '^-?[0-9]+([.][0-9]+)?$' then raise exception 'DSB_AI_INVALID: % must be a plain number, not "%"',p_at||p_key,left(v,30); end if;
 n:=v::numeric;
 if p_scale=0 and n<>trunc(n) then
   if p_key='unit_price_paise' then
     -- Never "round it": quantity x a rounded rate is another amount than the one on the paper.
     raise exception 'DSB_AI_INVALID: % must be whole paise (Rs 116.67 is 11667), not %; when qty x rate is not exactly the amount, send 0 and the amount in printed_line_total_paise',p_at||p_key,v;
   elsif p_key like '%paise' then raise exception 'DSB_AI_INVALID: % must be whole paise (Rs 116.67 is 11667), not %',p_at||p_key,v; end if;
   raise exception 'DSB_AI_INVALID: % must be a whole number, % to %, not %',p_at||p_key,p_min,p_max,v;
 end if;
 if round(n,p_scale) not between p_min and p_max then raise exception 'DSB_AI_INVALID: % must be % to %, not %',p_at||p_key,p_min,p_max,v; end if;
 return round(n,p_scale);
end $$;

create or replace function dsb_draft_id(p_from jsonb,p_key text,p_at text) returns uuid
language plpgsql immutable set search_path=public as $$
declare v text:=nullif(btrim(p_from->>p_key),'');
begin
 if v !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then raise exception 'DSB_AI_INVALID: % is not an id from the lists: "%"',p_at||p_key,left(v,30); end if;
 return v::uuid;
end $$;

create or replace function dsb_draft_day(p_from jsonb,p_key text) returns date
language plpgsql stable set search_path=public as $$
declare v text:=nullif(btrim(p_from->>p_key),''); d date;
begin
 if v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'DSB_AI_INVALID: % must be YYYY-MM-DD, not "%"',p_key,left(v,30); end if;
 begin d:=v::date;
 exception when data_exception then raise exception 'DSB_AI_INVALID: % is not a real day: %',p_key,v; end;
 if d<date '2000-01-01' then raise exception 'DSB_AI_INVALID: % is before 2000: %',p_key,v; end if;
 return d;
end $$;

create or replace function dsb_draft_yes(p_from jsonb,p_key text) returns boolean
language plpgsql immutable set search_path=public as $$
declare v text:=lower(coalesce(nullif(btrim(p_from->>p_key),''),'false'));
begin
 if v not in ('true','false') then raise exception 'DSB_AI_INVALID: % must be true or false, not "%"',p_key,left(v,30); end if;
 return v='true';
end $$;

-- re-created: dsb_ai_auth (it stands before the handler of each of the ten; the same words, and no others)
CREATE OR REPLACE FUNCTION public.dsb_ai_auth(p_fn text)
 RETURNS ai_keys
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_raw text; v_key ai_keys%rowtype;
begin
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
 exception when others then raise exception '%',dsb_client_error(sqlstate,sqlerrm);
 end;
end $function$

;

-- re-created: ai_catalog (handler -> dsb_client_error)
CREATE OR REPLACE FUNCTION public.ai_catalog(p_q text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_key ai_keys%rowtype; v_q text;
begin
 v_key:=dsb_ai_auth('ai_catalog');
 begin
 v_q:=btrim(coalesce(p_q,''));
 if char_length(v_q) not between 1 and 60 then raise exception 'DSB_AI_INVALID: search 1 to 60 characters'; end if;
 return coalesce((select jsonb_agg(x order by x->>'name') from (
  select jsonb_build_object('id',i.id,'name',i.name,'unit1',i.unit1,'unit2',i.unit2,'unit3',i.unit3,'conv1',i.conv1,'conv2',i.conv2,
   'aliases',coalesce((select jsonb_agg(a.alias) from item_aliases a where a.tenant_id=i.tenant_id and a.item_id=i.id and a.deleted_at is null),'[]'::jsonb),
   'lastCosts',coalesce((select jsonb_agg(jsonb_build_object('unitLevel',l.unit_level,'unitPricePaise',l.unit_price_paise::text)||case when l.unit_level=1 and l.conv1_snapshot<>i.conv1 then jsonb_build_object('conv1',l.conv1_snapshot) else '{}'::jsonb end) from (
      select distinct on (pi.unit_level) pi.unit_level,pi.unit_price_paise,pi.conv1_snapshot from purchase_bill_items pi
      join purchase_bills pb on pb.id=pi.purchase_bill_id
      where pi.tenant_id=i.tenant_id and pi.item_id=i.id and pb.shop_id=v_key.shop_id and pb.voided_at is null
      order by pi.unit_level,pb.business_date desc,pb.created_at desc) l),'[]'::jsonb)) x
  from items i
  where i.tenant_id=v_key.tenant_id and i.deleted_at is null and i.is_active and not i.is_group  -- 0110: nobody sells the shop a group
    and (strpos(lower(i.name),lower(v_q))>0 or exists(select 1 from item_aliases a where a.tenant_id=i.tenant_id and a.item_id=i.id
         and a.deleted_at is null and strpos(a.alias,lower(v_q))>0))
  limit 50) s),'[]'::jsonb);
 exception when others then
   return jsonb_build_object('error',dsb_client_error(sqlstate,SQLERRM));
 end;
end $function$

;

-- re-created: ai_draft_photo (handler -> dsb_client_error)
CREATE OR REPLACE FUNCTION public.ai_draft_photo(p_draft_id uuid, p_mime text, p_base64 text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_key ai_keys%rowtype; v_d purchase_drafts%rowtype; v_bytes bytea; v_sha text; v_id uuid;
begin
 v_key:=dsb_ai_auth('ai_draft_photo');
 begin
 select * into v_d from purchase_drafts where id=p_draft_id and tenant_id=v_key.tenant_id and shop_id=v_key.shop_id
   and ai_key_id=v_key.id for update;
 if not found then raise exception 'DSB_AI_INVALID: draft not found'; end if;
 if v_d.status<>'ai_draft' then raise exception 'DSB_AI_INVALID: the owner has already opened this draft'; end if;
 if p_mime is null or p_mime not in ('image/jpeg','image/png','image/webp') then raise exception 'DSB_AI_INVALID: photo must be jpeg, png or webp'; end if;
 if char_length(p_base64)>5400000 then raise exception 'DSB_AI_INVALID: photo too large (4 MB)'; end if;
 begin v_bytes:=decode(p_base64,'base64');
 exception when data_exception then raise exception 'DSB_AI_INVALID: the photo is not valid base64'; end;
 if coalesce(octet_length(v_bytes),0)=0 then raise exception 'DSB_AI_INVALID: the photo is empty'; end if;
 if octet_length(v_bytes)>4000000 then raise exception 'DSB_AI_INVALID: photo too large (4 MB)'; end if;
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
   return jsonb_build_object('error',dsb_client_error(sqlstate,SQLERRM));
 end;
end $function$

;

-- re-created: ai_draft_upsert (handler -> dsb_client_error)
CREATE OR REPLACE FUNCTION public.ai_draft_upsert(p_draft jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_key ai_keys%rowtype; v_d purchase_drafts%rowtype; v_id uuid; v_client text; v_supplier uuid; v_lines jsonb;
 v_ver int; v_name text; v_party uuid; v_no text; v_day date; v_total bigint; v_paid boolean; v_note text;
begin
 v_key:=dsb_ai_auth('ai_draft_upsert');
 begin
 if p_draft is null or jsonb_typeof(p_draft)<>'object' then raise exception 'DSB_AI_INVALID: draft must be an object'; end if;
 v_lines:=p_draft->'lines';
 if v_lines is null or jsonb_typeof(v_lines)<>'array' or jsonb_array_length(v_lines) not between 1 and 200
 then raise exception 'DSB_AI_INVALID: 1 to 200 lines'; end if;
 v_supplier:=dsb_draft_id(p_draft,'supplier_id','');
 if v_supplier is not null and not exists(select 1 from parties where id=v_supplier and tenant_id=v_key.tenant_id and deleted_at is null)
 then raise exception 'DSB_AI_INVALID: supplier not found'; end if;
 v_name:=dsb_draft_text(p_draft,'proposed_supplier_name','',120);
 v_no:=dsb_draft_text(p_draft,'bill_no','',60); v_note:=dsb_draft_text(p_draft,'ai_note','',1000);
 v_total:=dsb_draft_number(p_draft,'printed_total_paise','',0,100000000000,0,false); v_paid:=dsb_draft_yes(p_draft,'paid_cash_marked');
 v_day:=dsb_draft_day(p_draft,'bill_date');
 if v_day>current_date+1 then raise exception 'DSB_AI_INVALID: bill date in the future'; end if;

 v_id:=dsb_draft_id(p_draft,'id','');
 if v_id is null then
   v_client:=btrim(coalesce(p_draft->>'client_id',''));
   if char_length(v_client) not between 1 and 100 then raise exception 'DSB_AI_INVALID: client_id must be 1 to 100 characters'; end if;
   select * into v_d from purchase_drafts where tenant_id=v_key.tenant_id and client_id='ai:'||v_key.id||':'||v_client;
   if found then return jsonb_build_object('id',v_d.id,'version',v_d.version); end if;
   if (select count(*) from purchase_drafts where ai_key_id=v_key.id and created_at>now()-interval '1 day')>=200
   then raise exception 'DSB_AI_RATE_LIMIT: 200 drafts a day'; end if;
   insert into purchase_drafts(tenant_id,shop_id,ai_key_id,supplier_id,proposed_supplier_name,bill_no,bill_date,printed_total_paise,
     paid_cash_marked,ai_note,read_by,client_id)
   values (v_key.tenant_id,v_key.shop_id,v_key.id,v_supplier,v_name,
     v_no,v_day,v_total,v_paid,v_note,'claude','ai:'||v_key.id||':'||v_client)
   returning id,version into v_id,v_ver;
 else
   select * into v_d from purchase_drafts where id=v_id and tenant_id=v_key.tenant_id and shop_id=v_key.shop_id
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
     bill_no=v_no,bill_date=v_day,printed_total_paise=v_total,paid_cash_marked=v_paid,ai_note=v_note
   where id=v_id;
 end if;

 perform dsb_draft_lines(v_key.tenant_id,v_id,v_ver,v_lines);
 return jsonb_build_object('id',v_id,'version',v_ver);
 exception when others then
   return jsonb_build_object('error',dsb_client_error(sqlstate,SQLERRM));
 end;
end $function$

;

-- re-created: ai_drafts_mine (handler -> dsb_client_error)
CREATE OR REPLACE FUNCTION public.ai_drafts_mine(p_status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_key ai_keys%rowtype;
begin
 v_key:=dsb_ai_auth('ai_drafts_mine');
 begin
 if p_status is not null and p_status not in ('ai_draft','in_review','posted','rejected') then raise exception 'DSB_AI_INVALID: status is ai_draft, in_review, posted or rejected'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'status',d.status,'version',d.version,'billNo',d.bill_no,
   'billDate',d.bill_date,'supplierId',d.supplier_id,'printedTotalPaise',d.printed_total_paise::text,'reviewNote',d.review_note,
   'lines',(select jsonb_agg(jsonb_build_object('lineNo',l.line_no,'itemId',l.item_id,'proposedItemName',l.proposed_item_name,
      'unitLevel',l.unit_level,'qty',l.qty,'unitPricePaise',l.unit_price_paise::text) order by l.line_no)
      from purchase_draft_lines l where l.draft_id=d.id and l.draft_version=d.version)) order by d.created_at desc)
  from (select * from purchase_drafts where ai_key_id=v_key.id and (p_status is null or status=p_status)
        order by created_at desc limit 50) d),'[]'::jsonb);
 exception when others then
   return jsonb_build_object('error',dsb_client_error(sqlstate,SQLERRM));
 end;
end $function$

;

-- re-created: ai_hint_save (handler -> dsb_client_error)
CREATE OR REPLACE FUNCTION public.ai_hint_save(p_hint jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_key ai_keys%rowtype; v_s text; v_w text; v_m text; v_id uuid;
begin
 v_key:=dsb_ai_auth('ai_hint_save');
 begin
 if p_hint is null or jsonb_typeof(p_hint)<>'object' then raise exception 'DSB_AI_INVALID: hint must be an object'; end if;
 v_s:=lower(btrim(regexp_replace(coalesce(p_hint->>'supplier',''),'\s+',' ','g')));
 v_w:=lower(btrim(regexp_replace(coalesce(p_hint->>'written',''),'\s+',' ','g')));
 v_m:=btrim(regexp_replace(coalesce(p_hint->>'means',''),'\s+',' ','g'));
 if char_length(v_s)>120 or char_length(v_w) not between 1 and 120 or char_length(v_m) not between 1 and 120
 then raise exception 'DSB_AI_INVALID: written and means are 1 to 120 characters, supplier up to 120'; end if;
 if (select count(*) from ai_hints where ai_key_id=v_key.id and created_at>now()-interval '1 day')>=100
 then raise exception 'DSB_AI_RATE_LIMIT: 100 hints a day'; end if;
 -- Skip only when the NEWEST hint for this text already says the same (a re-taught older meaning must win again).
 select id into v_id from (select id,means from ai_hints where shop_id=v_key.shop_id and supplier_text=v_s and written=v_w
   and deleted_at is null order by created_at desc,id desc limit 1) n where n.means=v_m;
 if found then return jsonb_build_object('id',v_id); end if;
 -- clock_timestamp: two hints taught in one call still keep their order (newest wins).
 insert into ai_hints(tenant_id,shop_id,ai_key_id,supplier_text,written,means,client_id,created_at)
 values (v_key.tenant_id,v_key.shop_id,v_key.id,v_s,v_w,v_m,'ai:'||v_key.id||':'||gen_random_uuid(),clock_timestamp())
 returning id into v_id;
 return jsonb_build_object('id',v_id);
 exception when others then
   return jsonb_build_object('error',dsb_client_error(sqlstate,SQLERRM));
 end;
end $function$

;

-- re-created: ai_learned (handler -> dsb_client_error)
CREATE OR REPLACE FUNCTION public.ai_learned(p_supplier text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_key ai_keys%rowtype; v_q text;
begin
 v_key:=dsb_ai_auth('ai_learned');
 begin
 v_q:=lower(btrim(coalesce(p_supplier,'')));
 if char_length(v_q)>60 then raise exception 'DSB_AI_INVALID: search up to 60 characters'; end if;
 return jsonb_build_object(
  'hints',coalesce((select jsonb_agg(jsonb_build_object('supplier',h.supplier_text,'written',h.written,'means',h.means)
      order by h.supplier_text,h.written)
    from (select distinct on (supplier_text,written) supplier_text,written,means from ai_hints
          where shop_id=v_key.shop_id and deleted_at is null
            and (v_q='' or supplier_text='' or strpos(supplier_text,v_q)>0 or strpos(v_q,supplier_text)>0)
          order by supplier_text,written,created_at desc,id desc limit 300) h),'[]'::jsonb),
  'posted',coalesce((select jsonb_agg(x order by x->>'date' desc) from (
    select jsonb_build_object('date',pb.business_date,'billText',d.proposed_supplier_name,'party',p.name,'partyId',p.id,
      'billNo',pb.bill_no,'aiBillNo',d.bill_no,'totalPaise',pb.total_paise::text,'aiTotalPaise',d.printed_total_paise::text,
      -- lines the owner added that the AI missed (or every line, when the pairing below is not safe)
      'recorded',(select jsonb_agg(jsonb_build_object('item',bi.item_name_snapshot,'itemId',bi.item_id,'unitLevel',bi.unit_level,
          'unitName',bi.unit_name_snapshot,'qty',bi.qty,'unitPricePaise',bi.unit_price_paise::text) order by bi.line_no)
        from purchase_bill_items bi where bi.purchase_bill_id=pb.id and bi.deleted_at is null),
      'lines',case when (select count(*) from purchase_draft_lines l where l.draft_id=d.id and l.draft_version=d.version and l.deleted_at is null)
                      =(select count(*) from purchase_bill_items bi where bi.purchase_bill_id=pb.id and bi.deleted_at is null)
        then (select jsonb_agg(jsonb_build_object(
                -- what the AI read from the photo
                'written',coalesce(l.proposed_item_name,l.source_text),'sourceText',l.source_text,
                'aiQty',l.qty,'aiUnitLevel',l.unit_level,'aiUnitPricePaise',l.unit_price_paise::text,
                -- what the owner recorded (the truth to learn from)
                'item',bi.item_name_snapshot,'itemId',bi.item_id,'unitLevel',bi.unit_level,'unitName',bi.unit_name_snapshot,
                'conv1',bi.conv1_snapshot,'conv2',bi.conv2_snapshot,'qty',bi.qty,'unitPricePaise',bi.unit_price_paise::text)
                order by l.line_no)
              from (select *,row_number() over(order by line_no) rn from purchase_draft_lines
                    where draft_id=d.id and draft_version=d.version and deleted_at is null) l
              join (select *,row_number() over(order by line_no) rn from purchase_bill_items
                    where purchase_bill_id=pb.id and deleted_at is null) bi on bi.rn=l.rn
              -- Same position AND same quantity (or the same chosen item): a reordered or replaced line teaches nothing.
              where bi.qty=coalesce(l.received_qty,l.qty) or bi.qty=l.qty or bi.item_id=l.item_id)
        else '[]'::jsonb end) x
    from purchase_drafts d
    -- Follow edits: an edited bill is VOID with replaced_by_id → learn from the bill as it stands now.
    join lateral (with recursive c(id,hops) as (
        select d.purchase_bill_id,0
        union all
        select b.replaced_by_id,c.hops+1 from c join purchase_bills b on b.id=c.id and b.tenant_id=d.tenant_id
        where b.replaced_by_id is not null and c.hops<50)
      select id from c order by hops desc limit 1) cur on true
    join purchase_bills pb on pb.id=cur.id and pb.tenant_id=d.tenant_id and pb.shop_id=d.shop_id and pb.voided_at is null and pb.status='POSTED' and pb.deleted_at is null
    left join parties p on p.id=pb.party_id
    where d.shop_id=v_key.shop_id and d.status='posted'
      and (v_q='' or strpos(lower(coalesce(d.proposed_supplier_name,'')),v_q)>0 or strpos(lower(coalesce(p.name,'')),v_q)>0)
    order by pb.business_date desc,pb.created_at desc limit 20) s),'[]'::jsonb));
 exception when others then
   return jsonb_build_object('error',dsb_client_error(sqlstate,SQLERRM));
 end;
end $function$

;

-- re-created: ai_suppliers (handler -> dsb_client_error)
CREATE OR REPLACE FUNCTION public.ai_suppliers(p_q text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_key ai_keys%rowtype; v_q text;
begin
 v_key:=dsb_ai_auth('ai_suppliers');
 begin
 v_q:=btrim(coalesce(p_q,''));
 if char_length(v_q) not between 1 and 60 then raise exception 'DSB_AI_INVALID: search 1 to 60 characters'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name) order by p.name) from (
  select id,name from parties where tenant_id=v_key.tenant_id and deleted_at is null and strpos(lower(name),lower(v_q))>0 limit 50) p),'[]'::jsonb);
 exception when others then
   return jsonb_build_object('error',dsb_client_error(sqlstate,SQLERRM));
 end;
end $function$

;

-- re-created: ai_scans (had no handler)
CREATE OR REPLACE FUNCTION public.ai_scans()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_key ai_keys%rowtype; v_out jsonb;
begin
 v_key:=dsb_ai_auth('ai_scans');
 begin
 select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'sent_at',s.created_at,'supplier_id',p.id,'supplier',coalesce(p.name,s.scan_supplier_name),'note',s.scan_note,'pages',
   (select coalesce(jsonb_agg(f.id order by f.page),'[]') from purchase_draft_photos f where f.draft_id=s.id and f.deleted_at is null)) order by s.created_at,s.id),'[]')
  into v_out from (select id,created_at,scan_supplier_id,scan_supplier_name,scan_note from purchase_drafts where tenant_id=v_key.tenant_id and shop_id=v_key.shop_id
   and status='scan' and scan_problem is null and deleted_at is null order by created_at,id limit 20) s
   left join parties p on p.id=dsb_party_canonical(s.scan_supplier_id) and p.tenant_id=v_key.tenant_id and p.deleted_at is null;
 return v_out;
 exception when others then
   return jsonb_build_object('error',dsb_client_error(sqlstate,sqlerrm));
 end;
end $function$

;

-- re-created: ai_scan_photo (had no handler)
CREATE OR REPLACE FUNCTION public.ai_scan_photo(p_photo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_key ai_keys%rowtype; v_p purchase_draft_photos%rowtype;
begin
 v_key:=dsb_ai_auth('ai_scan_photo');
 begin
 select p.* into v_p from purchase_draft_photos p join purchase_drafts d on d.id=p.draft_id
  where p.id=p_photo_id and p.deleted_at is null and d.tenant_id=v_key.tenant_id and d.shop_id=v_key.shop_id and d.status='scan' and d.deleted_at is null;
 if not found then return jsonb_build_object('error','DSB_AI_INVALID: this photo is not waiting to be read'); end if;
 return jsonb_build_object('mime',v_p.mime,'page',v_p.page,'data',encode(v_p.bytes,'base64'));
 exception when others then
   return jsonb_build_object('error',dsb_client_error(sqlstate,sqlerrm));
 end;
end $function$

;

-- re-created: ai_scan_problem (had no handler)
CREATE OR REPLACE FUNCTION public.ai_scan_problem(p_draft_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_key ai_keys%rowtype;
begin
 v_key:=dsb_ai_auth('ai_scan_problem');
 begin
 if char_length(btrim(coalesce(p_reason,''))) not between 1 and 300 then return jsonb_build_object('error','DSB_AI_INVALID: say why in 1 to 300 characters'); end if;
 update purchase_drafts set scan_problem=btrim(p_reason) where id=p_draft_id and tenant_id=v_key.tenant_id and shop_id=v_key.shop_id and status='scan' and deleted_at is null;
 if not found then return jsonb_build_object('error','DSB_AI_INVALID: this bill is not waiting to be read'); end if;
 return jsonb_build_object('id',p_draft_id);
 exception when others then
   return jsonb_build_object('error',dsb_client_error(sqlstate,sqlerrm));
 end;
end $function$

;

-- re-created: dsb_draft_lines (every field checked by name; the table's own rules stay behind it)
CREATE OR REPLACE FUNCTION public.dsb_draft_lines(p_tenant uuid, p_draft_id uuid, p_version integer, p_lines jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_l jsonb; v_n int:=0; v_at text; v_item uuid; v_name text; v_flags text[]; v_new jsonb; v_strip jsonb;
begin
 for v_l in select e from jsonb_array_elements(p_lines) e loop
   v_n:=v_n+1; v_at:='line '||v_n||': ';
   if jsonb_typeof(v_l)<>'object' then raise exception 'DSB_AI_INVALID: line % must be an object',v_n; end if;
   v_item:=dsb_draft_id(v_l,'item_id',v_at);
   if v_item is not null and not exists(select 1 from items where id=v_item and tenant_id=p_tenant and deleted_at is null)
   then raise exception 'DSB_AI_INVALID: line % item not found',v_n; end if;
   if coalesce(jsonb_typeof(v_l->'flags'),'null') not in ('array','null') then raise exception 'DSB_AI_INVALID: %flags must be a list',v_at; end if;
   select coalesce(array_agg(left(f,40)),'{}') into v_flags from jsonb_array_elements_text(coalesce(nullif(v_l->'flags','null'),'[]'::jsonb)) f where f is not null;
   if cardinality(v_flags)>10 then raise exception 'DSB_AI_INVALID: %at most 10 flags, not %',v_at,cardinality(v_flags); end if;
   v_name:=dsb_draft_text(v_l,'proposed_item_name',v_at,120);
   if v_item is null and v_name is null and not ('name_unclear'=any(v_flags)) then raise exception 'DSB_AI_INVALID: line % has no item name',v_n; end if;
   if coalesce(jsonb_typeof(v_l->'proposed_item'),'null') not in ('object','null') then raise exception 'DSB_AI_INVALID: %proposed_item must be an object',v_at; end if;
   v_new:=nullif(v_l->'proposed_item','null');
   -- An unclear name is never an item on the bill: the reader's best guess is only offered to the owner.
   if 'name_unclear'=any(v_flags) and v_item is not null then
     v_new:=coalesce(v_new,'{}'::jsonb)||jsonb_build_object('guess_item_id',v_item); v_item:=null;
   end if;
   if pg_column_size(v_new)>2000 then raise exception 'DSB_AI_INVALID: %proposed_item is too large',v_at; end if;
   -- Where the line is on the photo: these numbers and nothing else. A wrong one is left out, never a refusal.
   v_strip:=case when dsb_photo_strip_ok(v_l->'strip') then jsonb_build_object('page',(v_l->'strip'->>'page')::numeric::int,
     'top',round((v_l->'strip'->>'top')::numeric,2),'bottom',round((v_l->'strip'->>'bottom')::numeric,2))
     ||dsb_photo_strip_more(v_l->'strip') end;
   insert into purchase_draft_lines(tenant_id,draft_id,draft_version,line_no,item_id,proposed_item_name,unit_level,qty,unit_price_paise,
     printed_line_total_paise,source_text,confidence,flags,received_qty,proposed_item,photo_strip)
   values (p_tenant,p_draft_id,p_version,v_n,v_item,v_name,coalesce(dsb_draft_number(v_l,'unit_level',v_at,1,3,0,false),1),
     dsb_draft_number(v_l,'qty',v_at,0.000001,1000000,6,true),dsb_draft_number(v_l,'unit_price_paise',v_at,0,10000000000,0,true),
     dsb_draft_number(v_l,'printed_line_total_paise',v_at,0,100000000000,0,false),
     left(v_l->>'source_text',200),dsb_draft_number(v_l,'confidence',v_at,0,100,0,false),v_flags,
     dsb_draft_number(v_l,'received_qty',v_at,0,1000000,6,false),v_new,v_strip);
 end loop;
end $function$

;

-- re-created: set_sale_prices (the app reads 'invalid price', 'item not in tenant', 'not permitted' and DSB_INVALID_PACK as final)
CREATE OR REPLACE FUNCTION public.set_sale_prices(p_shop_id uuid, p_prices jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_out jsonb:='{}'::jsonb; v_row record; v_id uuid; v_error text;
begin
 if not has_perm('MANAGE_MASTER_DATA') then raise exception 'not permitted'; end if;
 perform phase3_assert_shop(p_shop_id);
 if p_prices is null or jsonb_typeof(p_prices)<>'array' or jsonb_array_length(p_prices) not between 1 and 1200 then
   raise exception 'DSB_INVALID_PRICES: 1 to 1200 prices';
 end if;
 if exists(select 1 from jsonb_array_elements(p_prices) e where jsonb_typeof(e)<>'object' or coalesce(btrim(e->>'client_id'),'')='')
   or (select count(distinct e->>'client_id') from jsonb_array_elements(p_prices) e)<>jsonb_array_length(p_prices) then
   raise exception 'DSB_INVALID_PRICES: every price needs its own client_id';
 end if;
 for v_row in select e from jsonb_array_elements(p_prices) e
   order by e->>'item_id',e->>'kind',e->>'unit_level',e->>'pack',e->>'client_id' loop
   v_id:=null; v_error:=null;
   begin
     -- MRP and cost are not sale prices.
     if coalesce(v_row.e->>'kind','') not in ('retail','wholesale') or coalesce((v_row.e->>'price_paise')::bigint,0)<=0 then
       raise exception 'invalid price';
     end if;
     if v_row.e->>'pack' is null then
       v_id:=set_item_price((v_row.e->>'item_id')::uuid,p_shop_id,v_row.e->>'kind',(v_row.e->>'unit_level')::smallint,
         (v_row.e->>'price_paise')::bigint,v_row.e->>'client_id');
     else
       v_id:=set_carton_price(p_shop_id,(v_row.e->>'item_id')::uuid,v_row.e->>'kind',(v_row.e->>'pack')::numeric,
         (v_row.e->>'price_paise')::bigint,v_row.e->>'client_id');
     end if;
   exception
     -- Only a refusal of this one price. A lock, a time limit or a lost connection fails the whole request, and the
     -- same ids are sent again.
     when raise_exception then v_error:=sqlerrm;
     -- A figure that is none, missing, or too large for any price: sending it again changes nothing.
     when data_exception or not_null_violation then v_error:='invalid price';
     when integrity_constraint_violation then v_error:=dsb_client_error(sqlstate,sqlerrm);
   end;
   v_out:=v_out||jsonb_build_object(v_row.e->>'client_id',jsonb_strip_nulls(jsonb_build_object('id',v_id,'error',v_error)));
 end loop;
 return v_out;
end $function$

;

do $$ declare f text; begin
 foreach f in array array['dsb_client_error(text,text)','dsb_draft_text(jsonb,text,text,int)','dsb_draft_number(jsonb,text,text,numeric,numeric,int,boolean)',
   'dsb_draft_id(jsonb,text,text)','dsb_draft_day(jsonb,text)','dsb_draft_yes(jsonb,text)'] loop
   execute format('revoke all on function %s from public,anon,authenticated',f);
 end loop;
end $$;
