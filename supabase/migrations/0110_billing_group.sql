-- billinggroup: several items of one price are billed as one ("Biscuits 5": butter, cream, Marie) while stock, cost and
-- supplier bills stay on the items (owner, 25 Dec: "it would be easier for me to bill a product as biscuits 5/- 5 pkt").
-- Silent-corruption risks this guards against:
--  * Stock kept twice, on the group and on its items. A group has no stock: any movement on it is refused. A group line on a
--    bill moves its items, each movement names that bill line (stock_movements.sale_line_id), and cancel and return follow
--    those rows, not today's members.
--  * Biscuits sold twice: once on the bill, once more by Stock close, which reads "not on the shelf" as "sold, not billed".
--    Items of a group are counted together (post_group_count): what the bills already took is subtracted first.
--  * The split between the items is a guess until they are counted. Selling Marie by name when the split says 0 while the group
--    has 40 must not be refused: pieces move over from the other items (GROUP_SHIFT, two rows, sum zero, with their real cost).
--  * A loss that looks like profit. Counted short, damaged or stolen stock left the shelf without a cost anywhere. It is now a
--    cost in the profit report, at FIFO cost, in the period of the count. Found again, it only takes back an earlier loss.
--  * An item that leaves its group with a guessed stock. Counted on its own it would be sold once more. It is counted once more
--    with its old group (left_group_id), and Stock close refuses it until then.
--  * A count written on a bill read as the truth days later. Only purchases and sales may have come after it; anything else (a bill
--    cancelled, damage booked, the group counted since) and it is not used. It can never add stock.
--  * A cost copied when pieces move, wrong for ever once the supplier's bill is corrected. No cost is stored: the report moves the very
--    pieces, at whatever they cost by then.
--  * A count taken before group sales (written on a supplier's bill) is older than they are. What those sales may have taken
--    from the item is unknown, so it never makes a loss or a gain: the surplus is taken off that item.
--  * Prices drifting apart inside a group: the group's price is written to every item; an item given another price leaves it.
--  * An app that knows nothing of groups: it sees an item without stock, bills it like any other, and cannot buy or count it.
-- New table group_counts: tenant and shop RLS, read only for the app, written by post_purchase_v2, audited, exported.

-- group_since: in its group (the one it is in, or left) since then.
-- left_group_id: it left that group after bills of the group, and was not counted since: its stock is still partly the others' (and theirs its).
alter table items add column is_group boolean not null default false, add column group_id uuid, add column left_group_id uuid, add column group_since timestamptz;
alter table items add constraint items_group_same_tenant_fk foreign key (tenant_id,group_id) references items(tenant_id,id);
alter table items add constraint items_group_one_level check(not (is_group and group_id is not null));
alter table items add constraint items_left_group_same_tenant_fk foreign key (tenant_id,left_group_id) references items(tenant_id,id);
alter table items add constraint items_left_group_check check(left_group_id is null or (group_id is null and not is_group));
create index items_group_idx on items(tenant_id,group_id) where group_id is not null;
create index items_left_group_idx on items(tenant_id,left_group_id) where left_group_id is not null;

-- sale_line_id: the group line of a bill this movement belongs to (null on every other movement). A GROUP_SHIFT is two rows that name each
-- other's item; shift_date is the day of the bill it was made for (null: the day it was written). No foreign keys: like source_id.
alter table stock_movements add column sale_line_id uuid, add column shift_item_id uuid, add column shift_date date;
alter table stock_movements drop constraint stock_movements_source_type_check;
alter table stock_movements add constraint stock_movements_source_type_check check(source_type in ('PURCHASE','PURCHASE_VOID','SALE','SALE_VOID','RETURN',
 'ADJUSTMENT','SALE_RETURN','SALE_RETURN_VOID','PURCHASE_RETURN','PURCHASE_RETURN_VOID','REPACK_OUT','REPACK_IN','GROUP_SHIFT'));
create index stock_movements_sale_line_idx on stock_movements(tenant_id,sale_line_id) where sale_line_id is not null;
create index stock_movements_shift_idx on stock_movements(tenant_id,shop_id,item_id) where source_type='GROUP_SHIFT';

-- When a sale was really made: a bill typed without a connection arrives later. Told by the app, never in the future; null: when it arrived.
alter table sale_invoices add column made_at timestamptz;
create function sale_made_at() returns trigger language plpgsql set search_path=public as $$
begin
 if coalesce(current_setting('dsb.sale_made_at',true),'')<>'' then new.made_at:=least(to_timestamp(current_setting('dsb.sale_made_at')::numeric/1000),now()); end if;
 return new;
end $$;
create trigger sale_invoices_made_at before insert on sale_invoices for each row execute function sale_made_at();

-- Which group a count was of: the group of the whole count (kind 'group'), and on every line the item's group that day.
alter table stock_counts add column group_item_id uuid;
alter table stock_counts drop constraint stock_counts_kind_check;
alter table stock_counts add constraint stock_counts_kind_check check(kind in ('count','close','group') and (kind='group')=(group_item_id is not null));
create index stock_counts_group_idx on stock_counts(tenant_id,shop_id,group_item_id,created_at desc) where group_item_id is not null;
-- from_bill: not counted then, but taken over from a bill.
alter table stock_count_lines add column group_item_id uuid, add column from_bill boolean not null default false;
create index stock_count_lines_group_idx on stock_count_lines(tenant_id,group_item_id) where group_item_id is not null;
create function stock_count_line_group() returns trigger language plpgsql security definer set search_path=public as $$
begin
 new.group_item_id:=(select coalesce(i.group_id,i.left_group_id) from items i where i.id=new.item_id and i.tenant_id=new.tenant_id);
 return new;
end $$;
create trigger stock_count_lines_group before insert on stock_count_lines for each row execute function stock_count_line_group();

-- "12 left before this delivery": kept until the group is counted (stock_count_id: the count that used or replaced it).
create table group_counts(
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references tenants(id), shop_id uuid not null references shops(id),
 item_id uuid not null references items(id), group_item_id uuid references items(id),
 purchase_bill_id uuid references purchase_bills(id),
 counted_qty numeric(18,6) not null check(counted_qty>=0),
 counted_at timestamptz not null, stock_count_id uuid references stock_counts(id),
 created_by uuid not null default auth.uid(), created_at timestamptz not null default now(),
 updated_at bigint not null default 0, deleted_at bigint, client_id text not null,
 unique(tenant_id,client_id)
);
create index group_counts_open_idx on group_counts(tenant_id,shop_id,item_id,counted_at desc) where stock_count_id is null;
create trigger group_counts_set_updated_at before insert or update on group_counts for each row execute function set_updated_at();
create trigger audit_group_counts after insert or update on group_counts for each row execute function audit_row_change();
alter table group_counts enable row level security;
revoke all on group_counts from public,anon,authenticated;
grant select on group_counts to authenticated;
create policy group_counts_read on group_counts for select
 using(tenant_id=current_tenant_id() and deleted_at is null and c1_shop_visible(shop_id));

-- A group count is remembered as a request, so a retry after a lost answer is the same count. Every earlier kind and this one.
alter table financial_requests drop constraint financial_requests_operation_check;
alter table financial_requests add constraint financial_requests_operation_check check(operation in ('supplier.record.v1','supplier.allocate.v1','supplier.void.v1',
 'supplier.release.v1','record_customer_payment_v2','allocate_customer_payment_v2','customer.record.legacy-v1','purchase.post.v2','purchase.void_paid.v1',
 'purchase.edit.v1','purchase.void.offline.v1','supplier.pay.offline.v1','purchase.post.quick','group.count.v1'));

-- How many smallest units one unit of this level holds, and the level that holds that many.
create function item_unit_factor(p_item items,p_level int) returns numeric language sql immutable set search_path=public as $$
 select case p_level when 1 then coalesce(p_item.conv1,1)*coalesce(p_item.conv2,1)
  when 2 then case when p_item.unit2 is not null then coalesce(p_item.conv2,1) end when 3 then case when p_item.unit3 is not null then 1::numeric end end $$;
create function item_level_of(p_item items,p_factor numeric) returns int language sql immutable set search_path=public as $$
 select l from unnest(array[3,2,1]) with ordinality x(l,o) where item_unit_factor(p_item,l)=p_factor order by o limit 1 $$;

-- These items and every item of the groups they are, are in, or left without a count since.
create function group_family(p_tenant uuid,p_items uuid[]) returns setof uuid language sql stable security definer set search_path=public as $$
 select unnest(p_items)
 union
 select m.id from items i join items m on m.tenant_id=i.tenant_id and case when i.is_group then i.id else coalesce(i.group_id,i.left_group_id) end in (m.group_id,m.left_group_id)
 where i.tenant_id=p_tenant and i.id=any(p_items) $$;
-- The stock rows of all of them, always in the same order, before any of them is changed.
create function group_lock(p_tenant uuid,p_shop uuid,p_items uuid[]) returns void language plpgsql security definer set search_path=public as $$
declare v_ids uuid[]:=array(select f from group_family(p_tenant,p_items) f join items i on i.id=f and not i.is_group order by f);
begin
 insert into stock_current(tenant_id,shop_id,item_id,on_hand,reserved) select p_tenant,p_shop,x,0,0 from unnest(v_ids) x on conflict do nothing;
 perform 1 from stock_current where tenant_id=p_tenant and shop_id=p_shop and item_id=any(v_ids) order by item_id for update;
end $$;

-- A bill of a group is cancelled or comes back: which of its items the pieces belong to was a guess. Every item that was in the group then, left and
-- was settled since (counted with the group after that bill) may be the one, so it is counted with the group once more. Before the stock rows are
-- locked, as everywhere.
create function group_reopen(p_tenant uuid,p_lines uuid[]) returns void language sql security definer set search_path=public as $$
 update items i set left_group_id=q.g from (
   select distinct on (x.item_id) x.item_id,x.g from (
    select m.item_id,l.item_id g,l.created_at from sale_invoice_items l join stock_movements m on m.tenant_id=l.tenant_id and m.sale_line_id=l.id where l.tenant_id=p_tenant and l.id=any(p_lines)
    union all
    select c.item_id,l.item_id,l.created_at from sale_invoice_items l join stock_count_lines c on c.tenant_id=l.tenant_id and c.group_item_id=l.item_id and c.created_at>=l.created_at
     where l.tenant_id=p_tenant and l.id=any(p_lines)) x order by x.item_id,x.created_at desc) q
  where i.tenant_id=p_tenant and i.id=q.item_id and i.group_id is null and i.left_group_id is null and not i.is_group $$;
-- A bill of these groups was made offline at p_made and only comes now. An item that was in one of them then and left it since, settled as far as
-- was known, may be what was sold: it is counted with that group once more too.
create function group_reopen_late(p_tenant uuid,p_groups uuid[],p_made timestamptz) returns void language plpgsql security definer set search_path=public as $$
declare v_ids uuid[]; v_from uuid[];
begin
 if p_made is null or p_made>=now() then return; end if;
 select array_agg(q.row_id),array_agg(q.g) into v_ids,v_from from (
   select distinct on (a.row_id) a.row_id,(a.before->>'group_id')::uuid g from audit_log a
    where a.tenant_id=p_tenant and a.created_at>=p_made and a.table_name='items' and a.action='UPDATE' and (a.before->>'group_id')::uuid=any(p_groups)
     and a.after->>'group_id' is distinct from a.before->>'group_id' order by a.row_id,a.created_at desc) q;
 if v_ids is null then return; end if;
 perform 1 from items where tenant_id=p_tenant and id=any(v_ids) order by id for update;
 update items i set left_group_id=q.g from unnest(v_ids,v_from) q(id,g)
  where i.tenant_id=p_tenant and i.id=q.id and i.group_id is null and i.left_group_id is null and not i.is_group
   and ((i.deleted_at is null and i.is_active) or exists(select 1 from stock_current c where c.tenant_id=p_tenant and c.item_id=i.id and c.on_hand>0));
end $$;

-- Pieces move from one item of a group to another. What they cost is not kept here: the report takes it from the pieces themselves.
create function group_shift(p_tenant uuid,p_shop uuid,p_from uuid,p_to uuid,p_qty numeric,p_source uuid,p_date date default null) returns void
language plpgsql security definer set search_path=public as $$
declare v_id uuid:=gen_random_uuid();
begin
 insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id,shift_item_id,shift_date)
 values(p_tenant,p_shop,p_from,'GROUP_SHIFT',p_source,-p_qty,'group-shift:'||v_id::text||':out',p_to,p_date),
  (p_tenant,p_shop,p_to,'GROUP_SHIFT',p_source,p_qty,'group-shift:'||v_id::text||':in',p_from,p_date);
end $$;

-- These quantities are about to leave these items. Is one in a group and does the split say it has less, the others give what is missing,
-- as far as they have it beyond their own part of this. Afterwards the usual rules decide. A sale may use stock held for an online order,
-- as always, but the others' only when nothing else is left. All of a bill's items at once and before its lines. p_date: the day of that bill.
create function group_cover(p_tenant uuid,p_shop uuid,p_items uuid[],p_qty numeric[],p_sale boolean,p_date date default null) returns void
language plpgsql security definer set search_path=public as $$
declare v_groups uuid[]; v_need numeric; v_take numeric; v_source uuid; d record; r record;
begin
 select array_agg(distinct coalesce(group_id,left_group_id)) into v_groups from items where tenant_id=p_tenant and id=any(p_items) and coalesce(group_id,left_group_id) is not null;
 if v_groups is null then return; end if;
 perform group_lock(p_tenant,p_shop,v_groups);
 for d in select i.id,coalesce(i.group_id,i.left_group_id) group_id,n.need-coalesce(sc.on_hand-case when p_sale then 0 else sc.reserved end,0) short
   from (select x.id,sum(x.qty) need from unnest(p_items,p_qty) x(id,qty) group by x.id) n join items i on i.id=n.id and i.tenant_id=p_tenant and coalesce(i.group_id,i.left_group_id) is not null
   left join stock_current sc on sc.tenant_id=p_tenant and sc.shop_id=p_shop and sc.item_id=n.id order by n.id loop
  v_need:=d.short;
  continue when v_need<=0;
  for v_pass in 1..case when p_sale then 2 else 1 end loop
  for r in select i.id,sc.on_hand-case v_pass when 1 then sc.reserved else 0 end-coalesce((select sum(x.qty) from unnest(p_items,p_qty) x(id,qty) where x.id=i.id),0) free
    from items i join stock_current sc on sc.tenant_id=i.tenant_id and sc.shop_id=p_shop and sc.item_id=i.id
    where i.tenant_id=p_tenant and d.group_id in (i.group_id,i.left_group_id) and i.id<>d.id order by 2 desc,i.name,i.id loop
    exit when v_need<=0 or r.free<=0;
    v_take:=least(v_need,r.free); v_source:=coalesce(v_source,gen_random_uuid());
    perform group_shift(p_tenant,p_shop,r.id,d.id,v_take,v_source,p_date);
    v_need:=v_need-v_take;
  end loop;
  end loop;
 end loop;
end $$;

-- From which items p_qty of a group is taken: from the one with the most, a third at a time (at least a packet), so that the split
-- stays likely and a bill writes few rows. Then from an item that left and still holds stock of the others by the old guess, then stock held for
-- online orders; below zero only on the item with the most.
create function group_take(p_tenant uuid,p_shop uuid,p_group uuid,p_qty numeric) returns table(item_id uuid,qty numeric)
language plpgsql stable security definer set search_path=public as $$
#variable_conflict use_column
declare v_ids uuid[]; v_free numeric[]; v_held numeric[]; v_gone numeric[]; v_out numeric[]; v_left numeric:=p_qty; v_step numeric; v_best int; v_n int; i int;
begin
 select array_agg(o.id order by o.group_id,o.name,o.id),array_agg(case when o.group_id is null then 0 else greatest(coalesce(sc.on_hand-sc.reserved,0),0) end order by o.group_id,o.name,o.id),
   array_agg(case when o.group_id is null then 0 else greatest(least(coalesce(sc.reserved,0),coalesce(sc.on_hand,0)),0) end order by o.group_id,o.name,o.id),
   array_agg(case when o.group_id is null then greatest(coalesce(sc.on_hand-sc.reserved,0),0) else 0 end order by o.group_id,o.name,o.id),count(o.group_id)
  into v_ids,v_free,v_held,v_gone,v_n
  from items o left join stock_current sc on sc.tenant_id=o.tenant_id and sc.shop_id=p_shop and sc.item_id=o.id
  where o.tenant_id=p_tenant and p_group in (o.group_id,o.left_group_id);
 if v_ids is null then raise exception 'DSB_GROUP_EMPTY: this group has no items; put its items in it first'; end if;
 select greatest(ceil(p_qty/3),coalesce(g.conv1,1)*coalesce(g.conv2,1)) into v_step from items g where g.id=p_group;
 v_out:=array_fill(0::numeric,array[array_length(v_ids,1)]);  -- the first v_n are in the group, the others left it
 while v_left>0 loop
  v_best:=1; for i in 2..v_n loop if v_free[i]>v_free[v_best] then v_best:=i; end if; end loop;
  exit when v_free[v_best]<=0;
  v_out[v_best]:=v_out[v_best]+least(v_left,v_step,v_free[v_best]);
  v_left:=v_left-least(v_left,v_step,v_free[v_best]); v_free[v_best]:=v_free[v_best]-(least(v_step,v_free[v_best]));
 end loop;
 for i in v_n+1..array_length(v_ids,1) loop
  exit when v_left<=0;
  if v_gone[i]>0 then v_out[i]:=least(v_left,v_gone[i]); v_left:=v_left-v_out[i]; end if;
 end loop;
 for i in 1..v_n loop
  exit when v_left<=0;
  if v_held[i]>0 then v_out[i]:=v_out[i]+least(v_left,v_held[i]); v_left:=v_left-least(v_left,v_held[i]); end if;
 end loop;
 if v_left>0 then
  v_best:=1; for i in 2..v_n loop if v_out[i]>v_out[v_best] then v_best:=i; end if; end loop;
  v_out[v_best]:=v_out[v_best]+v_left;
 end if;
 for i in 1..array_length(v_ids,1) loop if v_out[i]>0 then item_id:=v_ids[i]; qty:=v_out[i]; return next; end if; end loop;
end $$;

-- Every movement: none on a group, and an item of a group is helped out by the others first.
create function group_movement_guard() returns trigger language plpgsql security definer set search_path=public as $$
declare v_item record;
begin
 if new.source_type='GROUP_SHIFT' then return new; end if;
 -- The stock is locked by now: a bill that had to wait for a count is written after it.
 if new.sale_line_id is not null then new.created_at:=clock_timestamp(); end if;
 select is_group,coalesce(group_id,left_group_id) group_id,name into v_item from items where id=new.item_id;
 if v_item.is_group then
   raise exception 'DSB_GROUP_STOCK: % is a billing group; buy, count and pack the items in it',v_item.name;
 end if;
 if v_item.group_id is not null and new.qty_base<0 then
   perform group_cover(new.tenant_id,new.shop_id,array[new.item_id],array[-new.qty_base],new.source_type='SALE',case new.source_type
     when 'SALE' then (select s.business_date from sale_invoices s where s.id=new.source_id) when 'RETURN' then (select p.business_date from purchase_returns p where p.id=new.source_id) end);
 end if;
 return new;
end $$;
create trigger group_movement_guard before insert on stock_movements for each row execute function group_movement_guard();

-- The group of an item is changed by the functions below only, and does not survive a change that breaks its rules.
create function items_group_guard() returns trigger language plpgsql set search_path=public as $$
begin
 if current_user='authenticated' and ((tg_op='INSERT' and (new.is_group or new.group_id is not null or new.left_group_id is not null))
    or (tg_op='UPDATE' and (new.is_group,new.group_id,new.left_group_id) is distinct from (old.is_group,old.group_id,old.left_group_id))) then
   raise exception 'DSB_ITEM_EDIT: put an item in a group with set_item_group';
 end if;
 if tg_op='INSERT' then
   if new.group_id is not null then new.group_since:=now(); end if;
   return new;
 end if;
 if new.group_id=new.left_group_id then new.left_group_id:=null;  -- back in: the group's next count is its count too
 elsif new.group_id is distinct from old.group_id and new.group_id is not null then new.group_since:=now(); end if;
 if new.group_id is not null and new.left_group_id is not null then
   raise exception 'DSB_GROUP_UNSETTLED: % left another group and was not counted since; count that group in Stock Manager first',old.name;
 end if;
 if old.is_group and new.deleted_at is null and new.is_active and (new.tax_rate_bp is distinct from old.tax_rate_bp
    or (new.unit1,new.unit2,new.unit3,new.conv1,new.conv2) is distinct from (old.unit1,old.unit2,old.unit3,old.conv1,old.conv2))
    and exists(select 1 from items where tenant_id=old.tenant_id and group_id=old.id) then
   raise exception 'DSB_GROUP_UNITS: % has items in it; its units and GST stay as they are',old.name;
 end if;
 if old.group_id is not null and new.group_id is not null and (new.deleted_at is not null or not new.is_active or new.tax_rate_bp<>old.tax_rate_bp
    or lower(coalesce(new.unit3,new.unit2,new.unit1))<>lower(coalesce(old.unit3,old.unit2,old.unit1))) then
   new.group_id:=null;
 end if;
 return new;
end $$;
create trigger items_group_guard before insert or update on items for each row execute function items_group_guard();
create function items_group_release() returns trigger language plpgsql security definer set search_path=public as $$
begin
 update items set group_id=null where tenant_id=new.tenant_id and group_id=new.id;
 return null;
end $$;
create trigger items_group_release after update on items for each row
 when (new.is_group and (old.deleted_at is null and old.is_active) and (new.deleted_at is not null or not new.is_active)) execute function items_group_release();
-- Did bills of the group take pieces since this item was last counted in it? Then how many it has is a guess. (A count taken over from a bill does
-- not settle that.)
create function group_split_open(p_tenant uuid,p_group uuid,p_item uuid) returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from shops s join items me on me.id=p_item and me.tenant_id=p_tenant
   cross join lateral (select greatest(coalesce(me.group_since,'-infinity'),coalesce(max(c.created_at),'-infinity')) at from stock_count_lines l join stock_counts c on c.id=l.stock_count_id
    where l.tenant_id=p_tenant and l.group_item_id=p_group and l.item_id=p_item and not l.from_bill and c.shop_id=s.id and c.group_item_id=p_group and c.status='POSTED') k
  where s.tenant_id=p_tenant and (
   exists(select 1 from sale_invoice_items l join stock_movements m on m.tenant_id=l.tenant_id and m.sale_line_id=l.id
     where l.tenant_id=p_tenant and l.shop_id=s.id and l.item_id=p_group and m.created_at>k.at)
   or exists(select 1 from stock_movements m join items i on i.id=m.item_id and p_group in (i.group_id,i.left_group_id)
     where m.tenant_id=p_tenant and m.shop_id=s.id and m.source_type='GROUP_SHIFT' and m.created_at>k.at))) $$;
-- An item leaves its group: with a guess for its stock it stays to be counted with it once more. A count written on a bill is of that group.
create function items_group_left() returns trigger language plpgsql security definer set search_path=public as $$
declare v_open boolean:=false;
begin
 if old.group_id is not null then
   v_open:=group_split_open(new.tenant_id,old.group_id,new.id) and exists(select 1 from stock_movements where tenant_id=new.tenant_id and item_id=new.id);
   if v_open and new.group_id is not null then
     raise exception 'DSB_GROUP_UNSETTLED: % was billed in another group since that was counted; count that group in Stock Manager first',new.name;
   end if;
   if v_open then update items set left_group_id=old.group_id where id=new.id; end if;
 end if;
 update group_counts set deleted_at=(extract(epoch from clock_timestamp())*1000)::bigint
  where tenant_id=new.tenant_id and item_id=new.id and stock_count_id is null and deleted_at is null
   and group_item_id is distinct from case when v_open then old.group_id else new.group_id end;
 return null;
