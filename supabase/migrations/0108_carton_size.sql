-- cartonsize: one item, more than one carton size (owner, 25 Dec: Parle G had 120 in a carton, the new one has 144).
-- Silent-corruption risks this guards against:
--  * An item's own pack (items.conv1) never changes (0106): prices, barcodes and phones name a unit by its level only.
--    A purchase line may instead carry ITS OWN pack. The stock moves in the smallest unit as always, and the line's
--    snapshot already keeps the size, so cost, profit, stock value and returns read the line (base_qty), not the item.
--  * The size is part of the request: a retry with another size is refused, never answered "saved". A bill sent
--    without one (an older app, a bill waiting on a phone) is the item's own size, and its request is unchanged.
--  * How many cartons of each size are left is worked out from the posted bills and sales on every read, never stored:
--    it cannot drift from the ledger, and the pieces of all sizes always add up to the stock.
--    It is a guide: a packet sold loose does not say which carton it came from. Loose sales open the carton bought
--    longest ago. A sale of exactly one or more cartons of another size in pieces ("144 pcs") is that carton.
--  * What the owner counts on the shelf (carton_counts, append-only) is where the next working-out starts from. It
--    must add up to the stock at that moment, and it never moves stock, cost or profit: that is a stock count's job.
-- New table carton_counts: tenant and shop RLS, read only for the app, written by one function, audited, exported.

