-- MIG 0100 repackfifo (owner 19 Dec): a repack's cost is the FIFO cost of the bulk it uses up — the oldest layers
-- left after every earlier sale/return/count/repack — instead of the bulk item's newest purchase cost (0093). The
-- snapshot stays frozen on the repack row (as in 0093); old repacks keep their snapshots (forward-only).
-- profit_line_costs is re-issued unchanged in behaviour: its event list moves into fifo_events so post_repack can
-- replay exactly the same layers for one item (one definition, no drift between the report and the repack cost).

create or replace function fifo_events(p_tenant uuid,p_shop_id uuid,p_from date,p_to date,p_item uuid)
returns table(item_id uuid,d date,ko int,ts timestamptz,line_no int,oid uuid,kind text,qty numeric,unit numeric,
  known boolean,wanted boolean,first_unit numeric)
language plpgsql stable security definer set search_path=public as $$
#variable_conflict use_column
declare
 v_tz text:=coalesce((select s.timezone from shops s where s.id=p_shop_id and s.tenant_id=p_tenant),'Asia/Kolkata');
begin
 return query
  with pl0 as (
   select pbi.id,pbi.item_id,pbi.purchase_bill_id,pbi.line_no,pbi.line_total_paise,pbi.base_qty,pbi.created_at,
          b.business_date,b.extra_charges_paise,greatest(b.subtotal_paise-b.discount_paise,0) net,
          sum(pbi.line_total_paise) over (partition by pbi.purchase_bill_id) lt_sum,
          row_number() over (partition by pbi.purchase_bill_id order by pbi.line_no desc) rn_last
   from purchase_bill_items pbi join purchase_bills b on b.tenant_id=pbi.tenant_id and b.id=pbi.purchase_bill_id
   where pbi.tenant_id=p_tenant and pbi.shop_id=p_shop_id and b.status='POSTED' and b.business_date<=p_to and pbi.base_qty>0
  ), pl1 as (  -- bill discount and extra charges are spread over the lines by line total: floor, remainder on the last line
   select pl0.*,
     case when lt_sum>0 then floor(line_total_paise::numeric*net/lt_sum) else 0 end dshare,
     case when lt_sum>0 then floor(line_total_paise::numeric*extra_charges_paise/lt_sum) else 0 end eshare
   from pl0
  ), purchase_layers as (
   select pl1.item_id,pl1.business_date d,pl1.created_at ts,pl1.line_no,pl1.id oid,pl1.base_qty qty,
     ((case when pl1.lt_sum=0 then 0
            when pl1.rn_last=1 then pl1.net-(sum(pl1.dshare) over (partition by pl1.purchase_bill_id)-pl1.dshare)
            else pl1.dshare end)
      +(case when pl1.rn_last=1 then pl1.extra_charges_paise-(sum(pl1.eshare) over (partition by pl1.purchase_bill_id)-pl1.eshare)
             else pl1.eshare end))::numeric/pl1.base_qty unit,
     true known
   from pl1
  ), repack_layers as (  -- K11: packed stock in at the cost snapshot taken when the repack was posted
   select r.packed_item_id item_id,r.business_date d,sm.created_at ts,0 line_no,sm.id oid,sm.qty_base qty,
          r.packed_unit_cost unit,r.cost_known known
   from repacks r join stock_movements sm on sm.tenant_id=r.tenant_id and sm.source_type='REPACK_IN' and sm.source_id=r.id
   where r.tenant_id=p_tenant and r.shop_id=p_shop_id and r.business_date<=p_to
  ), first_unit as (
   select distinct on (item_id) item_id,unit from (select item_id,d,ts,line_no,oid,unit from purchase_layers
     union all select item_id,d,ts,line_no,oid,unit from repack_layers where known) fl order by item_id,d,ts,line_no,oid
  ), returned_lines as (
   select sri.sale_invoice_item_id line_id
   from sale_return_items sri join sale_returns sr on sr.tenant_id=sri.tenant_id and sr.id=sri.sale_return_id
   where sri.tenant_id=p_tenant and sri.shop_id=p_shop_id and sr.status='POSTED' and sr.business_date between p_from and p_to
  ), ev as (
   select item_id,d,0 ko,ts,line_no,oid,'L' kind,qty,unit,known,false wanted from purchase_layers
   union all
   select item_id,d,0,ts,line_no,oid,'L',qty,unit,known,false from repack_layers
   union all
   select r.bulk_item_id,r.business_date,1,sm.created_at,0,sm.id,'O',-sm.qty_base,0::numeric,true,false
   from repacks r join stock_movements sm on sm.tenant_id=r.tenant_id and sm.source_type='REPACK_OUT' and sm.source_id=r.id
   where r.tenant_id=p_tenant and r.shop_id=p_shop_id and r.business_date<=p_to
   union all
   select sm.item_id,(sm.created_at at time zone v_tz)::date,0,sm.created_at,0,sm.id,'L',sm.qty_base,0::numeric,false,false
   from stock_movements sm
   where sm.tenant_id=p_tenant and sm.shop_id=p_shop_id and sm.source_type='ADJUSTMENT' and sm.qty_base>0
     and (sm.created_at at time zone v_tz)::date<=p_to
   union all
   select sii.item_id,si.business_date,1,sii.created_at,sii.line_no,sii.id,'S',sii.base_qty,0::numeric,true,
          (si.business_date between p_from and p_to or sii.id in (select line_id from returned_lines))
   from sale_invoice_items sii join sale_invoices si on si.tenant_id=sii.tenant_id and si.id=sii.sale_invoice_id
   where sii.tenant_id=p_tenant and sii.shop_id=p_shop_id and si.status='FINALIZED' and si.business_date<=p_to and sii.base_qty>0
   union all
   select pri.item_id,pr.business_date,1,pri.created_at,0,pri.id,'O',pri.base_qty,0::numeric,true,false
   from purchase_return_items pri join purchase_returns pr on pr.tenant_id=pri.tenant_id and pr.id=pri.purchase_return_id
   where pri.tenant_id=p_tenant and pri.shop_id=p_shop_id and pr.status='POSTED' and pr.business_date<=p_to and pri.base_qty>0
   union all
   select sm.item_id,(sm.created_at at time zone v_tz)::date,1,sm.created_at,0,sm.id,'O',-sm.qty_base,0::numeric,true,false
   from stock_movements sm
   where sm.tenant_id=p_tenant and sm.shop_id=p_shop_id and sm.source_type='ADJUSTMENT' and sm.qty_base<0
     and (sm.created_at at time zone v_tz)::date<=p_to
  )
  select ev.item_id,ev.d,ev.ko::int,ev.ts,ev.line_no::int,ev.oid,ev.kind::text,ev.qty::numeric,ev.unit::numeric,
         ev.known,ev.wanted,fu.unit::numeric first_unit
  from ev left join first_unit fu on fu.item_id=ev.item_id
  where p_item is null or ev.item_id=p_item
  order by ev.item_id,ev.d,ev.ko,ev.ts,ev.line_no,ev.oid;
