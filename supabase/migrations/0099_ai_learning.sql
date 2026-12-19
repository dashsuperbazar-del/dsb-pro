-- 0099 ailearn: the AI learns parties and items (owner, 19 Dec: "build party and item learning").
-- Two sources, both read only by the shop's AI key and visible to the owner/manager:
--  1. ai_hints: what the owner told the AI ("1KG PRIME from Banti Klash = Prime Salt 1kg"). The AI writes the
--     hint only when the owner says so; a newer hint for the same supplier + written text wins (nothing deleted).
--  2. posted drafts: which party and which items the owner finally recorded for each AI draft (read from the
--     posted bill), so a correction made in New Bill is learned without any typing.
-- Hints are notes for reading bills; they never post, price or change stock. Not exported (re-taught after restore).

create table ai_hints(
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references tenants(id),
 shop_id uuid not null references shops(id),
 ai_key_id uuid not null, -- no FK: keys are not exported
 supplier_text text not null default '' check(char_length(supplier_text)<=120),
 written text not null check(char_length(written) between 1 and 120),
 means text not null check(char_length(means) between 1 and 120),
 created_by uuid default auth.uid(), created_at timestamptz not null default now(),
 updated_at bigint not null default 0, deleted_at bigint, client_id text not null,
 unique(tenant_id,client_id)
);
create index ai_hints_lookup on ai_hints(shop_id,supplier_text,written,created_at);
create trigger ai_hints_set_updated_at before insert or update on ai_hints for each row execute function set_updated_at();
create trigger audit_ai_hints after insert or update on ai_hints for each row execute function audit_row_change();
alter table ai_hints enable row level security;
revoke all on ai_hints from public,anon,authenticated;
grant select on ai_hints to authenticated;
create policy ai_hints_read on ai_hints for select
 using(tenant_id=current_tenant_id() and "current_role"() in ('owner','manager'));

-- AI: save what the owner taught. {supplier (optional), written, means}. Returns {id} or {error}.
create or replace function ai_hint_save(p_hint jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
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
   return jsonb_build_object('error',left(SQLERRM,300));
 end;
end $$;

-- AI: what is known for a supplier text (blank = the latest of everything).
--  hints: newest per (supplier, written); posted: the last 20 posted drafts whose bill text or final party match,
--  with the final party and, when the bill kept the draft's line count, each written line → recorded item.
create or replace function ai_learned(p_supplier text) returns jsonb
language plpgsql security definer set search_path=public as $$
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
    join purchase_bills pb on pb.id=d.purchase_bill_id and pb.voided_at is null and pb.status='POSTED' and pb.deleted_at is null
    left join parties p on p.id=pb.party_id
    where d.shop_id=v_key.shop_id and d.status='posted'
      and (v_q='' or strpos(lower(coalesce(d.proposed_supplier_name,'')),v_q)>0 or strpos(lower(coalesce(p.name,'')),v_q)>0)
    order by pb.business_date desc,pb.created_at desc limit 20) s),'[]'::jsonb));
 exception when others then
   return jsonb_build_object('error',left(SQLERRM,300));
 end;
end $$;

do $$ declare f text; begin
 foreach f in array array['ai_hint_save(jsonb)','ai_learned(text)'] loop
   execute format('revoke all on function %s from public,authenticated',f);
   execute format('grant execute on function %s to anon',f);
 end loop;
end $$;
