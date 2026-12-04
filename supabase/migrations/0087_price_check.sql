-- pricecheck (Quick Bill plan Q9, owner decisions 4 Dec 2026). Forward-only.
-- 1. Staff (not owner/manager) may type a sale price only when the item has NO price of that kind and unit, and
--    the price must be at or above the last cost (DSB_PRICE_BELOW_COST; the cost is never returned).
-- 2. Owner/manager are never blocked; a typed price below cost is sold and FLAGGED.
-- 3. sale_price_flags: written by the server in the same transaction as the sale (a flag can never be lost);
--    owner/manager read them ("To verify (n)"); verify_price_flag marks one checked, optionally saving the price
--    as the item's price. A manager cannot verify their own flag; the owner can.
-- Last cost = the last POSTED purchase line of the item in the shop (purchases never maintain cost_last), else a
-- hand-set cost_last price. Compared per BASE unit, exactly: price*factor(cost level) < cost*factor(sale level).
-- Known limit: price_check answers below-cost yes/no, so a determined staff member could narrow the cost down by
-- trying prices; the same is true of the sale refusal itself. Accepted (owner: staff must not sell below cost).

create table sale_price_flags(
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references tenants(id),
 shop_id uuid not null references shops(id),
 sale_invoice_id uuid not null references sale_invoices(id),
 sale_invoice_item_id uuid not null references sale_invoice_items(id),
 item_id uuid not null references items(id),
 item_name text not null,
 doc_no text not null,
 unit_level smallint not null check (unit_level between 1 and 3),
 unit_name text,
 price_kind text not null check (price_kind in ('retail','wholesale')),
 unit_price_paise bigint not null check (unit_price_paise>0),
 reason text not null check (reason in ('staff_typed_price','below_cost')),
 created_by uuid not null,
 verified_by uuid,
 verified_at timestamptz,
 saved_as_price boolean not null default false,
 created_at timestamptz not null default now(),
 updated_at bigint not null default 0,
 deleted_at bigint,
 client_id text not null,
 unique (tenant_id, client_id)
);
create index sale_price_flags_open on sale_price_flags(tenant_id,shop_id,created_at desc) where verified_at is null;
create trigger sale_price_flags_set_updated_at before insert or update on sale_price_flags
  for each row execute function set_updated_at();
alter table sale_price_flags enable row level security;
-- Read: owner/manager of the tenant only. No client insert/update/delete: written by the functions below.
create policy sale_price_flags_read on sale_price_flags for select to authenticated
  using (tenant_id=current_tenant_id() and c1_shop_visible(shop_id) and coalesce("current_role"(),'') in ('owner','manager'));
revoke all on sale_price_flags from public,anon,authenticated;
grant select on sale_price_flags to authenticated;

-- Base units per one unit of a level (matches the sale base_qty maths).
create function pc_level_factor(p_conv1 numeric,p_conv2 numeric,p_level int) returns numeric
language sql immutable set search_path=public as $$
 select case p_level when 1 then coalesce(p_conv1,1)*coalesce(p_conv2,1) when 2 then coalesce(p_conv2,1) else 1 end::numeric
$$;
revoke all on function pc_level_factor(numeric,numeric,int) from public,anon,authenticated;

