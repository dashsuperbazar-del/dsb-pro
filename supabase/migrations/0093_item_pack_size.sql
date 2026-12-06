-- 0093 U7 pack size change: 1 box was 18 pcs, now 24. Stock stays one number in the smallest unit, so nothing in
-- the ledger moves. The risk is price: a box price set for 18 pcs must never sell a box of 24. So the change also
-- ENDS every current price (retail/wholesale/mrp/cost_last) at the unit levels whose size changed; those levels
-- show "No sale price" until re-priced (staff cannot sell them, 0089). Owner/manager only; audited via items.
create function set_item_pack_size(p_item_id uuid,p_conv1 integer,p_conv2 integer) returns integer
language plpgsql security definer set search_path=public as $$
declare v_tenant uuid:=current_tenant_id(); v_item items%rowtype; v_now timestamptz:=clock_timestamp();
 v_levels int[]:='{}'; v_ended int;
begin
 if coalesce("current_role"(),'') not in ('owner','manager') then raise exception 'DSB_OWNER_ONLY: only the owner or a manager can change a pack size'; end if;
 select * into v_item from items where id=p_item_id and tenant_id=v_tenant and deleted_at is null for update;
 if not found then raise exception 'item not in tenant'; end if;
 if v_item.unit2 is null then raise exception 'DSB_PACK_SIZE: this item has one unit only'; end if;
 if p_conv1 is null or p_conv1 not between 1 and 100000 then raise exception 'DSB_PACK_SIZE: enter a whole number from 1 to 100000'; end if;
 if v_item.unit3 is not null and (p_conv2 is null or p_conv2 not between 1 and 100000) then
  raise exception 'DSB_PACK_SIZE: enter a whole number from 1 to 100000'; end if;
 if v_item.unit3 is null then p_conv2:=v_item.conv2; end if;
 if p_conv1=coalesce(v_item.conv1,-1) and p_conv2 is not distinct from v_item.conv2 then return 0; end if;
 -- Level 1 (biggest) holds conv1*conv2 smallest units: it changes when either does. Level 2 changes with conv2
 -- only when a third unit exists. The smallest unit never changes.
 v_levels:=array[1];
 if v_item.unit3 is not null and p_conv2 is distinct from v_item.conv2 then v_levels:=v_levels||2; end if;
 update items set conv1=p_conv1,conv2=p_conv2 where id=v_item.id;
 update item_prices set effective_to=v_now
  where tenant_id=v_tenant and item_id=v_item.id and unit_level=any(v_levels) and deleted_at is null
   and effective_from<v_now and (effective_to is null or effective_to>v_now);
 get diagnostics v_ended=row_count;
 return v_ended;
end $$;
revoke all on function set_item_pack_size(uuid,integer,integer) from public,anon;
grant execute on function set_item_pack_size(uuid,integer,integer) to authenticated;