end $$;
revoke all on function fifo_events(uuid,uuid,date,date,uuid) from public,anon,authenticated,service_role;

create or replace function profit_line_costs(p_tenant uuid,p_shop_id uuid,p_from date,p_to date)
returns table(line_id uuid,item_id uuid,d date,qty numeric,known_cost bigint,est_qty numeric,est_cost bigint,unknown_qty numeric)
language plpgsql stable security definer set search_path=public as $$
#variable_conflict use_column
declare
 e record; v_item uuid:=null;
 q_qty numeric[]:='{}'; q_unit numeric[]:='{}'; q_known boolean[]:='{}'; v_head int:=1;
 v_cum numeric:=0; v_booked bigint:=0; v_line_known bigint; v_last_unit numeric; v_need numeric; v_take numeric; v_known_raw numeric; v_unk_q numeric; v_est_unit numeric; v_est_q numeric;
begin
 for e in
  select f.* from fifo_events(p_tenant,p_shop_id,p_from,p_to,null) f
  order by f.item_id,f.d,f.ko,f.ts,f.line_no,f.oid
 loop
  if e.item_id is distinct from v_item then
   v_item:=e.item_id; q_qty:='{}'; q_unit:='{}'; q_known:='{}'; v_head:=1; v_last_unit:=null; v_cum:=0; v_booked:=0;
  end if;
  if e.kind='L' then
   q_qty:=q_qty||e.qty; q_unit:=q_unit||e.unit; q_known:=q_known||e.known;
   if e.known then v_last_unit:=e.unit; end if;
  else
   v_need:=e.qty; v_known_raw:=0; v_unk_q:=0;
   while v_need>0 and v_head<=coalesce(array_length(q_qty,1),0) loop
    v_take:=least(v_need,q_qty[v_head]);
    if q_known[v_head] then v_known_raw:=v_known_raw+v_take*q_unit[v_head]; else v_unk_q:=v_unk_q+v_take; end if;
    q_qty[v_head]:=q_qty[v_head]-v_take;
    if q_qty[v_head]=0 then v_head:=v_head+1; end if;
    v_need:=v_need-v_take;
   end loop;
   if e.kind='S' then
    -- Round the RUNNING exact cost, not each line: lines then add up to the exact cost within half a paisa
    -- instead of losing up to half a paisa on every line (3 pieces costing 10.03 sold one by one: 3.34+3.34+3.35).
    v_cum:=v_cum+v_known_raw; v_line_known:=round(v_cum)::bigint-v_booked; v_booked:=v_booked+v_line_known;
   end if;
   if e.kind='S' and e.wanted then
    v_est_q:=v_unk_q+v_need;
    v_est_unit:=coalesce(v_last_unit,e.first_unit);
    line_id:=e.oid; item_id:=e.item_id; d:=e.d; qty:=e.qty; known_cost:=v_line_known;
    if v_est_unit is null then est_qty:=0; est_cost:=0; unknown_qty:=v_est_q;
    else est_qty:=v_est_q; est_cost:=round(v_est_q*v_est_unit)::bigint; unknown_qty:=0; end if;
    return next;
   end if;
  end if;
 end loop;
