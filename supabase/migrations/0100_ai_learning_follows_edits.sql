-- 0100 ailearnedit: AI learning follows bill edits (owner, 19 Dec: bill 2814 was posted from the draft, then edited;
-- an edit voids the original and links it to the new bill via replaced_by_id, so 0099 found nothing to learn).
-- ai_learned now walks replaced_by_id to the bill as it stands today. Only the function changes; grants are kept.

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
   return jsonb_build_object('error',left(SQLERRM,300));
 end;
end $$;
