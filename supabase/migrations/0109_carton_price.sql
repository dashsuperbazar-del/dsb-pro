-- cartonprice: the counter sells either carton of an item, each at its own price (owner, 25 Dec: "120 pc 2 CTN stock,
-- 144 pc 1 CTN stock, bill from whichever the owner wants").
-- Silent-corruption risks this guards against:
--  * A carton of 144 sold at the price of 120, or booked as 120 pieces. A sale line names its size ("pack"), takes the
--    price kept for that size, moves that many pieces and keeps the size in its snapshot. Without a price for the size
--    it is refused, as any item without a price is; it never falls back to the price of the other carton.
--  * An app version that knows nothing of sizes. Prices per size are in their own table, not in item_prices, where an
--    older app would pick one of two rows for "CTN". A line without a size is the item's own carton, exactly as before.
--  * A price that changed since the phone read it: refused at sync like every other price (nothing is written).
--  * A server that does not know the size. The answer to the phone names the size booked; a missing one is reported.
-- New table carton_prices: tenant and shop RLS, read only for the app, written by one function, append-only (the newest
-- row is the price), audited, exported.

create table carton_prices(
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references tenants(id), shop_id uuid not null references shops(id),
 item_id uuid not null references items(id),
 kind text not null check(kind in ('retail','wholesale')),
 pack numeric not null check(pack>0 and pack<1000000),
 price_paise bigint not null check(price_paise>0 and price_paise<=9007199254740991),
 set_at timestamptz not null default clock_timestamp(),
 created_by uuid not null default auth.uid(), created_at timestamptz not null default now(),
 updated_at bigint not null default 0, deleted_at bigint, client_id text not null,
 unique(tenant_id,client_id)
);
create index carton_prices_item_idx on carton_prices(tenant_id,shop_id,item_id,kind,pack,set_at desc);
create trigger carton_prices_set_updated_at before insert or update on carton_prices for each row execute function set_updated_at();
create trigger audit_carton_prices after insert or update on carton_prices for each row execute function audit_row_change();
alter table carton_prices enable row level security;
revoke all on carton_prices from public,anon,authenticated;
grant select on carton_prices to authenticated;
create policy carton_prices_read on carton_prices for select
 using(tenant_id=current_tenant_id() and deleted_at is null and c1_shop_visible(shop_id));

-- The size of a sale line: null when it is the item's own carton (or the line says none).
create function carton_pack_of(p_item items,p_line jsonb) returns numeric
language plpgsql immutable set search_path=public as $$
declare v_pack numeric;
begin
 if p_line->>'pack' is null then return null; end if;
 if jsonb_typeof(p_line->'pack')<>'number' then raise exception 'DSB_INVALID_PACK: invalid carton size'; end if;
 v_pack:=round((p_line->>'pack')::numeric,6);
 if coalesce((p_line->>'unit_level')::int,1)<>1 or p_item.unit2 is null or p_item.conv1 is null or v_pack<=0 or v_pack>=1000000 then
   raise exception 'DSB_INVALID_PACK: a carton size is for the big unit only, and more than zero';
 end if;
 return nullif(v_pack,p_item.conv1);
end $$;
revoke all on function carton_pack_of(items,jsonb) from public,anon,authenticated;

create function carton_price_now(p_tenant uuid,p_shop uuid,p_item uuid,p_kind text,p_pack numeric) returns bigint
language sql stable security definer set search_path=public as $$
 select price_paise from carton_prices where tenant_id=p_tenant and shop_id=p_shop and item_id=p_item and kind=p_kind
  and pack=p_pack and deleted_at is null order by set_at desc,id desc limit 1 $$;
revoke all on function carton_price_now(uuid,uuid,uuid,text,numeric) from public,anon,authenticated;

-- The list price a sale line is posted at now.
create function carton_line_price(p_tenant uuid,p_shop uuid,p_line jsonb) returns bigint
language plpgsql stable security definer set search_path=public as $$
declare v_item items%rowtype; v_pack numeric; v_price bigint; v_kind text:=coalesce(nullif(p_line->>'price_kind',''),'retail');
begin
 if p_line->>'pack' is not null then
   select * into v_item from items where id=(p_line->>'item_id')::uuid and tenant_id=p_tenant;
   v_pack:=carton_pack_of(v_item,p_line);
 end if;
 if v_pack is null then
   return phase4_current_price(p_tenant,p_shop,(p_line->>'item_id')::uuid,v_kind,coalesce((p_line->>'unit_level')::int,1));
 end if;
 v_price:=carton_price_now(p_tenant,p_shop,v_item.id,v_kind,v_pack);
 if v_price is null then raise exception 'sale price unavailable'; end if;
 return v_price;
end $$;
revoke all on function carton_line_price(uuid,uuid,jsonb) from public,anon,authenticated;

-- The price of one carton size. The item's own carton keeps its price in item_prices (set_item_price).
create function set_carton_price(p_shop_id uuid,p_item_id uuid,p_kind text,p_pack numeric,p_price_paise bigint,p_client_id text) returns uuid
language plpgsql security definer set search_path=public as $$
declare v_tenant uuid; v_id uuid; v_item items%rowtype; v_prev carton_prices%rowtype; v_pack numeric:=round(p_pack,6);
begin
 if not has_perm('MANAGE_MASTER_DATA') then raise exception 'not permitted'; end if;
 if p_client_id is null or char_length(p_client_id) not between 1 and 200 then raise exception 'client_id required'; end if;
 v_tenant:=phase3_assert_shop(p_shop_id);
 if p_kind is null or p_kind not in ('retail','wholesale') or p_price_paise is null or p_price_paise<=0 or p_price_paise>9007199254740991 then
   raise exception 'invalid price';
 end if;
 select * into v_item from items where id=p_item_id and tenant_id=v_tenant and deleted_at is null;
 if not found then raise exception 'item not in tenant'; end if;
 if v_item.unit2 is null or v_item.conv1 is null or v_pack is null or v_pack<=0 or v_pack>=1000000 or v_pack=v_item.conv1 then
   raise exception 'DSB_INVALID_PACK: not another carton size of this item';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(v_tenant::text||':carton_price:'||p_client_id,0));
 select * into v_prev from carton_prices where tenant_id=v_tenant and client_id=p_client_id;
 if found then
   if (v_prev.shop_id,v_prev.item_id,v_prev.kind,v_prev.pack,v_prev.price_paise) is distinct from (p_shop_id,p_item_id,p_kind,v_pack,p_price_paise) then
     raise exception 'DSB_PAYLOAD_MISMATCH: this request id was used for a different price';
   end if;
   return v_prev.id;
 end if;
 insert into carton_prices(tenant_id,shop_id,item_id,kind,pack,price_paise,client_id)
  values(v_tenant,p_shop_id,p_item_id,p_kind,v_pack,p_price_paise,p_client_id) returning id into v_id;
 return v_id;
