-- 0090 K6 DPDP: owner-only erasure of a customer's personal data (owner decision 5 Dec 2026).
-- Anonymises the customer profile (name/phone/address/GSTIN/notes), the contact fields of that customer's
-- finished online orders (matched by phone), and the same fields inside their audit-log history.
-- Never touched: sales, invoices (and their snapshots), payments, returns, khata ledger, amounts, dates
-- (tax law keeps these 72 months). Forward-only; nothing is deleted.
alter table customers add column erased_at timestamptz;

create or replace function dpdp_redact_json(p jsonb, p_keys text[]) returns jsonb
language sql immutable set search_path=public as $$
 select case when p is null or jsonb_typeof(p)<>'object' then p else
  (select coalesce(jsonb_object_agg(k, case when k=any(p_keys) and v<>'null'::jsonb then to_jsonb('[erased]'::text) else v end),'{}'::jsonb)
   from jsonb_each(p) e(k,v)) end
$$;
revoke all on function dpdp_redact_json(jsonb,text[]) from public,anon,authenticated;

create or replace function erase_customer_personal_data(p_customer_id uuid,p_reason text) returns void
language plpgsql security definer set search_path=public as $$
declare v_tenant uuid:=current_tenant_id(); v_c customers%rowtype; v_phones text[]; v_orders uuid[]:='{}';
 v_keys text[]:=array['name','normalized_name','phone','address','gstin','notes'];
 v_okeys text[]:=array['contact_name','contact_phone','contact_address','customer_note'];
begin
 if coalesce("current_role"(),'')<>'owner' then raise exception 'DSB_OWNER_ONLY: only the owner can erase personal data'; end if;
 if p_reason is null or char_length(btrim(p_reason)) not between 3 and 200 then raise exception 'DSB_ERASE_REASON: give a reason (3-200 characters)'; end if;
 select * into v_c from customers where id=p_customer_id and tenant_id=v_tenant for update;
 if not found then raise exception 'customer not in tenant'; end if;
 if v_c.erased_at is not null then raise exception 'DSB_ALREADY_ERASED: this customer was already erased'; end if;
 -- Every number this customer ever had (current + audit history), as the last 10 digits.
 select coalesce(array_agg(distinct d),'{}') into v_phones from (
  select right(regexp_replace(x,'[^0-9]','','g'),10) d from (
   select v_c.phone x
   union all select before->>'phone' from audit_log where tenant_id=v_tenant and table_name='customers' and row_id=v_c.id
   union all select after->>'phone' from audit_log where tenant_id=v_tenant and table_name='customers' and row_id=v_c.id
  ) a where x is not null) b where char_length(d)=10;
 if exists(select 1 from orders where tenant_id=v_tenant and status not in ('DELIVERED','CANCELLED')
   and right(regexp_replace(contact_phone,'[^0-9]','','g'),10)=any(v_phones)) then
  raise exception 'DSB_ERASE_LIVE_ORDERS: finish or cancel this customer''s open online orders first';
 end if;

 update customers set name='Erased customer '||id::text, phone=null, address=null, gstin=null, notes=null,
  erased_at=now() where id=v_c.id;

 if cardinality(v_phones)>0 then
  select coalesce(array_agg(id),'{}') into v_orders from orders
   where tenant_id=v_tenant and right(regexp_replace(contact_phone,'[^0-9]','','g'),10)=any(v_phones);
  update orders set contact_name='Erased', contact_phone='000000', contact_address=null, customer_note=null
   where id=any(v_orders);
  update audit_log set before=dpdp_redact_json(before,v_okeys), after=dpdp_redact_json(after,v_okeys)
   where tenant_id=v_tenant and table_name='orders' and row_id=any(v_orders);
 end if;

 -- Includes the audit rows the two updates above just wrote (their "before" held the old details).
 update audit_log set before=dpdp_redact_json(before,v_keys), after=dpdp_redact_json(after,v_keys)
  where tenant_id=v_tenant and table_name='customers' and row_id=v_c.id;
 insert into audit_log(tenant_id,user_id,table_name,row_id,action,before,after)
  values(v_tenant,auth.uid(),'customers',v_c.id,'UPDATE',null,
   jsonb_build_object('dpdp_erasure',true,'reason',btrim(p_reason),'orders_redacted',coalesce(array_length(v_orders,1),0)));
end $$;
revoke all on function erase_customer_personal_data(uuid,text) from public,anon;
grant execute on function erase_customer_personal_data(uuid,text) to authenticated;

-- An erased customer stays erased: personal fields cannot be written again (archive etc. still work).
create or replace function customers_keep_erased() returns trigger language plpgsql set search_path=public as $$
begin
 if old.erased_at is not null and (new.erased_at is null or new.name is distinct from old.name or new.phone is not null
   or new.address is not null or new.gstin is not null or new.notes is not null) then
  raise exception 'DSB_CUSTOMER_ERASED: this customer''s personal data was erased and cannot be re-entered';
 end if;
 return new;
end $$;
create trigger customers_keep_erased before update on customers for each row execute function customers_keep_erased();
