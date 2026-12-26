-- pricebatch: every sale price of a purchase bill in one request (owner, 26 Dec: posting a bill of 13 items took 10 to 20
-- seconds). The bill itself is one request; its sale prices were sent one by one after it, a trip to the server each.
-- Silent-corruption risks this guards against:
--  * A price lost because the app was closed half way through the list. They now leave the phone together.
--  * One refused price taking the others with it, or being reported as saved. Each is saved or refused by itself and
--    the answer names every one, by its request id.
--  * A second set of price rules. Each price goes through set_item_price or set_carton_price, exactly as before:
--    permission, item, shop, history, replay of the same request id, and the billing group an item leaves.
--  * Two phones saving the same items at once. Prices are taken in one fixed order, so they wait and never deadlock.

create function set_sale_prices(p_shop_id uuid,p_prices jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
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
     when raise_exception or data_exception or integrity_constraint_violation then v_error:=sqlerrm;
   end;
   v_out:=v_out||jsonb_build_object(v_row.e->>'client_id',jsonb_strip_nulls(jsonb_build_object('id',v_id,'error',v_error)));
 end loop;
 return v_out;
end $$;

revoke all on function set_sale_prices(uuid,jsonb) from public,anon;
grant execute on function set_sale_prices(uuid,jsonb) to authenticated;