-- From 0064, unchanged except the lines marked 0108 / v_pack.
create or replace function post_purchase_v2(p_shop_id uuid,p_client_id text,p_bill jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 v_tenant uuid; v_req uuid; v_client text; v_request jsonb; v_prev jsonb;
 v_party uuid; v_bill_no text; v_date date; v_given_date date; v_discount bigint; v_type text; v_notes text; v_expected bigint; v_round_given bigint; v_round bigint; v_before numeric;
 v_lines jsonb:='[]'::jsonb; v_charges jsonb:='[]'::jsonb; v_images jsonb:='[]'::jsonb;
 v_e jsonb; v_o bigint; v_qty numeric; v_level int; v_price bigint; v_disc int; v_gst int; v_lt bigint; v_given_lt bigint;
 v_item items%rowtype; v_base numeric; v_subtotal numeric:=0; v_extra numeric:=0; v_total numeric;
 v_pack numeric; v_bill uuid; v_path text; v_payment uuid; v_result jsonb; v_today date; v_label text; v_amount bigint;
begin
 if not has_perm('POST_PURCHASES') then raise exception 'not permitted'; end if;
 v_req:=c1_assert_request_uuid(p_client_id);
 if p_client_id<>v_req::text then raise exception 'DSB_INVALID_REQUEST_ID: client_id must be a lower-case request UUID'; end if;
 v_client:=v_req::text;
 v_tenant:=phase3_assert_shop(p_shop_id);
 if p_bill is null or jsonb_typeof(p_bill)<>'object' then raise exception 'DSB_INVALID_PURCHASE: bill required'; end if;

 -- Canonical request (what a retry must repeat exactly).
 v_party:=nullif(p_bill->>'party_id','')::uuid;
 v_bill_no:=nullif(btrim(coalesce(p_bill->>'bill_no','')),'');
 v_given_date:=nullif(p_bill->>'business_date','')::date;
 v_discount:=coalesce((p_bill->>'discount_paise')::bigint,0);
 v_type:=coalesce(p_bill->>'payment_type','credit');
 v_notes:=nullif(btrim(coalesce(p_bill->>'notes','')),'');
 v_expected:=(p_bill->>'total_paise')::bigint;
 v_round_given:=(p_bill->>'round_off_paise')::bigint;
 if v_type not in ('credit','cash','upi') then raise exception 'DSB_INVALID_PAYMENT_TYPE: payment type must be credit, cash or upi'; end if;
 if v_notes is not null and char_length(v_notes)>500 then raise exception 'DSB_INVALID_NOTES: notes are limited to 500 characters'; end if;
 if v_bill_no is not null and char_length(v_bill_no)>100 then raise exception 'DSB_INVALID_PURCHASE: bill number too long'; end if;
 if v_expected is null or v_round_given is null then
   raise exception 'DSB_TOTAL_MISMATCH: the bill total and its round-off are required';
 end if;
 if v_discount<0 then raise exception 'negative adjustment'; end if;
 perform phase65_assert_quantity_lines(p_bill->'lines');
 if jsonb_array_length(p_bill->'lines')>200 then raise exception 'DSB_INVALID_PURCHASE: at most 200 lines'; end if;
 for v_e,v_o in select value,ordinality from jsonb_array_elements(p_bill->'lines') with ordinality loop
   if jsonb_typeof(v_e)<>'object' or (v_e->>'line_total_paise') is null then
     raise exception 'DSB_TOTAL_MISMATCH: every line needs its total';
   end if;
   v_lines:=v_lines||jsonb_build_array(jsonb_build_array(lower(v_e->>'item_id'),coalesce((v_e->>'unit_level')::int,1),
     round((v_e->>'qty')::numeric,6)::text,(v_e->>'unit_price_paise')::bigint,coalesce((v_e->>'discount_bp')::int,0),
     (v_e->>'gst_bp')::int,(v_e->>'line_total_paise')::bigint)
     -- 0108: only when sent, so a retry of a bill saved before this version is still the same request.
     ||case when v_e->>'pack' is null then '[]'::jsonb else jsonb_build_array(round((v_e->>'pack')::numeric,6)::text) end);
 end loop;
 if p_bill->'charges' is not null and jsonb_typeof(p_bill->'charges')<>'null' then
   if jsonb_typeof(p_bill->'charges')<>'array' or jsonb_array_length(p_bill->'charges')>20 then
     raise exception 'DSB_INVALID_CHARGES: at most 20 named charges';
   end if;
   for v_e in select value from jsonb_array_elements(p_bill->'charges') loop
     v_label:=btrim(coalesce(v_e->>'label',''));
     v_amount:=(v_e->>'amount_paise')::bigint;
     if char_length(v_label) not between 1 and 60 then raise exception 'DSB_INVALID_CHARGES: each charge needs a name (up to 60 characters)'; end if;
     if v_amount is null or v_amount<=0 then raise exception 'DSB_INVALID_CHARGES: each charge needs a positive amount'; end if;
     perform dsb_assert_safe_paise(v_amount);
     v_charges:=v_charges||jsonb_build_array(jsonb_build_array(v_label,v_amount));
     v_extra:=v_extra+v_amount;
   end loop;
 end if;
 if p_bill->'images' is not null and jsonb_typeof(p_bill->'images')<>'null' then
   if jsonb_typeof(p_bill->'images')<>'array' or jsonb_array_length(p_bill->'images')>10 then
     raise exception 'DSB_BILL_DOCUMENT_INVALID: at most 10 bill images';
   end if;
   for v_e in select value from jsonb_array_elements(p_bill->'images') loop
     if jsonb_typeof(v_e)<>'string' then raise exception 'DSB_BILL_DOCUMENT_INVALID: image paths must be text'; end if;
     if v_images @> jsonb_build_array(v_e) then raise exception 'DSB_BILL_DOCUMENT_INVALID: the same image is attached twice'; end if;
     v_images:=v_images||jsonb_build_array(v_e);
   end loop;
 end if;
 v_request:=jsonb_build_object('shopId',p_shop_id,'partyId',v_party,'billNo',v_bill_no,'businessDate',v_given_date,
   'discountPaise',v_discount::text,'paymentType',v_type,'notes',v_notes,'totalPaise',v_expected::text,'roundOffPaise',v_round_given::text,
   'lines',v_lines,'charges',v_charges,'images',v_images);

 perform dsb_lock_shop_finance(v_tenant,p_shop_id);
 perform pg_advisory_xact_lock(hashtextextended(v_tenant::text||':purchase:'||v_client,0));
 perform dsb_lock_request(v_tenant,'purchase.post.v2',v_client);
 v_prev:=dsb_request_result(v_tenant,p_shop_id,'purchase.post.v2',v_client,v_request);
 if v_prev is not null then return v_prev; end if;
 if exists(select 1 from purchase_bills where tenant_id=v_tenant and client_id=v_client) then
   raise exception 'DSB_PAYLOAD_MISMATCH: client_id already used for a different purchase';
 end if;

 -- New bill: validate everything against current data.
 if v_party is not null and not exists(select 1 from parties where id=v_party and tenant_id=v_tenant and deleted_at is null) then
   raise exception 'party not in tenant';
 end if;
 if v_type<>'credit' and v_party is null then
   raise exception 'DSB_PAYMENT_NEEDS_SUPPLIER: a cash or UPI bill needs a supplier (the payment is recorded against them)';
 end if;
 v_today:=shop_business_date(p_shop_id);
 v_date:=coalesce(v_given_date,v_today);
 if v_type<>'credit' and v_date>v_today then
   raise exception 'DSB_FUTURE_DATE: a paid bill cannot be dated after today';
 end if;
 perform dsb_assert_safe_paise(v_discount);
 for v_e in select value from jsonb_array_elements(v_images) loop
   v_path:=v_e#>>'{}';
   if v_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(webp|jpg|png|pdf)$'
      or split_part(v_path,'/',1)<>v_tenant::text
      or split_part(v_path,'/',2)<>p_shop_id::text
      or split_part(v_path,'/',3)<>v_client
      or not exists(select 1 from storage.objects o where o.bucket_id='bill-documents' and o.name=v_path
         and o.metadata->>'mimetype'=case when right(v_path,4)='.pdf' then 'application/pdf'
           when right(v_path,4)='.jpg' then 'image/jpeg' when right(v_path,4)='.png' then 'image/png' else 'image/webp' end
         and coalesce(o.metadata->>'size','') ~ '^[0-9]+$'
         and case when coalesce(o.metadata->>'size','') ~ '^[0-9]+$' then (o.metadata->>'size')::numeric else 0 end between 1 and 5242880)
      or exists(select 1 from purchase_bills b where b.tenant_id=v_tenant and b.bill_image_path=v_path)
      or exists(select 1 from purchase_bill_images i where i.tenant_id=v_tenant and i.storage_path=v_path)
   then raise exception 'DSB_BILL_DOCUMENT_INVALID: upload a document for this purchase before posting'; end if;
 end loop;

 for v_e,v_o in select value,ordinality from jsonb_array_elements(v_lines) with ordinality loop
   select * into v_item from items where id=(v_e->>0)::uuid and tenant_id=v_tenant and deleted_at is null for share;
   if not found then raise exception 'item not in tenant'; end if;
   v_level:=(v_e->>1)::int; v_qty:=(v_e->>2)::numeric; v_price:=(v_e->>3)::bigint; v_disc:=(v_e->>4)::int; v_gst:=(v_e->>5)::int;
   v_given_lt:=(v_e->>6)::bigint;
   if v_qty<=0 or v_price<0 or v_level not between 1 and 3 then raise exception 'invalid purchase line'; end if;
   if v_disc not between 0 and 10000 or (v_gst is not null and v_gst not between 0 and 10000) then
     raise exception 'DSB_INVALID_PURCHASE: discount and GST must be between 0%% and 100%%';
   end if;
   perform dsb_assert_safe_paise(v_price);
   if not (v_level=1 or (v_level=2 and v_item.unit2 is not null) or (v_level=3 and v_item.unit3 is not null)) then
     raise exception 'unit tier unavailable';
   end if;
   v_pack:=(v_e->>7)::numeric;
   if v_pack is not null and not (v_level=1 and v_item.unit2 is not null and v_pack>0 and v_pack<1000000) then
     raise exception 'DSB_INVALID_PACK: line %: a pack size is for the big unit only, and more than zero',v_o;
   end if;
   v_lt:=bx_purchase_line_total(v_qty,v_price,v_disc,v_gst);
   if v_lt<>v_given_lt then
     raise exception 'DSB_TOTAL_MISMATCH: line % total is % paise, not %',v_o,v_lt,v_given_lt;
   end if;
   v_subtotal:=v_subtotal+v_lt;
 end loop;
 v_before:=v_subtotal-v_discount+v_extra;
 if v_before<0 then raise exception 'negative total'; end if;
 if v_subtotal>9007199254740991 or v_extra>9007199254740991 or v_before>9007199254740941 then  -- MAX_SAFE - 50: the rounded total stays safe (same bound in core)
   raise exception 'DSB_AMOUNT_OUT_OF_RANGE: amount out of safe range';
 end if;
 -- Old DSB: the bill rounds to the nearest rupee, half up (same function as sales, 0051).
 v_round:=r0_round_off(v_before::bigint);
 v_total:=v_before+v_round;
 if v_round<>v_round_given or v_total<>v_expected then
   raise exception 'DSB_TOTAL_MISMATCH: bill total is % paise (round-off %), not % (round-off %)',v_total,v_round,v_expected,v_round_given;
 end if;

 insert into purchase_bills(tenant_id,shop_id,party_id,bill_no,business_date,subtotal_paise,discount_paise,extra_charges_paise,
   total_paise,bill_image_path,client_id,payment_type,notes,round_off_paise)
 values(v_tenant,p_shop_id,v_party,v_bill_no,v_date,v_subtotal::bigint,v_discount,v_extra::bigint,v_total::bigint,
   v_images->>0,v_client,v_type,v_notes,v_round)
 returning id into v_bill;
 for v_e,v_o in select value,ordinality from jsonb_array_elements(v_lines) with ordinality loop
   select * into v_item from items where id=(v_e->>0)::uuid and tenant_id=v_tenant;
   v_level:=(v_e->>1)::int; v_qty:=(v_e->>2)::numeric; v_price:=(v_e->>3)::bigint; v_disc:=(v_e->>4)::int; v_gst:=(v_e->>5)::int;
   v_pack:=coalesce((v_e->>7)::numeric,v_item.conv1);
   if v_level=1 then v_base:=v_qty*coalesce(v_pack,1)*coalesce(v_item.conv2,1);
   elsif v_level=2 then v_base:=v_qty*coalesce(v_item.conv2,1);
   else v_base:=v_qty; end if;
   insert into purchase_bill_items(tenant_id,shop_id,purchase_bill_id,item_id,line_no,item_name_snapshot,hsn_snapshot,tax_rate_bp_snapshot,
     unit_name_snapshot,conv1_snapshot,conv2_snapshot,unit_level,qty,base_qty,unit_price_paise,line_total_paise,client_id,discount_bp,gst_bp)
   values(v_tenant,p_shop_id,v_bill,v_item.id,v_o,v_item.name,v_item.hsn,coalesce(v_gst,v_item.tax_rate_bp),
     case v_level when 1 then v_item.unit1 when 2 then v_item.unit2 else v_item.unit3 end,v_pack,v_item.conv2,v_level,v_qty,v_base,v_price,
     bx_purchase_line_total(v_qty,v_price,v_disc,v_gst),v_client||':line:'||v_o::text,v_disc,v_gst);
   insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id)
   values(v_tenant,p_shop_id,v_item.id,'PURCHASE',v_bill,v_base,v_client||':stock:'||v_o::text);
 end loop;
 for v_e,v_o in select value,ordinality from jsonb_array_elements(v_charges) with ordinality loop
   insert into purchase_bill_charges(tenant_id,shop_id,purchase_bill_id,line_no,label,amount_paise,client_id)
   values(v_tenant,p_shop_id,v_bill,v_o,v_e->>0,(v_e->>1)::bigint,v_client||':charge:'||v_o::text);
 end loop;
 for v_e,v_o in select value,ordinality from jsonb_array_elements(v_images) with ordinality loop
   insert into purchase_bill_images(tenant_id,shop_id,purchase_bill_id,sort_order,storage_path,client_id)
   values(v_tenant,p_shop_id,v_bill,v_o-1,v_e#>>'{}',v_client||':image:'||v_o::text);
 end loop;

 -- Paid at purchase: the full payment, in the same transaction, allocated to this bill. Its request id is
 -- derived from the bill id, so it can exist at most once per bill.
 if v_type<>'credit' and v_total>0 then
   v_payment:=record_supplier_payment(p_shop_id,v_party,v_date,v_total::bigint,v_type,
     left('Paid with purchase bill'||coalesce(' '||v_bill_no,''),200),
     jsonb_build_array(jsonb_build_object('purchase_bill_id',v_bill,'amount_paise',v_total::bigint)),
     md5('dsb.purchase.v2.payment:'||v_bill::text)::uuid::text);
 end if;

 v_result:=jsonb_build_object('billId',v_bill,'paymentId',v_payment,'totalPaise',v_total::bigint::text,
   'roundOffPaise',v_round::text,'businessDate',v_date);
 insert into financial_requests(tenant_id,shop_id,operation,request,result,client_id)
 values(v_tenant,p_shop_id,'purchase.post.v2',v_request,v_result,v_client);
 return v_result;
end $$;

-- The cartons the owner counted, per size: [{"pack":"120","pieces":"240"}, ...]. A later count replaces an earlier one.
create table carton_counts(
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references tenants(id), shop_id uuid not null references shops(id),
 item_id uuid not null references items(id),
 sizes jsonb not null check(jsonb_typeof(sizes)='array' and jsonb_array_length(sizes) between 2 and 20),
 counted_at timestamptz not null default clock_timestamp(),
 created_by uuid not null default auth.uid(), created_at timestamptz not null default now(),
 updated_at bigint not null default 0, deleted_at bigint, client_id text not null,
 unique(tenant_id,client_id)
);
create index carton_counts_item_idx on carton_counts(tenant_id,shop_id,item_id,counted_at desc);
create trigger carton_counts_set_updated_at before insert or update on carton_counts for each row execute function set_updated_at();
create trigger audit_carton_counts after insert or update on carton_counts for each row execute function audit_row_change();
alter table carton_counts enable row level security;
revoke all on carton_counts from public,anon,authenticated;
grant select on carton_counts to authenticated;
create policy carton_counts_read on carton_counts for select
 using(tenant_id=current_tenant_id() and deleted_at is null and c1_shop_visible(shop_id));

-- The stock of every item bought in more than one carton size, per size (smallest units). seq 1 is the size to use up
-- first: the one whose oldest carton is still here. A size with nothing left comes last, with 0: New Bill offers it
-- again. newest: the size on the last bill, which New Bill starts with. No cost, supplier or date is returned, so
-- staff who sell may read it.
-- The bills and sales since the last count are played back in the order they were entered: a carton sold as a carton
-- leaves its own size, a loose packet comes out of the oldest carton that was here at that moment.
create function list_carton_stock(p_shop_id uuid,p_item_ids uuid[] default null)
returns table(item_id uuid,pack numeric,pieces numeric,seq int,newest boolean)
language plpgsql stable security definer set search_path=public as $$
#variable_conflict use_column
declare v_tenant uuid; v_it record; v_e record; v_sizes numeric[]; k numeric[]; q numeric[]; d date[]; v_left numeric; v_take numeric; v_at int; v_new numeric;
begin
 v_tenant:=phase3_assert_shop(p_shop_id);
 for v_it in
  select i.id,i.conv1 own,coalesce(i.conv2,1) c2,greatest(coalesce(sc.on_hand,0),0) on_hand,
   coalesce(f.counted_at,'-infinity'::timestamptz) since,coalesce(f.sizes,'[]'::jsonb) counted
  from items i left join stock_current sc on sc.tenant_id=i.tenant_id and sc.shop_id=p_shop_id and sc.item_id=i.id
  left join lateral (select c.counted_at,c.sizes from carton_counts c where c.tenant_id=v_tenant and c.shop_id=p_shop_id
    and c.item_id=i.id and c.deleted_at is null order by c.counted_at desc,c.id desc limit 1) f on true
  where i.tenant_id=v_tenant and i.deleted_at is null and i.conv1 is not null and (p_item_ids is null or i.id=any(p_item_ids))
    and (exists(select 1 from purchase_bill_items l join purchase_bills b on b.tenant_id=l.tenant_id and b.id=l.purchase_bill_id
      where l.tenant_id=v_tenant and l.shop_id=p_shop_id and l.item_id=i.id and l.unit_level=1 and b.status='POSTED'
        and l.conv1_snapshot<>i.conv1 and coalesce(l.conv2_snapshot,1)=coalesce(i.conv2,1))
     -- Counted in another size, whatever became of the bill it came with.
     or exists(select 1 from jsonb_array_elements(f.sizes) c(e) where (c.e->>'pack')::numeric<>i.conv1 and (c.e->>'pieces')::numeric>0))
  order by i.id
 loop
  select array_agg(x.p) into v_sizes from (
   select v_it.own p union select l.conv1_snapshot from purchase_bill_items l
     join purchase_bills b on b.tenant_id=l.tenant_id and b.id=l.purchase_bill_id and b.status='POSTED'
    where l.tenant_id=v_tenant and l.shop_id=p_shop_id and l.item_id=v_it.id and l.unit_level=1 and l.conv1_snapshot is not null
      and coalesce(l.conv2_snapshot,1)=v_it.c2
   union select (c.e->>'pack')::numeric from jsonb_array_elements(v_it.counted) c(e)) x;
  -- The same order as the last cost (0107): bill date, entry time, line.
  select l.conv1_snapshot into v_new from purchase_bill_items l
    join purchase_bills b on b.tenant_id=l.tenant_id and b.id=l.purchase_bill_id and b.status='POSTED'
   where l.tenant_id=v_tenant and l.shop_id=p_shop_id and l.item_id=v_it.id and l.unit_level=1 and l.conv1_snapshot=any(v_sizes)
     and coalesce(l.conv2_snapshot,1)=v_it.c2
   order by b.business_date desc,l.created_at desc,l.line_no desc limit 1;
  -- k, q, d: size, pieces left and bill date of each lot still here, the oldest first. The last count is the start.
  select coalesce(array_agg((c.e->>'pack')::numeric order by c.n),'{}'),coalesce(array_agg((c.e->>'pieces')::numeric order by c.n),'{}'),
    coalesce(array_agg('-infinity'::date),'{}') into k,q,d
   from jsonb_array_elements(v_it.counted) with ordinality c(e,n) where (c.e->>'pieces')::numeric>0;
  for v_e in
   with recursive chain as (  -- a corrected bill is a new bill: its goods came when the first one was entered
    select b.id bill,b.id at,b.edited_from_id prev,b.created_at from purchase_bills b where b.tenant_id=v_tenant
     and b.id in (select l.purchase_bill_id from purchase_bill_items l where l.tenant_id=v_tenant and l.shop_id=p_shop_id and l.item_id=v_it.id)
    union all select c.bill,p.id,p.edited_from_id,p.created_at from chain c join purchase_bills p on p.tenant_id=v_tenant and p.id=c.prev
   ), bought as (
    select l.id,l.line_no,l.base_qty,l.created_at,b.status,b.voided_at,b.business_date,r.at first_bill,r.created_at first_at,
      -- The first correction after the count: a later one (a price) does not make the goods come again after a sale.
      (select min(c.created_at) from chain c where c.bill=b.id and c.created_at>v_it.since) moved_at,
      l.base_qty-coalesce((select sum(ri.base_qty) from purchase_return_items ri
        join purchase_returns pr on pr.tenant_id=ri.tenant_id and pr.id=ri.purchase_return_id and pr.status='POSTED'
        where ri.tenant_id=v_tenant and ri.purchase_bill_item_id=l.id and ri.disposition<>'RETURN_TO_SELLABLE'),0) kept,
      case when l.unit_level=1 and coalesce(l.conv2_snapshot,1)=v_it.c2 then coalesce(l.conv1_snapshot,v_it.own) else v_it.own end pack
     from purchase_bill_items l join purchase_bills b on b.tenant_id=l.tenant_id and b.id=l.purchase_bill_id
      join chain r on r.bill=b.id and r.prev is null
     where l.tenant_id=v_tenant and l.shop_id=p_shop_id and l.item_id=v_it.id
   ), sold as (
    select l.id,l.base_qty,l.created_at,s.status,s.voided_at,
      case when l.unit_level=1 then l.conv1_snapshot
           when s.summary_kind is null and mod(l.base_qty,v_it.own*v_it.c2)<>0 then
            (select max(z) from unnest(v_sizes) z where z<>v_it.own and mod(l.base_qty,z*v_it.c2)=0) end pack
     from sale_invoice_items l join sale_invoices s on s.tenant_id=l.tenant_id and s.id=l.sale_invoice_id
     where l.tenant_id=v_tenant and l.shop_id=p_shop_id and l.item_id=v_it.id
   ), e as (
    -- way 0: a lot comes in; 1: pieces go out; 2: sold pieces come back, to the front. What the last count already
    -- held is not played again: a counted bill corrected or voided after it, or goods sent back, moves only what is
    -- different, in that bill's own size. A supplier return kept as sellable stock moved no stock.
    select first_at entered,0 way,business_date bill_day,line_no n,id,pack,false sale,kept qty
     from bought where status='POSTED' and first_at>v_it.since
    union all select min(z.at),case when sum(z.q)>0 then 0 else 1 end,max(z.bill_day),
      min(z.line_no),z.first_bill,z.pack,false,abs(sum(z.q))
     from (select first_bill,pack,line_no,kept q,moved_at at,business_date bill_day from bought
            where status='POSTED' and first_at<=v_it.since and created_at>v_it.since
           union all select first_bill,pack,line_no,-base_qty,voided_at,business_date from bought
            where status='VOID' and created_at<=v_it.since and voided_at>v_it.since) z
     group by z.first_bill,z.pack
    union all select case when r.status='VOID' then r.voided_at else r.created_at end,case when r.status='VOID' then 0 else 1 end,
      l.business_date,l.line_no,ri.id,l.pack,false,ri.base_qty
     from bought l join purchase_return_items ri on ri.tenant_id=v_tenant and ri.purchase_bill_item_id=l.id and ri.disposition<>'RETURN_TO_SELLABLE'
      join purchase_returns r on r.tenant_id=v_tenant and r.id=ri.purchase_return_id
     where l.created_at<=v_it.since and ((r.status='POSTED' and l.status='POSTED' and r.created_at>v_it.since)
       or (r.status='VOID' and r.created_at<=v_it.since and r.voided_at>v_it.since))
    union all select created_at,1,null,0,id,pack,true,
      base_qty-coalesce((select sum(ri.base_qty) from sale_return_items ri
        join sale_returns r on r.tenant_id=ri.tenant_id and r.id=ri.sale_return_id and r.status='POSTED'
        where ri.tenant_id=v_tenant and ri.sale_invoice_item_id=sold.id and ri.disposition='RETURN_TO_SELLABLE'),0)
     from sold where status='FINALIZED' and created_at>v_it.since
    union all select voided_at,2,null,0,id,pack,false,base_qty
     from sold where status='VOID' and created_at<=v_it.since and voided_at>v_it.since
    union all select case when r.status='VOID' then r.voided_at else r.created_at end,case when r.status='VOID' then 1 else 2 end,
      null,0,ri.id,l.pack,false,ri.base_qty
     from sold l join sale_return_items ri on ri.tenant_id=v_tenant and ri.sale_invoice_item_id=l.id and ri.disposition='RETURN_TO_SELLABLE'
      join sale_returns r on r.tenant_id=v_tenant and r.id=ri.sale_return_id
     where l.created_at<=v_it.since and ((r.status='POSTED' and l.status='FINALIZED' and r.created_at>v_it.since)
       or (r.status='VOID' and r.created_at<=v_it.since and r.voided_at>v_it.since))
   ), turns as (
    select b.*,count(*) filter (where step) over (order by entered,way,n,id rows unbounded preceding) turn
     from (select e.*,not sale or (lag(sale) over w and pack is not distinct from lag(pack) over w) is not true step
           from e window w as (order by entered,way,n,id)) b
   )
   -- Sales of the same kind in a row are one step, which changes nothing in the result: years of sales stay quick.
   select way,bill_day,pack,sum(qty) qty from turns group by turn,way,bill_day,pack order by turn
  loop
   continue when v_e.qty<=0;
   if v_e.way=0 then  -- a lot comes in, behind every lot of the same or an earlier bill date
    v_at:=(select count(*) from unnest(d) x where x<=v_e.bill_day);
    k:=k[1:v_at]||v_e.pack||k[v_at+1:]; q:=q[1:v_at]||v_e.qty||q[v_at+1:]; d:=d[1:v_at]||v_e.bill_day||d[v_at+1:];
    continue;
   elsif v_e.way=2 then  -- a loose piece goes back to the carton in use
    k:=coalesce(v_e.pack,k[1],v_it.own)||k; q:=v_e.qty||q; d:='-infinity'::date||d;
    continue;
   end if;
   v_left:=v_e.qty;
   for v_at in 1..cardinality(q) loop
    exit when v_left<=0;
    if v_e.pack is null or k[v_at]=v_e.pack then v_take:=least(q[v_at],v_left); q[v_at]:=q[v_at]-v_take; v_left:=v_left-v_take; end if;
   end loop;
   -- Lots with nothing left are dropped, so a long history stays quick.
   select coalesce(array_agg(x.a order by x.o),'{}'),coalesce(array_agg(x.b order by x.o),'{}'),coalesce(array_agg(x.c order by x.o),'{}')
    into k,q,d from unnest(k,q,d) with ordinality x(a,b,c,o) where x.b>0;
  end loop;
  -- The total is always the stock: more than the bills explain is in the item's own size and the oldest; less (a
  -- count, a repack, a sale entered before its bill) came out of the oldest.
  v_left:=coalesce((select sum(x) from unnest(q) x),0)-v_it.on_hand;
  if v_left<0 then k:=v_it.own||k; q:=(-v_left)||q; end if;
  for v_at in 1..cardinality(q) loop
   exit when v_left<=0;
   v_take:=least(q[v_at],v_left); q[v_at]:=q[v_at]-v_take; v_left:=v_left-v_take;
  end loop;
  return query
   select v_it.id,z.p,coalesce(r.qty,0),row_number() over (order by r.o nulls last,z.p)::int,z.p is not distinct from v_new
   from unnest(v_sizes) z(p) left join (select x.a,sum(x.b) qty,min(x.o) o from unnest(k,q) with ordinality x(a,b,o)
     where x.b>0 group by x.a) r on r.a=z.p order by 4;
 end loop;
