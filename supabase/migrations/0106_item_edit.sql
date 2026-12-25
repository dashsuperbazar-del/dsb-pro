-- itemedit: fix an item that was added wrongly (its name, a unit's name, or its pack size).
-- Silent-corruption risks this guards against:
--  * Stock, bills, cost and profit are kept in the item's SMALLEST unit, and prices, barcodes, saved drafts, held
--    bills and entries waiting on a phone name a unit only by its LEVEL. Giving "ctn" a smaller unit, or another pack
--    size, on the same row would turn 5 cartons into 5 pieces in all of them, with no entry saying so.
--    So the pack of an item row NEVER changes. The corrected item is a NEW row and the wrong one is archived in the
--    same step. Anything that still names the old row is refused by the posting functions (they refuse archived items),
--    never read in the new units.
--  * An item with stock, bills, sales, orders, counts or repacks is not archived: DSB_ITEM_IN_USE, and the app offers
--    the corrected item as a second one with its own name (as the pack size change of U7 does).
--  * Renaming a unit converts nothing: 5 ctn becomes 5 pcs, ₹5 per pcs becomes ₹5 per ctn. Right when the word was
--    typed wrong, wrong otherwise. On an item that anything on the server refers to it needs p_relabel=true (the app
--    shows what will change first); on any other item the corrected one is a new row, as above.
--  * Until now any owner/manager client could write these columns directly: items_edit_guard closes that path.
-- The row is locked FOR UPDATE: it waits for every bill or sale already inserting a line of this item (they hold a
-- share lock on it) and then sees that line; one that comes later finds the item archived.
-- A lost answer is safe: the client id finds the new item again. Only sent fields change, so an old phone never puts
-- old units back. Sale prices stay with the archived item (they belong to its units); the answer counts them.
-- No new table. items RLS, audit and updated_at triggers are unchanged.

create function update_item(p_item_id uuid,p_changes jsonb,p_relabel boolean default false,p_new_id uuid default null,p_client_id text default null)
returns jsonb
language plpgsql security definer set search_path=public as $$
declare
 v_tenant uuid:=current_tenant_id(); v_old items%rowtype; v_new items%rowtype; v_other text; v_name text;
 v_pack boolean; v_label boolean; v_used boolean; v_held boolean; v_prices int; v_code record; v_level int;
begin
 if v_tenant is null then raise exception 'not authenticated'; end if;
 if coalesce("current_role"(),'') not in ('owner','manager') or not has_perm('MANAGE_MASTER_DATA') then
   raise exception 'not permitted';
 end if;
 if p_changes is null or jsonb_typeof(p_changes)<>'object' or p_changes='{}'::jsonb
    or exists(select 1 from jsonb_object_keys(p_changes) k where k not in ('name','unit1','unit2','unit3','conv1','conv2')) then
   raise exception 'DSB_INVALID_ITEM: nothing to change';
 end if;
 if p_changes ? 'name' then
   v_name:=btrim(coalesce(p_changes->>'name',''));
   if char_length(v_name) not between 1 and 120 then raise exception 'DSB_INVALID_ITEM: item name required (1-120 characters)'; end if;
 else
   select btrim(name) into v_name from items where id=p_item_id and tenant_id=v_tenant;
 end if;
 -- Same keys and order as create_item_v2 (0071): the request, the name, then the row.
 if p_client_id is not null then
   if p_client_id<>c1_assert_request_uuid(p_client_id)::text then raise exception 'DSB_INVALID_REQUEST_ID: client_id must be a lower-case request UUID'; end if;
   perform pg_advisory_xact_lock(hashtextextended('dsb:item-create:'||v_tenant::text||':'||p_client_id,0));
   select * into v_new from items where tenant_id=v_tenant and client_id=p_client_id;
   if found then
     if v_new.id is distinct from p_new_id then raise exception 'DSB_PAYLOAD_MISMATCH: client_id already used for a different item'; end if;
     -- The same edit again, never another one: "144" saved must not answer "saved" to a later "120".
     if (p_changes ? 'name' and v_new.name is distinct from v_name)
        or (p_changes ? 'unit1' and v_new.unit1 is distinct from btrim(coalesce(p_changes->>'unit1','')))
        or (p_changes ? 'unit2' and v_new.unit2 is distinct from nullif(btrim(coalesce(p_changes->>'unit2','')),''))
        or (p_changes ? 'unit3' and v_new.unit3 is distinct from nullif(btrim(coalesce(p_changes->>'unit3','')),''))
        or (p_changes ? 'conv1' and v_new.conv1 is distinct from nullif(p_changes->>'conv1','')::numeric(18,6))
        or (p_changes ? 'conv2' and v_new.conv2 is distinct from nullif(p_changes->>'conv2','')::numeric(18,6)) then
       raise exception 'DSB_PAYLOAD_MISMATCH: this correction was already saved with other figures; close it and open the item again';
     end if;
     select count(*) into v_prices from item_prices where tenant_id=v_tenant and item_id=p_item_id and deleted_at is null
       and kind in ('retail','wholesale') and (effective_to is null or effective_to>clock_timestamp());
     return jsonb_build_object('itemId',v_new.id,'changed',false,'replaced',true,'pricesLeft',v_prices);
   end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('dsb:item-name:'||v_tenant::text||':'||lower(coalesce(v_name,'')),0));
 select * into v_old from items where id=p_item_id and tenant_id=v_tenant and deleted_at is null for update;
 if not found then raise exception 'DSB_ITEM_NOT_FOUND: this item is not on the server (archived, or still waiting to be sent)'; end if;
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
 if v_pack and v_used then
   raise exception 'DSB_ITEM_IN_USE: this item already has stock or bills, so its pack size cannot change';
 end if;
 if v_label and not v_pack then
   v_held:=v_used
     or exists(select 1 from item_prices where tenant_id=v_tenant and item_id=p_item_id and deleted_at is null
       and (effective_to is null or effective_to>clock_timestamp()))
     or exists(select 1 from item_barcodes where tenant_id=v_tenant and item_id=p_item_id and deleted_at is null)
     or exists(select 1 from purchase_draft_lines l join purchase_drafts d on d.tenant_id=l.tenant_id and d.id=l.draft_id and d.version=l.draft_version
       where l.tenant_id=v_tenant and l.item_id=p_item_id and l.deleted_at is null and d.status in ('ai_draft','in_review'));
   if v_held and not coalesce(p_relabel,false) then
     raise exception 'DSB_ITEM_RELABEL: this item already has stock, bills or a price; a new unit name converts nothing';
   end if;
 end if;

 if not v_pack and (not v_label or v_held) then
   if v_label or v_new.name is distinct from v_old.name then
     update items set name=v_new.name,unit1=v_new.unit1,unit2=v_new.unit2,unit3=v_new.unit3 where id=p_item_id and tenant_id=v_tenant;
   end if;
   return jsonb_build_object('itemId',p_item_id,'changed',v_label or v_new.name is distinct from v_old.name,'replaced',false,'pricesLeft',0);
 end if;

 -- The corrected item takes the place of the wrong one, which nothing was ever counted in.
 if p_new_id is null or p_client_id is null then raise exception 'DSB_INVALID_ITEM: a new item id is needed for other units'; end if;
 if exists(select 1 from items where id=p_new_id) then raise exception 'DSB_PAYLOAD_MISMATCH: item id already used'; end if;
 select count(*) into v_prices from item_prices where tenant_id=v_tenant and item_id=p_item_id and deleted_at is null
   and kind in ('retail','wholesale') and (effective_to is null or effective_to>clock_timestamp());
 update items set deleted_at=(extract(epoch from clock_timestamp())*1000)::bigint,is_active=false,sku=null where id=p_item_id and tenant_id=v_tenant;
 insert into items(id,tenant_id,name,sku,hsn,category_id,unit1,unit2,unit3,conv1,conv2,tax_rate_bp,min_stock,image_path,is_active,client_id)
 values(p_new_id,v_tenant,v_new.name,v_old.sku,v_old.hsn,v_old.category_id,v_new.unit1,v_new.unit2,v_new.unit3,v_new.conv1,v_new.conv2,v_old.tax_rate_bp,
   -- Kept in the smallest unit: 2 ctn stays 2 ctn while the big unit is the same one, and 48 pcs stays 48 pcs when a
   -- carton is put above it. Else it is set anew.
   case when lower(v_new.unit1)=lower(v_old.unit1)
     then v_old.min_stock*(coalesce(v_new.conv1,1)*coalesce(v_new.conv2,1))/(coalesce(v_old.conv1,1)*coalesce(v_old.conv2,1))
     when lower(coalesce(v_new.unit3,v_new.unit2,v_new.unit1))=lower(coalesce(v_old.unit3,v_old.unit2,v_old.unit1)) then v_old.min_stock
     else 0 end,
   v_old.image_path,v_old.is_active,p_client_id);
 update item_aliases set item_id=p_new_id where tenant_id=v_tenant and item_id=p_item_id;
 -- Shown in the online shop again once it has a retail price of its own (public_catalog lists priced units only).
 update storefront_items set item_id=p_new_id where tenant_id=v_tenant and item_id=p_item_id;
 -- A barcode is on one unit's pack: it goes to the unit of the same name, else this edit is refused as a whole.
 for v_code in select id,barcode,case unit_level when 1 then v_old.unit1 when 2 then v_old.unit2 else v_old.unit3 end unit
   from item_barcodes where tenant_id=v_tenant and item_id=p_item_id and deleted_at is null loop
   v_level:=case lower(v_code.unit) when lower(v_new.unit1) then 1 when lower(v_new.unit2) then 2 when lower(v_new.unit3) then 3 end;
   if v_level is null then raise exception 'DSB_ITEM_IN_USE: barcode % of this item is on one %',v_code.barcode,v_code.unit; end if;
   update item_barcodes set item_id=p_new_id,unit_level=v_level where id=v_code.id;
 end loop;
 return jsonb_build_object('itemId',p_new_id,'changed',true,'replaced',true,'pricesLeft',v_prices);
end $$;
revoke all on function update_item(uuid,jsonb,boolean,uuid,text) from public,anon;
grant execute on function update_item(uuid,jsonb,boolean,uuid,text) to authenticated;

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