end $$;
revoke all on function profit_line_costs(uuid,uuid,date,date) from public,anon,authenticated,service_role;

-- The FIFO cost of the next p_qty of one item (after all its events up to today), as profit_line_costs would
-- consume it: known cost of costed layers, the qty from uncosted layers or beyond the layers, and the estimate unit.
create or replace function fifo_take_cost(p_tenant uuid,p_shop_id uuid,p_item uuid,p_qty numeric)
returns table(known_raw numeric,unknown_qty numeric,est_unit numeric)
language plpgsql stable security definer set search_path=public as $$
declare
 e record; q_qty numeric[]:='{}'; q_unit numeric[]:='{}'; q_known boolean[]:='{}'; v_head int:=1;
 v_last_unit numeric; v_first numeric; v_need numeric; v_take numeric;
 v_today date:=(clock_timestamp() at time zone coalesce((select s.timezone from shops s where s.id=p_shop_id and s.tenant_id=p_tenant),'Asia/Kolkata'))::date;
begin
 for e in
  select f.* from fifo_events(p_tenant,p_shop_id,v_today,v_today,p_item) f order by f.d,f.ko,f.ts,f.line_no,f.oid
 loop
  v_first:=coalesce(v_first,e.first_unit);
  if e.kind='L' then
   q_qty:=q_qty||e.qty; q_unit:=q_unit||e.unit; q_known:=q_known||e.known;
   if e.known then v_last_unit:=e.unit; end if;
  else
   v_need:=e.qty;
   while v_need>0 and v_head<=coalesce(array_length(q_qty,1),0) loop
    v_take:=least(v_need,q_qty[v_head]);
    q_qty[v_head]:=q_qty[v_head]-v_take;
    if q_qty[v_head]=0 then v_head:=v_head+1; end if;
    v_need:=v_need-v_take;
   end loop;
  end if;
 end loop;
 known_raw:=0; unknown_qty:=0; v_need:=p_qty;
 while v_need>0 and v_head<=coalesce(array_length(q_qty,1),0) loop
  v_take:=least(v_need,q_qty[v_head]);
  if q_known[v_head] then known_raw:=known_raw+v_take*q_unit[v_head]; else unknown_qty:=unknown_qty+v_take; end if;
  q_qty[v_head]:=q_qty[v_head]-v_take;
  if q_qty[v_head]=0 then v_head:=v_head+1; end if;
  v_need:=v_need-v_take;
 end loop;
 unknown_qty:=unknown_qty+v_need;
 est_unit:=coalesce(v_last_unit,v_first);
 return next;
end $$;
revoke all on function fifo_take_cost(uuid,uuid,uuid,numeric) from public,anon,authenticated,service_role;

create or replace function post_repack(p_shop_id uuid,p_bulk_item_id uuid,p_bulk_qty_base numeric,
  p_packed_item_id uuid,p_packed_qty_base numeric,p_note text,p_client_id text) returns uuid
language plpgsql security definer set search_path=public as $$
declare v_tenant uuid; v_id uuid; v_on_hand numeric; v_known boolean; v_tz text; v_date date;
 v_kraw numeric; v_unk numeric; v_est numeric; v_cl numeric; v_total numeric;