end $$;
revoke all on function list_carton_stock(uuid,uuid[]) from public,anon;
grant execute on function list_carton_stock(uuid,uuid[]) to authenticated;

-- "Correct cartons": how many pieces are in each size right now. The stock itself does not change.
create function set_carton_stock(p_shop_id uuid,p_item_id uuid,p_sizes jsonb,p_client_id text) returns uuid
language plpgsql security definer set search_path=public as $$
declare v_tenant uuid; v_id uuid; v_sizes jsonb; v_prev carton_counts%rowtype; v_on_hand numeric; v_sum numeric; v_n int;
begin
 if not has_perm('COUNT_STOCK') then raise exception 'not permitted'; end if;
 if p_client_id is null or char_length(p_client_id) not between 1 and 100 then raise exception 'invalid client id'; end if;
 v_tenant:=phase3_assert_shop(p_shop_id);
 if p_sizes is null or jsonb_typeof(p_sizes)<>'array' or jsonb_array_length(p_sizes) not between 2 and 20 then
   raise exception 'DSB_CARTON_SIZES: enter the cartons of each size';
 end if;
 select jsonb_agg(jsonb_build_object('pack',trim_scale(x.pack)::text,'pieces',trim_scale(x.pieces)::text) order by x.n),sum(x.pieces),count(distinct x.pack)
  into v_sizes,v_sum,v_n
  from (select round((e->>'pack')::numeric,6) pack,round((e->>'pieces')::numeric,6) pieces,n
        from jsonb_array_elements(p_sizes) with ordinality j(e,n)) x where x.pack>0 and x.pieces>=0;
 if v_sizes is null or v_n<>jsonb_array_length(p_sizes) then raise exception 'DSB_CARTON_SIZES: enter the cartons of each size'; end if;
 -- The row sales lock: a sale in flight finishes first, so the total compared is the real one.
 perform 1 from stock_current where tenant_id=v_tenant and shop_id=p_shop_id and item_id=p_item_id for update;
 select * into v_prev from carton_counts where tenant_id=v_tenant and client_id=p_client_id;
 if found then
   if (v_prev.shop_id,v_prev.item_id,v_prev.sizes) is distinct from (p_shop_id,p_item_id,v_sizes) then
     raise exception 'DSB_PAYLOAD_MISMATCH: this request id was used for a different carton count';
   end if;
   return v_prev.id;
 end if;
 if exists(select 1 from jsonb_array_elements(v_sizes) e where not exists(
      select 1 from list_carton_stock(p_shop_id,array[p_item_id]) c where c.pack=(e->>'pack')::numeric)) then
   raise exception 'DSB_CARTON_SIZES: this item was never bought in one of these sizes';
 end if;
 select greatest(on_hand,0) into v_on_hand from stock_current where tenant_id=v_tenant and shop_id=p_shop_id and item_id=p_item_id;
 if v_sum<>coalesce(v_on_hand,0) then
   raise exception 'DSB_CARTON_TOTAL: the stock is % now, these cartons add up to %',trim_scale(coalesce(v_on_hand,0)),trim_scale(v_sum);
 end if;
 insert into carton_counts(tenant_id,shop_id,item_id,sizes,client_id)
  values(v_tenant,p_shop_id,p_item_id,v_sizes,p_client_id) returning id into v_id;
 return v_id;