end $$;
create trigger items_group_left after update on items for each row when (new.group_id is distinct from old.group_id) execute function items_group_left();

-- One price for the group and every item in it. An item given another price for the same number of pieces leaves the group.
create function item_prices_group() returns trigger language plpgsql security definer set search_path=public as $$
declare v_item items%rowtype; v_other items%rowtype; v_factor numeric; v_level int; v_price bigint; v_flag text:=coalesce(current_setting('dsb.group_price',true),'');
begin
 if new.kind not in ('retail','wholesale') or new.effective_to is not null or new.deleted_at is not null or v_flag='on' then return null; end if;
 select * into v_item from items where id=new.item_id and tenant_id=new.tenant_id;
 v_factor:=item_unit_factor(v_item,new.unit_level);
 if v_item.is_group then
   perform set_config('dsb.group_price','on',true);
   for v_other in select * from items where tenant_id=new.tenant_id and group_id=v_item.id order by id loop
     v_level:=item_level_of(v_other,v_factor);
     if v_level is not null then
       perform set_item_price(v_other.id,new.shop_id,new.kind,v_level::smallint,new.price_paise,'group:'||new.id::text||':'||v_other.id::text);
     end if;
   end loop;
   perform set_config('dsb.group_price',v_flag,true);
 elsif v_item.group_id is not null then
   select * into v_other from items where id=v_item.group_id and tenant_id=new.tenant_id;
   v_level:=item_level_of(v_other,v_factor);
   if v_level is not null then
     select min(p) into v_price from (select sp_list_price(new.tenant_id,s.id,v_other.id,new.kind,v_level) p from shops s
       where s.tenant_id=new.tenant_id and s.deleted_at is null and (new.shop_id is null or s.id=new.shop_id)) q;
     if v_price is not null and v_price<>new.price_paise then update items set group_id=null where id=v_item.id; end if;
   end if;
 end if;
 return null;
end $$;
create trigger item_prices_group after insert on item_prices for each row execute function item_prices_group();

-- The group's prices, put on one item wherever it has a unit of the same number of pieces. p_check: a different price is refused.
create function group_prices_to(p_shop uuid,p_group items,p_item items,p_check boolean) returns int language plpgsql security definer set search_path=public as $$
declare v_kind text; v_l int; v_level int; v_price bigint; v_now bigint; v_n int:=0; v_flag text:=coalesce(current_setting('dsb.group_price',true),'');
begin
 perform set_config('dsb.group_price','on',true);
 foreach v_kind in array array['retail','wholesale'] loop
  for v_l in 1..3 loop
   v_price:=sp_list_price(p_group.tenant_id,p_shop,p_group.id,v_kind,v_l);
   v_level:=item_level_of(p_item,item_unit_factor(p_group,v_l));
   continue when v_price is null or v_level is null or item_level_of(p_group,item_unit_factor(p_group,v_l))<>v_l;
   v_now:=sp_list_price(p_group.tenant_id,p_shop,p_item.id,v_kind,v_level);
   continue when v_now=v_price;
   if p_check and v_now is not null then
     raise exception 'DSB_GROUP_PRICE: % is % (%) here and % in the group',p_item.name,(v_now/100.0)::numeric(14,2),v_kind,(v_price/100.0)::numeric(14,2);
   end if;
   perform set_item_price(p_item.id,p_shop,v_kind,v_level::smallint,v_price,gen_random_uuid()::text);
   v_n:=v_n+1;
  end loop;
 end loop;
 perform set_config('dsb.group_price',v_flag,true);
 return v_n;
end $$;

-- Puts an item in a group, or (p_group_id null) takes it out. Same smallest unit, GST and HSN; the same prices, or the group's are taken.
create function set_item_group(p_shop_id uuid,p_item_id uuid,p_group_id uuid,p_take_price boolean default false) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_tenant uuid; v_item items%rowtype; v_group items%rowtype; v_n int;
begin
 if coalesce("current_role"(),'') not in ('owner','manager') or not has_perm('MANAGE_MASTER_DATA') then raise exception 'not permitted'; end if;
 v_tenant:=phase3_assert_shop(p_shop_id);
 perform dsb_lock_shop_finance(v_tenant,p_shop_id);
 -- Both rows in id order: two items can be put in each other's groups at the same moment.
 perform 1 from items where tenant_id=v_tenant and id in (p_item_id,p_group_id) order by id for update;
 select * into v_item from items where id=p_item_id and tenant_id=v_tenant and deleted_at is null and is_active;
 if not found then raise exception 'DSB_ITEM_NOT_FOUND: this item is not on the server (archived, or still waiting to be sent)'; end if;
 if p_group_id is null then
   update items set group_id=null where id=v_item.id and group_id is not null;
   return jsonb_build_object('itemId',v_item.id,'groupId',null,'pricesChanged',0);
 end if;
 select * into v_group from items where id=p_group_id and tenant_id=v_tenant and deleted_at is null and is_active;
 if not found or not v_group.is_group then raise exception 'DSB_GROUP_NOT_FOUND: this group is not there any more'; end if;
 if v_item.is_group then raise exception 'DSB_GROUP_IN_GROUP: % is a group itself',v_item.name; end if;
 if lower(btrim(coalesce(v_item.unit3,v_item.unit2,v_item.unit1)))<>lower(btrim(coalesce(v_group.unit3,v_group.unit2,v_group.unit1))) then
   raise exception 'DSB_GROUP_UNIT: % is counted in %, the group in %',v_item.name,coalesce(v_item.unit3,v_item.unit2,v_item.unit1),coalesce(v_group.unit3,v_group.unit2,v_group.unit1);
 end if;
 if v_item.tax_rate_bp<>v_group.tax_rate_bp then
   raise exception 'DSB_GROUP_GST: % has % %% GST, the group % %%',v_item.name,trim_scale(v_item.tax_rate_bp/100.0),trim_scale(v_group.tax_rate_bp/100.0);
 end if;
 if nullif(btrim(v_item.hsn),'')<>nullif(btrim(v_group.hsn),'') then
   raise exception 'DSB_GROUP_HSN: % has HSN %, the group %',v_item.name,v_item.hsn,v_group.hsn;
 end if;
 v_n:=group_prices_to(p_shop_id,v_group,v_item,not coalesce(p_take_price,false));
 update items set group_id=v_group.id where id=v_item.id and group_id is distinct from v_group.id;
 return jsonb_build_object('itemId',v_item.id,'groupId',v_group.id,'pricesChanged',v_n);
end $$;

-- A new group from an item: its GST and HSN, its smallest unit, and a pack of that unit (none: p_pack_unit null). p_prices are for the
-- group's units (level 1 the pack, 2 the piece; without a pack 1 the piece); a price not given is the item's own, and a pack without one
-- costs its pieces.
create function create_billing_group(p_shop_id uuid,p_item_id uuid,p_name text,p_pack_unit text,p_pack_qty numeric,p_prices jsonb,p_new_id uuid,p_client_id text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_tenant uuid; v_item items%rowtype; v_group items%rowtype; v_small text; v_made jsonb; v_p jsonb; v_kind text; v_l int; v_price bigint; v_piece bigint; v_flag boolean;
begin
 if coalesce("current_role"(),'') not in ('owner','manager') or not has_perm('MANAGE_MASTER_DATA') then raise exception 'not permitted'; end if;
 v_tenant:=phase3_assert_shop(p_shop_id);
 perform dsb_lock_shop_finance(v_tenant,p_shop_id);
 select * into v_group from items where tenant_id=v_tenant and client_id=p_client_id;
 if found then
   if v_group.id is distinct from p_new_id or not v_group.is_group or lower(btrim(v_group.name))<>lower(btrim(coalesce(p_name,''))) then
     raise exception 'DSB_PAYLOAD_MISMATCH: client_id already used for a different item';
   end if;
   return jsonb_build_object('groupId',v_group.id,'created',false);
 end if;
 select * into v_item from items where id=p_item_id and tenant_id=v_tenant and deleted_at is null and is_active for update;
 if not found then raise exception 'DSB_ITEM_NOT_FOUND: this item is not on the server (archived, or still waiting to be sent)'; end if;
 if v_item.is_group then raise exception 'DSB_GROUP_IN_GROUP: % is a group itself',v_item.name; end if;
 if p_prices is null or jsonb_typeof(p_prices)<>'array' then raise exception 'DSB_GROUP_PRICE: prices required'; end if;
 v_small:=coalesce(v_item.unit3,v_item.unit2,v_item.unit1);
 if nullif(btrim(coalesce(p_pack_unit,'')),'') is not null and not coalesce(p_pack_qty>1 and p_pack_qty<1000000,false) then
   raise exception 'DSB_INVALID_ITEM: a pack holds more than one';
 end if;
 v_made:=create_item_v2(p_new_id,p_client_id,jsonb_build_object('name',p_name,'tax_rate_bp',v_item.tax_rate_bp)
  ||case when nullif(btrim(coalesce(p_pack_unit,'')),'') is null then jsonb_build_object('unit1',v_small)
    else jsonb_build_object('unit1',btrim(p_pack_unit),'unit2',v_small,'conv1',p_pack_qty) end);
 if not (v_made->>'created')::boolean then raise exception 'DSB_ITEM_NAME_TAKEN: an item called % already exists; give the group another name',btrim(p_name); end if;
 update items set is_group=true,hsn=nullif(btrim(v_item.hsn),''),category_id=v_item.category_id where id=p_new_id returning * into v_group;
 foreach v_kind in array array['retail','wholesale'] loop
  v_piece:=null;
  for v_l in reverse 2..1 loop  -- the piece first
   continue when item_unit_factor(v_group,v_l) is null;
   select value into v_p from jsonb_array_elements(p_prices) where value->>'kind'=v_kind and (value->>'level')::int=v_l limit 1;
   v_flag:=found; v_price:=case when v_flag then (v_p->>'pricePaise')::bigint end;
   if v_flag and (v_price is null or v_price<=0) then raise exception 'DSB_GROUP_PRICE: a price is more than zero'; end if;
   if v_price is null and item_level_of(v_item,item_unit_factor(v_group,v_l)) is not null then
     v_price:=sp_list_price(v_tenant,p_shop_id,v_item.id,v_kind,item_level_of(v_item,item_unit_factor(v_group,v_l)));
   end if;
   if v_l=2 then v_piece:=v_price; elsif v_price is null and v_piece is not null then v_price:=round(v_piece*v_group.conv1)::bigint; end if;
   if v_price is not null then perform set_item_price(v_group.id,p_shop_id,v_kind,v_l::smallint,v_price,p_client_id||':'||v_kind||':'||v_l::text); end if;
  end loop;
 end loop;
 if sp_list_price(v_tenant,p_shop_id,v_group.id,'retail',case when v_group.unit2 is null then 1 else 2 end) is null then
   raise exception 'DSB_GROUP_PRICE: the group needs a retail price for one %',v_small;
 end if;
 perform set_item_group(p_shop_id,v_item.id,v_group.id,true);
 return jsonb_build_object('groupId',v_group.id,'created',true);
end $$;

-- When the goods of a bill came: a corrected bill is a new bill for the same goods.
create function purchase_first_at(p_bill uuid) returns timestamptz language sql stable security definer set search_path=public as $$
 with recursive b(prev,at,n) as (select edited_from_id,created_at,1 from purchase_bills where id=p_bill
  union all select p.edited_from_id,p.created_at,b.n+1 from b join purchase_bills p on p.id=b.prev where b.n<500)
 select min(at) from b $$;

-- What a bill booked of each item, and when: an edit books what it added, not what was there before. n: from the newest version back.
create function purchase_booked(p_bill uuid) returns table(item_id uuid,at timestamptz,qty numeric) language sql stable security definer set search_path=public as $$
 with recursive b(id,prev,at,n) as (select id,edited_from_id,created_at,1 from purchase_bills where id=p_bill
  union all select p.id,p.edited_from_id,p.created_at,b.n+1 from b join purchase_bills p on p.id=b.prev where b.n<500),
 kept as (select i.item_id,b.n,b.at,min(coalesce((select sum(x.base_qty) from purchase_bill_items x where x.purchase_bill_id=b.id and x.item_id=i.item_id),0)) over (partition by i.item_id order by b.n) q
  from b cross join (select distinct item_id from purchase_bill_items where purchase_bill_id=p_bill and base_qty>0) i)
 select k.item_id,k.at,k.q-coalesce((select o.q from kept o where o.item_id=k.item_id and o.n=k.n+1),0) from kept k $$;

-- Which items were ever counted in which group, and one group standing for all that share an item, also through others.
create function group_links(p_tenant uuid,p_shop uuid) returns table(item_id uuid,g uuid,root uuid) language sql stable security definer set search_path=public as $$
 with recursive c as materialized (select distinct item_id,group_item_id g from stock_count_lines where tenant_id=p_tenant and shop_id=p_shop and group_item_id is not null),
 r(g,root) as (select g,g from c union select b.g,r.root from r join c a on a.g=r.g join c b on b.item_id=a.item_id)
 select c.item_id,c.g,(select min(r.root::text)::uuid from r where r.g=c.g) from c $$;

-- The newest count of this item written on a bill: what was on the shelf, what came and went by name since (so what is there now, but for what
-- the group sold), and how much the group sold since. What was done before it and only arrived or was corrected after it was on the shelf already.
-- No row when it says nothing any more: the group was counted after it, it came more than a week late, or something happened to the item that
-- may or may not have been on the shelf (damage booked, a bill of the group from before the count cancelled or returned).
create function group_count_now(p_tenant uuid,p_shop uuid,p_item uuid,p_group uuid) returns table(counted numeric,at timestamptz,forward numeric,sold numeric,bill_id uuid)
language sql stable security definer set search_path=public as $$
 with c as (select x.* from group_counts x where x.tenant_id=p_tenant and x.shop_id=p_shop and x.item_id=p_item and x.group_item_id=p_group
   and x.stock_count_id is null and x.deleted_at is null order by x.counted_at desc,x.created_at desc,x.id desc limit 1),
 own as (select m.qty_base,m.source_type,cl.reason,case m.source_type
    when 'SALE' then (select coalesce(s.made_at,s.created_at) from sale_invoices s where s.id=m.source_id)
    when 'PURCHASE' then purchase_first_at(m.source_id) when 'PURCHASE_VOID' then purchase_first_at(m.source_id)
    when 'SALE_RETURN_VOID' then (select s.created_at from sale_returns s where s.id=m.source_id)
    else m.created_at end at
   from c join stock_movements m on m.tenant_id=p_tenant and m.shop_id=p_shop and m.item_id=p_item and m.created_at>=c.counted_at
   left join stock_count_lines cl on m.source_type='ADJUSTMENT' and cl.stock_count_id=m.source_id and cl.item_id=m.item_id
   where m.sale_line_id is null and m.source_type<>'GROUP_SHIFT'),
 grp as (select m.qty_base,m.source_type,coalesce(s.made_at,s.created_at) at
   from c join stock_movements m on m.tenant_id=p_tenant and m.shop_id=p_shop and m.sale_line_id is not null and m.created_at>=c.counted_at
   join sale_invoice_items l on l.tenant_id=m.tenant_id and l.id=m.sale_line_id and l.item_id=p_group join sale_invoices s on s.id=l.sale_invoice_id)
 select c.counted_qty,c.counted_at,
  greatest(c.counted_qty+coalesce((select sum(o.qty_base) from own o where o.at>=c.counted_at and o.source_type<>'ADJUSTMENT'),0),0),
  greatest(-coalesce((select sum(g.qty_base) from grp g where g.at>=c.counted_at),0),0),c.purchase_bill_id
 from c where c.counted_at>=c.created_at-interval '7 days'
  and c.counted_at>coalesce((select max(k.created_at) from stock_counts k where k.tenant_id=p_tenant and k.shop_id=p_shop and k.group_item_id=p_group and k.status='POSTED'),'-infinity')
  and not exists(select 1 from own o where o.source_type='ADJUSTMENT' and coalesce(o.reason,'')<>'entry mistake')
  and not exists(select 1 from grp g where g.source_type<>'SALE' and g.at<c.counted_at) $$;

-- What the group's bills took from this item since then, as far as the split knows: pieces that came over from another item were that
-- one's, so they count there.
create function group_sold_since(p_tenant uuid,p_shop uuid,p_item uuid,p_group uuid,p_since timestamptz) returns numeric
language sql stable security definer set search_path=public as $$
 select -coalesce(sum(m.qty_base),0) from stock_movements m left join sale_invoice_items l on l.tenant_id=m.tenant_id and l.id=m.sale_line_id
 where m.tenant_id=p_tenant and m.shop_id=p_shop and m.item_id=p_item and (l.item_id=p_group or m.source_type='GROUP_SHIFT') and (p_since is null or m.created_at>p_since) $$;

-- The groups for the Stock Manager: what each item should have, what the group sold since it was last counted, and counts from bills.
create function get_group_stock(p_shop_id uuid) returns jsonb language plpgsql stable security definer set search_path=public as $$
declare v_tenant uuid;
begin
 if not has_perm('COUNT_STOCK') then raise exception 'not permitted'; end if;
 v_tenant:=phase3_assert_shop(p_shop_id);
 return jsonb_build_object('groups',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'unit1',g.unit1,'unit2',g.unit2,'conv1',g.conv1,
   'closed',g.deleted_at is not null or not g.is_active,'lastCountAt',lc.created_at,'items',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'left',i.group_id is null,'onHandBase',trim_scale(coalesce(sc.on_hand,0))::text,
      'groupSoldBase',trim_scale(group_sold_since(v_tenant,p_shop_id,i.id,g.id,lc.created_at))::text,'reservedBase',trim_scale(coalesce(sc.reserved,0))::text,
      'count',(select jsonb_build_object('countedBase',trim_scale(n.counted)::text,'at',n.at,'forwardBase',trim_scale(n.forward)::text,'soldSinceBase',trim_scale(n.sold)::text,'billId',n.bill_id)
         from group_count_now(v_tenant,p_shop_id,i.id,g.id) n)) order by i.group_id nulls last,i.name,i.id)
     from items i left join stock_current sc on sc.tenant_id=v_tenant and sc.shop_id=p_shop_id and sc.item_id=i.id
     where i.tenant_id=v_tenant and g.id in (i.group_id,i.left_group_id)),'[]'::jsonb)) order by g.name,g.id)
  from items g left join lateral (select c.created_at from stock_counts c where c.tenant_id=v_tenant and c.shop_id=p_shop_id and c.group_item_id=g.id
    and c.status='POSTED' order by c.created_at desc limit 1) lc on true
  where g.tenant_id=v_tenant and g.is_group and ((g.deleted_at is null and g.is_active) or exists(select 1 from items x where x.tenant_id=v_tenant and x.left_group_id=g.id))),'[]'::jsonb));
end $$;