-- True when p_price (paise per one unit of p_level) is below the last cost. No cost known = false.
-- Cost per BASE unit comes from the purchase line itself (unit price x qty / base_qty, i.e. the pack size AT
-- PURCHASE), so a later change of conv1/conv2 cannot move it. Free (zero-price) lines are skipped. Latest = bill
-- date, then entry order. No purchase: the newest hand-set cost_last at ANY level, converted with today's units.
create function pc_below_cost(p_tenant uuid,p_shop uuid,p_item uuid,p_level int,p_price bigint) returns boolean
language plpgsql stable security definer set search_path=public as $$
declare v_c1 numeric; v_c2 numeric; v_unit bigint; v_qty numeric; v_base numeric; v_cost bigint; v_cost_level int;
begin
 select conv1,conv2 into v_c1,v_c2 from items where id=p_item and tenant_id=p_tenant;
 select l.unit_price_paise,l.qty,l.base_qty into v_unit,v_qty,v_base
   from purchase_bill_items l join purchase_bills b on b.id=l.purchase_bill_id
  where l.tenant_id=p_tenant and l.shop_id=p_shop and l.item_id=p_item and l.deleted_at is null and b.status='POSTED'
    and l.unit_price_paise>0 and l.qty>0 and l.base_qty>0
  order by b.business_date desc,l.created_at desc,l.line_no desc limit 1;
 if v_unit is not null then
   -- price per base = p_price/f(level) ; cost per base = unit*qty/base
   return p_price::numeric*v_base < v_unit::numeric*v_qty*pc_level_factor(v_c1,v_c2,p_level);
 end if;
 select price_paise,unit_level into v_cost,v_cost_level from item_prices
  where tenant_id=p_tenant and item_id=p_item and kind='cost_last' and deleted_at is null and price_paise>0
    and effective_from<=clock_timestamp() and (effective_to is null or effective_to>clock_timestamp())
    and (shop_id=p_shop or shop_id is null)
  order by (unit_level=p_level) desc,(shop_id is not null) desc,effective_from desc limit 1;
 if v_cost is null then return false; end if;
 return p_price::numeric*pc_level_factor(v_c1,v_c2,v_cost_level) < v_cost::numeric*pc_level_factor(v_c1,v_c2,p_level);
end $$;
revoke all on function pc_below_cost(uuid,uuid,uuid,int,bigint) from public,anon,authenticated;

-- Ask before the sale (online): 'ok' | 'has_price' (staff: an existing price cannot be overridden) |
-- 'below_cost' (staff: refused at sale; owner/manager: confirm "sell anyway?"). Never returns the cost.
create function price_check(p_shop_id uuid,p_item_id uuid,p_kind text,p_unit_level int,p_price_paise bigint) returns text
language plpgsql stable security definer set search_path=public as $$
declare v_tenant uuid; v_role text:="current_role"();
begin
 if not has_perm('POST_SALES') then raise exception 'not permitted'; end if;
 v_tenant:=phase3_assert_shop(p_shop_id);
 if p_kind not in ('retail','wholesale') or p_unit_level not between 1 and 3 or p_price_paise is null or p_price_paise<=0 then
   raise exception 'invalid price check';
 end if;
 if not exists(select 1 from items where id=p_item_id and tenant_id=v_tenant and deleted_at is null) then raise exception 'item not in tenant'; end if;
 if coalesce(v_role,'') not in ('owner','manager') and sp_list_price(v_tenant,p_shop_id,p_item_id,p_kind,p_unit_level) is not null then
   return 'has_price';
 end if;
 return case when pc_below_cost(v_tenant,p_shop_id,p_item_id,p_unit_level,p_price_paise) then 'below_cost' else 'ok' end;
end $$;
revoke all on function price_check(uuid,uuid,text,int,bigint) from public,anon;
grant execute on function price_check(uuid,uuid,text,int,bigint) to authenticated;

-- Mark a flag checked. Owner: any flag. Manager: not their own. Optionally save the sold price as the item's price.
create function verify_price_flag(p_flag_id uuid,p_save_as_price boolean,p_client_id text) returns void
language plpgsql security definer set search_path=public as $$
declare v_role text:="current_role"(); f sale_price_flags%rowtype;
begin
 if coalesce(v_role,'') not in ('owner','manager') then raise exception 'not permitted'; end if;
 if p_client_id is null or btrim(p_client_id)='' then raise exception 'client_id required'; end if;
 select * into f from sale_price_flags where id=p_flag_id and tenant_id=current_tenant_id() for update;
 if not found then raise exception 'flag not found'; end if;
 perform phase3_assert_shop(f.shop_id);
 if f.verified_at is not null then return; end if;  -- idempotent replay
 if v_role='manager' and f.created_by=auth.uid() then
   raise exception 'DSB_FLAG_SELF_VERIFY: a manager cannot verify their own flagged sale; ask the owner or another manager';
 end if;
 if coalesce(p_save_as_price,false) then
   perform set_item_price(f.item_id,f.shop_id,f.price_kind,f.unit_level::smallint,f.unit_price_paise,p_client_id);
 end if;
 update sale_price_flags set verified_by=auth.uid(),verified_at=now(),saved_as_price=coalesce(p_save_as_price,false)
  where id=f.id;
