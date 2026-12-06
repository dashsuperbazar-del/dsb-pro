-- 0094 Quick bill (owner, 6 Dec 2026): a supplier's paper bill recorded by its TOTAL now, items later. It is a real
-- posted purchase bill: the supplier ledger (and cash/UPI for a paid bill) moves now; stock and FIFO profit do not.
-- Shape: no item lines, subtotal 0, one named charge 'Items pending (quick bill)' equal to the total. Every existing
-- bill invariant (subtotal = Σ lines, charges = extra_charges, total = subtotal − discount + extras + round-off)
-- therefore holds unchanged. Adding items later is an ordinary bill edit (edit_purchase_bill); owner rule
-- "ledger total wins": an edit of a quick bill must keep its total, enforced below by trigger.
-- GST: a quick bill has no GST lines until itemized (reports cannot see its tax).

alter table financial_requests drop constraint financial_requests_operation_check;
alter table financial_requests add constraint financial_requests_operation_check check(operation in (
  'supplier.record.v1','supplier.allocate.v1','supplier.void.v1','supplier.release.v1',
  'record_customer_payment_v2','allocate_customer_payment_v2','customer.record.legacy-v1',
  'purchase.post.v2','purchase.void_paid.v1','purchase.edit.v1','purchase.void.offline.v1',
  'supplier.pay.offline.v1','purchase.post.quick'));

