-- itemedit: fix an item that was added wrongly (its name, a unit's name, or its pack size).
-- Silent-corruption risks this guards against:
--  * Stock, bills, cost and profit are kept in the item's SMALLEST unit. Giving "ctn" a smaller unit, or changing the
--    pack size, after the first movement would turn 5 cartons into 5 pieces without any entry saying so. The pack
--    (conv1, conv2 and which units exist) can therefore change only while nothing has ever been counted in it;
--    after that DSB_ITEM_IN_USE, and the app makes a corrected NEW item (as the pack size change of U7 does).
--  * A price or barcode belongs to a unit level. When a pack change gives that level another unit, a ₹5 piece price
--    would become a ₹5 carton price: refused too, and so is a line of a waiting AI bill read in that unit.
--  * Renaming a unit converts nothing: 5 ctn becomes 5 pcs. Right when the unit was typed wrong, wrong otherwise, so on
--    a used item it needs p_relabel=true (the app shows what will change first). Posted bills keep their own unit names.
--  * Until now any owner/manager client could write these columns directly: items_edit_guard closes that path.
-- The row is locked FOR UPDATE: it waits for every bill or sale already inserting a line of this item (they hold a
-- key-share lock on it) and then sees that line. Only sent fields change, so an old phone never puts back old units.
-- Accepted: a sale typed offline on ANOTHER phone for an item nothing was ever counted in, in a unit level that a pack
-- change renames, is converted with the new pack when it arrives. It needs an unpriced, never bought, never sold item.
-- No new table. items RLS, audit and updated_at triggers are unchanged.

create function update_item(p_item_id uuid,p_changes jsonb,p_relabel boolean default false) returns jsonb
language plpgsql security definer set search_path=public as $$
declare
 v_tenant uuid:=current_tenant_id(); v_old items%rowtype; v_new items%rowtype; v_other text; v_name text;
 v_pack boolean; v_label boolean; v_used boolean; v_level int; v_was text; v_is text;
begin
 if v_tenant is null then raise exception 'not authenticated'; end if;
 if coalesce("current_role"(),'') not in ('owner','manager') or not has_perm('MANAGE_MASTER_DATA') then
   raise exception 'not permitted';
 end if;
 if p_changes is null or jsonb_typeof(p_changes)<>'object' or p_changes='{}'::jsonb
    or exists(select 1 from jsonb_object_keys(p_changes) k where k not in ('name','unit1','unit2','unit3','conv1','conv2')) then
   raise exception 'DSB_INVALID_ITEM: nothing to change';
 end if;
 -- Same key and order as create_item_v2 (0071): the name first, then the row.
 v_name:=btrim(coalesce(p_changes->>'name',''));
 if p_changes ? 'name' then
   if char_length(v_name) not between 1 and 120 then raise exception 'DSB_INVALID_ITEM: item name required (1-120 characters)'; end if;
   perform pg_advisory_xact_lock(hashtextextended('dsb:item-name:'||v_tenant::text||':'||lower(v_name),0));
 end if;
 select * into v_old from items where id=p_item_id and tenant_id=v_tenant and deleted_at is null for update;
 if not found then raise exception 'DSB_ITEM_NOT_FOUND: this item is not on the server (deleted, or still waiting to be sent)'; end if;
 v_new:=v_old;
 if p_changes ? 'name' then v_new.name:=v_name; end if;
 if p_changes ? 'unit1' then v_new.unit1:=btrim(coalesce(p_changes->>'unit1','')); end if;
 if p_changes ? 'unit2' then v_new.unit2:=nullif(btrim(coalesce(p_changes->>'unit2','')),''); end if;
 if p_changes ? 'unit3' then v_new.unit3:=nullif(btrim(coalesce(p_changes->>'unit3','')),''); end if;
 begin
   if p_changes ? 'conv1' then v_new.conv1:=nullif(p_changes->>'conv1','')::numeric; end if;
   if p_changes ? 'conv2' then v_new.conv2:=nullif(p_changes->>'conv2','')::numeric; end if;
 exception when others then raise exception 'DSB_INVALID_ITEM: conversions must be numbers';
 end;
 if char_length(v_new.unit1) not between 1 and 30 or char_length(coalesce(v_new.unit2,''))>30 or char_length(coalesce(v_new.unit3,''))>30 then
   raise exception 'DSB_INVALID_ITEM: big unit required (units up to 30 characters)';
 end if;
 if (v_new.unit2 is null)<>(v_new.conv1 is null) or (v_new.conv1 is not null and not (v_new.conv1>0 and v_new.conv1<1000000)) then
   raise exception 'DSB_INVALID_ITEM: small unit and small units per big go together (more than zero)';
 end if;
 if (v_new.unit3 is null)<>(v_new.conv2 is null) or (v_new.conv2 is not null and not (v_new.conv2>0 and v_new.conv2<1000000))
    or (v_new.unit3 is not null and v_new.unit2 is null) then
   raise exception 'DSB_INVALID_ITEM: piece unit needs the small unit and pieces per small (more than zero)';
 end if;
 if lower(v_new.name)<>lower(btrim(v_old.name)) then
   select name into v_other from items where tenant_id=v_tenant and id<>p_item_id and deleted_at is null and is_active
     and lower(btrim(name))=lower(v_new.name) limit 1;
   if found then raise exception 'DSB_ITEM_NAME_TAKEN: an item called % already exists',v_other; end if;
 end if;

 v_pack:=(v_new.conv1,v_new.conv2) is distinct from (v_old.conv1,v_old.conv2)
   or (v_new.unit2 is null)<>(v_old.unit2 is null) or (v_new.unit3 is null)<>(v_old.unit3 is null);
 v_label:=(v_new.unit1,v_new.unit2,v_new.unit3) is distinct from (v_old.unit1,v_old.unit2,v_old.unit3);
 if v_pack or v_label then
   v_used:=exists(select 1 from stock_movements where tenant_id=v_tenant and item_id=p_item_id)
     or exists(select 1 from purchase_bill_items where tenant_id=v_tenant and item_id=p_item_id)
     or exists(select 1 from sale_invoice_items where tenant_id=v_tenant and item_id=p_item_id)
     or exists(select 1 from order_items where tenant_id=v_tenant and item_id=p_item_id)
     or exists(select 1 from stock_reservations where tenant_id=v_tenant and item_id=p_item_id)
     or exists(select 1 from stock_count_lines where tenant_id=v_tenant and item_id=p_item_id)
     or exists(select 1 from repacks where tenant_id=v_tenant and p_item_id in (bulk_item_id,packed_item_id));
 end if;
 if v_pack then
   if v_used then raise exception 'DSB_ITEM_IN_USE: this item already has stock or bills, so its pack size cannot change'; end if;
   for v_level in 1..3 loop
     v_was:=case v_level when 1 then v_old.unit1 when 2 then v_old.unit2 else v_old.unit3 end;
     v_is:=case v_level when 1 then v_new.unit1 when 2 then v_new.unit2 else v_new.unit3 end;
     if v_was is distinct from v_is and (
       exists(select 1 from item_prices where tenant_id=v_tenant and item_id=p_item_id and unit_level=v_level and deleted_at is null
         and (effective_to is null or effective_to>clock_timestamp()))
       or exists(select 1 from item_barcodes where tenant_id=v_tenant and item_id=p_item_id and unit_level=v_level and deleted_at is null)
       or exists(select 1 from purchase_draft_lines l join purchase_drafts d on d.tenant_id=l.tenant_id and d.id=l.draft_id and d.version=l.draft_version
         where l.tenant_id=v_tenant and l.item_id=p_item_id and l.unit_level=v_level and l.deleted_at is null and d.status in ('ai_draft','in_review'))) then
       raise exception 'DSB_ITEM_IN_USE: this item has a price, a barcode or a waiting AI bill per %',v_was;
     end if;
   end loop;
   -- Minimum stock is counted in the smallest unit: 2 ctn stays 2 ctn when pieces are added below it.
   if coalesce(v_new.unit3,v_new.unit2,v_new.unit1)<>coalesce(v_old.unit3,v_old.unit2,v_old.unit1) and v_new.unit1=v_old.unit1 then
     v_new.min_stock:=v_old.min_stock*(coalesce(v_new.conv1,1)*coalesce(v_new.conv2,1))/(coalesce(v_old.conv1,1)*coalesce(v_old.conv2,1));
   end if;
 elsif v_label and v_used and not coalesce(p_relabel,false) then
   raise exception 'DSB_ITEM_RELABEL: this item already has stock or bills; a new unit name converts nothing';
 end if;

 if v_pack or v_label or v_new.name is distinct from v_old.name then
   update items set name=v_new.name,unit1=v_new.unit1,unit2=v_new.unit2,unit3=v_new.unit3,
     conv1=v_new.conv1,conv2=v_new.conv2,min_stock=v_new.min_stock where id=p_item_id and tenant_id=v_tenant;
 end if;
 return jsonb_build_object('itemId',p_item_id,'changed',v_pack or v_label or v_new.name is distinct from v_old.name);
end $$;
revoke all on function update_item(uuid,jsonb,boolean) from public,anon;
grant execute on function update_item(uuid,jsonb,boolean) to authenticated;

create function items_edit_guard() returns trigger language plpgsql set search_path=public as $$
begin
 -- Only direct client writes: update_item, imports and restore run as the function owner and check for themselves.
 if current_user='authenticated' then
   raise exception 'DSB_ITEM_EDIT: change an item''s name and units with update_item';
 end if;
 return new;
end $$;
revoke all on function items_edit_guard() from public,anon,authenticated;
create trigger items_edit_guard before update on items for each row
 when ((new.name,new.unit1,new.unit2,new.unit3,new.conv1,new.conv2)
   is distinct from (old.name,old.unit1,old.unit2,old.unit3,old.conv1,old.conv2))
 execute function items_edit_guard();