end $$;
revoke all on function set_carton_stock(uuid,uuid,jsonb,text) from public,anon;
grant execute on function set_carton_stock(uuid,uuid,jsonb,text) to authenticated;

-- The owner's copy of the data carries the new table (0097, one key added).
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
  'cartonCounts',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from carton_counts where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'itemAliases',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from item_aliases where tenant_id=v_tenant) x),'[]'::jsonb),
  'purchaseDrafts',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from purchase_drafts where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'purchaseDraftLines',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select l.* from purchase_draft_lines l join purchase_drafts d on d.id=l.draft_id where l.tenant_id=v_tenant and d.shop_id=p_shop_id) x),'[]'::jsonb)
 );
end $$;

-- The AI that reads bills compares a rate with the last one: that one says its carton size when it is not the item's own.
create or replace function ai_catalog(p_q text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_key ai_keys%rowtype; v_q text;
begin
 v_key:=dsb_ai_auth('ai_catalog');
 begin
 v_q:=btrim(coalesce(p_q,''));
 if char_length(v_q) not between 1 and 60 then raise exception 'DSB_AI_INVALID: search 1 to 60 characters'; end if;
 return coalesce((select jsonb_agg(x order by x->>'name') from (
  select jsonb_build_object('id',i.id,'name',i.name,'unit1',i.unit1,'unit2',i.unit2,'unit3',i.unit3,'conv1',i.conv1,'conv2',i.conv2,
   'aliases',coalesce((select jsonb_agg(a.alias) from item_aliases a where a.tenant_id=i.tenant_id and a.item_id=i.id and a.deleted_at is null),'[]'::jsonb),
   'lastCosts',coalesce((select jsonb_agg(jsonb_build_object('unitLevel',l.unit_level,'unitPricePaise',l.unit_price_paise::text)||case when l.unit_level=1 and l.conv1_snapshot<>i.conv1 then jsonb_build_object('conv1',l.conv1_snapshot) else '{}'::jsonb end) from (
      select distinct on (pi.unit_level) pi.unit_level,pi.unit_price_paise,pi.conv1_snapshot from purchase_bill_items pi
      join purchase_bills pb on pb.id=pi.purchase_bill_id
      where pi.tenant_id=i.tenant_id and pi.item_id=i.id and pb.shop_id=v_key.shop_id and pb.voided_at is null
      order by pi.unit_level,pb.business_date desc,pb.created_at desc) l),'[]'::jsonb)) x
  from items i
  where i.tenant_id=v_key.tenant_id and i.deleted_at is null and i.is_active
    and (strpos(lower(i.name),lower(v_q))>0 or exists(select 1 from item_aliases a where a.tenant_id=i.tenant_id and a.item_id=i.id
         and a.deleted_at is null and strpos(a.alias,lower(v_q))>0))
  limit 50) s),'[]'::jsonb);
 exception when others then
   return jsonb_build_object('error',left(SQLERRM,300));
 end;
end $$;