create function post_quick_purchase(p_shop_id uuid,p_client_id text,p_bill jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 v_tenant uuid; v_req uuid; v_client text; v_request jsonb; v_prev jsonb;
 v_party uuid; v_bill_no text; v_date date; v_given_date date; v_type text; v_notes text; v_total bigint;
 v_images jsonb:='[]'::jsonb; v_e jsonb; v_o bigint; v_path text; v_bill uuid; v_payment uuid; v_result jsonb; v_today date;
begin
 if not has_perm('POST_PURCHASES') then raise exception 'not permitted'; end if;
 v_req:=c1_assert_request_uuid(p_client_id);
 if p_client_id<>v_req::text then raise exception 'DSB_INVALID_REQUEST_ID: client_id must be a lower-case request UUID'; end if;
 v_client:=v_req::text;
 v_tenant:=phase3_assert_shop(p_shop_id);
 if p_bill is null or jsonb_typeof(p_bill)<>'object' then raise exception 'DSB_INVALID_PURCHASE: bill required'; end if;

 v_party:=nullif(p_bill->>'party_id','')::uuid;
 v_bill_no:=nullif(btrim(coalesce(p_bill->>'bill_no','')),'');
 v_given_date:=nullif(p_bill->>'business_date','')::date;
 v_type:=coalesce(p_bill->>'payment_type','credit');
 v_notes:=nullif(btrim(coalesce(p_bill->>'notes','')),'');
 v_total:=(p_bill->>'total_paise')::bigint;
 if v_type not in ('credit','cash','upi') then raise exception 'DSB_INVALID_PAYMENT_TYPE: payment type must be credit, cash or upi'; end if;
 if v_notes is not null and char_length(v_notes)>500 then raise exception 'DSB_INVALID_NOTES: notes are limited to 500 characters'; end if;
 if v_bill_no is not null and char_length(v_bill_no)>100 then raise exception 'DSB_INVALID_PURCHASE: bill number too long'; end if;
 if v_party is null then raise exception 'DSB_QUICK_BILL_NEEDS_SUPPLIER: a quick bill needs a supplier (it goes to their ledger)'; end if;
 if v_total is null or v_total<=0 then raise exception 'DSB_QUICK_BILL_TOTAL: the bill total must be more than zero'; end if;
 perform dsb_assert_safe_paise(v_total);
 if p_bill ? 'images' then
   if jsonb_typeof(p_bill->'images')<>'array' or jsonb_array_length(p_bill->'images')>10 then
     raise exception 'DSB_BILL_DOCUMENT_INVALID: at most 10 bill images';
   end if;
   for v_e in select value from jsonb_array_elements(p_bill->'images') loop
     if jsonb_typeof(v_e)<>'string' then raise exception 'DSB_BILL_DOCUMENT_INVALID: image paths must be text'; end if;
     v_images:=v_images||jsonb_build_array(v_e);
   end loop;
 end if;
 v_request:=jsonb_build_object('shopId',p_shop_id,'partyId',v_party,'billNo',v_bill_no,'businessDate',v_given_date,
   'paymentType',v_type,'notes',v_notes,'totalPaise',v_total::text,'images',v_images);

 perform dsb_lock_shop_finance(v_tenant,p_shop_id);
 perform pg_advisory_xact_lock(hashtextextended(v_tenant::text||':purchase:'||v_client,0));
 perform dsb_lock_request(v_tenant,'purchase.post.quick',v_client);
 v_prev:=dsb_request_result(v_tenant,p_shop_id,'purchase.post.quick',v_client,v_request);
 if v_prev is not null then return v_prev; end if;
 if exists(select 1 from purchase_bills where tenant_id=v_tenant and client_id=v_client) then
   raise exception 'DSB_PAYLOAD_MISMATCH: client_id already used for a different purchase';
 end if;

 if not exists(select 1 from parties where id=v_party and tenant_id=v_tenant and deleted_at is null) then
   raise exception 'party not in tenant';
 end if;
 v_today:=shop_business_date(p_shop_id);
 v_date:=coalesce(v_given_date,v_today);
 if v_type<>'credit' and v_date>v_today then
   raise exception 'DSB_FUTURE_DATE: a paid bill cannot be dated after today';
 end if;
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

 insert into purchase_bills(tenant_id,shop_id,party_id,bill_no,business_date,subtotal_paise,discount_paise,extra_charges_paise,
   total_paise,bill_image_path,client_id,payment_type,notes,round_off_paise)
 values(v_tenant,p_shop_id,v_party,v_bill_no,v_date,0,0,v_total,v_total,v_images->>0,v_client,v_type,v_notes,0)
 returning id into v_bill;
 insert into purchase_bill_charges(tenant_id,shop_id,purchase_bill_id,line_no,label,amount_paise,client_id)
 values(v_tenant,p_shop_id,v_bill,1,'Items pending (quick bill)',v_total,v_client||':charge:1');
 for v_e,v_o in select value,ordinality from jsonb_array_elements(v_images) with ordinality loop
   insert into purchase_bill_images(tenant_id,shop_id,purchase_bill_id,sort_order,storage_path,client_id)
   values(v_tenant,p_shop_id,v_bill,v_o-1,v_e#>>'{}',v_client||':image:'||v_o::text);
 end loop;
 if v_type<>'credit' then
   v_payment:=record_supplier_payment(p_shop_id,v_party,v_date,v_total,v_type,
     left('Paid with purchase bill'||coalesce(' '||v_bill_no,''),200),
     jsonb_build_array(jsonb_build_object('purchase_bill_id',v_bill,'amount_paise',v_total)),
     md5('dsb.purchase.v2.payment:'||v_bill::text)::uuid::text);
 end if;

 v_result:=jsonb_build_object('billId',v_bill,'paymentId',v_payment,'totalPaise',v_total::text,
   'roundOffPaise','0','businessDate',v_date);
 insert into financial_requests(tenant_id,shop_id,operation,request,result,client_id)
 values(v_tenant,p_shop_id,'purchase.post.quick',v_request,v_result,v_client);
 return v_result;
end $$;
revoke all on function post_quick_purchase(uuid,text,jsonb) from public,anon;
grant execute on function post_quick_purchase(uuid,text,jsonb) to authenticated;

-- "Ledger total wins": a new version of a quick bill (no item lines, an 'Items pending' charge) keeps its total.
create function dsb_quick_bill_total_lock() returns trigger language plpgsql security definer set search_path=public as $$
declare v_old purchase_bills%rowtype;
begin
 if new.edited_from_id is null or (tg_op='UPDATE' and old.edited_from_id is not distinct from new.edited_from_id) then return new; end if;
 select * into v_old from purchase_bills where id=new.edited_from_id and tenant_id=new.tenant_id;
 if found
    and not exists(select 1 from purchase_bill_items where purchase_bill_id=v_old.id)
    and exists(select 1 from purchase_bill_charges where purchase_bill_id=v_old.id and label='Items pending (quick bill)')
    and new.total_paise<>v_old.total_paise then
   raise exception 'DSB_QUICK_BILL_TOTAL_LOCKED: a quick bill keeps its total (% paise); add items, discount or charges that make it up',v_old.total_paise;
 end if;
 return new;
end $$;
revoke all on function dsb_quick_bill_total_lock() from public,anon,authenticated;
create trigger purchase_bills_quick_total_lock before insert or update on purchase_bills
for each row execute function dsb_quick_bill_total_lock();