-- The shelf count of a whole group. Pieces the split had on the wrong item move over (GROUP_SHIFT); what is then missing was lost, or
-- (p_sold_base of it, for p_sold_paise) sold without a bill; what is too much is found. An item that left the group is counted with it once more.
create function post_group_count(p_shop_id uuid,p_group_id uuid,p_lines jsonb,p_sold_base numeric,p_sold_paise bigint,p_notes text,p_client_id text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare
 v_tenant uuid; v_group items%rowtype; v_req jsonb; v_prev jsonb; v_out jsonb; v_e jsonb; v_ids uuid[]; v_names text[]; v_now numeric[]; v_cnt numeric[]; v_old boolean[];
 v_since numeric[]; v_in numeric[]; v_sold numeric[]; v_lost numeric[]; v_found numeric[]; v_sellout numeric[]; n int; i int; j int; v_q numeric; v_r numeric; v_spare numeric;
 v_missing numeric:=0; v_foundsum numeric:=0; v_left numeric; v_res numeric; v_max numeric[]:='{}'; v_line uuid; v_count uuid; v_last timestamptz; v_c record; v_close jsonb; v_sale uuid; v_lines jsonb:='[]'::jsonb;
 v_paid bigint:=0; v_share bigint; v_id uuid; v_note text:=nullif(btrim(coalesce(p_notes,'')),'');
begin
 if not has_perm('COUNT_STOCK') then raise exception 'not permitted'; end if;
 v_tenant:=phase3_assert_shop(p_shop_id);
 if p_client_id is null or btrim(p_client_id)='' then raise exception 'client_id required'; end if;
 if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines) not between 1 and 200
    or exists(select 1 from jsonb_array_elements(p_lines) x where jsonb_typeof(x)<>'object' or jsonb_typeof(x->'item_id') is distinct from 'string'
      or jsonb_typeof(x->'expected_base') is distinct from 'number' or jsonb_typeof(x->'counted_base') is distinct from 'number'
      or (x->>'counted_base')::numeric<0) then
   raise exception 'DSB_INVALID_COUNT: each item needs a count of zero or more';
 end if;
 if coalesce(p_sold_base,0)<0 or coalesce(p_sold_paise,0)<0 or (coalesce(p_sold_base,0)>0)<>(coalesce(p_sold_paise,0)>0) then
   raise exception 'DSB_INVALID_COUNT: pieces sold without a bill need an amount, and an amount needs pieces';
 end if;
 perform dsb_lock_shop_finance(v_tenant,p_shop_id);
 v_req:=jsonb_build_object('shopId',p_shop_id,'groupId',p_group_id,'lines',p_lines,'soldBase',coalesce(p_sold_base,0)::text,'soldPaise',coalesce(p_sold_paise,0)::text,'notes',v_note);
 perform dsb_lock_request(v_tenant,'group.count.v1',p_client_id);
 -- expected_base of a retry may be read anew by the caller: the same count is the same items with the same figures.
 v_req:=jsonb_set(v_req,'{lines}',(select jsonb_agg(x-'expected_base' order by x->>'item_id') from jsonb_array_elements(p_lines) x));
 v_prev:=dsb_request_result(v_tenant,p_shop_id,'group.count.v1',p_client_id,v_req);
 if v_prev is not null then return v_prev; end if;

 select * into v_group from items where id=p_group_id and tenant_id=v_tenant and is_group
  and ((deleted_at is null and is_active) or exists(select 1 from items x where x.tenant_id=v_tenant and x.left_group_id=p_group_id)) for share;
 if not found then raise exception 'DSB_GROUP_NOT_FOUND: this group is not there any more'; end if;
 select array_agg(id order by id) into v_ids from (select id from items where tenant_id=v_tenant and p_group_id in (group_id,left_group_id) order by id for share) q;
 n:=coalesce(array_length(v_ids,1),0);
 if n=0 or v_ids is distinct from (select array_agg((x->>'item_id')::uuid order by (x->>'item_id')::uuid) from jsonb_array_elements(p_lines) x) then
   raise exception 'DSB_GROUP_MEMBERS: count every item of % once; its items changed, open it again',v_group.name;
 end if;
 insert into stock_current(tenant_id,shop_id,item_id,on_hand,reserved) select v_tenant,p_shop_id,x,0,0 from unnest(v_ids) x on conflict do nothing;
 perform 1 from stock_current where tenant_id=v_tenant and shop_id=p_shop_id and item_id=any(v_ids) order by item_id for update;
 select max(created_at) into v_last from stock_counts where tenant_id=v_tenant and shop_id=p_shop_id and group_item_id=p_group_id and status='POSTED';
 v_in:=array_fill(0::numeric,array[n]); v_sold:=v_in; v_lost:=v_in; v_found:=v_in; v_sellout:=v_in; v_since:=v_in; v_old:=array_fill(false,array[n]); v_now:=v_in; v_cnt:=v_in;
 for i in 1..n loop
   select value into v_e from jsonb_array_elements(p_lines) where (value->>'item_id')::uuid=v_ids[i];
   v_now[i]:=(select on_hand from stock_current where tenant_id=v_tenant and shop_id=p_shop_id and item_id=v_ids[i]);
   v_res:=(select reserved from stock_current where tenant_id=v_tenant and shop_id=p_shop_id and item_id=v_ids[i]);
   if v_now[i]<>(v_e->>'expected_base')::numeric then
     raise exception 'DSB_STOCK_CHANGED: stock changed since it was shown (now %, shown %); check the count again',trim_scale(v_now[i]),v_e->>'expected_base';
   end if;
   v_cnt[i]:=(v_e->>'counted_base')::numeric(18,6);
   if coalesce((v_e->>'remembered')::boolean,false) then
     select * into v_c from group_count_now(v_tenant,p_shop_id,v_ids[i],p_group_id);
     if not found or v_c.forward<>v_cnt[i] then raise exception 'DSB_STOCK_CHANGED: the count from the bill changed; check it again'; end if;
     v_old[i]:=true; v_since[i]:=v_c.sold;
   end if;
   if v_cnt[i]<v_res then
     raise exception 'DSB_COUNT_RESERVED: % of % are kept for online orders, and % were counted; hand over or cancel an order first',trim_scale(v_res),(select name from items where id=v_ids[i]),trim_scale(v_cnt[i]);
   end if;
   v_max[i]:=v_cnt[i]-v_res;
   v_sold[i]:=group_sold_since(v_tenant,p_shop_id,v_ids[i],p_group_id,v_last);
 end loop;

 -- More counted than there should be, and some counts are from a bill: they were taken at another moment, so any piece the group sold may have come
 -- from these items after all, and they are no proof of pieces nobody bought. Only what was counted now can be found.
 for i in 1..n loop if v_old[i] then v_since[i]:=least(v_max[i],greatest(v_since[i],v_cnt[i]-v_now[i],(select sum(x) from unnest(v_sold) x))); end if; end loop;
 v_left:=(select sum(x) from unnest(v_cnt) x)-(select sum(x) from unnest(v_now) x);
 while v_left>0 loop
   j:=null;
   for i in 1..n loop if v_old[i] and v_since[i]>0 and (j is null or v_cnt[i]-v_now[i]>v_cnt[j]-v_now[j]) then j:=i; end if; end loop;
   exit when j is null;
   v_q:=least(v_left,v_since[j]); v_cnt[j]:=v_cnt[j]-v_q; v_since[j]:=v_since[j]-v_q; v_left:=v_left-v_q;
 end loop;

 insert into stock_counts(tenant_id,shop_id,business_date,status,notes,posted_at,created_at,client_id,kind,group_item_id)
 values(v_tenant,p_shop_id,shop_business_date(p_shop_id),'POSTED',v_note,clock_timestamp(),clock_timestamp(),p_client_id,'group',p_group_id) returning id into v_count;

 -- Move pieces from the items that have too many in the books to those that have too few.
 for i in 1..n loop
   v_r:=v_cnt[i]-v_now[i]-v_in[i];
   while v_r>0 loop
     j:=null; v_spare:=0;
     for k in 1..n loop if v_now[k]+v_in[k]-v_cnt[k]>v_spare then j:=k; v_spare:=v_now[k]+v_in[k]-v_cnt[k]; end if; end loop;
     exit when j is null;
     v_q:=least(v_r,v_spare);
     perform group_shift(v_tenant,p_shop_id,v_ids[j],v_ids[i],v_q,v_count);
     v_in[i]:=v_in[i]+v_q; v_in[j]:=v_in[j]-v_q; v_r:=v_r-v_q;
   end loop;
   if v_r>0 then v_found[i]:=v_r; v_foundsum:=v_foundsum+v_r; end if;
 end loop;
 for i in 1..n loop v_lost[i]:=greatest(v_now[i]+v_in[i]-v_cnt[i],0); v_missing:=v_missing+v_lost[i]; end loop;
 if coalesce(p_sold_base,0)>v_missing then
   raise exception 'DSB_INVALID_COUNT: only % are missing, not %',trim_scale(v_missing),trim_scale(p_sold_base);
 end if;
 v_left:=coalesce(p_sold_base,0);
 for i in 1..n loop v_q:=least(v_left,v_lost[i]); v_sellout[i]:=v_q; v_lost[i]:=v_lost[i]-v_q; v_left:=v_left-v_q; end loop;

 for i in 1..n loop
   insert into stock_count_lines(tenant_id,shop_id,stock_count_id,item_id,expected_qty,counted_qty,reason,client_id,damaged_qty,from_bill)
   values(v_tenant,p_shop_id,v_count,v_ids[i],v_now[i],v_cnt[i],case when v_lost[i]>0 then 'missing' when v_found[i]>0 then 'found' end,p_client_id||':line:'||i::text,v_lost[i],v_old[i])
   returning id into v_line;
   if v_lost[i]>0 or v_found[i]>0 then
     insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id)
     values(v_tenant,p_shop_id,v_ids[i],'ADJUSTMENT',v_count,v_found[i]-v_lost[i],'stock-count:'||v_line::text);
   end if;
 end loop;
 update group_counts set stock_count_id=v_count where tenant_id=v_tenant and shop_id=p_shop_id and group_item_id=p_group_id and stock_count_id is null and deleted_at is null;

 if coalesce(p_sold_base,0)>0 then
   -- As one summary sale, through Stock close: the pieces of each item, the money shared by pieces, the rest on the last one.
   v_left:=p_sold_base;
   for i in 1..n loop
     continue when v_sellout[i]<=0;
     v_left:=v_left-v_sellout[i];
     v_share:=case when v_left<=0 then p_sold_paise-v_paid else floor(p_sold_paise::numeric*v_sellout[i]/p_sold_base)::bigint end; v_paid:=v_paid+v_share;
     if v_share<=0 then raise exception 'DSB_INVALID_COUNT: the amount is too small for % pieces',trim_scale(p_sold_base); end if;
     v_lines:=v_lines||jsonb_build_array(jsonb_build_object('item_id',v_ids[i],'expected_base',v_cnt[i]+v_sellout[i],'counted_base',v_cnt[i],'amount_paise',v_share));
   end loop;
   perform set_config('dsb.group_count','on',true);
   v_close:=post_stock_close(p_shop_id,v_lines,v_note,p_client_id||':sold');
   perform set_config('dsb.group_count','',true);
   v_sale:=(v_close->>'saleInvoiceId')::uuid;
 end if;
 for i in 1..n loop
   if (select on_hand from stock_current where tenant_id=v_tenant and shop_id=p_shop_id and item_id=v_ids[i])<>v_cnt[i] then
     raise exception 'DSB_COUNT_NOT_REACHED: the count could not be reached; nothing was changed';
   end if;
 end loop;

 -- Counted now: what it has is its own again, once no other shop still has a guess for it.
 update items set left_group_id=null where tenant_id=v_tenant and left_group_id=p_group_id and id in (select v_ids[k] from generate_series(1,n) k where not v_old[k])
  and not group_split_open(v_tenant,p_group_id,id);

 select jsonb_build_object('stockCountId',v_count,'saleInvoiceId',v_sale,'lostBase',trim_scale((select sum(x) from unnest(v_lost) x))::text,
   'foundBase',trim_scale(v_foundsum)::text,'soldBase',trim_scale(coalesce(p_sold_base,0))::text,
   'items',jsonb_agg(jsonb_build_object('itemId',v_ids[k],'countedBase',trim_scale(v_cnt[k])::text,'lostBase',trim_scale(v_lost[k])::text,
     'foundBase',trim_scale(v_found[k])::text,'soldBase',trim_scale(v_sold[k]-v_in[k])::text) order by k))
  into v_out from generate_series(1,n) k;
 insert into financial_requests(tenant_id,shop_id,operation,request,result,client_id) values(v_tenant,p_shop_id,'group.count.v1',v_req,v_out,p_client_id);
 return v_out;
end $$;

-- Unchanged, except that pieces moving between the items of a group follow the rule of a sale: stock on hand only.
CREATE OR REPLACE FUNCTION public.apply_stock_movement()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_on_hand numeric; v_reserved numeric; v_allow_negative boolean;
begin
 insert into stock_current(tenant_id,shop_id,item_id,on_hand,reserved,updated_at)
 values(new.tenant_id,new.shop_id,new.item_id,new.qty_base,0,(extract(epoch from clock_timestamp())*1000)::bigint)
 on conflict(tenant_id,shop_id,item_id) do update
 set on_hand=stock_current.on_hand+excluded.on_hand,
     updated_at=(extract(epoch from clock_timestamp())*1000)::bigint
 returning on_hand,reserved into v_on_hand,v_reserved;

 if new.source_type in ('SALE','GROUP_SHIFT') and new.qty_base<=0 then
   -- Counter (and order hand-over) sales: stock on hand only; holds do not block. Holds that already expired
   -- are released on the way (no cron needed), as before.
   if v_reserved>0 and exists(select 1 from stock_reservations sr join orders o on o.id=sr.order_id
        where sr.shop_id=new.shop_id and sr.item_id=new.item_id and sr.released_at is null
          and o.reservation_expires_at<=clock_timestamp()) then
     perform order_expire_due(new.shop_id,200);
   end if;
   if v_on_hand < 0 then
     select allow_negative_stock into v_allow_negative from shops where id=new.shop_id;
     if not coalesce(v_allow_negative,false) then raise exception 'insufficient stock'; end if;
   end if;
   return new;
 end if;
 -- Every non-sale movement keeps the 0042 rule and message exactly.
 if new.qty_base <= 0 and v_on_hand < v_reserved then raise exception 'insufficient stock'; end if;
 return new;
end $function$;

-- From 0109, unchanged except the three places marked 0110: stock of a group is locked, checked and taken on its items.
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
 v_pack numeric; v_packs numeric[]:='{}'; v_groups uuid[]; v_lock uuid[]; v_part record;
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

 -- 0110: a group has no stock. Its items are locked with it, and checked together with any of them sold by name on this bill.
 select coalesce(array_agg(distinct q.g) filter (where q.g is not null),'{}') into v_groups
  from (select case when i.is_group then i.id else coalesce(i.group_id,i.left_group_id) end g from items i where i.tenant_id=v_tenant and i.id=any(v_item_ids)) q;
 v_lock:=v_item_ids;
 if v_groups<>'{}' then
   perform group_reopen_late(v_tenant,v_groups,to_timestamp(nullif(current_setting('dsb.sale_made_at',true),'')::numeric/1000));
   perform 1 from items where tenant_id=v_tenant and (group_id=any(v_groups) or left_group_id=any(v_groups)) order by id for share;
   select coalesce(array_agg(q.id),'{}') into v_lock from (
     select x id from unnest(v_item_ids) x where x<>all(v_groups)
     union select i.id from items i where i.tenant_id=v_tenant and (i.group_id=any(v_groups) or i.left_group_id=any(v_groups))) q;
 end if;
 -- Ensure every projection row exists, then lock all items in deterministic order (item lines only).
 for v_i in 1..coalesce(array_length(v_lock,1),0) loop
   insert into stock_current(tenant_id,shop_id,item_id,on_hand,reserved)
   values(v_tenant,p_shop_id,v_lock[v_i],0,0) on conflict do nothing;
 end loop;
 perform 1 from stock_current where tenant_id=v_tenant and shop_id=p_shop_id and item_id=any(v_lock) order by item_id for update;
 select allow_negative_stock into v_allow_negative from shops where id=p_shop_id and tenant_id=v_tenant;
 if not coalesce(v_allow_negative,false) then
   for v_i in 1..coalesce(array_length(v_item_ids,1),0) loop
     continue when exists(select 1 from items i where i.id=v_item_ids[v_i] and (i.is_group or coalesce(i.group_id,i.left_group_id) is not null));
     if not exists(select 1 from stock_current where tenant_id=v_tenant and shop_id=p_shop_id and item_id=v_item_ids[v_i] and on_hand>=v_required[v_i]) then
       raise exception 'insufficient stock';
     end if;
   end loop;
   if exists(select 1 from unnest(v_groups) g
      where coalesce((select sum(sc.on_hand) from items i join stock_current sc on sc.tenant_id=i.tenant_id and sc.shop_id=p_shop_id and sc.item_id=i.id
              where i.tenant_id=v_tenant and g in (i.group_id,i.left_group_id)),0)
           <(select sum(r.need) from unnest(v_item_ids,v_required) r(id,need) join items i on i.id=r.id where g in (i.id,i.group_id,i.left_group_id))) then
     raise exception 'insufficient stock';
   end if;
 end if;
 -- 0110: what is sold by name is made up first; the lines of a group come after and take what is left.
 if v_groups<>'{}' then perform group_cover(v_tenant,p_shop_id,v_item_ids,v_required,true,coalesce(p_business_date,shop_business_date(p_shop_id))); end if;

 v_seq:=next_doc_no(p_shop_id,'SALE');
 select coalesce(nullif(invoice_prefix,''),'INV') into v_prefix from shops where id=p_shop_id and tenant_id=v_tenant;
 v_doc:=v_prefix||'-'||lpad(v_seq::text,6,'0');
 insert into sale_invoices(tenant_id,shop_id,customer_id,doc_no,doc_seq,business_date,status,subtotal_paise,discount_paise,extra_charges_paise,round_off_paise,total_paise,notes,finalized_at,client_id,
   invoice_type,tax_paise,credit_limit_snapshot_paise,credit_outstanding_snapshot_paise,credit_override_by)
 values(v_tenant,p_shop_id,p_customer_id,v_doc,v_seq,coalesce(p_business_date,shop_business_date(p_shop_id)),'FINALIZED',v_subtotal,v_total_discount,coalesce(p_extra_charges_paise,0),v_round_off,v_total,p_notes,now(),p_client_id,
   v_invoice_type,v_tax_total,v_limit,v_outstanding,v_override_by)
 returning id into v_sale;

 for v_line,v_ord in select value,ordinality from jsonb_array_elements(p_lines) with ordinality
   order by exists(select 1 from unnest(v_groups) g where g::text=lower(value->>'item_id')),ordinality loop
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
   if v_item.is_group then  -- 0110: out of its items, each row naming this line
     for v_part in select t.item_id,t.qty,row_number() over (order by t.item_id) n from group_take(v_tenant,p_shop_id,v_item.id,v_base) t loop
       insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id,sale_line_id)
       values(v_tenant,p_shop_id,v_part.item_id,'SALE',v_sale,-v_part.qty,p_client_id||':stock:'||v_ord::text||':'||v_part.n::text,v_line_id);
     end loop;
   else
   insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id)
   values(v_tenant,p_shop_id,v_item.id,'SALE',v_sale,-v_base,p_client_id||':stock:'||v_ord::text);
   end if;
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

-- sp_sync_post_sale (0065, unchanged) for a phone that says when the sale was made. The time is no part of the request a retry is compared with.
create function sp_sync_post_sale_at(p_made_at bigint,p_device_id text,p_schema_version integer,p_shop_id uuid,p_customer_id uuid,p_business_date date,
 p_discount_paise bigint,p_extra_charges_paise bigint,p_client_id text,p_lines jsonb,p_payments jsonb,p_notes text,p_invoice_type text,p_credit_override boolean,
 p_expected_total_paise bigint) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_result jsonb;
begin
 if p_made_at is not null and p_made_at<=0 then raise exception 'invalid sale time'; end if;
 perform set_config('dsb.sale_made_at',coalesce(p_made_at::text,''),true);
 v_result:=sp_sync_post_sale(p_device_id,p_schema_version,p_shop_id,p_customer_id,p_business_date,p_discount_paise,p_extra_charges_paise,p_client_id,p_lines,p_payments,
   p_notes,p_invoice_type,p_credit_override,p_expected_total_paise);
 perform set_config('dsb.sale_made_at','',true);
 return v_result;
end $$;
revoke all on function sp_sync_post_sale_at(bigint,text,int,uuid,uuid,date,bigint,bigint,text,jsonb,jsonb,text,text,boolean,bigint) from public,anon;
grant execute on function sp_sync_post_sale_at(bigint,text,int,uuid,uuid,date,bigint,bigint,text,jsonb,jsonb,text,text,boolean,bigint) to authenticated;

-- Unchanged except the line marked 0110.
CREATE OR REPLACE FUNCTION public.c0_void_purchase_body(p_purchase_id uuid, p_client_id text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_bill purchase_bills%rowtype; v_line purchase_bill_items%rowtype;
begin
 if not has_perm('POST_PURCHASES') then raise exception 'not permitted'; end if;
 if p_client_id is null or btrim(p_client_id)='' then raise exception 'client_id required'; end if;
 select * into v_bill from purchase_bills where id=p_purchase_id and tenant_id=current_tenant_id() for update;
 if not found then raise exception 'purchase not found'; end if;
 if v_bill.status='VOID' then return v_bill.id; end if;
 perform phase3_assert_shop(v_bill.shop_id);
 perform group_lock(v_bill.tenant_id,v_bill.shop_id,array(select item_id from purchase_bill_items where purchase_bill_id=v_bill.id));  -- 0110
 for v_line in select * from purchase_bill_items where purchase_bill_id=v_bill.id and deleted_at is null loop
  insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id)
  values(v_bill.tenant_id,v_bill.shop_id,v_line.item_id,'PURCHASE_VOID',v_bill.id,-v_line.base_qty,p_client_id||':stock:'||v_line.line_no::text);
 end loop;
 update purchase_bills set status='VOID',voided_at=now() where id=v_bill.id;
 return v_bill.id;
end $function$;

-- From the body of void_sale, unchanged except for group lines.
CREATE OR REPLACE FUNCTION public.c0_void_sale_body(p_sale_id uuid, p_client_id text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_tenant uuid:=current_tenant_id(); v_sale sale_invoices%rowtype; v_line sale_invoice_items%rowtype; v_part record;
begin
 if not has_perm('VOID_SALES') then raise exception 'not permitted'; end if;
 if p_client_id is null or btrim(p_client_id)='' then raise exception 'client_id required'; end if;
 select * into v_sale from sale_invoices where id=p_sale_id and tenant_id=v_tenant for update;
 if not found then raise exception 'sale not found'; end if;
 if v_sale.status='VOID' then return v_sale.id; end if;
 perform phase3_assert_shop(v_sale.shop_id);
 -- 0110: a group line goes back to the items it was taken from.
 perform group_reopen(v_tenant,array(select id from sale_invoice_items where sale_invoice_id=v_sale.id));
 perform group_lock(v_tenant,v_sale.shop_id,array(select item_id from sale_invoice_items where sale_invoice_id=v_sale.id and item_id is not null));
 for v_part in select m.sale_line_id,m.item_id,-sum(m.qty_base) qty from stock_movements m join sale_invoice_items l on l.tenant_id=m.tenant_id and l.id=m.sale_line_id
   where m.tenant_id=v_tenant and l.sale_invoice_id=v_sale.id and m.source_type='SALE' group by 1,2 order by 2,1 loop
   insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id,sale_line_id)
   values(v_sale.tenant_id,v_sale.shop_id,v_part.item_id,'SALE_VOID',v_sale.id,v_part.qty,p_client_id||':stock:'||v_part.sale_line_id::text||':'||v_part.item_id::text,v_part.sale_line_id);
 end loop;
 for v_line in select * from sale_invoice_items where sale_invoice_id=v_sale.id and deleted_at is null and line_kind='item'
   and not exists(select 1 from stock_movements m where m.tenant_id=v_tenant and m.sale_line_id=sale_invoice_items.id) order by line_no loop
   insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id)
   values(v_sale.tenant_id,v_sale.shop_id,v_line.item_id,'SALE_VOID',v_sale.id,v_line.base_qty,p_client_id||':stock:'||v_line.line_no::text);
 end loop;
 update payment_allocations set status='VOID' where sale_invoice_id=v_sale.id and status='POSTED';
 update payments set status='VOID',voided_at=now() where source_sale_invoice_id=v_sale.id and status='POSTED';
 update sale_invoices set status='VOID',voided_at=now() where id=v_sale.id;
 return v_sale.id;
end $function$;

