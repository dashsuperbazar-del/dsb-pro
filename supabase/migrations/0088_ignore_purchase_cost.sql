-- 0088 ignore purchase cost for sale prices (owner decision 4 Dec 2026).
-- Purchase prices are entered sometimes with GST and sometimes without, so they are not a safe floor for a sale
-- price (sale prices are GST-inclusive unless the item has a GST %). pc_below_cost now always answers false:
-- price_check returns only 'ok'/'has_price', post_sale never raises DSB_PRICE_BELOW_COST, and a staff typed price
-- is still flagged 'staff_typed_price' for the owner to verify. Forward-only: 0087 is not edited.
create or replace function pc_below_cost(p_tenant uuid,p_shop uuid,p_item uuid,p_level int,p_price bigint) returns boolean
language plpgsql stable security definer set search_path=public as $$
begin
 -- DSB_COST_IGNORED: purchase cost is not compared with sale prices
 return false;
end $$;
revoke all on function pc_below_cost(uuid,uuid,uuid,int,bigint) from public,anon,authenticated;