end $$;
revoke all on function set_carton_price(uuid,uuid,text,numeric,bigint,text) from public,anon;
grant execute on function set_carton_price(uuid,uuid,text,numeric,bigint,text) to authenticated;

-- The prices the counter sells at now, for the phone's copy.
create function list_carton_prices(p_shop_id uuid) returns table(item_id uuid,kind text,pack numeric,price_paise bigint)
language plpgsql stable security definer set search_path=public as $$
#variable_conflict use_column
declare v_tenant uuid:=phase3_assert_shop(p_shop_id);
begin
 return query select distinct on (p.item_id,p.kind,p.pack) p.item_id,p.kind,p.pack,p.price_paise
  from carton_prices p join items i on i.tenant_id=p.tenant_id and i.id=p.item_id and i.deleted_at is null
  where p.tenant_id=v_tenant and p.shop_id=p_shop_id and p.deleted_at is null
  order by p.item_id,p.kind,p.pack,p.set_at desc,p.id desc;
end $$;
revoke all on function list_carton_prices(uuid) from public,anon;
grant execute on function list_carton_prices(uuid) to authenticated;

-- From 0089, unchanged except v_pack / v_packs.
CREATE OR REPLACE FUNCTION public.phase4_post_sale_unlocked(p_shop_id uuid, p_customer_id uuid, p_business_date date, p_discount_paise bigint, p_extra_charges_paise bigint, p_client_id text, p_lines jsonb, p_payments jsonb DEFAULT '[]'::jsonb, p_notes text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
 v_tenant uuid; v_existing uuid; v_sale uuid; v_seq bigint; v_prefix text; v_doc text;
 v_line jsonb; v_pay jsonb; v_ord bigint; v_item items%rowtype;
 v_level int; v_qty numeric; v_base numeric; v_kind text; v_price bigint; v_gross bigint; v_line_discount bigint; v_line_total bigint;
 v_subtotal bigint:=0; v_line_discounts bigint:=0; v_total_discount bigint; v_total bigint; v_round_off bigint:=0; v_payment_total bigint:=0;
 v_item_ids uuid[]:='{}'; v_required numeric[]:='{}'; v_pos int; v_i int; v_payment_id uuid; v_amount bigint; v_mode text;
 v_allow_negative boolean;
 v_v2 boolean:=coalesce(current_setting('dsb.sale_v2',true),'')='on';
 v_invoice_type text:='gst_included'; v_role text:="current_role"();
 v_list bigint; v_manual bigint; v_tax bigint; v_tax_total bigint:=0;
 v_prices bigint[]:='{}'; v_lists bigint[]:='{}'; v_sources text[]:='{}'; v_taxes bigint[]:='{}';
 v_limit bigint; v_outstanding bigint; v_credit bigint; v_override_by uuid;
 v_below boolean; v_flag text; v_flags text[]:='{}'; v_line_id uuid;
 v_pack numeric; v_packs numeric[]:='{}';
 v_free boolean; v_ft_name text; v_ft_rate int; v_frees boolean[]:='{}'; v_ft_names text[]:='{}'; v_ft_rates int[]:='{}';
begin
 if not has_perm('POST_SALES') then raise exception 'not permitted'; end if;
 v_tenant:=phase3_assert_shop(p_shop_id);
 if p_client_id is null or btrim(p_client_id)='' then raise exception 'client_id required'; end if;
 select id into v_existing from sale_invoices where tenant_id=v_tenant and client_id=p_client_id;
 if v_existing is not null then return v_existing; end if;
 if p_customer_id is not null and not exists(select 1 from customers where id=p_customer_id and tenant_id=v_tenant and deleted_at is null) then raise exception 'customer not in tenant'; end if;
 if coalesce(p_discount_paise,0)<0 or coalesce(p_extra_charges_paise,0)<0 then raise exception 'negative adjustment'; end if;
 if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then raise exception 'sale requires lines'; end if;
 if p_payments is null or jsonb_typeof(p_payments)<>'array' then raise exception 'payments must be an array'; end if;
 if v_v2 then
   v_invoice_type:=coalesce(nullif(current_setting('dsb.sale_invoice_type',true),''),'gst_included');
   if v_invoice_type not in ('gst_included','gst_extra') then raise exception 'invalid invoice type'; end if;
   if v_invoice_type='gst_extra' and coalesce(p_discount_paise,0)<>0 then
     raise exception 'DSB_GST_EXTRA_BILL_DISCOUNT: a bill discount is not allowed on a GST-extra invoice; use item discounts';
   end if;
 end if;

 for v_line,v_ord in select value,ordinality from jsonb_array_elements(p_lines) with ordinality loop
   v_free:=v_v2 and v_line ? 'free_text_name';
   v_ft_name:=null; v_ft_rate:=null; v_pack:=null;
   if v_free then
     -- Free-text line: no item, level 1, retail, a typed price and a GST % from the request.
     if (v_line ? 'item_id' and jsonb_typeof(v_line->'item_id')<>'null')
        or coalesce((v_line->>'unit_level')::int,1)<>1 or coalesce(nullif(v_line->>'price_kind',''),'retail')<>'retail'
        or jsonb_typeof(v_line->'free_text_name')<>'string'
        or jsonb_typeof(v_line->'free_text_tax_rate_bp')<>'number'
        or (v_line->>'free_text_tax_rate_bp')!~'^[0-9]+$' then
       raise exception 'DSB_FREE_TEXT_INVALID: invalid free-text item';
     end if;
     v_ft_name:=btrim(v_line->>'free_text_name'); v_ft_rate:=(v_line->>'free_text_tax_rate_bp')::int;
     if char_length(v_ft_name) not between 1 and 120 or v_ft_rate not between 0 and 10000 then
       raise exception 'DSB_FREE_TEXT_INVALID: invalid free-text item';
     end if;
     if jsonb_typeof(v_line->'manual_unit_price_paise')<>'number' or v_line->'manual_unit_price_paise' is null then
       raise exception 'DSB_FREE_TEXT_INVALID: a free-text item needs a typed price';
     end if;
     v_level:=1; v_qty:=(v_line->>'qty')::numeric; v_kind:='retail';
     if v_qty<=0 then raise exception 'invalid sale line'; end if;
     v_base:=v_qty;
   else
     select * into v_item from items where id=(v_line->>'item_id')::uuid and tenant_id=v_tenant and deleted_at is null and is_active for share;
     if not found then raise exception 'item not in tenant'; end if;
     v_level:=coalesce((v_line->>'unit_level')::int,1); v_qty:=(v_line->>'qty')::numeric;
     v_kind:=coalesce(nullif(v_line->>'price_kind',''),'retail');
     if v_qty<=0 or v_level not between 1 and 3 or v_kind not in ('retail','wholesale') then raise exception 'invalid sale line'; end if;
     v_pack:=carton_pack_of(v_item,v_line);  -- 0109
     if v_level=1 then v_base:=v_qty*coalesce(v_pack,v_item.conv1,1)*coalesce(v_item.conv2,1);
     elsif v_level=2 and v_item.unit2 is not null then v_base:=v_qty*coalesce(v_item.conv2,1);
     elsif v_level=3 and v_item.unit3 is not null then v_base:=v_qty;
     else raise exception 'unit tier unavailable'; end if;
   end if;
   v_manual:=null;
   if v_v2 and jsonb_typeof(v_line->'manual_unit_price_paise')='number' then
     v_manual:=(v_line->>'manual_unit_price_paise')::bigint;
   elsif v_v2 and v_line ? 'manual_unit_price_paise' and jsonb_typeof(v_line->'manual_unit_price_paise')<>'null' then
     raise exception 'invalid sale line';
   end if;
   v_flag:=null;
   if v_manual is not null then
     if v_manual<=0 or v_manual>9007199254740991 then raise exception 'invalid sale line'; end if;
     v_list:=case when v_free then null when v_pack is not null then carton_price_now(v_tenant,p_shop_id,v_item.id,v_kind,v_pack)
       else sp_list_price(v_tenant,p_shop_id,v_item.id,v_kind,v_level) end;
     v_below:=not v_free and pc_below_cost(v_tenant,p_shop_id,v_item.id,v_level,v_manual);
     if coalesce(v_role,'') not in ('owner','manager') then
       -- 0087 (owner, 4 Dec): staff may type a price only for an item with NO price of that kind and unit, and
       -- never below the last cost. The cost itself is never shown. Every such line is flagged for checking.
       if v_free or v_list is not null then
         raise exception 'DSB_PRICE_OVERRIDE_NOT_PERMITTED: price override not permitted; ask the owner or a manager';
       end if;
       if v_below then
         raise exception 'DSB_PRICE_BELOW_COST: this price is below cost; ask the owner or a manager';
       end if;
       -- 0089 (owner, 4 Dec): an item with no sale price cannot be sold by staff; the owner/manager prices it
       -- from "No sale price (n)". Replays of sales already posted return earlier (idempotent), so they are kept.
       raise exception 'DSB_NO_SALE_PRICE: this item has no sale price; ask the owner or a manager';
       v_flag:='staff_typed_price';
     elsif v_below then
       -- Owner/manager are never blocked (they confirmed "sell anyway"), but the line is flagged.
       v_flag:='below_cost';
     end if;
     v_price:=v_manual;
   else
     v_price:=case when v_pack is not null then carton_price_now(v_tenant,p_shop_id,v_item.id,v_kind,v_pack)
       else phase4_current_price(v_tenant,p_shop_id,v_item.id,v_kind,v_level) end;
     if v_price is null then raise exception 'sale price unavailable'; end if;
     v_list:=v_price;
   end if;
   v_flags:=array_append(v_flags,v_flag); v_packs:=array_append(v_packs,v_pack);
   v_gross:=round(v_qty*v_price)::bigint;
   v_line_discount:=coalesce((v_line->>'discount_paise')::bigint,0);
   if v_line_discount<0 or v_line_discount>v_gross then raise exception 'invalid line discount'; end if;
   -- 0087: a discount on a staff typed-price line must not take it below cost (net price per unit checked).
   if v_flag='staff_typed_price' and v_line_discount>0
      and pc_below_cost(v_tenant,p_shop_id,v_item.id,v_level,floor((v_gross-v_line_discount)/v_qty)::bigint) then
     raise exception 'DSB_PRICE_BELOW_COST: this price is below cost; ask the owner or a manager';
   end if;
   v_tax:=case when v_invoice_type='gst_extra' then sp_gst_extra_tax(v_gross-v_line_discount,case when v_free then v_ft_rate else v_item.tax_rate_bp end) else 0 end;
   v_subtotal:=v_subtotal+v_gross+v_tax; v_line_discounts:=v_line_discounts+v_line_discount; v_tax_total:=v_tax_total+v_tax;
   v_prices:=array_append(v_prices,v_price); v_lists:=array_append(v_lists,v_list);
   v_sources:=array_append(v_sources,case when v_manual is null then 'list' else 'manual' end); v_taxes:=array_append(v_taxes,v_tax);
   v_frees:=array_append(v_frees,v_free); v_ft_names:=array_append(v_ft_names,v_ft_name); v_ft_rates:=array_append(v_ft_rates,v_ft_rate);
   if not v_free then
     v_pos:=array_position(v_item_ids,v_item.id);
     if v_pos is null then v_item_ids:=array_append(v_item_ids,v_item.id); v_required:=array_append(v_required,v_base);
     else v_required[v_pos]:=v_required[v_pos]+v_base; end if;
   end if;
 end loop;
 -- 0087: staff cannot add a bill discount on a bill that has a staff typed price (it would bypass the floor).
 if coalesce(p_discount_paise,0)>0 and 'staff_typed_price'=any(v_flags) then
   raise exception 'DSB_PRICE_BELOW_COST: no bill discount on a typed price; ask the owner or a manager';
 end if;
 v_total_discount:=v_line_discounts+coalesce(p_discount_paise,0);
 if v_total_discount>v_subtotal then raise exception 'discount exceeds subtotal'; end if;
 v_total:=v_subtotal-v_total_discount+coalesce(p_extra_charges_paise,0);
 -- R0 (user decision B1): only callers that opted in (r0_sync_post_sale sets dsb.round_bill for this
 -- transaction) round the BILL total to the nearest rupee, half up. Line values stay exact paise.
 if coalesce(current_setting('dsb.round_bill',true),'')='on' then
   v_round_off:=r0_round_off(v_total);
   v_total:=v_total+v_round_off;
 end if;

 for v_pay in select value from jsonb_array_elements(p_payments) loop
   v_amount:=(v_pay->>'amount_paise')::bigint; v_mode:=v_pay->>'mode';
   if v_amount<=0 or v_mode not in ('cash','upi','card','bank','other') then raise exception 'invalid payment'; end if;
   v_payment_total:=v_payment_total+v_amount;
 end loop;
 if v_payment_total>v_total then raise exception 'payments exceed sale total'; end if;
 if p_customer_id is null and v_payment_total<>v_total then raise exception 'walk-in sale must be fully paid'; end if;

 -- Credit limit: EVERY sale path (old app versions included) is refused over a customer's limit; only the
 -- new entry point can carry an owner/manager override. One lock per customer serializes its credit sales.
 if p_customer_id is not null then
   select sale_credit_limit_paise into v_limit from customers where id=p_customer_id and tenant_id=v_tenant;
   v_credit:=v_total-v_payment_total;
   if v_limit is not null and v_credit>0 then
     perform pg_advisory_xact_lock(hashtextextended(v_tenant::text||':sp:credit:'||p_customer_id::text,0));
     select coalesce(sum(balance_paise),0)::bigint into v_outstanding from customer_balances
       where tenant_id=v_tenant and customer_id=p_customer_id;
     if v_outstanding+v_credit>v_limit then
       if not v_v2 or coalesce(current_setting('dsb.sale_credit_override',true),'')<>'on' then
         raise exception 'DSB_CREDIT_LIMIT_EXCEEDED: credit limit exceeded (outstanding %, this sale % on credit, limit %)',
           v_outstanding,v_credit,v_limit;
       end if;
       if coalesce(v_role,'') not in ('owner','manager') then
         raise exception 'DSB_CREDIT_OVERRIDE_NOT_PERMITTED: credit limit override not permitted; ask the owner or a manager';
       end if;
       v_override_by:=auth.uid();
       if v_override_by is null then raise exception 'not permitted'; end if;
     end if;
   end if;
 end if;

 -- Ensure every projection row exists, then lock all items in deterministic order (item lines only).
 for v_i in 1..coalesce(array_length(v_item_ids,1),0) loop
   insert into stock_current(tenant_id,shop_id,item_id,on_hand,reserved)
   values(v_tenant,p_shop_id,v_item_ids[v_i],0,0) on conflict do nothing;
 end loop;
 perform 1 from stock_current where tenant_id=v_tenant and shop_id=p_shop_id and item_id=any(v_item_ids) order by item_id for update;
 select allow_negative_stock into v_allow_negative from shops where id=p_shop_id and tenant_id=v_tenant;
 if not coalesce(v_allow_negative,false) then
   for v_i in 1..coalesce(array_length(v_item_ids,1),0) loop
     if not exists(select 1 from stock_current where tenant_id=v_tenant and shop_id=p_shop_id and item_id=v_item_ids[v_i] and on_hand>=v_required[v_i]) then
       raise exception 'insufficient stock';
     end if;
   end loop;
 end if;

 v_seq:=next_doc_no(p_shop_id,'SALE');
 select coalesce(nullif(invoice_prefix,''),'INV') into v_prefix from shops where id=p_shop_id and tenant_id=v_tenant;
 v_doc:=v_prefix||'-'||lpad(v_seq::text,6,'0');
 insert into sale_invoices(tenant_id,shop_id,customer_id,doc_no,doc_seq,business_date,status,subtotal_paise,discount_paise,extra_charges_paise,round_off_paise,total_paise,notes,finalized_at,client_id,
   invoice_type,tax_paise,credit_limit_snapshot_paise,credit_outstanding_snapshot_paise,credit_override_by)
 values(v_tenant,p_shop_id,p_customer_id,v_doc,v_seq,coalesce(p_business_date,shop_business_date(p_shop_id)),'FINALIZED',v_subtotal,v_total_discount,coalesce(p_extra_charges_paise,0),v_round_off,v_total,p_notes,now(),p_client_id,
   v_invoice_type,v_tax_total,v_limit,v_outstanding,v_override_by)
 returning id into v_sale;

 for v_line,v_ord in select value,ordinality from jsonb_array_elements(p_lines) with ordinality loop
   v_qty:=(v_line->>'qty')::numeric;
   v_price:=v_prices[v_ord]; v_gross:=round(v_qty*v_price)::bigint; v_tax:=v_taxes[v_ord];
   v_line_discount:=coalesce((v_line->>'discount_paise')::bigint,0); v_line_total:=v_gross-v_line_discount+v_tax;
   if v_frees[v_ord] then
     insert into sale_invoice_items(tenant_id,shop_id,sale_invoice_id,item_id,line_no,item_name_snapshot,hsn_snapshot,tax_rate_bp_snapshot,unit_name_snapshot,conv1_snapshot,conv2_snapshot,unit_level,entry_mode,is_big_unit,qty,base_qty,price_kind,unit_price_paise,discount_paise,line_total_paise,client_id,
       price_source,list_price_snapshot_paise,overridden_by,tax_paise,line_kind)
     values(v_tenant,p_shop_id,v_sale,null,v_ord,v_ft_names[v_ord],null,v_ft_rates[v_ord],'unit',null,null,1,
        'big',true,v_qty,v_qty,'retail',v_price,v_line_discount,v_line_total,p_client_id||':line:'||v_ord::text,
        'manual',null,auth.uid(),v_tax,'free_text');
     continue;
   end if;
   select * into v_item from items where id=(v_line->>'item_id')::uuid and tenant_id=v_tenant;
   v_level:=coalesce((v_line->>'unit_level')::int,1); v_kind:=coalesce(nullif(v_line->>'price_kind',''),'retail');
   v_pack:=v_packs[v_ord];
   if v_level=1 then v_base:=v_qty*coalesce(v_pack,v_item.conv1,1)*coalesce(v_item.conv2,1);
   elsif v_level=2 then v_base:=v_qty*coalesce(v_item.conv2,1); else v_base:=v_qty; end if;
   insert into sale_invoice_items(tenant_id,shop_id,sale_invoice_id,item_id,line_no,item_name_snapshot,hsn_snapshot,tax_rate_bp_snapshot,unit_name_snapshot,conv1_snapshot,conv2_snapshot,unit_level,entry_mode,is_big_unit,qty,base_qty,price_kind,unit_price_paise,discount_paise,line_total_paise,client_id,
     price_source,list_price_snapshot_paise,overridden_by,tax_paise)
   values(v_tenant,p_shop_id,v_sale,v_item.id,v_ord,v_item.name,v_item.hsn,v_item.tax_rate_bp,
      case v_level when 1 then v_item.unit1||coalesce(' of '||trim_scale(v_pack)::text,'') when 2 then v_item.unit2 else v_item.unit3 end,coalesce(v_pack,v_item.conv1),v_item.conv2,v_level,
      case v_level when 1 then 'big' when 2 then 'small' else 'piece' end,v_level=1,v_qty,v_base,v_kind,v_price,v_line_discount,v_line_total,p_client_id||':line:'||v_ord::text,
      v_sources[v_ord],v_lists[v_ord],case when v_sources[v_ord]='manual' then auth.uid() end,v_tax)
   returning id into v_line_id;
   if v_flags[v_ord] is not null then
     insert into sale_price_flags(tenant_id,shop_id,sale_invoice_id,sale_invoice_item_id,item_id,item_name,doc_no,unit_level,
       unit_name,price_kind,unit_price_paise,reason,created_by,client_id)
     values(v_tenant,p_shop_id,v_sale,v_line_id,v_item.id,v_item.name,v_doc,v_level,
       case v_level when 1 then v_item.unit1||coalesce(' of '||trim_scale(v_pack)::text,'') when 2 then v_item.unit2 else v_item.unit3 end,v_kind,v_price,v_flags[v_ord],
       auth.uid(),p_client_id||':flag:'||v_ord::text);
   end if;
   insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id)
   values(v_tenant,p_shop_id,v_item.id,'SALE',v_sale,-v_base,p_client_id||':stock:'||v_ord::text);
 end loop;

 for v_pay,v_ord in select value,ordinality from jsonb_array_elements(p_payments) with ordinality loop
   v_amount:=(v_pay->>'amount_paise')::bigint; v_mode:=v_pay->>'mode';
   if p_customer_id is null then
     -- Use no customer ledger row for walk-in tenders; the payment still belongs to the sale.
     insert into payments(tenant_id,shop_id,kind,customer_id,party_id,source_sale_invoice_id,business_date,amount_paise,mode,reference,status,client_id)
     values(v_tenant,p_shop_id,'customer',null,null,v_sale,coalesce(p_business_date,shop_business_date(p_shop_id)),v_amount,v_mode,v_pay->>'reference','POSTED',p_client_id||':pay:'||v_ord::text)
     returning id into v_payment_id;
   else
     insert into payments(tenant_id,shop_id,kind,customer_id,source_sale_invoice_id,business_date,amount_paise,mode,reference,status,client_id)
     values(v_tenant,p_shop_id,'customer',p_customer_id,v_sale,coalesce(p_business_date,shop_business_date(p_shop_id)),v_amount,v_mode,v_pay->>'reference','POSTED',p_client_id||':pay:'||v_ord::text)
     returning id into v_payment_id;
     insert into payment_allocations(tenant_id,payment_id,doc_type,sale_invoice_id,amount_paise,client_id)
     values(v_tenant,v_payment_id,'SALE',v_sale,v_amount,p_client_id||':alloc:'||v_ord::text);
   end if;
 end loop;
 return v_sale;