-- Unchanged except the places marked 0110.
CREATE OR REPLACE FUNCTION public.phase65_post_return_unlocked(p_return_type text, p_source_id uuid, p_business_date date, p_client_id text, p_lines jsonb, p_notes text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
 v_tenant uuid:=current_tenant_id(); v_type text:=upper(btrim(coalesce(p_return_type,''))); v_date date;
 v_existing_id uuid; v_existing_source uuid; v_existing_fingerprint text; v_fingerprint text;
 v_sale sale_invoices%rowtype; v_sale_line sale_invoice_items%rowtype; v_sale_return uuid;
 v_purchase purchase_bills%rowtype; v_purchase_line purchase_bill_items%rowtype; v_purchase_return uuid;
 v_line jsonb; v_ord bigint; v_qty numeric; v_base numeric; v_prior_base numeric; v_prior_amount bigint;
 v_cap bigint; v_amount bigint; v_total bigint:=0; v_disposition text; v_seq bigint; v_doc text;
 v_received bigint:=0; v_prior_refunds bigint:=0; v_refund bigint:=0; v_round bigint:=0; v_prior_total bigint; v_remaining bigint; v_part record; v_left numeric; v_n int;
begin
 if v_tenant is null then raise exception 'not authenticated'; end if;
 if v_type not in ('SALE','PURCHASE') then raise exception 'return type must be SALE or PURCHASE'; end if;
 if p_client_id is null or btrim(p_client_id)='' then raise exception 'client_id required'; end if;
 if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then raise exception 'return requires lines'; end if;

 perform pg_advisory_xact_lock(hashtextextended(v_tenant::text||':return-client:'||p_client_id,0));

 if v_type='SALE' then
   if not has_perm('POST_SALES') then raise exception 'not permitted'; end if;
   select id,sale_invoice_id,request_fingerprint into v_existing_id,v_existing_source,v_existing_fingerprint
   from sale_returns where tenant_id=v_tenant and client_id=p_client_id;
 else
   if not has_perm('POST_PURCHASES') then raise exception 'not permitted'; end if;
   select id,purchase_bill_id,request_fingerprint into v_existing_id,v_existing_source,v_existing_fingerprint
   from purchase_returns where tenant_id=v_tenant and client_id=p_client_id;
 end if;
 if v_existing_id is null then
   if exists(select 1 from sale_returns where tenant_id=v_tenant and client_id=p_client_id)
      or exists(select 1 from purchase_returns where tenant_id=v_tenant and client_id=p_client_id) then
     raise exception 'client_id already used for another return type';
   end if;
 end if;

 if v_type='SALE' then
   select * into v_sale from sale_invoices where id=p_source_id and tenant_id=v_tenant for update;
   if not found or v_sale.status<>'FINALIZED' then raise exception 'sale unavailable for return'; end if;
   perform phase3_assert_shop(v_sale.shop_id);
   v_date:=coalesce(p_business_date,shop_business_date(v_sale.shop_id));
 else
   select * into v_purchase from purchase_bills where id=p_source_id and tenant_id=v_tenant for update;
   if not found or v_purchase.status<>'POSTED' then raise exception 'purchase unavailable for return'; end if;
   perform phase3_assert_shop(v_purchase.shop_id);
   v_date:=coalesce(p_business_date,shop_business_date(v_purchase.shop_id));
 end if;
 v_fingerprint:=md5(jsonb_build_object('type',v_type,'source',p_source_id,'date',v_date,'lines',p_lines,'notes',p_notes)::text);
 if v_existing_id is not null then
   if v_existing_source<>p_source_id or v_existing_fingerprint<>v_fingerprint then
     raise exception 'client_id already used with different return payload';
   end if;
   return v_existing_id;
 end if;

 -- Serialize every return for the same source document. This protects both
 -- cumulative returned quantities and the paid-amount refund ceiling.
 perform pg_advisory_xact_lock(hashtextextended(v_tenant::text||':'||v_type||'-return:'||p_source_id::text,0));

 if v_type='SALE' then
   -- 0110: the stock rows of a group are locked together, in order, before the first of them changes.
   perform group_reopen(v_tenant,array(select (value->>'sale_invoice_item_id')::uuid from jsonb_array_elements(p_lines)));
   perform group_lock(v_tenant,v_sale.shop_id,array(select item_id from sale_invoice_items where sale_invoice_id=v_sale.id and item_id is not null));
   v_seq:=next_doc_no(v_sale.shop_id,'SALE_RETURN'); v_doc:='SR-'||lpad(v_seq::text,6,'0');
   insert into sale_returns(tenant_id,shop_id,sale_invoice_id,customer_id,doc_no,doc_seq,business_date,notes,request_fingerprint,client_id)
   values(v_tenant,v_sale.shop_id,v_sale.id,v_sale.customer_id,v_doc,v_seq,v_date,p_notes,v_fingerprint,p_client_id)
   returning id into v_sale_return;

   for v_line,v_ord in select value,ordinality from jsonb_array_elements(p_lines) with ordinality loop
     begin
       v_qty:=(v_line->>'qty')::numeric;
     exception when others then raise exception 'invalid return quantity'; end;
     v_disposition:=upper(btrim(coalesce(v_line->>'disposition','')));
     if v_qty<=0 or v_disposition not in ('RETURN_TO_SELLABLE','DAMAGED','EXPIRED','SUPPLIER_RETURN') then
       raise exception 'invalid sale return line';
     end if;
     select * into v_sale_line from sale_invoice_items
       where id=(v_line->>'sale_invoice_item_id')::uuid and tenant_id=v_tenant and sale_invoice_id=v_sale.id
       for update;
     if not found then raise exception 'sale line unavailable for return'; end if;
     v_base:=v_qty*v_sale_line.base_qty/v_sale_line.qty;
     select coalesce(sum(sri.base_qty),0),coalesce(sum(sri.amount_paise),0)
       into v_prior_base,v_prior_amount
     from sale_return_items sri join sale_returns sr on sr.tenant_id=sri.tenant_id and sr.id=sri.sale_return_id
     where sri.tenant_id=v_tenant and sri.sale_invoice_item_id=v_sale_line.id and sr.status in ('DRAFT','POSTED');
     if v_prior_base+v_base>v_sale_line.base_qty then raise exception 'sale return quantity exceeds sold quantity'; end if;
     v_cap:=phase65_sale_line_cap(v_sale_line.id);
     v_amount:=floor(v_cap::numeric*(v_prior_base+v_base)/v_sale_line.base_qty)::bigint-v_prior_amount;
     insert into sale_return_items(tenant_id,shop_id,sale_return_id,sale_invoice_item_id,item_id,line_no,
       item_name_snapshot,hsn_snapshot,tax_rate_bp_snapshot,unit_name_snapshot,unit_level,qty,base_qty,amount_paise,disposition,client_id)
     values(v_tenant,v_sale.shop_id,v_sale_return,v_sale_line.id,v_sale_line.item_id,v_ord,
       v_sale_line.item_name_snapshot,v_sale_line.hsn_snapshot,v_sale_line.tax_rate_bp_snapshot,
       v_sale_line.unit_name_snapshot,v_sale_line.unit_level,v_qty,v_base,v_amount,v_disposition,p_client_id||':line:'||v_ord::text);
     if v_disposition='RETURN_TO_SELLABLE' and exists(select 1 from stock_movements where tenant_id=v_tenant and sale_line_id=v_sale_line.id) then
       -- 0110: a group line comes back to the items it was taken from, first to the one that still has most of it out.
       v_left:=v_base; v_n:=0;
       for v_part in select m.item_id,-sum(m.qty_base) qty from stock_movements m where m.tenant_id=v_tenant and m.sale_line_id=v_sale_line.id
         group by 1 having sum(m.qty_base)<0 order by 2 desc,1 loop
         exit when v_left<=0;
         v_n:=v_n+1;
         insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id,sale_line_id)
         values(v_tenant,v_sale.shop_id,v_part.item_id,'SALE_RETURN',v_sale_return,least(v_left,v_part.qty),p_client_id||':stock:'||v_ord::text||':'||v_n::text,v_sale_line.id);
         v_left:=v_left-least(v_left,v_part.qty);
       end loop;
       if v_left>0 then raise exception 'sale return quantity exceeds sold quantity'; end if;
     elsif v_disposition='RETURN_TO_SELLABLE' then
       insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id)
       values(v_tenant,v_sale.shop_id,v_sale_line.item_id,'SALE_RETURN',v_sale_return,v_base,p_client_id||':stock:'||v_ord::text);
     end if;
     v_total:=v_total+v_amount;
   end loop;

   -- R0b (user decision 2026-10-02), rounded bills only: all returns of a bill together never exceed
   -- what was billed for its items (total - extra charges), and the return that completes the bill
   -- (every line fully returned, this one included) takes exactly what remains, i.e. it reverses the
   -- bill's round-off. A partial return carries item value, capped at what remains (a rounded-down
   -- bill's bigger item returned first cannot exceed the bill). A voided return frees its share.
   -- The adjustment is stored in round_off_paise; the bill's returns are serialized by the lock above.
   if v_sale.round_off_paise<>0 then
     select coalesce(sum(total_paise),0) into v_prior_total from sale_returns
       where tenant_id=v_tenant and sale_invoice_id=v_sale.id and status='POSTED' and id<>v_sale_return;
     v_remaining:=greatest(v_sale.total_paise-v_sale.extra_charges_paise-v_prior_total,0);
     if not exists(
     select 1 from sale_invoice_items li
     where li.tenant_id=v_tenant and li.sale_invoice_id=v_sale.id
       and li.base_qty>coalesce((select sum(sri.base_qty) from sale_return_items sri
         join sale_returns sr on sr.tenant_id=sri.tenant_id and sr.id=sri.sale_return_id
         where sri.tenant_id=v_tenant and sri.sale_invoice_item_id=li.id and sr.status in ('DRAFT','POSTED')),0))
     then
       v_round:=v_remaining-v_total;
     elsif v_total>v_remaining then
       v_round:=v_remaining-v_total;
     end if;
     v_total:=v_total+v_round;
   end if;

   select
     coalesce((select sum(pa.amount_paise) from payment_allocations pa join payments p on p.tenant_id=pa.tenant_id and p.id=pa.payment_id
       where pa.tenant_id=v_tenant and pa.sale_invoice_id=v_sale.id and pa.status='POSTED' and p.status='POSTED' and p.direction='in'),0)
     +coalesce((select sum(p.amount_paise) from payments p where p.tenant_id=v_tenant and p.source_sale_invoice_id=v_sale.id
       and p.kind='walkin' and p.status='POSTED' and p.direction='in'),0),
     coalesce((select sum(p.amount_paise) from payments p where p.tenant_id=v_tenant and p.source_sale_invoice_id=v_sale.id
       and p.status='POSTED' and p.direction='out'),0)
   into v_received,v_prior_refunds;
   v_refund:=least(v_total,greatest(v_received-v_prior_refunds,0));
   update sale_returns set status='POSTED',total_paise=v_total,round_off_paise=v_round,cash_refund_paise=v_refund,
     balance_credit_paise=v_total-v_refund,posted_at=clock_timestamp() where id=v_sale_return;
   if v_refund>0 then
     insert into payments(tenant_id,shop_id,kind,customer_id,party_id,source_sale_invoice_id,source_sale_return_id,
       business_date,amount_paise,direction,mode,reference,status,client_id)
     values(v_tenant,v_sale.shop_id,case when v_sale.customer_id is null then 'walkin' else 'customer' end,
       v_sale.customer_id,null,v_sale.id,v_sale_return,v_date,v_refund,'out','cash','Refund '||v_doc,'POSTED',p_client_id||':refund');
   end if;
   return v_sale_return;
 end if;

 perform group_lock(v_tenant,v_purchase.shop_id,array(select item_id from purchase_bill_items where purchase_bill_id=v_purchase.id));  -- 0110
 v_seq:=next_doc_no(v_purchase.shop_id,'PURCHASE_RETURN'); v_doc:='PR-'||lpad(v_seq::text,6,'0');
 insert into purchase_returns(tenant_id,shop_id,purchase_bill_id,party_id,doc_no,doc_seq,business_date,notes,request_fingerprint,client_id)
 values(v_tenant,v_purchase.shop_id,v_purchase.id,v_purchase.party_id,v_doc,v_seq,v_date,p_notes,v_fingerprint,p_client_id)
 returning id into v_purchase_return;

 for v_line,v_ord in select value,ordinality from jsonb_array_elements(p_lines) with ordinality loop
   begin
     v_qty:=(v_line->>'qty')::numeric;
   exception when others then raise exception 'invalid return quantity'; end;
   v_disposition:=upper(btrim(coalesce(v_line->>'disposition','')));
   if v_qty<=0 or v_disposition not in ('RETURN_TO_SELLABLE','DAMAGED','EXPIRED','SUPPLIER_RETURN') then
     raise exception 'invalid purchase return line';
   end if;
   select * into v_purchase_line from purchase_bill_items
     where id=(v_line->>'purchase_bill_item_id')::uuid and tenant_id=v_tenant and purchase_bill_id=v_purchase.id
     for update;
   if not found then raise exception 'purchase line unavailable for return'; end if;
   v_base:=v_qty*v_purchase_line.base_qty/v_purchase_line.qty;
   select coalesce(sum(pri.base_qty),0),coalesce(sum(pri.amount_paise),0)
     into v_prior_base,v_prior_amount
   from purchase_return_items pri join purchase_returns pr on pr.tenant_id=pri.tenant_id and pr.id=pri.purchase_return_id
   where pri.tenant_id=v_tenant and pri.purchase_bill_item_id=v_purchase_line.id and pr.status in ('DRAFT','POSTED');
   if v_prior_base+v_base>v_purchase_line.base_qty then raise exception 'purchase return quantity exceeds purchased quantity'; end if;
   v_cap:=phase65_purchase_line_cap(v_purchase_line.id);
   v_amount:=floor(v_cap::numeric*(v_prior_base+v_base)/v_purchase_line.base_qty)::bigint-v_prior_amount;
   insert into purchase_return_items(tenant_id,shop_id,purchase_return_id,purchase_bill_item_id,item_id,line_no,
     item_name_snapshot,hsn_snapshot,tax_rate_bp_snapshot,unit_name_snapshot,unit_level,qty,base_qty,amount_paise,disposition,client_id)
   values(v_tenant,v_purchase.shop_id,v_purchase_return,v_purchase_line.id,v_purchase_line.item_id,v_ord,
     v_purchase_line.item_name_snapshot,v_purchase_line.hsn_snapshot,v_purchase_line.tax_rate_bp_snapshot,
     v_purchase_line.unit_name_snapshot,v_purchase_line.unit_level,v_qty,v_base,v_amount,v_disposition,p_client_id||':line:'||v_ord::text);
   if v_disposition<>'RETURN_TO_SELLABLE' then
     insert into stock_current(tenant_id,shop_id,item_id,on_hand,reserved)
       values(v_tenant,v_purchase.shop_id,v_purchase_line.item_id,0,0) on conflict do nothing;
     perform 1 from stock_current where tenant_id=v_tenant and shop_id=v_purchase.shop_id and item_id=v_purchase_line.item_id for update;
     perform group_cover(v_tenant,v_purchase.shop_id,array[v_purchase_line.item_id],array[v_base],false,v_date);  -- 0110
     if not exists(select 1 from stock_current where tenant_id=v_tenant and shop_id=v_purchase.shop_id
       and item_id=v_purchase_line.item_id and available>=v_base) then raise exception 'insufficient stock for purchase return'; end if;
     insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id)
       values(v_tenant,v_purchase.shop_id,v_purchase_line.item_id,'PURCHASE_RETURN',v_purchase_return,-v_base,p_client_id||':stock:'||v_ord::text);
   end if;
   v_total:=v_total+v_amount;
 end loop;

 -- billextras (mirrors the sale R0b block above), rounded purchase bills only: all returns of a bill together
 -- never exceed what was billed for its items (total - extra charges); the return that completes the bill
 -- (every line fully returned, this one included) takes exactly what remains, i.e. it reverses the bill's
 -- round-off. A partial return carries item value, capped at what remains. A voided return frees its share.
 if v_purchase.round_off_paise<>0 then
   select coalesce(sum(total_paise),0) into v_prior_total from purchase_returns
     where tenant_id=v_tenant and purchase_bill_id=v_purchase.id and status='POSTED' and id<>v_purchase_return;
   v_remaining:=greatest(v_purchase.total_paise-v_purchase.extra_charges_paise-v_prior_total,0);
   if not exists(
   select 1 from purchase_bill_items li
   where li.tenant_id=v_tenant and li.purchase_bill_id=v_purchase.id
     and li.base_qty>coalesce((select sum(pri.base_qty) from purchase_return_items pri
       join purchase_returns pr on pr.tenant_id=pri.tenant_id and pr.id=pri.purchase_return_id
       where pri.tenant_id=v_tenant and pri.purchase_bill_item_id=li.id and pr.status in ('DRAFT','POSTED')),0))
   then
     v_round:=v_remaining-v_total;
   elsif v_total>v_remaining then
     v_round:=v_remaining-v_total;
   end if;
   v_total:=v_total+v_round;
 end if;
 update purchase_returns set status='POSTED',total_paise=v_total,round_off_paise=v_round,posted_at=clock_timestamp() where id=v_purchase_return;
 return v_purchase_return;
end
$function$;

-- Unchanged except the places marked 0110.
CREATE OR REPLACE FUNCTION public.c0_void_return_body(p_return_type text, p_return_id uuid, p_client_id text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_tenant uuid:=current_tenant_id(); v_type text:=upper(btrim(coalesce(p_return_type,'')));
 v_sr sale_returns%rowtype; v_pr purchase_returns%rowtype; v_move record; v_available numeric;
begin
 if p_client_id is null or btrim(p_client_id)='' then raise exception 'client_id required'; end if;
 if v_type='SALE' then
   if not has_perm('VOID_SALES') then raise exception 'not permitted'; end if;
   select * into v_sr from sale_returns where id=p_return_id and tenant_id=v_tenant for update;
   if not found then raise exception 'sale return not found'; end if;
   if v_sr.status='VOID' then return v_sr.id; end if;
   perform group_reopen(v_tenant,array(select sale_line_id from stock_movements where tenant_id=v_tenant and source_id=v_sr.id and source_type='SALE_RETURN'));  -- 0110
   perform group_lock(v_tenant,v_sr.shop_id,array(select item_id from stock_movements where tenant_id=v_tenant and source_id=v_sr.id and source_type='SALE_RETURN'));
   for v_move in select item_id,sale_line_id,sum(qty_base) qty from stock_movements  -- 0110: per bill line of a group
     where tenant_id=v_tenant and source_id=v_sr.id and source_type='SALE_RETURN' group by item_id,sale_line_id order by item_id,sale_line_id loop
     insert into stock_current(tenant_id,shop_id,item_id,on_hand,reserved)
       values(v_tenant,v_sr.shop_id,v_move.item_id,0,0) on conflict do nothing;
     perform group_cover(v_tenant,v_sr.shop_id,array[v_move.item_id],array[v_move.qty],false);  -- 0110
     select available into v_available from stock_current
       where tenant_id=v_tenant and shop_id=v_sr.shop_id and item_id=v_move.item_id for update;
     if v_available<v_move.qty then raise exception 'insufficient stock to void sale return'; end if;
     insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id,sale_line_id)
       values(v_tenant,v_sr.shop_id,v_move.item_id,'SALE_RETURN_VOID',v_sr.id,-v_move.qty,p_client_id||':stock:'||v_move.item_id::text||coalesce(':'||v_move.sale_line_id::text,''),v_move.sale_line_id);
   end loop;
   update sale_returns set status='VOID',voided_at=clock_timestamp() where id=v_sr.id;
   update payments set status='VOID',voided_at=clock_timestamp()
     where tenant_id=v_tenant and source_sale_return_id=v_sr.id and status='POSTED';
   return v_sr.id;
 elsif v_type='PURCHASE' then
   if not has_perm('POST_PURCHASES') then raise exception 'not permitted'; end if;
   select * into v_pr from purchase_returns where id=p_return_id and tenant_id=v_tenant for update;
   if not found then raise exception 'purchase return not found'; end if;
   if v_pr.status='VOID' then return v_pr.id; end if;
   perform group_lock(v_tenant,v_pr.shop_id,array(select item_id from stock_movements where tenant_id=v_tenant and source_id=v_pr.id and source_type='PURCHASE_RETURN'));  -- 0110
   for v_move in select item_id,sum(qty_base) qty from stock_movements
     where tenant_id=v_tenant and source_id=v_pr.id and source_type='PURCHASE_RETURN' group by item_id order by item_id loop
     insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id)
       values(v_tenant,v_pr.shop_id,v_move.item_id,'PURCHASE_RETURN_VOID',v_pr.id,-v_move.qty,p_client_id||':stock:'||v_move.item_id::text);
   end loop;
   update purchase_returns set status='VOID',voided_at=clock_timestamp() where id=v_pr.id;
   return v_pr.id;
 end if;
 raise exception 'return type must be SALE or PURCHASE';
end
$function$;

-- Unchanged except the lock on the stock rows and the line marked 0110.
CREATE OR REPLACE FUNCTION public.post_repack(p_shop_id uuid, p_bulk_item_id uuid, p_bulk_qty_base numeric, p_packed_item_id uuid, p_packed_qty_base numeric, p_note text, p_client_id text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_tenant uuid; v_id uuid; v_on_hand numeric; v_known boolean; v_tz text; v_date date;
 v_kraw numeric; v_unk numeric; v_est numeric; v_cl numeric; v_total numeric;
begin
 if not has_perm('POST_PURCHASES') then raise exception 'not permitted'; end if;
 if p_client_id is null or char_length(p_client_id) not between 1 and 100 then raise exception 'invalid client id'; end if;
 v_tenant:=phase3_assert_shop(p_shop_id);
 -- Idempotent replay: the same client id returns the posted repack (only if it is the same request).
 select id into v_id from repacks where tenant_id=v_tenant and client_id=p_client_id;
 if found then
   if exists(select 1 from repacks where id=v_id and (shop_id,bulk_item_id,bulk_qty_base,packed_item_id,packed_qty_base)
             is distinct from (p_shop_id,p_bulk_item_id,p_bulk_qty_base::numeric(18,6),p_packed_item_id,p_packed_qty_base::numeric(18,6)))
   then raise exception 'DSB_REPACK_CLIENT_ID_REUSED: this repack id was used for a different repack'; end if;
   return v_id;
 end if;
 if p_bulk_qty_base is null or p_bulk_qty_base<=0 or p_packed_qty_base is null or p_packed_qty_base<=0
   or p_bulk_qty_base<>p_bulk_qty_base::numeric(18,6) or p_packed_qty_base<>p_packed_qty_base::numeric(18,6)
 then raise exception 'DSB_REPACK_QTY: enter quantities above 0'; end if;
 if p_bulk_item_id is not distinct from p_packed_item_id then raise exception 'DSB_REPACK_SAME_ITEM: pick a different packed item'; end if;
 if (select count(*) from items where tenant_id=v_tenant and id in (p_bulk_item_id,p_packed_item_id) and deleted_at is null and is_active)<>2
 then raise exception 'item not found'; end if;
 -- Serialise stock changes of the bulk item so two repacks (or a repack and a sale check) cannot both pass.
 perform 1 from items where tenant_id=v_tenant and id=p_bulk_item_id for update;
 -- 0101: also take the stock rows sales lock (same rows, item_id order, as post_sale): a sale in flight finishes
 -- before the FIFO read, so the snapshot never costs layers that sale already used (and no oversell).
 insert into stock_current(tenant_id,shop_id,item_id,on_hand,reserved)
  select v_tenant,p_shop_id,x,0,0 from unnest(array[p_bulk_item_id,p_packed_item_id]) x on conflict do nothing;
 perform group_lock(v_tenant,p_shop_id,array[p_bulk_item_id,p_packed_item_id]);
 perform group_cover(v_tenant,p_shop_id,array[p_bulk_item_id],array[p_bulk_qty_base],false);  -- 0110: after the rows of its group were locked
 select coalesce(sum(qty_base),0) into v_on_hand from stock_movements
  where tenant_id=v_tenant and shop_id=p_shop_id and item_id=p_bulk_item_id and deleted_at is null;
 if v_on_hand<p_bulk_qty_base then
   raise exception 'DSB_REPACK_STOCK: only % of the bulk item in stock',trim(trailing '.' from trim(trailing '0' from v_on_hand::text));
 end if;
 -- 0101: FIFO cost of exactly the bulk this repack uses up (the oldest layers left after every earlier sale,
 -- return, count and repack), the same layers the profit report consumes. Stock with no known cost is estimated
 -- at the last known layer cost (as the profit report estimates); with no known layer at all, cost_last; else unknown.
 select t.known_raw,t.unknown_qty,t.est_unit into v_kraw,v_unk,v_est
  from fifo_take_cost(v_tenant,p_shop_id,p_bulk_item_id,p_bulk_qty_base) t;
 if v_unk=0 then v_total:=v_kraw;
 elsif v_est is not null then v_total:=v_kraw+v_unk*v_est;
 else
   select ip.price_paise::numeric/case ip.unit_level when 1 then coalesce(i.conv1,1)*coalesce(i.conv2,1) when 2 then coalesce(i.conv2,1) else 1 end
    into v_cl
    from item_prices ip join items i on i.tenant_id=ip.tenant_id and i.id=ip.item_id
    where ip.tenant_id=v_tenant and ip.item_id=p_bulk_item_id and ip.kind='cost_last' and ip.deleted_at is null
      and ip.effective_from<=clock_timestamp() and (ip.effective_to is null or ip.effective_to>clock_timestamp())
      and (ip.shop_id=p_shop_id or ip.shop_id is null)
    order by (ip.shop_id=p_shop_id) desc,ip.effective_from desc,ip.id desc limit 1;
   v_total:=case when v_cl is null then null else v_kraw+v_unk*v_cl end;
 end if;
 v_known:=v_total is not null; v_total:=coalesce(v_total,0);
 v_tz:=coalesce((select timezone from shops where id=p_shop_id),'Asia/Kolkata');
 v_date:=(clock_timestamp() at time zone v_tz)::date;
 insert into repacks(tenant_id,shop_id,business_date,bulk_item_id,bulk_qty_base,packed_item_id,packed_qty_base,
   bulk_unit_cost,packed_unit_cost,cost_total_paise,cost_known,note,client_id)
 values(v_tenant,p_shop_id,v_date,p_bulk_item_id,p_bulk_qty_base,p_packed_item_id,p_packed_qty_base,
   round(v_total/p_bulk_qty_base,6),round(v_total/p_packed_qty_base,6),round(v_total)::bigint,v_known,
   nullif(trim(p_note),''),p_client_id)
 returning id into v_id;
 insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id) values
  (v_tenant,p_shop_id,p_bulk_item_id,'REPACK_OUT',v_id,-p_bulk_qty_base,p_client_id||':out'),
  (v_tenant,p_shop_id,p_packed_item_id,'REPACK_IN',v_id,p_packed_qty_base,p_client_id||':in');
 return v_id;
end $function$;

