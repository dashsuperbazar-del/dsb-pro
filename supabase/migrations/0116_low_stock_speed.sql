-- 0116 lowstock: the low-stock list answers in time however many items a shop has.
-- Since 0110 it went through the whole stock once for every item: 10,000 items took 20 seconds, the server stops at 8, and
-- the "Low stock" tile of Home and the whole Reports page stayed without an answer. Now the stock is read once.
-- Before the server has counted its tables (after a first big import or a restore) it takes the stock for one or two rows and
-- would go through it once per item again: 5 seconds. enable_nestloop off keeps it from that way; it changes no row.
-- The answer is the same, row for row. No table, column or row changes, nor who may call it.
create or replace function public.get_low_stock_report(p_shop_id uuid)
returns table(item_id uuid,item_name text,unit_name text,on_hand numeric,min_stock numeric,shortfall numeric)
language plpgsql stable security definer set search_path to 'public' set enable_nestloop to off as $$
declare v_tenant uuid:=phase6_assert_report_access();
begin
 perform phase3_assert_shop(p_shop_id);
 return query
 with has as materialized (
   select s.item_id id,sum(s.on_hand) qty from stock_current s where s.tenant_id=v_tenant and s.shop_id=p_shop_id group by s.item_id),
 -- 0110: a group has what its items have together, also one that left with stock not counted since.
 together as (
   select m.gid id,sum(h.qty) qty
   from (select x.id,x.group_id gid from items x where x.tenant_id=v_tenant and x.group_id is not null
         union select x.id,x.left_group_id from items x where x.tenant_id=v_tenant and x.left_group_id is not null) m
   join has h on h.id=m.id group by m.gid)
 select i.id,i.name,coalesce(i.unit3,i.unit2,i.unit1),coalesce(q.qty,0),i.min_stock,greatest(i.min_stock-coalesce(q.qty,0),0)
 from items i
 left join has h on h.id=i.id left join together t on t.id=i.id
 cross join lateral (select case when i.is_group then t.qty else h.qty end qty) q
 where i.tenant_id=v_tenant and i.deleted_at is null and i.is_active and coalesce(q.qty,0)<=i.min_stock
   -- An item of a group is listed on its own only if it has a minimum of its own.
   and (coalesce(i.group_id,i.left_group_id) is null or i.min_stock>0)
 order by 6 desc,i.name;
end $$;

-- The stock value (Reports) has the same fault only while the tables are not counted: 5 seconds with 10,000 items, now 0.04.
-- Not a word of the function changes, nor its answer.
alter function public.get_stock_valuation(uuid) set enable_nestloop to off;