end $$;
revoke all on function verify_price_flag(uuid,boolean,text) from public,anon;
grant execute on function verify_price_flag(uuid,boolean,text) to authenticated;

-- Sale body re-issued from 0086 with the two changes above (staff rule + flag rows). Everything else unchanged.
create or replace function phase4_post_sale_unlocked(
 p_shop_id uuid,p_customer_id uuid,p_business_date date,p_discount_paise bigint,p_extra_charges_paise bigint,
 p_client_id text,p_lines jsonb,p_payments jsonb default '[]'::jsonb,p_notes text default null
) returns uuid language plpgsql security definer set search_path=public as $$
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
   v_ft_name:=null; v_ft_rate:=null;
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
     if v_level=1 then v_base:=v_qty*coalesce(v_item.conv1,1)*coalesce(v_item.conv2,1);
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
     v_list:=case when v_free then null else sp_list_price(v_tenant,p_shop_id,v_item.id,v_kind,v_level) end;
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
       v_flag:='staff_typed_price';
     elsif v_below then
       -- Owner/manager are never blocked (they confirmed "sell anyway"), but the line is flagged.
       v_flag:='below_cost';
     end if;
     v_price:=v_manual;
   else
     v_price:=phase4_current_price(v_tenant,p_shop_id,v_item.id,v_kind,v_level);
     v_list:=v_price;
   end if;
   v_flags:=array_append(v_flags,v_flag);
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
   if v_level=1 then v_base:=v_qty*coalesce(v_item.conv1,1)*coalesce(v_item.conv2,1);
   elsif v_level=2 then v_base:=v_qty*coalesce(v_item.conv2,1); else v_base:=v_qty; end if;
   insert into sale_invoice_items(tenant_id,shop_id,sale_invoice_id,item_id,line_no,item_name_snapshot,hsn_snapshot,tax_rate_bp_snapshot,unit_name_snapshot,conv1_snapshot,conv2_snapshot,unit_level,entry_mode,is_big_unit,qty,base_qty,price_kind,unit_price_paise,discount_paise,line_total_paise,client_id,
     price_source,list_price_snapshot_paise,overridden_by,tax_paise)
   values(v_tenant,p_shop_id,v_sale,v_item.id,v_ord,v_item.name,v_item.hsn,v_item.tax_rate_bp,
      case v_level when 1 then v_item.unit1 when 2 then v_item.unit2 else v_item.unit3 end,v_item.conv1,v_item.conv2,v_level,
      case v_level when 1 then 'big' when 2 then 'small' else 'piece' end,v_level=1,v_qty,v_base,v_kind,v_price,v_line_discount,v_line_total,p_client_id||':line:'||v_ord::text,
      v_sources[v_ord],v_lists[v_ord],case when v_sources[v_ord]='manual' then auth.uid() end,v_tax)
   returning id into v_line_id;
   if v_flags[v_ord] is not null then
     insert into sale_price_flags(tenant_id,shop_id,sale_invoice_id,sale_invoice_item_id,item_id,item_name,doc_no,unit_level,
       unit_name,price_kind,unit_price_paise,reason,created_by,client_id)
     values(v_tenant,p_shop_id,v_sale,v_line_id,v_item.id,v_item.name,v_doc,v_level,
       case v_level when 1 then v_item.unit1 when 2 then v_item.unit2 else v_item.unit3 end,v_kind,v_price,v_flags[v_ord],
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
end $$;

-- The business export carries the flags (re-issued from 0079 with one key added; every older key kept).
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
  'salePriceFlags',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from sale_price_flags where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb)
 );
end $$;