-- Unchanged except the line marked 0110.
CREATE OR REPLACE FUNCTION public.edit_purchase_bill(p_original_id uuid, p_client_id text, p_bill jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
 v_tenant uuid:=current_tenant_id(); v_req uuid; v_client text; v_shop uuid; v_request jsonb; v_prev jsonb;
 v_orig purchase_bills%rowtype; v_new purchase_bills%rowtype; v_post jsonb; v_bill jsonb; v_type text; v_party uuid;
 v_live bigint; v_left bigint; v_take bigint; v_carried bigint:=0; v_alloc payment_allocations%rowtype; v_n int:=0;
 v_item record; v_result jsonb; v_given_date date; v_on numeric; v_res numeric;
begin
 if v_tenant is null then raise exception 'not authenticated'; end if;
 if coalesce("current_role"(),'') not in ('owner','manager') or not has_perm('POST_PURCHASES') then
   raise exception 'not permitted';
 end if;
 v_req:=c1_assert_request_uuid(p_client_id);
 if p_client_id<>v_req::text then raise exception 'DSB_INVALID_REQUEST_ID: client_id must be a lower-case request UUID'; end if;
 v_client:=v_req::text;
 if p_bill is null or jsonb_typeof(p_bill)<>'object' then raise exception 'DSB_INVALID_PURCHASE: bill required'; end if;
 select shop_id into v_shop from purchase_bills where tenant_id=v_tenant and id=p_original_id;
 if v_shop is null then raise exception 'purchase not found'; end if;
 perform phase3_assert_shop(v_shop);
 v_request:=jsonb_build_object('originalId',p_original_id,'bill',p_bill);

 perform dsb_lock_shop_finance(v_tenant,v_shop);
 perform dsb_lock_request(v_tenant,'purchase.edit.v1',v_client);
 v_prev:=dsb_request_result(v_tenant,v_shop,'purchase.edit.v1',v_client,v_request);
 if v_prev is not null then return v_prev; end if;
 if exists(select 1 from purchase_bills where tenant_id=v_tenant and client_id=v_client)
    or exists(select 1 from financial_requests where tenant_id=v_tenant and client_id=v_client
              and operation in ('purchase.post.v2','purchase.edit.v1')) then
   raise exception 'DSB_PAYLOAD_MISMATCH: client_id already used for a different purchase';
 end if;

 select * into v_orig from purchase_bills where tenant_id=v_tenant and id=p_original_id for update;
 if v_orig.status<>'POSTED' or v_orig.replaced_by_id is not null then
   raise exception 'DSB_EDIT_BILL_VOID: this bill is void or was already edited; open the current bill';
 end if;
 if exists(select 1 from purchase_returns where tenant_id=v_tenant and purchase_bill_id=v_orig.id and status='POSTED') then
   raise exception 'DSB_EDIT_BILL_HAS_RETURNS: this bill has supplier returns; void those returns first';
 end if;

 v_type:=coalesce(p_bill->>'payment_type','credit');
 v_party:=nullif(p_bill->>'party_id','')::uuid;
 v_given_date:=nullif(p_bill->>'business_date','')::date;
 select coalesce(sum(amount_paise),0) into v_live from payment_allocations
  where tenant_id=v_tenant and purchase_bill_id=v_orig.id and status='POSTED';
 -- An edit never creates or voids a payment. A paid (cash/UPI) bill whose payment is no longer assigned to it
 -- (released or voided) is corrected as Credit; otherwise the payment type stays as posted.
 if v_orig.payment_type<>'credit' and v_live=0 then
   if v_type<>'credit' then
     raise exception 'DSB_EDIT_PAYMENT_GONE: this bill''s payment was released or voided; save the corrected bill as Credit and record any payment separately';
   end if;
 elsif v_type<>v_orig.payment_type then
   raise exception 'DSB_EDIT_PAYMENT_TYPE_CHANGED: an edit keeps the payment type (%); record or void supplier payments separately',v_orig.payment_type;
 end if;
 if v_live>0 then
   if v_party is distinct from v_orig.party_id then
     raise exception 'DSB_EDIT_SUPPLIER_HAS_PAYMENTS: a payment is assigned to this bill, so its supplier cannot change; void the bill and enter it again';
   end if;
   if coalesce(v_given_date,shop_business_date(v_shop))>shop_business_date(v_shop) then
     raise exception 'DSB_FUTURE_DATE: a bill with a payment cannot be dated after today';
   end if;
 end if;
 -- Posted as credit (no new payment); a carried payment settles it and its type is restored below.
 v_bill:=jsonb_set(p_bill,'{payment_type}','"credit"');

 -- 1. The corrected bill, through the normal v2 path (validation, totals, round-off, stock in).
 v_post:=post_purchase_v2(v_shop,v_client,v_bill);
 select * into v_new from purchase_bills where tenant_id=v_tenant and id=(v_post->>'billId')::uuid for update;
 if v_new.client_id<>v_client or v_new.shop_id<>v_shop then
   raise exception 'DSB_PAYLOAD_MISMATCH: client_id already used for a different purchase';
 end if;
 perform set_config('dsb.bill_edit',v_new.id::text,true);
 update purchase_bills set edited_from_id=v_orig.id,payment_type=v_type where id=v_new.id;

 -- 2. Carry live allocations (oldest first) from the original to the new bill.
 v_left:=v_new.total_paise;
 for v_alloc in select * from payment_allocations where tenant_id=v_tenant and purchase_bill_id=v_orig.id and status='POSTED'
                order by created_at,id for update loop
   update payment_allocations set status='VOID' where id=v_alloc.id;
   v_take:=least(v_alloc.amount_paise,v_left);
   if v_take>0 then
     v_n:=v_n+1;
     -- Never backdated: as-of reports keep the day the payment was first assigned (or the new bill's date).
     insert into payment_allocations(tenant_id,payment_id,doc_type,purchase_bill_id,amount_paise,client_id,effective_date)
     values(v_tenant,v_alloc.payment_id,'PURCHASE',v_new.id,v_take,'purchase.edit.v1:'||v_client||':alloc:'||v_n::text,
       greatest(v_alloc.effective_date,v_new.business_date));
     v_left:=v_left-v_take;
     v_carried:=v_carried+v_take;
   end if;
 end loop;

 -- 3. Stock: removing the original's quantities must not take any item below what is available.
 -- (The stock trigger refuses any reversal that leaves an item below what is available.) An item that was
 -- already below zero before the edit gets its own code: its stock must be counted first.
 for v_item in select l.item_id,max(l.item_name_snapshot) as name,sum(l.base_qty) as qty,
                 coalesce((select sum(n.base_qty) from purchase_bill_items n where n.tenant_id=v_tenant
                   and n.purchase_bill_id=v_new.id and n.item_id=l.item_id),0) as new_qty
               from purchase_bill_items l
               where l.tenant_id=v_tenant and l.purchase_bill_id=v_orig.id and l.deleted_at is null group by l.item_id loop
   perform group_cover(v_tenant,v_shop,array[v_item.item_id],array[v_item.qty],false);  -- 0110
   select on_hand,reserved into v_on,v_res from stock_current where tenant_id=v_tenant and shop_id=v_shop and item_id=v_item.item_id;
   if found and v_on-v_item.qty<v_res then
     if v_on-v_item.new_qty<v_res then
       raise exception 'DSB_EDIT_STOCK_NEGATIVE: % stock is already below zero; count its stock, then edit the bill',v_item.name;
     end if;
     raise exception 'DSB_EDIT_STOCK_CONSUMED: % was already sold or used, so the original quantity cannot be taken back',v_item.name;
   end if;
 end loop;

 -- 4. Void the original (stock reversal from its immutable lines; returns guard re-checks).
 perform void_purchase(v_orig.id,'purchase.edit.v1:'||v_client);
 perform set_config('dsb.bill_edit',v_orig.id::text,true);
 update purchase_bills set replaced_by_id=v_new.id where id=v_orig.id;
 perform set_config('dsb.bill_edit','',true);

 v_result:=jsonb_build_object('billId',v_new.id,'originalBillId',v_orig.id,'paymentId',v_post->'paymentId',
   'carriedPaise',v_carried::text,'totalPaise',v_post->>'totalPaise','roundOffPaise',v_post->>'roundOffPaise',
   'businessDate',v_post->>'businessDate');
 insert into financial_requests(tenant_id,shop_id,operation,request,result,client_id)
 values(v_tenant,v_shop,'purchase.edit.v1',v_request,v_result,v_client);
 return v_result;
end $function$;

-- From 0108, unchanged except the three places marked 0110: a line may say what was left before the delivery.
CREATE OR REPLACE FUNCTION public.post_purchase_v2(p_shop_id uuid, p_client_id text, p_bill jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
 v_tenant uuid; v_req uuid; v_client text; v_request jsonb; v_prev jsonb;
 v_party uuid; v_bill_no text; v_date date; v_given_date date; v_discount bigint; v_type text; v_notes text; v_expected bigint; v_round_given bigint; v_round bigint; v_before numeric;
 v_left jsonb:='[]'::jsonb; v_lines jsonb:='[]'::jsonb; v_charges jsonb:='[]'::jsonb; v_images jsonb:='[]'::jsonb;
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
   -- 0110: what was on the shelf before this delivery, in the smallest unit (kept, never booked here).
   if jsonb_typeof(v_e->'left_before') in ('number','string') then
     if (v_e->>'left_before')!~'^[0-9]{1,12}([.][0-9]{1,6})?$' or (v_e ? 'left_at' and coalesce(v_e->>'left_at','')!~'^[0-9]{1,15}$') then
       raise exception 'DSB_INVALID_COUNT: line %: the count before the delivery is a number, zero or more',v_o;
     end if;
     v_left:=v_left||jsonb_build_array(jsonb_build_array(lower(v_e->>'item_id'),round((v_e->>'left_before')::numeric,6)::text,(v_e->>'left_at')::bigint));
   end if;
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
   'lines',v_lines,'charges',v_charges,'images',v_images)
   ||case when v_left='[]'::jsonb then '{}'::jsonb else jsonb_build_object('leftBefore',v_left) end;  -- 0110: only when sent, as pack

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

 -- 0110: the counts. One per item; the time is the phone's, never later than now.
 insert into group_counts(tenant_id,shop_id,item_id,group_item_id,purchase_bill_id,counted_qty,counted_at,client_id)
 select v_tenant,p_shop_id,i.id,coalesce(i.group_id,i.left_group_id),v_bill,(c.value->>1)::numeric,
   least(coalesce(to_timestamp((c.value->>2)::numeric/1000),now()),now()),v_client||':left:'||i.id::text
 from (select distinct on (value->>0) value from jsonb_array_elements(v_left) with ordinality order by value->>0,ordinality) c
 join items i on i.id=(c.value->>0)::uuid and i.tenant_id=v_tenant;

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
end $function$;

-- Unchanged except the blocks marked 0110; a line may say how many to take off instead of how many are left.
CREATE OR REPLACE FUNCTION public.create_stock_count(p_shop_id uuid, p_business_date date, p_lines jsonb, p_notes text, p_client_id text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_tenant uuid; v_id uuid; v_existing uuid; v_line jsonb; v_item uuid; v_counted numeric; v_expected numeric; v_off numeric;
begin
 if not has_perm('COUNT_STOCK') then raise exception 'not permitted'; end if;
 v_tenant:=phase3_assert_shop(p_shop_id);
 if p_client_id is null or btrim(p_client_id)='' then raise exception 'client_id required'; end if;
 select id into v_existing from stock_counts where tenant_id=v_tenant and client_id=p_client_id;
 if v_existing is not null then return v_existing; end if;
 if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then raise exception 'stock count requires lines'; end if;
 -- 0110: a group has no stock, and one item of it cannot be counted alone: which of them the bills took is not known.
 for v_line in select value from jsonb_array_elements(p_lines) loop
   if exists(select 1 from items where tenant_id=v_tenant and id=(v_line->>'item_id')::uuid and is_group) then
     raise exception 'DSB_GROUP_STOCK: a billing group has no stock; count its items in Stock Manager';
   end if;
   if (coalesce(v_line->>'reason','') in ('','physical count','found extra') or v_line->>'taken_off' is null)
      and exists(select 1 from items where tenant_id=v_tenant and id=(v_line->>'item_id')::uuid and coalesce(group_id,left_group_id) is not null) then
     raise exception 'DSB_GROUP_MEMBER: this item is billed in a group; count the whole group in Stock Manager, or say how many to take off';
   end if;
 end loop;
 insert into stock_counts(tenant_id,shop_id,business_date,notes,client_id)
 values(v_tenant,p_shop_id,coalesce(p_business_date,current_date),p_notes,p_client_id) returning id into v_id;
 for v_line in select value from jsonb_array_elements(p_lines) loop
   v_item:=(v_line->>'item_id')::uuid; v_counted:=(v_line->>'counted_qty')::numeric; v_off:=(v_line->>'taken_off')::numeric;
   if (v_off is null)=(v_counted is null) or coalesce(v_off,1)<=0 or v_counted<0 or not exists(select 1 from items where tenant_id=v_tenant and id=v_item and deleted_at is null) then raise exception 'invalid stock count line'; end if;
   select coalesce(qty_base,0) into v_expected from stock_current where tenant_id=v_tenant and shop_id=p_shop_id and item_id=v_item;
   -- 0110: '3 damaged' of an item whose own stock is a guess. The others give what it does not have.
   if v_off is not null then
     perform group_lock(v_tenant,p_shop_id,array[v_item]);
     perform group_cover(v_tenant,p_shop_id,array[v_item],array[v_off],false);
     select on_hand-reserved,on_hand into v_counted,v_expected from stock_current where tenant_id=v_tenant and shop_id=p_shop_id and item_id=v_item;
     if v_counted<v_off then
       raise exception 'DSB_INVALID_COUNT: only % are in stock, not %',trim_scale(v_counted),trim_scale(v_off);
     end if;
     v_counted:=v_expected-v_off;
   end if;
   insert into stock_count_lines(tenant_id,shop_id,stock_count_id,item_id,expected_qty,counted_qty,reason,client_id)
   values(v_tenant,p_shop_id,v_id,v_item,coalesce(v_expected,0),v_counted,nullif(v_line->>'reason',''),p_client_id||':'||v_item::text);
 end loop;
 return v_id;
end $function$;

-- Unchanged except the line marked 0110.
CREATE OR REPLACE FUNCTION public.post_stock_count(p_stock_count_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_tenant uuid:=current_tenant_id(); v_count stock_counts%rowtype; v_line stock_count_lines%rowtype; v_now numeric;
begin
 if not has_perm('COUNT_STOCK') then raise exception 'not permitted'; end if;
 select * into v_count from stock_counts where id=p_stock_count_id and tenant_id=v_tenant for update;
 if not found or v_count.status<>'DRAFT' then raise exception 'stock count unavailable'; end if;
 perform group_lock(v_tenant,v_count.shop_id,array(select item_id from stock_count_lines where stock_count_id=v_count.id));  -- 0110
 for v_line in select * from stock_count_lines where stock_count_id=v_count.id order by item_id loop
   -- Sales use the same projection row lock. Creating a missing zero row first
   -- closes the no-row race and makes count-vs-sale serialization deterministic.
   insert into stock_current(tenant_id,shop_id,item_id,on_hand,reserved)
   values(v_tenant,v_count.shop_id,v_line.item_id,0,0) on conflict do nothing;
   select qty_base into v_now from stock_current
   where tenant_id=v_tenant and shop_id=v_count.shop_id and item_id=v_line.item_id for update;
   if v_now<>v_line.expected_qty then raise exception 'stock changed since count was captured; recount required'; end if;
   if v_line.variance_qty<>0 then
     insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id)
     values(v_tenant,v_count.shop_id,v_line.item_id,'ADJUSTMENT',v_count.id,v_line.variance_qty,'stock-count:'||v_line.id::text);
   end if;
 end loop;
 update stock_counts set status='POSTED',posted_at=clock_timestamp() where id=v_count.id;
end $function$;

-- Unchanged except the check marked 0110.
CREATE OR REPLACE FUNCTION public.create_item_v2(p_item_id uuid, p_client_id text, p_item jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
 v_tenant uuid:=current_tenant_id(); v_req uuid; v_name text; v_sku text; v_u1 text; v_u2 text; v_u3 text;
 v_c1 numeric; v_c2 numeric; v_tax integer; v_row items%rowtype; v_n int;
begin
 if v_tenant is null then raise exception 'not authenticated'; end if;
 if coalesce("current_role"(),'') not in ('owner','manager') or not has_perm('MANAGE_MASTER_DATA') then
   raise exception 'not permitted';
 end if;
 v_req:=c1_assert_request_uuid(p_client_id);
 if p_client_id<>v_req::text then raise exception 'DSB_INVALID_REQUEST_ID: client_id must be a lower-case request UUID'; end if;
 if p_item_id is null then raise exception 'DSB_INVALID_ITEM: item id required'; end if;
 if p_item is null or jsonb_typeof(p_item)<>'object' then raise exception 'DSB_INVALID_ITEM: item required'; end if;
 v_name:=btrim(coalesce(p_item->>'name',''));
 v_sku:=nullif(btrim(coalesce(p_item->>'sku','')),'');
 v_u1:=btrim(coalesce(p_item->>'unit1',''));
 v_u2:=nullif(btrim(coalesce(p_item->>'unit2','')),'');
 v_u3:=nullif(btrim(coalesce(p_item->>'unit3','')),'');
 begin
   v_c1:=nullif(p_item->>'conv1','')::numeric;
   v_c2:=nullif(p_item->>'conv2','')::numeric;
   v_tax:=coalesce(nullif(p_item->>'tax_rate_bp','')::integer,0);
 exception when others then
   raise exception 'DSB_INVALID_ITEM: conversions and GST must be numbers';
 end;
 if char_length(v_name) not between 1 and 120 then raise exception 'DSB_INVALID_ITEM: item name required (1-120 characters)'; end if;
 if char_length(v_u1) not between 1 and 30 or char_length(coalesce(v_u2,'')) >30 or char_length(coalesce(v_u3,''))>30 then
   raise exception 'DSB_INVALID_ITEM: big unit required (units up to 30 characters)';
 end if;
 if v_sku is not null and char_length(v_sku)>64 then raise exception 'DSB_INVALID_ITEM: SKU up to 64 characters'; end if;
 if (v_u2 is null)<>(v_c1 is null) or (v_c1 is not null and v_c1<=0) then
   raise exception 'DSB_INVALID_ITEM: small unit and small units per big go together (more than zero)';
 end if;
 if (v_u3 is null)<>(v_c2 is null) or (v_c2 is not null and v_c2<=0) or (v_u3 is not null and v_u2 is null) then
   raise exception 'DSB_INVALID_ITEM: piece unit needs the small unit and pieces per small (more than zero)';
 end if;
 if v_tax<0 or v_tax>10000 then raise exception 'DSB_INVALID_ITEM: GST from 0 to 100%%'; end if;

 perform pg_advisory_xact_lock(hashtextextended('dsb:item-create:'||v_tenant::text||':'||p_client_id,0));
 perform pg_advisory_xact_lock(hashtextextended('dsb:item-name:'||v_tenant::text||':'||lower(v_name),0));

 -- Replay of this client id: the same item, or a mismatch (never a second item).
 select * into v_row from items where tenant_id=v_tenant and client_id=p_client_id;
 if found then
   -- Keyed by id only: the item may have been edited since (rename, GST); it is still this request's item.
   if v_row.id=p_item_id then
     return jsonb_build_object('itemId',v_row.id,'requestedItemId',p_item_id,'created',false,'mapped',false);
   end if;
   raise exception 'DSB_PAYLOAD_MISMATCH: client_id already used for a different item';
 end if;
 if exists(select 1 from items where id=p_item_id) then
   raise exception 'DSB_PAYLOAD_MISMATCH: item id already used';
 end if;

 -- Same name: map only to exactly one item with the same units (and SKU when given); else refuse visibly.
 select count(*) into v_n from items where tenant_id=v_tenant and deleted_at is null and is_active
   and lower(btrim(name))=lower(v_name);
 if v_n>0 then
   select * into v_row from items where tenant_id=v_tenant and deleted_at is null and is_active
     and lower(btrim(name))=lower(v_name) order by created_at,id limit 1;
   if v_row.is_group then  -- 0110: a group cannot be bought or counted, so it never stands in for an item
     raise exception 'DSB_ITEM_NAME_TAKEN: an item called % already exists as a billing group; use another name',v_row.name;
   end if;
   if v_n=1 and v_row.unit1=v_u1 and v_row.unit2 is not distinct from v_u2 and v_row.unit3 is not distinct from v_u3
      and v_row.conv1 is not distinct from v_c1 and v_row.conv2 is not distinct from v_c2
      and (v_sku is null or v_row.sku is not distinct from v_sku) then
     return jsonb_build_object('itemId',v_row.id,'requestedItemId',p_item_id,'created',false,'mapped',true,
       'name',v_row.name);
   end if;
   raise exception 'DSB_ITEM_NAME_TAKEN: an item called % already exists with different units; pick that item or use another name',v_row.name;
 end if;
 if v_sku is not null and exists(select 1 from items where tenant_id=v_tenant and sku=v_sku) then
   raise exception 'DSB_ITEM_SKU_TAKEN: SKU % is already used by another item',v_sku;
 end if;

 insert into items(id,tenant_id,name,sku,unit1,unit2,unit3,conv1,conv2,tax_rate_bp,client_id)
 values(p_item_id,v_tenant,v_name,v_sku,v_u1,v_u2,v_u3,v_c1,v_c2,v_tax,p_client_id);
 return jsonb_build_object('itemId',p_item_id,'requestedItemId',p_item_id,'created',true,'mapped',false);
end $function$;

-- Unchanged except the two places marked 0110.
CREATE OR REPLACE FUNCTION public.post_stock_close(p_shop_id uuid, p_lines jsonb, p_notes text, p_client_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
 v_tenant uuid; v_role text:="current_role"(); v_existing stock_counts%rowtype; v_count uuid; v_sale uuid:=null;
 v_date date; v_line jsonb; v_ord bigint; v_item items%rowtype; v_ids uuid[]:='{}';
 v_expected numeric; v_counted numeric; v_damaged numeric; v_amount bigint; v_now numeric; v_sold numeric; v_adj numeric;
 v_level int; v_factor numeric; v_qty numeric; v_price bigint; v_gross bigint; v_line_id uuid;
 v_seq bigint; v_prefix text; v_doc text; v_subtotal bigint:=0; v_discount bigint:=0; v_total bigint:=0; v_sale_line int:=0;
begin
 if not has_perm('COUNT_STOCK') or not has_perm('POST_SALES') or coalesce(v_role,'') not in ('owner','manager') then
   raise exception 'not permitted';
 end if;
 v_tenant:=phase3_assert_shop(p_shop_id);
 if p_client_id is null or btrim(p_client_id)='' then raise exception 'client_id required'; end if;
 select * into v_existing from stock_counts where tenant_id=v_tenant and client_id=p_client_id;
 if found then
   return jsonb_build_object('stockCountId',v_existing.id,'saleInvoiceId',v_existing.sale_invoice_id);
 end if;
 if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then
   raise exception 'DSB_STOCK_CLOSE_INVALID: a stock close needs at least one item';
 end if;
 perform dsb_lock_shop_finance(v_tenant,p_shop_id);
 v_date:=shop_business_date(p_shop_id);

 -- Validate every line and lock its stock row (item order, as post_sale) before writing anything.
 for v_line in select value from jsonb_array_elements(p_lines) loop
   if jsonb_typeof(v_line->'item_id')<>'string' or jsonb_typeof(v_line->'expected_base')<>'number'
      or jsonb_typeof(v_line->'counted_base')<>'number' or jsonb_typeof(coalesce(v_line->'damaged_base','0'::jsonb))<>'number'
      or jsonb_typeof(v_line->'amount_paise')<>'number' or (v_line->>'amount_paise')!~'^[0-9]+$' then
     raise exception 'DSB_STOCK_CLOSE_INVALID: invalid stock close line';
   end if;
   if (v_line->>'item_id')::uuid=any(v_ids) then raise exception 'DSB_STOCK_CLOSE_INVALID: an item appears twice'; end if;
   if (v_line->>'counted_base')::numeric<0 or coalesce((v_line->>'damaged_base')::numeric,0)<0 then
     raise exception 'DSB_STOCK_CLOSE_INVALID: counted and damaged cannot be negative';
   end if;
   if not exists(select 1 from items where id=(v_line->>'item_id')::uuid and tenant_id=v_tenant
      and (deleted_at is null or coalesce(current_setting('dsb.group_count',true),'')='on')) then  -- 0110: an archived item may still be in its group's count
     raise exception 'item not in tenant';
   end if;
   -- 0110: what a group's bills took would be sold here once more.
   if coalesce(current_setting('dsb.group_count',true),'')<>'on'
      and exists(select 1 from items where id=(v_line->>'item_id')::uuid and tenant_id=v_tenant and (is_group or coalesce(group_id,left_group_id) is not null)) then
     raise exception 'DSB_GROUP_MEMBER: an item of a billing group, or one that left it and was not counted since, is counted in Stock Manager';
   end if;
   v_ids:=array_append(v_ids,(v_line->>'item_id')::uuid);
 end loop;
 for v_ord in 1..array_length(v_ids,1) loop
   insert into stock_current(tenant_id,shop_id,item_id,on_hand,reserved) values(v_tenant,p_shop_id,v_ids[v_ord],0,0) on conflict do nothing;
 end loop;
 perform 1 from stock_current where tenant_id=v_tenant and shop_id=p_shop_id and item_id=any(v_ids) order by item_id for update;

 insert into stock_counts(tenant_id,shop_id,business_date,status,notes,posted_at,client_id,kind)
 values(v_tenant,p_shop_id,v_date,'POSTED',nullif(btrim(coalesce(p_notes,'')),''),clock_timestamp(),p_client_id,'close')
 returning id into v_count;

 for v_line,v_ord in select value,ordinality from jsonb_array_elements(p_lines) with ordinality loop
   v_expected:=(v_line->>'expected_base')::numeric; v_counted:=(v_line->>'counted_base')::numeric;
   v_damaged:=coalesce((v_line->>'damaged_base')::numeric,0); v_amount:=(v_line->>'amount_paise')::bigint;
   select on_hand into v_now from stock_current where tenant_id=v_tenant and shop_id=p_shop_id and item_id=(v_line->>'item_id')::uuid;
   if v_now<>v_expected then
     raise exception 'DSB_STOCK_CHANGED: stock changed since the count was shown (now %, shown %); recount',v_now,v_expected;
   end if;
   if v_damaged>greatest(v_expected-v_counted,0) then
     raise exception 'DSB_STOCK_CLOSE_INVALID: damaged is more than the shelf is short (system %, counted %)',v_expected,v_counted;
   end if;
   v_sold:=v_expected-v_counted-v_damaged; if v_sold<0 then v_sold:=0; end if;
   if (v_sold>0 and v_amount<=0) or (v_sold=0 and v_amount<>0) then
     raise exception 'DSB_STOCK_CLOSE_INVALID: sold stock needs an amount, and an amount needs sold stock';
   end if;
   v_adj:=v_counted-v_expected+v_sold;
   insert into stock_count_lines(tenant_id,shop_id,stock_count_id,item_id,expected_qty,counted_qty,reason,client_id,
     sold_qty,damaged_qty,amount_paise,amount_estimated)
   values(v_tenant,p_shop_id,v_count,(v_line->>'item_id')::uuid,v_expected,v_counted,
     case when v_adj>0 then 'found' when v_adj<0 then 'damaged' end,p_client_id||':line:'||v_ord::text,
     v_sold,v_damaged,v_amount,coalesce((v_line->>'estimated')::boolean,false))
   returning id into v_line_id;
   if v_adj<>0 then
     insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id)
     values(v_tenant,p_shop_id,(v_line->>'item_id')::uuid,'ADJUSTMENT',v_count,v_adj,'stock-close:'||v_line_id::text);
   end if;
 end loop;

 -- One summary sale for everything sold, each line in the item's smallest unit at exactly the owner's amount:
 -- price = ceil(amount/qty), line discount = gross − amount (subtotal = Σ line_total + discount holds).
 -- Totals first (a finalized invoice is immutable), then the header, then the lines.
 for v_line in select to_jsonb(l) from stock_count_lines l where l.stock_count_id=v_count and l.sold_qty>0 order by l.client_id loop
   select * into v_item from items where id=(v_line->>'item_id')::uuid and tenant_id=v_tenant;
   v_level:=case when v_item.unit3 is not null then 3 when v_item.unit2 is not null then 2 else 1 end;
   v_factor:=case v_level when 1 then coalesce(v_item.conv1,1)*coalesce(v_item.conv2,1) when 2 then coalesce(v_item.conv2,1) else 1 end;
   v_qty:=(v_line->>'sold_qty')::numeric/v_factor; v_amount:=(v_line->>'amount_paise')::bigint;
   v_price:=ceil(v_amount/v_qty)::bigint; v_gross:=round(v_qty*v_price)::bigint;
   v_subtotal:=v_subtotal+v_gross; v_discount:=v_discount+(v_gross-v_amount); v_total:=v_total+v_amount;
 end loop;
 if v_total>0 then
   -- Its own series (CLOSE-), never a tax-invoice number: the GST invoice series stays gap-free.
   v_seq:=next_doc_no(p_shop_id,'STOCK_CLOSE');
   v_doc:='CLOSE-'||lpad(v_seq::text,6,'0');
   insert into sale_invoices(tenant_id,shop_id,customer_id,doc_no,doc_seq,business_date,status,subtotal_paise,discount_paise,
     extra_charges_paise,round_off_paise,total_paise,notes,finalized_at,client_id,invoice_type,tax_paise,summary_kind)
   values(v_tenant,p_shop_id,null,v_doc,v_seq,v_date,'FINALIZED',v_subtotal,v_discount,0,0,v_total,'Stock close: sales before billing',now(),
     p_client_id||':sale','gst_included',0,'stock_close')
   returning id into v_sale;
   for v_line in select to_jsonb(l) from stock_count_lines l where l.stock_count_id=v_count and l.sold_qty>0 order by l.client_id loop
     select * into v_item from items where id=(v_line->>'item_id')::uuid and tenant_id=v_tenant;
     v_level:=case when v_item.unit3 is not null then 3 when v_item.unit2 is not null then 2 else 1 end;
     v_factor:=case v_level when 1 then coalesce(v_item.conv1,1)*coalesce(v_item.conv2,1) when 2 then coalesce(v_item.conv2,1) else 1 end;
     v_qty:=(v_line->>'sold_qty')::numeric/v_factor; v_amount:=(v_line->>'amount_paise')::bigint;
     v_price:=ceil(v_amount/v_qty)::bigint; v_gross:=round(v_qty*v_price)::bigint; v_sale_line:=v_sale_line+1;
     insert into sale_invoice_items(tenant_id,shop_id,sale_invoice_id,item_id,line_no,item_name_snapshot,hsn_snapshot,tax_rate_bp_snapshot,
       unit_name_snapshot,conv1_snapshot,conv2_snapshot,unit_level,entry_mode,is_big_unit,qty,base_qty,price_kind,unit_price_paise,
       discount_paise,line_total_paise,client_id,price_source,list_price_snapshot_paise,overridden_by,tax_paise)
     values(v_tenant,p_shop_id,v_sale,v_item.id,v_sale_line,v_item.name,v_item.hsn,v_item.tax_rate_bp,
       case v_level when 1 then v_item.unit1 when 2 then v_item.unit2 else v_item.unit3 end,v_item.conv1,v_item.conv2,v_level,
       case v_level when 1 then 'big' when 2 then 'small' else 'piece' end,v_level=1,v_qty,(v_line->>'sold_qty')::numeric,'retail',
       v_price,v_gross-v_amount,v_amount,p_client_id||':sale:line:'||v_sale_line::text,'manual',
       sp_list_price(v_tenant,p_shop_id,v_item.id,'retail',v_level),auth.uid(),0);
     insert into stock_movements(tenant_id,shop_id,item_id,source_type,source_id,qty_base,client_id)
     values(v_tenant,p_shop_id,v_item.id,'SALE',v_sale,-(v_line->>'sold_qty')::numeric,p_client_id||':sale:stock:'||v_sale_line::text);
   end loop;
   update stock_counts set sale_invoice_id=v_sale where id=v_count;
 end if;
 return jsonb_build_object('stockCountId',v_count,'saleInvoiceId',v_sale,'totalPaise',v_total);
exception when unique_violation then
 select * into v_existing from stock_counts where tenant_id=v_tenant and client_id=p_client_id;
 if found then return jsonb_build_object('stockCountId',v_existing.id,'saleInvoiceId',v_existing.sale_invoice_id); end if;
 raise;
end $function$;

-- What an item was bought, sold, moved and lost for, in FIFO order. From 0101, with the bills of a group read from the movements on its items, the
-- pieces that moved between them ('X', to other, on the day of the bill they moved for), and what each count correction is for stock_loss_net (adj; pool:
-- the group counted). Items that ever swapped pieces are one comp: their events come in one order, so that a piece can take its cost along.
drop function fifo_events(uuid,uuid,date,date,uuid);

CREATE OR REPLACE FUNCTION public.fifo_events(p_tenant uuid, p_shop_id uuid, p_from date, p_to date, p_items uuid[])
 RETURNS TABLE(item_id uuid, d date, ko integer, ts timestamp with time zone, line_no integer, oid uuid, kind text, qty numeric, unit numeric, known boolean, wanted boolean, first_unit numeric, adj text, pool uuid, other uuid, comp uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare
 v_tz text:=coalesce((select s.timezone from shops s where s.id=p_shop_id and s.tenant_id=p_tenant),'Asia/Kolkata');
begin
 return query
  with pl0 as (
   select pbi.id,pbi.item_id,pbi.purchase_bill_id,pbi.line_no,pbi.line_total_paise,pbi.base_qty,pbi.created_at,
          b.business_date,b.extra_charges_paise,greatest(b.subtotal_paise-b.discount_paise,0) net,
          sum(pbi.line_total_paise) over (partition by pbi.purchase_bill_id) lt_sum,
          row_number() over (partition by pbi.purchase_bill_id order by pbi.line_no desc) rn_last
   from purchase_bill_items pbi join purchase_bills b on b.tenant_id=pbi.tenant_id and b.id=pbi.purchase_bill_id
   where pbi.tenant_id=p_tenant and pbi.shop_id=p_shop_id and b.status='POSTED' and b.business_date<=p_to and pbi.base_qty>0
  ), pl1 as (  -- bill discount and extra charges are spread over the lines by line total: floor, remainder on the last line
   select pl0.*,
     case when lt_sum>0 then floor(line_total_paise::numeric*net/lt_sum) else 0 end dshare,
     case when lt_sum>0 then floor(line_total_paise::numeric*extra_charges_paise/lt_sum) else 0 end eshare
   from pl0
  ), purchase_layers as (
   select pl1.item_id,pl1.business_date d,pl1.created_at ts,pl1.line_no,pl1.id oid,pl1.base_qty qty,
     ((case when pl1.lt_sum=0 then 0
            when pl1.rn_last=1 then pl1.net-(sum(pl1.dshare) over (partition by pl1.purchase_bill_id)-pl1.dshare)
            else pl1.dshare end)
      +(case when pl1.rn_last=1 then pl1.extra_charges_paise-(sum(pl1.eshare) over (partition by pl1.purchase_bill_id)-pl1.eshare)
             else pl1.eshare end))::numeric/pl1.base_qty unit,
     true known
   from pl1
  ), repack_layers as (  -- K11: packed stock in at the cost snapshot taken when the repack was posted
   select r.packed_item_id item_id,r.business_date d,sm.created_at ts,0 line_no,sm.id oid,sm.qty_base qty,
          r.packed_unit_cost unit,r.cost_known known
   from repacks r join stock_movements sm on sm.tenant_id=r.tenant_id and sm.source_type='REPACK_IN' and sm.source_id=r.id
   where r.tenant_id=p_tenant and r.shop_id=p_shop_id and r.business_date<=p_to
  ), linked as (  -- 0110
   select distinct sm.item_id from stock_movements sm where sm.tenant_id=p_tenant and sm.shop_id=p_shop_id and sm.source_type='GROUP_SHIFT'
 ), first_unit as (
   select distinct on (item_id) item_id,unit from (select item_id,d,ts,line_no,oid,unit from purchase_layers
     union all select item_id,d,ts,line_no,oid,unit from repack_layers where known) fl order by item_id,d,ts,line_no,oid
  ), returned_lines as (
   select sri.sale_invoice_item_id line_id
   from sale_return_items sri join sale_returns sr on sr.tenant_id=sri.tenant_id and sr.id=sri.sale_return_id
   where sri.tenant_id=p_tenant and sri.shop_id=p_shop_id and sr.status='POSTED' and sr.business_date between p_from and p_to
  ), ev as (
   select item_id,d,0 ko,ts,line_no,oid,'L' kind,qty,unit,known,false wanted,null::text adj,null::uuid pool,null::uuid other from purchase_layers
   union all
   select item_id,d,0,ts,line_no,oid,'L',qty,unit,known,false,null,null,null from repack_layers
   union all
   select sm.item_id,coalesce(sm.shift_date,(sm.created_at at time zone v_tz)::date),1,sm.created_at,-1,sm.id,'X',-sm.qty_base,0::numeric,true,false,null,null,sm.shift_item_id
   from stock_movements sm where sm.tenant_id=p_tenant and sm.shop_id=p_shop_id and sm.source_type='GROUP_SHIFT' and sm.qty_base<0
     and coalesce(sm.shift_date,(sm.created_at at time zone v_tz)::date)<=p_to
   union all
   select r.bulk_item_id,r.business_date,1,sm.created_at,0,sm.id,'O',-sm.qty_base,0::numeric,true,false,null,null,null
   from repacks r join stock_movements sm on sm.tenant_id=r.tenant_id and sm.source_type='REPACK_OUT' and sm.source_id=r.id
   where r.tenant_id=p_tenant and r.shop_id=p_shop_id and r.business_date<=p_to
   union all
   select sm.item_id,(sm.created_at at time zone v_tz)::date,0,sm.created_at,0,sm.id,'L',sm.qty_base,0::numeric,false,false,
     case when cl.id is not null then 'found' end,coalesce(cl.group_item_id,sm.item_id),null
   from stock_movements sm left join stock_count_lines cl on cl.stock_count_id=sm.source_id and cl.item_id=sm.item_id
   where sm.tenant_id=p_tenant and sm.shop_id=p_shop_id and sm.source_type='ADJUSTMENT' and sm.qty_base>0
     and (sm.created_at at time zone v_tz)::date<=p_to
   union all
   select sii.item_id,si.business_date,1,sii.created_at,sii.line_no,sii.id,'S',sii.base_qty,0::numeric,true,
          (si.business_date between p_from and p_to or sii.id in (select line_id from returned_lines)),null,null,null
   from sale_invoice_items sii join sale_invoices si on si.tenant_id=sii.tenant_id and si.id=sii.sale_invoice_id
   left join items gi on gi.id=sii.item_id
   where sii.tenant_id=p_tenant and sii.shop_id=p_shop_id and si.status='FINALIZED' and si.business_date<=p_to and sii.base_qty>0
     and not coalesce(gi.is_group,false)
   union all  -- 0110: a group line, from the items it was taken from
   select sm.item_id,si.business_date,1,sii.created_at,sii.line_no,sii.id,'S',-sm.qty_base,0::numeric,true,
          (si.business_date between p_from and p_to or sii.id in (select line_id from returned_lines)),null,sii.item_id,null
   from stock_movements sm join sale_invoice_items sii on sii.tenant_id=sm.tenant_id and sii.id=sm.sale_line_id
   join sale_invoices si on si.tenant_id=sii.tenant_id and si.id=sii.sale_invoice_id
   where sm.tenant_id=p_tenant and sm.shop_id=p_shop_id and sm.sale_line_id is not null and sm.source_type='SALE' and si.status='FINALIZED' and si.business_date<=p_to
   union all
   select pri.item_id,pr.business_date,1,pri.created_at,0,pri.id,'O',pri.base_qty,0::numeric,true,false,null,null,null
   from purchase_return_items pri join purchase_returns pr on pr.tenant_id=pri.tenant_id and pr.id=pri.purchase_return_id
   where pri.tenant_id=p_tenant and pri.shop_id=p_shop_id and pr.status='POSTED' and pr.business_date<=p_to and pri.base_qty>0
   union all
   select sm.item_id,(sm.created_at at time zone v_tz)::date,1,sm.created_at,0,sm.id,'O',-sm.qty_base,0::numeric,true,false,
     case when cl.id is not null then case when cl.reason='entry mistake' then 'mistake' when cl.reason in ('damaged','expired','theft / loss') then 'loss' else 'short' end end,coalesce(cl.group_item_id,sm.item_id),null
   from stock_movements sm left join stock_count_lines cl on cl.stock_count_id=sm.source_id and cl.item_id=sm.item_id
   where sm.tenant_id=p_tenant and sm.shop_id=p_shop_id and sm.source_type='ADJUSTMENT' and sm.qty_base<0
     and (sm.created_at at time zone v_tz)::date<=p_to
  )
  select ev.item_id,ev.d,ev.ko::int,ev.ts,ev.line_no::int,ev.oid,ev.kind::text,ev.qty::numeric,ev.unit::numeric,
         ev.known,ev.wanted,fu.unit::numeric first_unit,ev.adj,ev.pool,ev.other,case when k.item_id is null then ev.item_id else '00000000-0000-0000-0000-000000000000' end comp
  from ev left join first_unit fu on fu.item_id=ev.item_id left join linked k on k.item_id=ev.item_id
  where p_items is null or ev.item_id=any(p_items)
  order by comp,ev.d,ev.ko,ev.ts,ev.line_no,ev.oid,ev.item_id;
end $function$;

-- What every sold line of the period cost, from the pieces really taken (a group line: one row per item it was taken from). 0110: linked items are
-- replayed together, and a moved piece goes on with what it cost where it came from; so every rupee bought is in a sale, a loss or the stock left,
-- also after an old bill is corrected. pool: the group of such a line. New rows: kinds 'loss', 'short', 'mistake' and 'found', all of them up to the end of the period, for stock_loss_net; and with
-- p_take one of kind 'take': what the next p_take pieces of p_items[1] cost (est_unit: per piece without a known cost, null if there is no guess).
-- A 'found' row has est_unit when the item had been bought before. Pieces counted short are first the ones a count had found (their cost is not known),
-- the newest first: undoing a typing mistake must not throw away what the real pieces cost.
drop function profit_line_costs(uuid,uuid,date,date);
create function profit_line_costs(p_tenant uuid,p_shop_id uuid,p_from date,p_to date,p_items uuid[] default null,p_take numeric default null)
returns table(line_id uuid,item_id uuid,d date,qty numeric,known_cost bigint,est_qty numeric,est_cost bigint,unknown_qty numeric,kind text,ts timestamptz,pool uuid,
 known_raw numeric,est_unit numeric)
language plpgsql stable security definer set search_path=public as $$
#variable_conflict use_column
declare
 e record; v_comp uuid; v_i int; v_t int; v_h int; n int:=0; ids uuid[]:='{}';
 l_qty numeric[]:='{}'; l_unit numeric[]:='{}'; l_known boolean[]:='{}'; l_next int[]:='{}'; l_found boolean[]:='{}'; v_f int[];  -- the pieces, in queues; unit of a piece of unknown cost: a guess it brought along
 -- per item; the item at hand (ids[v_i]) is kept in the c_ variables, which is what most of the time goes into
 i_head int[]:='{}'; i_tail int[]:='{}'; i_last numeric[]:='{}'; i_first numeric[]:='{}'; i_cum numeric[]:='{}'; i_booked bigint[]:='{}';
 c_item uuid; c_head int; c_tail int; c_last numeric; c_first numeric; c_cum numeric; c_booked bigint;
 v_line_known bigint; v_need numeric; v_took numeric; v_known_raw numeric; v_unk_q numeric; v_carry_q numeric; v_carry numeric; v_unit numeric; v_rest numeric;
begin
 for e in
  select f.item_id,f.d,f.ts,f.oid,f.kind,f.qty,f.unit,f.known,f.wanted,f.first_unit,f.adj,f.pool,f.other,f.comp
   from fifo_events(p_tenant,p_shop_id,p_from,p_to,p_items) f
  union all select p_items[1],null,null,null,'T',p_take,0,true,true,null,null,null,null,null where p_take is not null
 loop
  if e.kind<>'T' and e.comp is distinct from v_comp then
   v_comp:=e.comp; v_i:=null; c_item:=null; n:=0; ids:='{}'; l_qty:='{}'; l_unit:='{}'; l_known:='{}'; l_next:='{}'; l_found:='{}';
  end if;
  if v_i is null or c_item is distinct from e.item_id then  -- a typed line has no item
   if v_i is not null then i_head[v_i]:=c_head; i_tail[v_i]:=c_tail; i_last[v_i]:=c_last; i_first[v_i]:=c_first; i_cum[v_i]:=c_cum; i_booked[v_i]:=c_booked; end if;
   v_i:=array_position(ids,e.item_id); c_item:=e.item_id;
   if v_i is null then v_i:=coalesce(array_length(ids,1),0)+1; ids[v_i]:=c_item; c_head:=0; c_tail:=0; c_last:=null; c_first:=null; c_cum:=0; c_booked:=0;
   else c_head:=i_head[v_i]; c_tail:=i_tail[v_i]; c_last:=i_last[v_i]; c_first:=i_first[v_i]; c_cum:=i_cum[v_i]; c_booked:=i_booked[v_i]; end if;
   c_first:=coalesce(c_first,e.first_unit);
  end if;

  if e.kind='L' then
   n:=n+1; l_qty[n]:=e.qty; l_unit[n]:=case when e.known then e.unit end; l_known[n]:=e.known; l_next[n]:=0; l_found[n]:=e.adj is not null;
   if c_head=0 then c_head:=n; else l_next[c_tail]:=n; end if;
   c_tail:=n;
   if e.known then c_last:=e.unit; end if;
   if e.adj='found' then
    line_id:=e.oid; item_id:=e.item_id; d:=e.d; qty:=e.qty; known_cost:=0; est_qty:=0; est_cost:=0; unknown_qty:=0; kind:='found'; ts:=e.ts; pool:=e.pool; known_raw:=0; est_unit:=c_last;
    return next;
   end if;
   continue;
  end if;

  if e.kind='X' then
   v_t:=array_position(ids,e.other);
   if v_t is null then
    v_t:=array_length(ids,1)+1; ids[v_t]:=e.other; i_head[v_t]:=0; i_tail[v_t]:=0; i_last[v_t]:=null; i_first[v_t]:=null; i_cum[v_t]:=0; i_booked[v_t]:=0;
   end if;
  end if;
  v_need:=e.qty; v_known_raw:=0; v_unk_q:=0; v_carry_q:=0; v_carry:=0;
  if e.adj in ('short','mistake') then
   v_f:='{}'; v_h:=c_head;
   while v_h>0 loop if l_found[v_h] then v_f:=v_h||v_f; end if; v_h:=l_next[v_h]; end loop;
   foreach v_h in array v_f loop
    v_took:=least(v_need,l_qty[v_h]); l_qty[v_h]:=l_qty[v_h]-v_took; v_need:=v_need-v_took;
    if l_unit[v_h] is null then v_unk_q:=v_unk_q+v_took; else v_carry_q:=v_carry_q+v_took; v_carry:=v_carry+v_took*l_unit[v_h]; end if;
   end loop;
  end if;
  while c_head>0 and l_qty[c_head]=0 loop c_head:=l_next[c_head]; end loop;
  while v_need>0 and (c_head>0 or e.kind='X') loop
   v_h:=c_head;
   if v_h=0 then v_took:=v_need;  -- not there by the books: it goes over without a cost
   else v_took:=least(v_need,l_qty[v_h]); end if;
   if e.kind='X' then
    n:=n+1; l_qty[n]:=v_took; l_known[n]:=v_h>0 and l_known[v_h]; l_next[n]:=0; l_found[n]:=v_h>0 and l_found[v_h];
    l_unit[n]:=coalesce(case when v_h>0 then l_unit[v_h] end,c_last,c_first);
    if i_head[v_t]=0 then i_head[v_t]:=n; else l_next[i_tail[v_t]]:=n; end if;
    i_tail[v_t]:=n;
    if i_last[v_t] is null and l_known[n] then i_last[v_t]:=l_unit[n]; end if;
   elsif l_known[v_h] then v_known_raw:=v_known_raw+v_took*l_unit[v_h];
   elsif l_unit[v_h] is null then v_unk_q:=v_unk_q+v_took;
   else v_carry_q:=v_carry_q+v_took; v_carry:=v_carry+v_took*l_unit[v_h]; end if;
   v_need:=v_need-v_took;
   if v_h>0 then
    l_qty[v_h]:=l_qty[v_h]-v_took;
    while c_head>0 and l_qty[c_head]=0 loop c_head:=l_next[c_head]; end loop;
   end if;
  end loop;

  if e.kind='S' then
   -- Round the RUNNING exact cost, not each line: lines then add up to the exact cost within half a paisa
   -- instead of losing up to half a paisa on every line (3 pieces costing 10.03 sold one by one: 3.34+3.34+3.35).
   c_cum:=c_cum+v_known_raw; v_line_known:=round(c_cum)::bigint-c_booked; c_booked:=c_booked+v_line_known;
  else v_line_known:=round(v_known_raw)::bigint; end if;
  if (e.kind='S' and e.wanted) or e.adj is not null or e.kind='T' then
   v_rest:=v_unk_q+v_need; v_unit:=coalesce(c_last,c_first);
   line_id:=e.oid; item_id:=e.item_id; d:=e.d; qty:=e.qty; known_cost:=v_line_known; known_raw:=v_known_raw; ts:=e.ts; pool:=e.pool;
   kind:=case e.kind when 'S' then 'sale' when 'T' then 'take' else e.adj end;
   est_qty:=v_carry_q+case when v_unit is null then 0 else v_rest end;
   est_cost:=round(v_carry+case when v_unit is null then 0 else v_rest*v_unit end)::bigint;
   unknown_qty:=case when v_unit is null then v_rest else 0 end;
   est_unit:=case when v_carry_q=0 then v_unit when unknown_qty=0 then (v_carry+case when v_unit is null then 0 else v_rest*v_unit end)/(v_carry_q+v_rest) end;
   return next;
  end if;
 end loop;
end $$;

-- What the next p_qty pieces of an item cost, for a repack. From 0101; now the same replay as the report's, with the items it swapped pieces with.
create or replace function fifo_take_cost(p_tenant uuid,p_shop_id uuid,p_item uuid,p_qty numeric)
returns table(known_raw numeric,unknown_qty numeric,est_unit numeric)
language plpgsql stable security definer set search_path=public as $$
declare
 v_today date:=(clock_timestamp() at time zone coalesce((select s.timezone from shops s where s.id=p_shop_id and s.tenant_id=p_tenant),'Asia/Kolkata'))::date;
 v_items uuid[];
begin
 with recursive near(id) as (select p_item
  union select sm.shift_item_id from near join stock_movements sm on sm.tenant_id=p_tenant and sm.shop_id=p_shop_id and sm.item_id=near.id and sm.source_type='GROUP_SHIFT')
 select array_agg(id order by id<>p_item) into v_items from near;
 return query select c.known_raw,c.est_qty+c.unknown_qty,c.est_unit
  from profit_line_costs(p_tenant,p_shop_id,v_today,v_today,v_items,p_qty) c where c.kind='take';
end $$;

-- Losses and finds in time order. A find takes back the newest open losses, at what each cost, and no more: counting short one month and finding it
-- the next adds up to nothing, and stock that was never booked is no profit. It is told under the item whose loss is taken back. The other way
-- round, pieces counted short ('short') are no loss when they were only a mistake in the books: up to the next day, what a count had found
-- (typed 100 for 10, put right); later, as many as came with a supplier's bill ('bill') entered after that count for goods from before it (bd: its
-- date), so found on the shelf first and booked once more. With a bill of the very day of the count it is not said which came first: then only when
-- the count had found most of it, of an item bought before (seen); a first count finds what the shop always had. not_lost: how many that were.
-- Pieces seen damaged, expired or stolen ('loss') always count; 'mistake' (the owner's word) never does. Each looks at the same item first, then
-- at its group (pool), then at groups that ever shared an item with it (near); root: items that can meet here at all.
create function stock_loss_net(p_rows jsonb,p_from date,p_to date) returns table(item_id uuid,qty numeric,paise bigint,unknown_qty numeric,not_lost numeric)
language plpgsql immutable set search_path=public as $$
#variable_conflict use_column
declare
 r record; v_comp uuid; n int:=0; m int:=0; j int; v_left numeric; v_undo numeric; v_take numeric; v_back bigint; v_unk numeric;
 o_item uuid[]:='{}'; o_pool uuid[]:='{}'; o_qty numeric[]:='{}'; o_paise bigint[]:='{}'; o_unk numeric[]:='{}'; o_real boolean[]:='{}';  -- open losses
 f_item uuid[]:='{}'; f_pool uuid[]:='{}'; f_qty numeric[]:='{}'; f_open numeric[]:='{}'; f_d date[]:='{}';  -- finds; open: booked once more since
 f_most numeric[]:='{}';  -- the biggest bill of the same day it can be about
begin
 for r in select x.*,coalesce(x.root,x.item_id) comp
   from jsonb_to_recordset(p_rows) x(item_id uuid,d date,qty numeric,paise bigint,unknown_qty numeric,kind text,ts timestamptz,pool uuid,line_id uuid,near uuid[],root uuid,bd date,seen boolean)
   order by comp,x.d,x.ts,case x.kind when 'found' then 1 else 0 end,x.line_id loop
  if r.comp is distinct from v_comp then
   v_comp:=r.comp; n:=0; o_item:='{}'; o_pool:='{}'; o_qty:='{}'; o_paise:='{}'; o_unk:='{}'; o_real:='{}'; m:=0; f_item:='{}'; f_pool:='{}'; f_qty:='{}'; f_open:='{}'; f_d:='{}'; f_most:='{}';
  end if;
  v_left:=r.qty; v_undo:=0; not_lost:=0;
  if r.kind='found' then
   for v_pass in 1..3 loop
    j:=n;
    while j>0 and v_left>0 loop
     if o_qty[j]>0 and coalesce(case v_pass when 1 then o_item[j]=r.item_id when 2 then r.pool<>r.item_id and o_pool[j]=r.pool else o_pool[j]=any(r.near) end,false) then
      v_take:=least(v_left,o_qty[j]); v_back:=round(o_paise[j]*v_take/o_qty[j])::bigint; v_unk:=o_unk[j]*v_take/o_qty[j];
      o_qty[j]:=o_qty[j]-v_take; o_paise[j]:=o_paise[j]-v_back; o_unk[j]:=o_unk[j]-v_unk; v_left:=v_left-v_take;
      if not o_real[j] then v_undo:=v_undo+v_take; end if;  -- the books are up again: that can be put right too
      if o_real[j] and r.d between p_from and p_to then item_id:=o_item[j]; qty:=-v_take; paise:=-v_back; unknown_qty:=-v_unk; return next; end if;
     end if;
     j:=j-1;
    end loop;
   end loop;
   while n>0 and o_qty[n]=0 loop n:=n-1; end loop;
   v_left:=v_left+v_undo;
   if v_left>0 then m:=m+1; f_item[m]:=r.item_id; f_pool[m]:=r.pool; f_qty[m]:=v_left; f_open[m]:=0; f_d[m]:=r.d; f_most[m]:=case when r.seen then 2*r.qty else 0 end; end if;
   continue;
  end if;
  if r.kind<>'loss' then
   for v_pass in 1..3 loop
    j:=m;
    while j>0 and v_left>0 loop
     if f_qty[j]>0 and coalesce(case v_pass when 1 then f_item[j]=r.item_id when 2 then r.pool<>r.item_id and f_pool[j]=r.pool else f_pool[j]=any(r.near) end,false) then
      if r.kind='bill' then
       if f_d[j]>r.bd or f_d[j]=r.bd and r.qty<=f_most[j] then v_take:=least(v_left,f_qty[j]-f_open[j]); f_open[j]:=f_open[j]+v_take; v_left:=v_left-v_take; end if;
      else
       v_take:=least(v_left,case when r.d<=f_d[j]+1 then f_qty[j] else f_open[j] end);
       f_qty[j]:=f_qty[j]-v_take; f_open[j]:=greatest(f_open[j]-v_take,0); v_left:=v_left-v_take;
      end if;
     end if;
     j:=j-1;
    end loop;
   end loop;
   while m>0 and f_qty[m]=0 loop m:=m-1; end loop;
   continue when r.kind='bill';
   if r.kind='short' and v_left<r.qty and r.d between p_from and p_to then item_id:=r.item_id; qty:=0; paise:=0; unknown_qty:=0; not_lost:=r.qty-v_left; return next; not_lost:=0; end if;
   continue when v_left<=0;
  end if;
  n:=n+1; o_item[n]:=r.item_id; o_pool[n]:=r.pool; o_qty[n]:=v_left; o_real[n]:=r.kind<>'mistake';
  o_paise[n]:=case when o_real[n] then round(r.paise*v_left/r.qty)::bigint else 0 end; o_unk[n]:=case when o_real[n] then r.unknown_qty*v_left/r.qty else 0 end;
  if o_real[n] and r.d between p_from and p_to then item_id:=r.item_id; qty:=v_left; paise:=o_paise[n]; unknown_qty:=o_unk[n]; return next; end if;
 end loop;
end $$;

-- From 0060/0070, with the cost of missing stock beside the profit (new keys only; the old ones are the same figures).
CREATE OR REPLACE FUNCTION public.get_profit_report(p_shop_id uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_tenant uuid:=phase6_assert_report_access(); v_out jsonb;
begin
 perform phase3_assert_shop(p_shop_id);
 if p_from is null or p_to is null or p_from>p_to then
   raise exception 'DSB_INVALID_PERIOD: choose a start date on or before the end date';
 end if;
 with raw_cost as materialized (
  select * from profit_line_costs(v_tenant,p_shop_id,p_from,p_to)
 ), line_cost as (  -- 0110: a group line costs what its items cost, together; it is reported under the group
  select line_id,item_id,d,qty,known_cost,est_qty,est_cost,unknown_qty from raw_cost where kind='sale' and pool is null
  union all
  select line_id,pool,min(d),sum(qty),sum(known_cost)::bigint,sum(est_qty),sum(est_cost)::bigint,sum(unknown_qty) from raw_cost where kind='sale' and pool is not null group by line_id,pool
 ), counted as materialized (
  select * from group_links(v_tenant,p_shop_id)
 ), found as materialized (select d,min(ts) ts from raw_cost where kind='found' group by d
 ), booked as materialized (  -- what supplier's bills booked, and when
  select b.id,b.business_date bd,x.item_id,x.at,(x.at at time zone coalesce(s.timezone,'Asia/Kolkata'))::date d,x.qty
  from purchase_bills b join shops s on s.id=b.shop_id cross join lateral (
    select i.item_id,b.created_at at,sum(i.base_qty) qty from purchase_bill_items i where b.edited_from_id is null and i.tenant_id=b.tenant_id and i.purchase_bill_id=b.id group by i.item_id
    union all select p.* from purchase_booked(b.id) p where b.edited_from_id is not null) x
  where b.tenant_id=v_tenant and b.shop_id=p_shop_id and b.status='POSTED' and x.qty>0
   and b.business_date<=(select max(d) from found) and b.created_at>(select min(ts) from found)
 ), late as (  -- goods from before a count (or of its day), entered after it
  select b.item_id,b.d,b.qty,0::bigint,0::bigint,0::numeric,'bill',b.at,b.item_id,b.id,b.bd,null::numeric
  from booked b where b.d<=p_to and (b.id,b.item_id,b.at) in
   (select x.id,x.item_id,x.at from booked x cross join lateral generate_series(0,x.d-x.bd) k join found f on f.d=x.bd+k and f.ts<x.at)
 ), loss as (
  select l.item_id,sum(l.qty) qty,sum(l.paise)::bigint paise,sum(l.unknown_qty) unknown_qty,sum(l.not_lost) not_lost
  from stock_loss_net((select coalesce(jsonb_agg(jsonb_build_object('item_id',c.item_id,'d',c.d,'qty',c.qty,'paise',c.known_cost+c.est_cost,'unknown_qty',c.unknown_qty,
     'kind',c.kind,'ts',c.ts,'pool',c.pool,'line_id',c.line_id,'bd',c.bd,'seen',c.est_unit is not null,'root',(select a.root from counted a where a.item_id=c.item_id limit 1),
     'near',(select jsonb_agg(distinct b.g) from counted a join counted b on b.item_id=a.item_id where case c.kind when 'bill' then a.item_id=c.item_id else a.g=c.pool end))),'[]'::jsonb)
    from (select item_id,d,qty,known_cost,est_cost,unknown_qty,kind,ts,pool,line_id,null::date bd,est_unit from raw_cost where kind<>'sale' union all select * from late) c),p_from,p_to) l group by l.item_id
 ), sale_caps0 as (  -- the item-sales report's net allocation: header discount spread by line total, remainder on the last line
  select sii.id,sii.sale_invoice_id,sii.line_no,sii.item_name_snapshot item_name,sii.line_total_paise,
         greatest(si.subtotal_paise-si.discount_paise,0) net,
         sum(sii.line_total_paise) over (partition by sii.sale_invoice_id) line_sum,
         max(sii.line_no) over (partition by sii.sale_invoice_id) last_line
  from sale_invoice_items sii join sale_invoices si on si.tenant_id=sii.tenant_id and si.id=sii.sale_invoice_id
  where sii.tenant_id=v_tenant and sii.shop_id=p_shop_id and si.status='FINALIZED' and si.business_date between p_from and p_to
 ), sale_caps1 as (
  select c.*,case when c.line_sum>0 then floor(c.line_total_paise::numeric*c.net/c.line_sum)::bigint else 0 end share from sale_caps0 c
 ), sale_caps as (
  select c.id,c.item_name,
    case when c.line_sum=0 then 0
         when c.line_no=c.last_line then c.net-(sum(c.share) over (partition by c.sale_invoice_id)-c.share)
         else c.share end cap
  from sale_caps1 c
 ), period_lines as (
  select lc.item_id,lc.line_id,lc.qty,lc.known_cost,lc.est_cost,lc.unknown_qty,
         sc.cap rev,sc.item_name
  from line_cost lc join sale_caps sc on sc.id=lc.line_id
  where lc.d between p_from and p_to
 ), line_rev as (
  select pl.*,case when pl.qty>0 then round(pl.rev::numeric*pl.unknown_qty/pl.qty)::bigint else 0 end unknown_rev
  from period_lines pl
 ), item_sales as (
  select lr.item_id,max(lr.item_name) item_name,sum(lr.qty) qty_sold,sum(lr.rev)::bigint revenue,
         sum(lr.known_cost)::bigint known_cost,sum(lr.est_cost)::bigint est_cost,
         sum(lr.unknown_qty) unknown_qty,sum(lr.unknown_rev)::bigint unknown_rev
  from line_rev lr group by lr.item_id
 ), item_returns as (
  select sri.item_id,max(sri.item_name_snapshot) item_name,sum(sri.base_qty) qty_returned,sum(sri.amount_paise)::bigint amount,
    coalesce(sum(case when sri.disposition='RETURN_TO_SELLABLE' and lc.qty>0
        then round(lc.known_cost::numeric*sri.base_qty/lc.qty) else 0 end),0)::bigint known_credit,
    coalesce(sum(case when sri.disposition='RETURN_TO_SELLABLE' and lc.qty>0
        then round(lc.est_cost::numeric*sri.base_qty/lc.qty) else 0 end),0)::bigint est_credit,
    coalesce(sum(case when lc.qty>0 then round(sri.amount_paise::numeric*lc.unknown_qty/lc.qty) else 0 end),0)::bigint unknown_rev_credit,
    coalesce(sum(case when lc.qty>0 then lc.unknown_qty*sri.base_qty/lc.qty else 0 end),0) unknown_qty_credit
  from sale_return_items sri join sale_returns sr on sr.tenant_id=sri.tenant_id and sr.id=sri.sale_return_id
  join sale_invoice_items sii on sii.tenant_id=sri.tenant_id and sii.id=sri.sale_invoice_item_id
  join sale_invoices si on si.tenant_id=sii.tenant_id and si.id=sii.sale_invoice_id and si.status='FINALIZED'
  left join line_cost lc on lc.line_id=sri.sale_invoice_item_id
  where sri.tenant_id=v_tenant and sri.shop_id=p_shop_id and sr.status='POSTED' and sr.business_date between p_from and p_to
  group by sri.item_id
 ), per_item as (
  select coalesce(s.item_id,r.item_id) item_id,coalesce(s.item_name,r.item_name) item_name,
    coalesce(s.qty_sold,0) qty_sold,coalesce(r.qty_returned,0) qty_returned,
    coalesce(s.revenue,0)-coalesce(r.amount,0) net_revenue,
    coalesce(s.known_cost,0)-coalesce(r.known_credit,0) known_cost,
    coalesce(s.est_cost,0)-coalesce(r.est_credit,0) est_cost,
    coalesce(s.unknown_qty,0)-coalesce(r.unknown_qty_credit,0) unknown_qty,
    coalesce(s.unknown_rev,0)-coalesce(r.unknown_rev_credit,0) unknown_rev
  from item_sales s full outer join item_returns r on r.item_id=s.item_id
 ), rows_out as (
  select p.*,
    (p.net_revenue-p.unknown_rev-p.known_cost-p.est_cost) profit,
    (p.net_revenue-p.unknown_rev) costed_revenue
  from per_item p
 )
 select jsonb_build_object(
   'method','FIFO','shopId',p_shop_id,'from',p_from,'to',p_to,
   'summary',jsonb_build_object(
     'netRevenuePaise',coalesce(sum(r.net_revenue),0)::text,
     'costedRevenuePaise',coalesce(sum(r.costed_revenue),0)::text,
     'unknownCostRevenuePaise',coalesce(sum(r.unknown_rev),0)::text,
     'knownCostPaise',coalesce(sum(r.known_cost),0)::text,
     'estimatedCostPaise',coalesce(sum(r.est_cost),0)::text,
     'costOfGoodsPaise',coalesce(sum(r.known_cost+r.est_cost),0)::text,
     'grossProfitPaise',coalesce(sum(r.profit),0)::text,
     'marginBp',case when coalesce(sum(r.costed_revenue),0)>0
        then round(sum(r.profit)::numeric*10000/sum(r.costed_revenue))::bigint else null end,
     'itemCount',count(*),
     'unknownCostItemCount',count(*) filter (where r.unknown_qty>0),
     'estimatedCostItemCount',count(*) filter (where r.est_cost<>0),
     -- 0110: counted short, damaged or stolen, less what was found again.
     'stockLossPaise',coalesce((select sum(paise) from loss),0)::text,
     'stockLossUnknownQty',coalesce((select sum(unknown_qty) from loss),0)::text,
     'profitAfterLossPaise',(coalesce(sum(r.profit),0)-coalesce((select sum(paise) from loss),0))::text),
   'losses',coalesce((select jsonb_agg(jsonb_build_object('itemId',x.item_id,'name',x.name,'qty',trim_scale(x.qty)::text,'costPaise',x.paise::text,'unknownCostQty',trim_scale(x.unknown_qty)::text,'notLostQty',trim_scale(x.not_lost)::text)
        order by x.paise desc,x.name)
      from (select l.*,i.name from loss l join items i on i.id=l.item_id where l.qty<>0 or l.paise<>0 or l.not_lost<>0 order by l.paise desc,i.name limit 200) x),'[]'::jsonb),
   'items',coalesce((select jsonb_agg(jsonb_build_object(
        'itemId',x.item_id,'name',x.item_name,'qtySold',x.qty_sold::text,'qtyReturned',x.qty_returned::text,
        'netRevenuePaise',x.net_revenue::text,'costOfGoodsPaise',(x.known_cost+x.est_cost)::text,
        'estimatedCostPaise',x.est_cost::text,'unknownCostQty',x.unknown_qty::text,
        'unknownCostRevenuePaise',x.unknown_rev::text,'grossProfitPaise',x.profit::text,
        'marginBp',case when x.costed_revenue>0 then round(x.profit::numeric*10000/x.costed_revenue)::bigint else null end)
        order by x.net_revenue desc,x.item_name)
      from (select * from rows_out order by net_revenue desc,item_name limit 500) x),'[]'::jsonb),
   'itemsTruncated',count(*)>500)
 into v_out from rows_out r;
 return v_out;
end $function$;

-- Unchanged except as marked 0110.
CREATE OR REPLACE FUNCTION public.get_low_stock_report(p_shop_id uuid)
 RETURNS TABLE(item_id uuid, item_name text, unit_name text, on_hand numeric, min_stock numeric, shortfall numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_tenant uuid:=phase6_assert_report_access();
begin
 perform phase3_assert_shop(p_shop_id);
 return query
 select i.id,i.name,coalesce(i.unit3,i.unit2,i.unit1),coalesce(sc.on_hand,0),i.min_stock,
   greatest(i.min_stock-coalesce(sc.on_hand,0),0) shortfall
 -- 0110: a group has what its items have together. An item of it is listed on its own only if it has a minimum of its own.
 from items i left join lateral (select sum(s.on_hand) on_hand from stock_current s where s.tenant_id=i.tenant_id and s.shop_id=p_shop_id
   and (s.item_id=i.id and not i.is_group or i.is_group and s.item_id in (select m.id from items m where m.tenant_id=i.tenant_id and i.id in (m.group_id,m.left_group_id)))) sc on true
 where i.tenant_id=v_tenant and i.deleted_at is null and i.is_active and coalesce(sc.on_hand,0)<=i.min_stock
   and (coalesce(i.group_id,i.left_group_id) is null or i.min_stock>0)
 order by 6 desc,i.name;
end $function$;

-- Unchanged except the condition marked 0110.
CREATE OR REPLACE FUNCTION public.get_stock_valuation(p_shop_id uuid)
 RETURNS TABLE(item_id uuid, item_name text, qty_base numeric, cost_paise bigint, value_paise bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_tenant uuid:=phase6_assert_report_access();
begin
 perform phase3_assert_shop(p_shop_id);
 return query
 with latest_purchase as (
  select distinct on (pbi.item_id) pbi.item_id,pbi.line_total_paise::numeric/pbi.base_qty unit_cost
  from purchase_bill_items pbi join purchase_bills pb on pb.tenant_id=pbi.tenant_id and pb.id=pbi.purchase_bill_id
  where pbi.tenant_id=v_tenant and pbi.shop_id=p_shop_id and pb.status='POSTED'
    and pbi.line_total_paise>0 and pbi.base_qty>0
  order by pbi.item_id,pb.business_date desc,pb.created_at desc,pbi.created_at desc,pbi.line_no desc
 ), latest_repack as (  -- K11: a packed item never bought is valued at its newest repack cost snapshot
  select distinct on (r.packed_item_id) r.packed_item_id item_id,r.packed_unit_cost unit_cost
  from repacks r where r.tenant_id=v_tenant and r.shop_id=p_shop_id and r.cost_known
  order by r.packed_item_id,r.business_date desc,r.created_at desc
 ), latest_price as (
  select distinct on (ip.item_id) ip.item_id,
   ip.price_paise::numeric/case ip.unit_level when 1 then coalesce(i.conv1,1)*coalesce(i.conv2,1) when 2 then coalesce(i.conv2,1) else 1 end unit_cost
  from item_prices ip join items i on i.tenant_id=ip.tenant_id and i.id=ip.item_id
  where ip.tenant_id=v_tenant and ip.kind='cost_last'
    and ip.deleted_at is null and ip.effective_from<=clock_timestamp()
    and (ip.effective_to is null or ip.effective_to>clock_timestamp())
    and (ip.shop_id=p_shop_id or ip.shop_id is null)
  order by ip.item_id,(ip.shop_id=p_shop_id) desc,ip.effective_from desc,ip.id desc
 ), valued as (
  select i.id,i.name,coalesce(sc.qty_base,0) qty,coalesce(lp.unit_cost,lr.unit_cost,lpr.unit_cost,0) cost
  from items i left join stock_current sc on sc.tenant_id=i.tenant_id and sc.shop_id=p_shop_id and sc.item_id=i.id
  left join latest_purchase lp on lp.item_id=i.id left join latest_repack lr on lr.item_id=i.id left join latest_price lpr on lpr.item_id=i.id
  where i.tenant_id=v_tenant and i.deleted_at is null and not i.is_group  -- 0110: valued on its items
 )
 select id,name,qty,round(cost)::bigint,round(qty*cost)::bigint from valued order by name;
end $function$;

-- Unchanged, except that a group has the stock of its items.
CREATE OR REPLACE FUNCTION public.get_shop_day_reconciliation(p_shop_id uuid, p_business_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_tenant uuid; v_date date; v_result jsonb;
begin
 v_tenant:=phase3_assert_shop(p_shop_id); v_date:=coalesce(p_business_date,shop_business_date(p_shop_id));
 with finalized as (
  select id,total_paise,discount_paise,extra_charges_paise from sale_invoices
  where tenant_id=v_tenant and shop_id=p_shop_id and business_date=v_date and status='FINALIZED' and summary_kind is null and deleted_at is null
 ), voided as (
  select id,total_paise from sale_invoices where tenant_id=v_tenant and shop_id=p_shop_id and business_date=v_date and status='VOID' and summary_kind is null and deleted_at is null
 ), day_returns as (
  select id,total_paise,cash_refund_paise from sale_returns
  where tenant_id=v_tenant and shop_id=p_shop_id and business_date=v_date and status='POSTED' and deleted_at is null
 ), direct_sale_receipts as (
  select p.id,p.amount_paise,p.mode from payments p join finalized f on f.id=p.source_sale_invoice_id
  where p.tenant_id=v_tenant and p.shop_id=p_shop_id and p.business_date=v_date and p.status='POSTED'
    and p.deleted_at is null and p.kind in ('walkin','customer') and p.direction='in'
 ), standalone_customer_receipts as (
  select p.id,p.amount_paise,p.mode from payments p
  where p.tenant_id=v_tenant and p.shop_id=p_shop_id and p.business_date=v_date and p.status='POSTED'
    and p.deleted_at is null and p.kind='customer' and p.source_sale_invoice_id is null and p.direction='in'
 ), standalone_allocations as (
  select r.id payment_id,coalesce(sum(pa.amount_paise) filter(where pa.status='POSTED' and pa.deleted_at is null),0)::bigint allocated_paise
  from standalone_customer_receipts r left join payment_allocations pa on pa.payment_id=r.id and pa.tenant_id=v_tenant group by r.id
 ), customer_cash as (
  select amount_paise::bigint signed_amount,mode from direct_sale_receipts
  union all select amount_paise::bigint,mode from standalone_customer_receipts
  union all select -p.amount_paise::bigint,p.mode from payments p
    where p.tenant_id=v_tenant and p.shop_id=p_shop_id and p.business_date=v_date and p.status='POSTED'
      and p.deleted_at is null and p.kind in ('walkin','customer') and p.direction='out'
 ), balance_events as (
  select customer_id,total_paise::bigint delta from sale_invoices
   where tenant_id=v_tenant and shop_id=p_shop_id and customer_id is not null and status='FINALIZED' and deleted_at is null
  union all
  select customer_id,case when direction='in' then -amount_paise else amount_paise end::bigint from payments
   where tenant_id=v_tenant and shop_id=p_shop_id and kind='customer' and customer_id is not null and status='POSTED' and deleted_at is null
  union all
  select customer_id,-total_paise::bigint from sale_returns
   where tenant_id=v_tenant and shop_id=p_shop_id and customer_id is not null and status='POSTED' and deleted_at is null
 ), customer_balances_now as (
  select customer_id,sum(delta)::bigint balance_paise from balance_events group by customer_id
 ), sold_base as (
  select sii.item_id,max(sii.item_name_snapshot) item_name,
    sum(sii.base_qty)::numeric sold_qty_smallest,count(*)::bigint sale_lines
  from sale_invoice_items sii join sale_invoices si on si.id=sii.sale_invoice_id and si.tenant_id=sii.tenant_id
  where sii.tenant_id=v_tenant and sii.shop_id=p_shop_id and si.business_date=v_date and si.status='FINALIZED' and si.summary_kind is null
    and sii.deleted_at is null and si.deleted_at is null group by sii.item_id
 ), returned_base as (
  select sri.item_id,max(sri.item_name_snapshot) item_name,sum(sri.base_qty)::numeric returned_qty_smallest
  from sale_return_items sri join sale_returns sr on sr.tenant_id=sri.tenant_id and sr.id=sri.sale_return_id
  where sri.tenant_id=v_tenant and sri.shop_id=p_shop_id and sr.business_date=v_date and sr.status='POSTED'
  group by sri.item_id
 ), sold as (
  select coalesce(s.item_id,r.item_id) item_id,coalesce(s.item_name,r.item_name) item_name,
    coalesce(s.sale_lines,0)::bigint sale_lines,
    coalesce(s.sold_qty_smallest,0)-coalesce(r.returned_qty_smallest,0) sold_qty_net
  from sold_base s full outer join returned_base r using(item_id)
 )
 select jsonb_build_object(
  'businessDate',v_date,
  'invoiceCount',(select count(*)::bigint from finalized),
  'salesTotalPaise',coalesce((select sum(total_paise) from finalized),0)::bigint,
  'saleReturnCount',(select count(*)::bigint from day_returns),
  'saleReturnTotalPaise',coalesce((select sum(total_paise) from day_returns),0)::bigint,
  'cashRefundPaise',coalesce((select sum(cash_refund_paise) from day_returns),0)::bigint,
  'netSalesTotalPaise',(coalesce((select sum(total_paise) from finalized),0)-coalesce((select sum(total_paise) from day_returns),0))::bigint,
  'discountPaise',coalesce((select sum(discount_paise) from finalized),0)::bigint,
  'extraChargesPaise',coalesce((select sum(extra_charges_paise) from finalized),0)::bigint,
  'voidCount',(select count(*)::bigint from voided),
  'voidedTotalPaise',coalesce((select sum(total_paise) from voided),0)::bigint,
  'directSaleReceiptsPaise',coalesce((select sum(amount_paise) from direct_sale_receipts),0)::bigint,
  'creditCreatedPaise',greatest(coalesce((select sum(total_paise) from finalized),0)-coalesce((select sum(amount_paise) from direct_sale_receipts),0),0)::bigint,
  'standaloneCustomerReceiptsPaise',coalesce((select sum(amount_paise) from standalone_customer_receipts),0)::bigint,
  'standaloneAllocatedPaise',coalesce((select sum(allocated_paise) from standalone_allocations),0)::bigint,
  'standaloneAdvancePaise',coalesce((select sum(greatest(r.amount_paise-a.allocated_paise,0)) from standalone_customer_receipts r join standalone_allocations a on a.payment_id=r.id),0)::bigint,
  'allCustomerReceiptsPaise',coalesce((select sum(signed_amount) from customer_cash),0)::bigint,
  'paymentModes',coalesce((select jsonb_build_object(
    'cash',coalesce(sum(signed_amount) filter(where mode='cash'),0)::bigint,
    'upi',coalesce(sum(signed_amount) filter(where mode='upi'),0)::bigint,
    'card',coalesce(sum(signed_amount) filter(where mode='card'),0)::bigint,
    'bank',coalesce(sum(signed_amount) filter(where mode='bank'),0)::bigint,
    'other',coalesce(sum(signed_amount) filter(where mode='other'),0)::bigint) from customer_cash),
    '{"cash":0,"upi":0,"card":0,"bank":0,"other":0}'::jsonb),
  'currentCustomerOutstandingPaise',coalesce((select sum(greatest(balance_paise,0)) from customer_balances_now),0)::bigint,
  'currentCustomerAdvancePaise',coalesce((select sum(greatest(-balance_paise,0)) from customer_balances_now),0)::bigint,
  'soldItems',coalesce((select jsonb_agg(jsonb_build_object(
    'itemId',s.item_id,'name',s.item_name,'soldQtySmallest',s.sold_qty_net,'saleLines',s.sale_lines,
    'smallestUnit',coalesce(i.unit3,i.unit2,i.unit1),'currentStockSmallest',coalesce(case when i.is_group then (select sum(gs.qty_base) from items gm join stock_current gs on gs.tenant_id=gm.tenant_id
      and gs.shop_id=p_shop_id and gs.item_id=gm.id where gm.tenant_id=v_tenant and i.id in (gm.group_id,gm.left_group_id)) else sc.qty_base end,0)) order by s.item_name)
    from sold s join items i on i.id=s.item_id and i.tenant_id=v_tenant
    left join stock_current sc on sc.tenant_id=v_tenant and sc.shop_id=p_shop_id and sc.item_id=s.item_id),'[]'::jsonb)
 ) into v_result;
 return v_result;
end $function$;

-- Unchanged except the condition marked 0110.
CREATE OR REPLACE FUNCTION public.ai_catalog(p_q text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  where i.tenant_id=v_key.tenant_id and i.deleted_at is null and i.is_active and not i.is_group  -- 0110: nobody sells the shop a group
    and (strpos(lower(i.name),lower(v_q))>0 or exists(select 1 from item_aliases a where a.tenant_id=i.tenant_id and a.item_id=i.id
         and a.deleted_at is null and strpos(a.alias,lower(v_q))>0))
  limit 50) s),'[]'::jsonb);
 exception when others then
   return jsonb_build_object('error',left(SQLERRM,300));
 end;
end $function$;

-- Unchanged, except that the phone is told the groups.
CREATE OR REPLACE FUNCTION public.phase5_sync_pull(p_device_id text, p_shop_id uuid, p_schema_version integer, p_cursors jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tenant uuid;
  v_cutoff bigint:=(extract(epoch from (clock_timestamp()-interval '1 second'))*1000)::bigint;
  v_server_now bigint:=(extract(epoch from clock_timestamp())*1000)::bigint;
  v_settings jsonb; v_allow_negative_stock boolean; v_can_view_cost_prices boolean;
  v_items jsonb; v_barcodes jsonb; v_prices jsonb; v_customers jsonb; v_stock jsonb;
  iu bigint:=coalesce(nullif(p_cursors#>>'{items,updatedAt}','')::bigint,0);
  ii text:=coalesce(p_cursors#>>'{items,id}','');
  bu bigint:=coalesce(nullif(p_cursors#>>'{barcodes,updatedAt}','')::bigint,0);
  bi text:=coalesce(p_cursors#>>'{barcodes,id}','');
  pu bigint:=coalesce(nullif(p_cursors#>>'{prices,updatedAt}','')::bigint,0);
  pi text:=coalesce(p_cursors#>>'{prices,id}','');
  cu bigint:=coalesce(nullif(p_cursors#>>'{customers,updatedAt}','')::bigint,0);
  ci text:=coalesce(p_cursors#>>'{customers,id}','');
  su bigint:=coalesce(nullif(p_cursors#>>'{stock,updatedAt}','')::bigint,0);
  si text:=coalesce(p_cursors#>>'{stock,id}','');
begin
  perform phase5_assert_schema(p_schema_version);
  perform phase5_assert_sync_device(p_device_id);
  v_tenant:=phase3_assert_shop(p_shop_id);
  v_can_view_cost_prices:=has_perm('POST_PURCHASES') or has_perm('VIEW_REPORTS');
  select settings into v_settings from tenants where id=v_tenant;
  select allow_negative_stock into v_allow_negative_stock from shops where id=p_shop_id and tenant_id=v_tenant;

  select coalesce(jsonb_agg(to_jsonb(q) order by q.updated_at,q.id),'[]'::jsonb) into v_items
  from (
    select i.id,i.tenant_id,i.name,i.sku,i.unit1,i.unit2,i.unit3,
      i.conv1::double precision conv1,i.conv2::double precision conv2,i.tax_rate_bp,
      i.min_stock::double precision min_stock,i.image_path,i.is_active,i.updated_at,i.deleted_at,i.is_group,i.group_id,i.left_group_id
    from items i
    where i.tenant_id=v_tenant and i.updated_at<=v_cutoff
      and (i.updated_at>iu or (i.updated_at=iu and i.id::text>ii))
    order by i.updated_at,i.id limit 1000
  ) q;

  select coalesce(jsonb_agg(to_jsonb(q) order by q.updated_at,q.id),'[]'::jsonb) into v_barcodes
  from (
    select b.id,b.tenant_id,b.item_id,b.barcode,b.unit_level,b.updated_at,b.deleted_at
    from item_barcodes b
    where b.tenant_id=v_tenant and b.updated_at<=v_cutoff
      and (b.updated_at>bu or (b.updated_at=bu and b.id::text>bi))
    order by b.updated_at,b.id limit 1000
  ) q;

  select coalesce(jsonb_agg(to_jsonb(q) order by q.updated_at,q.id),'[]'::jsonb) into v_prices
  from (
    select p.id,p.tenant_id,p.item_id,p.shop_id,p.kind,p.unit_level,p.price_paise,
      p.effective_from,p.effective_to,p.updated_at,p.deleted_at
    from item_prices p
    where p.tenant_id=v_tenant and p.updated_at<=v_cutoff
      and (v_can_view_cost_prices or p.kind<>'cost_last')
      and (p.updated_at>pu or (p.updated_at=pu and p.id::text>pi))
    order by p.updated_at,p.id limit 1000
  ) q;

  select coalesce(jsonb_agg(to_jsonb(q) order by q.updated_at,q.id),'[]'::jsonb) into v_customers
  from (
    select c.id,c.tenant_id,c.name,c.phone,c.address,c.gstin,c.credit_limit_paise,c.notes,c.updated_at,c.deleted_at
    from customers c
    where c.tenant_id=v_tenant and c.updated_at<=v_cutoff
      and (c.updated_at>cu or (c.updated_at=cu and c.id::text>ci))
    order by c.updated_at,c.id limit 1000
  ) q;

  select coalesce(jsonb_agg(to_jsonb(q) order by q.updated_at,q.id),'[]'::jsonb) into v_stock
  from (
    select (s.shop_id::text||':'||s.item_id::text) id,(s.shop_id::text||':'||s.item_id::text) key,
      s.tenant_id,s.shop_id,s.item_id,s.on_hand::double precision on_hand,
      s.reserved::double precision reserved,s.available::double precision available,
      s.qty_base::double precision qty_base,s.updated_at,null::bigint deleted_at
    from stock_current s
    where s.tenant_id=v_tenant and s.shop_id=p_shop_id and s.updated_at<=v_cutoff
      and (s.updated_at>su or (s.updated_at=su and (s.shop_id::text||':'||s.item_id::text)>si))
    order by s.updated_at,s.item_id limit 1000
  ) q;

  return jsonb_build_object(
    'schemaVersion',1,'serverNowMs',v_server_now,'cutoffMs',v_cutoff,
    'businessDate',shop_business_date(p_shop_id),
    'policy',jsonb_build_object('allowCashierOfflineFinalization',
      case when jsonb_typeof(v_settings->'allow_cashier_offline_finalization')='boolean'
        then (v_settings->>'allow_cashier_offline_finalization')::boolean else false end,
      'allowNegativeStock',coalesce(v_allow_negative_stock,false),
      'canViewCostPrices',v_can_view_cost_prices),
    'items',v_items,'barcodes',v_barcodes,'prices',v_prices,'customers',v_customers,'stock',v_stock
  );
end $function$;

-- From 0109, unchanged, except that the answer has the stock of every item of a group that was sold from.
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
      and s.item_id in (select group_family(current_tenant_id(),array(select sii.item_id from sale_invoice_items sii where sii.sale_invoice_id=v_sale and sii.item_id is not null)))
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

-- Unchanged, except that the answer has the stock of every item of a group.
CREATE OR REPLACE FUNCTION public.phase65_sync_post_return(p_device_id text, p_schema_version integer, p_return_type text, p_source_id uuid, p_business_date date, p_client_id text, p_lines jsonb, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_tenant uuid; v_id uuid; v_shop uuid; v_doc text; v_total bigint; v_status text;
 v_cash bigint:=0; v_balance bigint:=0; v_stock jsonb;
begin
 perform phase5_assert_schema(p_schema_version);
 perform phase5_assert_sync_device(p_device_id);
 v_tenant:=current_tenant_id();
 v_id:=post_return(p_return_type,p_source_id,p_business_date,p_client_id,p_lines,p_notes);
 if upper(p_return_type)='SALE' then
  select shop_id,doc_no,total_paise,cash_refund_paise,balance_credit_paise,status
   into v_shop,v_doc,v_total,v_cash,v_balance,v_status from sale_returns where tenant_id=v_tenant and id=v_id;
 else
  select shop_id,doc_no,total_paise,status into v_shop,v_doc,v_total,v_status
   from purchase_returns where tenant_id=v_tenant and id=v_id;
 end if;
 select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into v_stock from (
  select (s.shop_id::text||':'||s.item_id::text) id,(s.shop_id::text||':'||s.item_id::text) key,
   s.tenant_id,s.shop_id,s.item_id,s.on_hand::double precision on_hand,
   s.reserved::double precision reserved,s.available::double precision available,
   s.qty_base::double precision qty_base,s.updated_at,null::bigint deleted_at
  from stock_current s where s.tenant_id=v_tenant and s.shop_id=v_shop and s.item_id in (select group_family(v_tenant,array(select item_id from sale_return_items where tenant_id=v_tenant and sale_return_id=v_id union select item_id from purchase_return_items where tenant_id=v_tenant and purchase_return_id=v_id)))
 ) q;
 return jsonb_build_object('returnId',v_id,'docNo',v_doc,'status',v_status,'totalPaise',v_total,
  'cashRefundPaise',v_cash,'balanceCreditPaise',v_balance,'stock',v_stock);
end $function$;

-- Unchanged, except that the answer has the stock of every item of a group.
CREATE OR REPLACE FUNCTION public.phase65_sync_return_snapshot(p_device_id text, p_schema_version integer, p_return_type text, p_return_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_tenant uuid; v_shop uuid; v_doc text; v_status text; v_total bigint; v_cash bigint:=0; v_balance bigint:=0; v_stock jsonb;
begin
 perform phase5_assert_schema(p_schema_version); perform phase5_assert_sync_device(p_device_id);
 v_tenant:=current_tenant_id();
 if p_return_type='SALE' then
  select shop_id,doc_no,status,total_paise,cash_refund_paise,balance_credit_paise into v_shop,v_doc,v_status,v_total,v_cash,v_balance
   from sale_returns where tenant_id=v_tenant and id=p_return_id;
 elsif p_return_type='PURCHASE' then
  select shop_id,doc_no,status,total_paise into v_shop,v_doc,v_status,v_total from purchase_returns where tenant_id=v_tenant and id=p_return_id;
 else raise exception 'invalid return type'; end if;
 if v_shop is null then raise exception 'return unavailable'; end if;
 perform phase3_assert_shop(v_shop);
 select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into v_stock from (
  select (s.shop_id::text||':'||s.item_id::text) id,(s.shop_id::text||':'||s.item_id::text) key,s.tenant_id,s.shop_id,s.item_id,
   s.on_hand::double precision on_hand,s.reserved::double precision reserved,s.available::double precision available,
   s.qty_base::double precision qty_base,s.updated_at,null::bigint deleted_at from stock_current s
   where s.tenant_id=v_tenant and s.shop_id=v_shop and s.item_id in (select group_family(v_tenant,array(select item_id from sale_return_items where tenant_id=v_tenant and sale_return_id=p_return_id union select item_id from purchase_return_items where tenant_id=v_tenant and purchase_return_id=p_return_id)))
 ) q;
 return jsonb_build_object('returnId',p_return_id,'docNo',v_doc,'status',v_status,'totalPaise',v_total,'cashRefundPaise',v_cash,'balanceCreditPaise',v_balance,'stock',v_stock);
end $function$;

-- From 0106, unchanged except the two places marked 0110.
CREATE OR REPLACE FUNCTION public.update_item(p_item_id uuid, p_changes jsonb, p_relabel boolean DEFAULT false, p_new_id uuid DEFAULT NULL::uuid, p_client_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
 if v_old.is_group and (v_pack or v_label) then  -- 0110
   raise exception 'DSB_GROUP_UNITS: the units of a billing group stay as they are; make another group';
 end if;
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
 -- 0110: it stays in its group while one piece is still one piece, at the group's prices.
 if v_old.group_id is not null and lower(coalesce(v_new.unit3,v_new.unit2,v_new.unit1))=lower(coalesce(v_old.unit3,v_old.unit2,v_old.unit1)) then
   update items set group_id=v_old.group_id where id=p_new_id;
   perform group_prices_to((select s.id from shops s where s.tenant_id=v_tenant and s.deleted_at is null order by s.is_default desc,s.created_at,s.id limit 1),g,n,false)
    from items g,items n where g.id=v_old.group_id and n.id=p_new_id;
 end if;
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
end $function$;

-- From 0109, with the counts written on bills.
CREATE OR REPLACE FUNCTION public.phase6_export_tenant(p_shop_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  'groupCounts',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from group_counts where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'cartonPrices',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from carton_prices where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'cartonCounts',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from carton_counts where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'itemAliases',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from item_aliases where tenant_id=v_tenant) x),'[]'::jsonb),
  'purchaseDrafts',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select * from purchase_drafts where tenant_id=v_tenant and shop_id=p_shop_id) x),'[]'::jsonb),
  'purchaseDraftLines',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (select l.* from purchase_draft_lines l join purchase_drafts d on d.id=l.draft_id where l.tenant_id=v_tenant and d.shop_id=p_shop_id) x),'[]'::jsonb)
 );
end $function$;

revoke all on function item_unit_factor(items,int),item_level_of(items,numeric),group_family(uuid,uuid[]),group_shift(uuid,uuid,uuid,uuid,numeric,uuid,date),
 group_cover(uuid,uuid,uuid[],numeric[],boolean,date),group_take(uuid,uuid,uuid,numeric),group_movement_guard(),items_group_guard(),items_group_release(),
 item_prices_group(),stock_count_line_group(),group_prices_to(uuid,items,items,boolean),group_count_now(uuid,uuid,uuid,uuid),group_sold_since(uuid,uuid,uuid,uuid,timestamptz),stock_loss_net(jsonb,date,date),
 fifo_events(uuid,uuid,date,date,uuid[]),profit_line_costs(uuid,uuid,date,date,uuid[],numeric),fifo_take_cost(uuid,uuid,uuid,numeric),
 group_lock(uuid,uuid,uuid[]),group_reopen(uuid,uuid[]),group_reopen_late(uuid,uuid[],timestamptz),group_split_open(uuid,uuid,uuid),items_group_left(),sale_made_at(),purchase_first_at(uuid),purchase_booked(uuid),group_links(uuid,uuid) from public,anon,authenticated;
revoke all on function set_item_group(uuid,uuid,uuid,boolean),create_billing_group(uuid,uuid,text,text,numeric,jsonb,uuid,text),
 post_group_count(uuid,uuid,jsonb,numeric,bigint,text,text),get_group_stock(uuid) from public,anon;
grant execute on function set_item_group(uuid,uuid,uuid,boolean),create_billing_group(uuid,uuid,text,text,numeric,jsonb,uuid,text),
 post_group_count(uuid,uuid,jsonb,numeric,bigint,text,text),get_group_stock(uuid) to authenticated;
