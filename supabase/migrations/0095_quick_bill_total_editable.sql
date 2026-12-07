-- 0095 Quick bill total editable (owner, 7 Dec 2026, reverses the 0094 "ledger total wins" rule): a quick bill is
-- entered in a hurry; when items are added later the itemized total becomes the bill total and the supplier ledger
-- moves by the difference through the ordinary edit_purchase_bill path (old version voided, new one posted).
-- The trigger stays (0094's upgrade anchor checks it); its function becomes a pass-through.
create or replace function dsb_quick_bill_total_lock() returns trigger language plpgsql security definer set search_path=public as $$
begin
 return new;
end $$;
revoke all on function dsb_quick_bill_total_lock() from public,anon,authenticated;
