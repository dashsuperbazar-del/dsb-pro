-- 0107 stockvalue: Reports' stock value, two silent errors (24 Dec 2026).
-- 1) An item whose newest purchase line was FREE (total 0) was valued at ₹0, although every piece had been paid
--    for on earlier bills. Free lines no longer set the cost (same rule as "last cost" on the item page).
-- 2) The cost of ONE smallest unit was rounded to a whole paisa before it was multiplied by the stock. Goods kept
--    in grams or cheap pieces were wrong by up to half a paisa per gram: rice at ₹42.40/kg counted as ₹40.
--    The value now uses the exact cost; cost_paise stays the rounded figure for display.
-- Read-only report: no stock, bill, balance or profit figure changes.
create or replace function get_stock_valuation(p_shop_id uuid)
returns table(item_id uuid,item_name text,qty_base numeric,cost_paise bigint,value_paise bigint)
language plpgsql stable security definer set search_path=public as $$
declare v_tenant uuid:=phase6_assert_report_access();
begin
 perform phase3_assert_shop(p_shop_id);
 return query
 with latest_purchase as (
  select distinct on (pbi.item_id) pbi.item_id,pbi.line_total_paise::numeric/pbi.base_qty unit_cost
  from purchase_bill_items pbi join purchase_bills pb on pb.tenant_id=pbi.tenant_id and pb.id=pbi.purchase_bill_id
  where pbi.tenant_id=v_tenant and pbi.shop_id=p_shop_id and pb.status='POSTED'
    and pbi.line_total_paise>0 and pbi.base_qty>0
  order by pbi.item_id,pb.business_date desc,pb.created_at desc,pbi.created_at desc,pbi.line_no desc
 ), latest_repack as (  -- K11: a packed item never bought is valued at its newest repack cost snapshot
  select distinct on (r.packed_item_id) r.packed_item_id item_id,r.packed_unit_cost unit_cost
  from repacks r where r.tenant_id=v_tenant and r.shop_id=p_shop_id and r.cost_known
  order by r.packed_item_id,r.business_date desc,r.created_at desc
 ), latest_price as (
  select distinct on (ip.item_id) ip.item_id,
   ip.price_paise::numeric/case ip.unit_level when 1 then coalesce(i.conv1,1)*coalesce(i.conv2,1) when 2 then coalesce(i.conv2,1) else 1 end unit_cost
  from item_prices ip join items i on i.tenant_id=ip.tenant_id and i.id=ip.item_id
  where ip.tenant_id=v_tenant and ip.kind='cost_last'
    and ip.deleted_at is null and ip.effective_from<=clock_timestamp()
    and (ip.effective_to is null or ip.effective_to>clock_timestamp())
    and (ip.shop_id=p_shop_id or ip.shop_id is null)
  order by ip.item_id,(ip.shop_id=p_shop_id) desc,ip.effective_from desc,ip.id desc
 ), valued as (
  select i.id,i.name,coalesce(sc.qty_base,0) qty,coalesce(lp.unit_cost,lr.unit_cost,lpr.unit_cost,0) cost
  from items i left join stock_current sc on sc.tenant_id=i.tenant_id and sc.shop_id=p_shop_id and sc.item_id=i.id
  left join latest_purchase lp on lp.item_id=i.id left join latest_repack lr on lr.item_id=i.id left join latest_price lpr on lpr.item_id=i.id
  where i.tenant_id=v_tenant and i.deleted_at is null
 )
 select id,name,qty,round(cost)::bigint,round(qty*cost)::bigint from valued order by name;
end $$;
revoke all on function get_stock_valuation(uuid) from public,anon,service_role;
grant execute on function get_stock_valuation(uuid) to authenticated;