exception when unique_violation then
 select id into v_existing from sale_invoices where tenant_id=v_tenant and client_id=p_client_id;
 if v_existing is not null then return v_existing; end if;
 raise;
end $function$;

-- From 0065, unchanged except the two places marked: the price a line is checked against, and the size in the answer.
CREATE OR REPLACE FUNCTION public.phase5_sync_post_sale(p_device_id text, p_schema_version integer, p_shop_id uuid, p_customer_id uuid, p_business_date date, p_discount_paise bigint, p_extra_charges_paise bigint, p_client_id text, p_lines jsonb, p_payments jsonb DEFAULT '[]'::jsonb, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_sale uuid; v_doc text; v_stock jsonb; v_existing_payload jsonb;
  v_intent_fingerprint text; v_has_client_fingerprint boolean; v_invoice sale_invoices%rowtype;
  v_lines jsonb; v_authoritative_payments jsonb;
  v_v2 boolean:=coalesce(current_setting('dsb.sale_v2',true),'')='on';
  v_request jsonb:=jsonb_build_object(
    'shop_id',p_shop_id,'customer_id',p_customer_id,'business_date',p_business_date,
    'discount_paise',p_discount_paise,'extra_charges_paise',p_extra_charges_paise,
    'lines',coalesce(p_lines,'[]'::jsonb),'payments',coalesce(p_payments,'[]'::jsonb),'notes',p_notes
  );
  v_result jsonb;
begin
  perform phase5_assert_schema(p_schema_version);
  perform phase5_assert_sync_device(p_device_id);
  if p_client_id is null or btrim(p_client_id)='' then raise exception 'client_id required'; end if;
  if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then
    raise exception 'sale requires lines';
  end if;
  if v_v2 then
    v_request:=v_request||jsonb_build_object('sale_v2',jsonb_build_object(
      'invoice_type',coalesce(nullif(current_setting('dsb.sale_invoice_type',true),''),'gst_included'),
      'credit_override',coalesce(current_setting('dsb.sale_credit_override',true),'')='on'));
  end if;

  select p_lines->0->>'intent_fingerprint' into v_intent_fingerprint;
  v_has_client_fingerprint:=v_intent_fingerprint is not null;
  if v_intent_fingerprint is null then
    -- Old clients remain postable during the rolling transition. They ignore
    -- the expanded response; only new clients validate the intent checksum.
    v_intent_fingerprint:='legacy:'||md5(v_request::text);
  end if;

  perform pg_advisory_xact_lock(hashtextextended(current_tenant_id()::text||':phase5:post_sale:'||p_client_id,0));
  select payload into v_existing_payload from sync_idempotency_keys
    where tenant_id=current_tenant_id() and operation='post_sale' and op_client_id=p_client_id;

  if v_existing_payload is null then
    -- JSON numbers may arrive in exponent form and JavaScript numbers may have
    -- already lost the operator's decimal intent. Only a plain, positive decimal
    -- with at most six places crosses this financial boundary. Exact retries of
    -- historical events are checked against their stored payload instead.
    if exists(
      select 1 from jsonb_array_elements(p_lines) line
      where case
        when coalesce(line->>'qty','') ~ '^[0-9]+([.][0-9]{1,6})?$' then (line->>'qty')::numeric <= 0
        else true
      end
    ) then raise exception 'quantity must be a positive plain decimal with at most 6 places'; end if;
    if v_has_client_fingerprint and (
      v_intent_fingerprint !~ '^intent-v1:[0-9a-f]{32}$'
      or exists(select 1 from jsonb_array_elements(p_lines) line
                where line->>'intent_fingerprint' is distinct from v_intent_fingerprint)
    ) then raise exception 'invalid sale intent fingerprint'; end if;
    if exists(
      select 1
      from jsonb_array_elements(p_lines) line
      where not coalesce(v_v2 and jsonb_typeof(line->'manual_unit_price_paise')='number',false)
        and (not (line ? 'expected_unit_price_paise')
         or (line->>'expected_unit_price_paise') is null
         or (line->>'expected_unit_price_paise')::bigint <> carton_line_price(current_tenant_id(),p_shop_id,line))
    ) then raise exception 'offline sale price changed; review required'; end if;
    insert into sync_idempotency_keys(tenant_id,operation,op_client_id,payload,client_id)
    values(current_tenant_id(),'post_sale',p_client_id,v_request,'post_sale:'||p_client_id)
    on conflict(tenant_id,operation,op_client_id) do nothing;
    select payload into v_existing_payload from sync_idempotency_keys
      where tenant_id=current_tenant_id() and operation='post_sale' and op_client_id=p_client_id;
  end if;

  if v_existing_payload is distinct from v_request then raise exception 'client_id payload mismatch'; end if;
  v_sale:=post_sale(p_shop_id,p_customer_id,p_business_date,p_discount_paise,p_extra_charges_paise,p_client_id,p_lines,p_payments,p_notes);
  select * into strict v_invoice from sale_invoices where id=v_sale and tenant_id=current_tenant_id();
  v_doc:=v_invoice.doc_no;

  select coalesce(jsonb_agg(jsonb_build_object(
    'itemId',sii.item_id,'unitLevel',sii.unit_level,'qty',sii.qty::text,'priceKind',sii.price_kind,
    'unitPricePaise',sii.unit_price_paise,'discountPaise',sii.discount_paise,'lineTotalPaise',sii.line_total_paise
  )||case when v_v2 then jsonb_build_object('taxPaise',sii.tax_paise,'priceSource',sii.price_source) else '{}'::jsonb end
  -- 0109: the size booked, so the phone can tell that this server understood it.
  ||case when (p_lines->(sii.line_no-1)) ? 'pack' then jsonb_build_object('pack',trim_scale(sii.conv1_snapshot)) else '{}'::jsonb end
  order by sii.line_no),'[]'::jsonb) into v_lines
  from sale_invoice_items sii where sii.tenant_id=current_tenant_id() and sii.sale_invoice_id=v_sale;

  select coalesce(jsonb_agg(jsonb_build_object(
    'amountPaise',p.amount_paise,'mode',p.mode,'reference',p.reference
  ) order by p.created_at,p.id),'[]'::jsonb) into v_authoritative_payments
  from payments p where p.tenant_id=current_tenant_id() and p.source_sale_invoice_id=v_sale and p.status='POSTED';

  select coalesce(jsonb_agg(to_jsonb(q) order by q.item_id),'[]'::jsonb) into v_stock
  from (
    select (s.shop_id::text||':'||s.item_id::text) id,(s.shop_id::text||':'||s.item_id::text) key,
      s.tenant_id,s.shop_id,s.item_id,s.on_hand::double precision on_hand,
      s.reserved::double precision reserved,s.available::double precision available,
      s.qty_base::double precision qty_base,s.updated_at,null::bigint deleted_at
    from stock_current s
    where s.tenant_id=current_tenant_id() and s.shop_id=p_shop_id
      and s.item_id in (select sii.item_id from sale_invoice_items sii where sii.sale_invoice_id=v_sale)
  ) q;

  v_result:=jsonb_build_object(
    'saleId',v_sale,'docNo',v_doc,'clientId',p_client_id,'intentFingerprint',v_intent_fingerprint,
    'subtotalPaise',v_invoice.subtotal_paise,'discountPaise',v_invoice.discount_paise,
    'extraChargesPaise',v_invoice.extra_charges_paise,'totalPaise',v_invoice.total_paise,
    'lines',v_lines,'payments',v_authoritative_payments,'stock',v_stock
  );
  if v_v2 then
    v_result:=v_result||jsonb_build_object('invoiceType',v_invoice.invoice_type,'taxPaise',v_invoice.tax_paise,
      'creditOverride',v_invoice.credit_override_by is not null);
  end if;
  return v_result;
end $function$;

-- The owner's copy of the data carries the new table (0108, one key added).
create or replace function phase6_export_tenant(p_shop_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare v_base jsonb; v_tenant uuid;
begin
 v_base:=phase6_export_tenant_v4_base(p_shop_id); v_tenant:=(v_base->>'tenantId')::uuid;
 return v_base || jsonb_build_object(
  'schemaVersion',4,
  'saleReturns',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from sale_returns where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'saleReturnLines',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from sale_return_items where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'purchaseReturns',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from purchase_returns where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'purchaseReturnLines',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from purchase_return_items where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'accountOpenings',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from account_openings where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'openingSettlements',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from opening_settlements where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'financialRequests',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from financial_requests where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'shopFinancialHistory',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from shop_financial_history where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'supplierPaymentSchedules',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from supplier_payment_schedules where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'partyMerges',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from party_merges where tenant_id=v_tenant) x),'[]'::jsonb),
  'purchaseCharges',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from purchase_bill_charges where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'purchaseImages',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from purchase_bill_images where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'documentRemarks',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from document_remarks where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'documentRemarkEvents',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.version,x.id) from (select * from document_remark_events where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'storefrontSettings',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from storefront_settings where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'storefrontItems',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from storefront_items where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'orders',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from orders where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'orderItems',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select oi.* from order_items oi join orders o on o.id=oi.order_id where oi.tenant_id=v_tenant and o.shop_id=p_shop_id) x),'[]'::jsonb),
  'orderEvents',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select oe.* from order_events oe join orders o on o.id=oe.order_id where oe.tenant_id=v_tenant and o.shop_id=p_shop_id) x),'[]'::jsonb),
  'stockReservations',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from stock_reservations where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'salePriceFlags',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from sale_price_flags where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'itemExpiryMarks',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from item_expiry_marks where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'saleBuyerGstin',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from sale_buyer_gstin where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'gstr1Filings',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from gstr1_filings where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'repacks',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from repacks where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'cartonPrices',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from carton_prices where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'cartonCounts',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from carton_counts where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'itemAliases',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from item_aliases where tenant_id=v_tenant) x),'[]'::jsonb),
  'purchaseDrafts',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from purchase_drafts where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'purchaseDraftLines',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select l.* from purchase_draft_lines l join purchase_drafts d on d.id=l.draft_id where l.tenant_id=v_tenant and d.shop_id=p_shop_id) x),'[]'::jsonb)
 );
end $$;