begin
 if not has_perm('POST_PURCHASES') then raise exception 'not permitted'; end if;
 if p_client_id is null or char_length(p_client_id) not between 1 and 100 then raise exception 'invalid client id'; end if;
 v_tenant:=phase3_assert_shop(p_shop_id);
 -- Idempotent replay: the same client id returns the posted repack (only if it is the same request).
 select id into v_id from repacks where tenant_id=v_tenant and client_id=p_client_id;
 if found then
   if exists(select 1 from repacks where id=v_id and (shop_id,bulk_item_id,bulk_qty_base,packed_item_id,packed_qty_base)
             is distinct from (p_shop_id,p_bulk_item_id,p_bulk_qty_base::numeric(18,6),p_packed_item_id,p_packed_qty_base::numeric(18,6)))
   then raise exception 'DSB_REPACK_CLIENT_ID_REUSED: this repack id was used for a different repack'; end if;
   return v_id;
 end if;
 if p_bulk_qty_base is null or p_bulk_qty_base<=0 or p_packed_qty_base is null or p_packed_qty_base<=0
   or p_bulk_qty_base<>p_bulk_qty_base::numeric(18,6) or p_packed_qty_base<>p_packed_qty_base::numeric(18,6)
 then raise exception 'DSB_REPACK_QTY: enter quantities above 0'; end if;
 if p_bulk_item_id is not distinct from p_packed_item_id then raise exception 'DSB_REPACK_SAME_ITEM: pick a different packed item'; end if;
 if (select count(*) from items where tenant_id=v_tenant and id in (p_bulk_item_id,p_packed_item_id) and deleted_at is null and is_active)<>2
 then raise exception 'item not found'; end if;
 -- Serialise stock changes of the bulk item so two repacks (or a repack and a sale check) cannot both pass.
 perform 1 from items where tenant_id=v_tenant and id=p_bulk_item_id for update;
 -- 0100: also take the stock rows sales lock (same rows, item_id order, as post_sale): a sale in flight finishes
 -- before the FIFO read, so the snapshot never costs layers that sale already used (and no oversell).
 insert into stock_current(tenant_id,shop_id,item_id,on_hand,reserved)
  select v_tenant,p_shop_id,x,0,0 from unnest(array[p_bulk_item_id,p_packed_item_id]) x on conflict do nothing;
 perform 1 from stock_current where tenant_id=v_tenant and shop_id=p_shop_id
  and item_id in (p_bulk_item_id,p_packed_item_id) order by item_id for update;
 select coalesce(sum(qty_base),0) into v_on_hand from stock_movements
  where tenant_id=v_tenant and shop_id=p_shop_id and item_id=p_bulk_item_id and deleted_at is null;
 if v_on_hand<p_bulk_qty_base then
   raise exception 'DSB_REPACK_STOCK: only % of the bulk item in stock',trim(trailing '.' from trim(trailing '0' from v_on_hand::text));
 end if;
 -- 0100: FIFO cost of exactly the bulk this repack uses up (the oldest layers left after every earlier sale,
 -- return, count and repack), the same layers the profit report consumes. Stock with no known cost is estimated
 -- at the last known layer cost (as the profit report estimates); with no known layer at all, cost_last; else unknown.
 select t.known_raw,t.unknown_qty,t.est_unit into v_kraw,v_unk,v_est
  from fifo_take_cost(v_tenant,p_shop_id,p_bulk_item_id,p_bulk_qty_base) t;
 if v_unk=0 then v_total:=v_kraw;
 elsif v_est is not null then v_total:=v_kraw+v_unk*v_est;
 else
   select ip.price_paise::numeric/case ip.unit_level when 1 then coalesce(i.conv1,1)*coalesce(i.conv2,1) when 2 then coalesce(i.conv2,1) else 1 end
    into v_cl
    from item_prices ip join items i on i.tenant_id=ip.tenant_id and i.id=ip.item_id
    where ip.tenant_id=v_tenant and ip.item_id=p_bulk_item_id and ip.kind='cost_last' and ip.deleted_at is null
      and ip.effective_from<=clock_timestamp() and (ip.effective_to is null or ip.effective_to>clock_timestamp())
      and (ip.shop_id=p_shop_id or ip.shop_id is null)
    order by (ip.shop_id=p_shop_id) desc,ip.effective_from desc,ip.id desc limit 1;
   v_total:=case when v_cl is null then null else v_kraw+v_unk*v_cl end;
 end if;
 v_known:=v_total is not null; v_total:=coalesce(v_total,0);
 v_tz:=coalesce((select timezone from shops where id=p_shop_id),'Asia/Kolkata');
 v_date:=(clock_timestamp() at time zone v_tz)::date;
 insert into repacks(tenant_id,shop_id,business_date,bulk_item_id,bulk_qty_base,packed_item_id,packed_qty_base,
   bulk_unit_cost,packed_unit_cost,cost_total_paise,cost_known,note,client_id)
 values(v_tenant,p_shop_id,v_date,p_bulk_item_id,p_bulk_qty_base,p_packed_item_id,p_packed_qty_base,
   round(v_total/p_bulk_qty_base,6),round(v_total/p_packed_qty_base,6),round(v_total)::bigint,v_known,
   nullif(trim(p_note),''),p_client_id)
 returning id into v_id;
 insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id) values
  (v_tenant,p_shop_id,p_bulk_item_id,'REPACK_OUT',v_id,-p_bulk_qty_base,p_client_id||':out'),
  (v_tenant,p_shop_id,p_packed_item_id,'REPACK_IN',v_id,p_packed_qty_base,p_client_id||':in');
 return v_id;
end $$;
revoke all on function post_repack(uuid,uuid,numeric,uuid,numeric,text,text) from public,anon;
grant execute on function post_repack(uuid,uuid,numeric,uuid,numeric,text,text) to authenticated;
