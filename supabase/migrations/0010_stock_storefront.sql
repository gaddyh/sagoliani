-- Stock-only storefront: the physical unit, not a configurable variant, is sold.
-- Existing production orders and historical sizes remain intact.
alter table public.ceramic_units add column stock_photo_path text;
alter table public.orders add column stock_only boolean not null default false;
-- Protect initial sale stock from the legacy/manual production allocator.
-- The only new stock rows are explicitly tagged; old requests must not consume them.
do $$
declare v_def text; v_new text;
begin
  select pg_get_functiondef('public.allocate_for_item(uuid,text,int,uuid)'::regprocedure) into v_def;
  v_new := replace(v_def, 'and u.lifecycle = ''active''', 'and u.lifecycle = ''active'' and u.stock_photo_path is null and coalesce(u.import_ref, '''') not like ''stock-%''');
  if v_new = v_def then raise exception 'Unexpected legacy allocator definition'; end if;
  execute v_new;
end $$;

-- Prepare new size options without changing the prices of a live legacy
-- storefront. Prices in the stock view are authoritative for the new model.
-- The actual catalogue price updates are done only at the approved cutover.
create schema stock_internal;
revoke all on schema stock_internal from public,anon,authenticated;
create table stock_internal.stock_storefront_config (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false
);
alter table stock_internal.stock_storefront_config enable row level security;
insert into stock_internal.stock_storefront_config(singleton) values(true);
insert into public.product_sizes(product_id,label,price_ils,print_width_cm,print_height_cm)
select p.id, s.label, s.price, 5, 12 from public.ceramic_products p
cross join (values ('קוטר 14',78),('קוטר 18',88)) s(label,price)
where p.id='shay-bowl'
on conflict (product_id,label) do update set price_ils=excluded.price_ils;
-- Do not reinterpret existing unit dimensions without physical verification.

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('stock-photos','stock-photos',true,10000000,array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy stock_photos_artist_insert on storage.objects for insert to authenticated
with check (bucket_id='stock-photos' and public.is_artist());

-- Only fields suitable for the public shop. No production/customer metadata.
-- A photo attached by an artist is explicit listing approval; QC and allocation
-- are checked dynamically, so a cancelled order returns only a still-valid unit.
create view stock_internal.stock_eligible as
select u.id,u.product_id,
  case when u.product_id='river-stones' then 'צלחת הגשה ״אבני נחל״ – ' || case u.size_label when 'גדול' then 'גדולה' else 'בינונית' end else p.name end as product_name,
  case when u.product_id='ella-platter' then 'מגש הגשה בעבודת יד · כ־33×14 ס״מ' else p.description end as description,
  u.size_label,u.material,a.name as artwork_name,
  case when u.product_id='river-stones' then case u.size_label when 'גדול' then 185 else 120 end
    when u.product_id='mika-plate' then 175 when u.product_id='ella-platter' then 165
    when u.product_id='gaddy-plate' then 140 when u.product_id='shay-bowl' and u.size_label='קוטר 20' then 98
    else s.price_ils end as price_ils,u.stock_photo_path as photo_path
from public.ceramic_units u
join public.ceramic_products p on p.id=u.product_id
join public.product_sizes s on s.product_id=u.product_id and s.label=u.size_label
join public.artworks a on a.id=u.applied_artwork_id
where u.stage_id=8 and u.quality='passed' and u.lifecycle='active'
and u.stock_photo_path is not null and p.is_active
and ((u.product_id='river-stones' and u.size_label in ('בינוני','גדול'))
  or (u.product_id='shay-bowl' and u.size_label in ('קוטר 14','קוטר 18','קוטר 20'))
  or (u.product_id='omer-bowl' and u.size_label in ('קוטר 16','קוטר 20'))
  or u.product_id in ('ella-platter','mika-plate','gaddy-plate'))
and not exists(select 1 from public.order_item_allocations al where al.ceramic_unit_id=u.id and al.released_at is null);
revoke all on stock_internal.stock_eligible from public,anon,authenticated;
-- The public view exposes only explicitly approved saleable stock and only
-- after the studio chooses to switch to stock mode. No customer data.
create view public.storefront_stock as
select e.* from stock_internal.stock_eligible e
where exists(select 1 from stock_internal.stock_storefront_config c where c.enabled);
revoke all on public.storefront_stock from public, anon, authenticated;
grant select on public.storefront_stock to anon, authenticated;

-- Artist confirms the exact photo and actual measured size before publication.
create function public.set_stock_listing(p_unit_id uuid,p_photo_path text,p_size_label text default null)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_unit public.ceramic_units;
begin
  if not public.is_artist() then raise exception 'אין הרשאה.'; end if;
  select * into v_unit from public.ceramic_units where id=p_unit_id for update;
  if not found then raise exception 'הפריט לא נמצא.'; end if;
  if p_photo_path is null then
    update public.ceramic_units set stock_photo_path=null where id=p_unit_id;
    return;
  end if;
  if v_unit.stage_id<>8 or v_unit.quality<>'passed' or v_unit.lifecycle<>'active' then
    raise exception 'ניתן לפרסם רק פריט מוגמר ותקין.';
  end if;
  if exists(select 1 from public.order_item_allocations where ceramic_unit_id=p_unit_id and released_at is null) then
    raise exception 'הפריט כבר משוריין.';
  end if;
  if split_part(p_photo_path,'/',1)<>p_unit_id::text or not exists(
    select 1 from storage.objects where bucket_id='stock-photos' and name=p_photo_path
  ) then raise exception 'נדרשת תמונה של הפריט.'; end if;
  update public.ceramic_units set size_label=coalesce(p_size_label,size_label),stock_photo_path=p_photo_path where id=p_unit_id;
  if not exists(select 1 from stock_internal.stock_eligible where id=p_unit_id) then
    raise exception 'המוצר או המידה אינם זמינים לפרסום.';
  end if;
end $$;
revoke all on function public.set_stock_listing(uuid,text,text) from public,anon;
grant execute on function public.set_stock_listing(uuid,text,text) to authenticated;

-- Keep the existing public RPC name and its production path functional
-- until the stock rollout is explicitly enabled. The old implementation is
-- inaccessible directly to anonymous/authenticated clients.
alter function public.submit_order_request(jsonb,uuid) rename to submit_legacy_order_request;
revoke all on function public.submit_legacy_order_request(jsonb,uuid) from public,anon,authenticated;
create or replace function public.submit_order_request(p_payload jsonb,p_key uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_name text := left(btrim(coalesce(p_payload->>'name','')),80);
  v_phone text;
  v_delivery text := coalesce(p_payload->>'delivery_type','binyamina');
  v_notes text := left(coalesce(p_payload->>'notes',''),1000);
  v_ids uuid[];
  v_id uuid;
  v_hash text;
  v_existing record;
  v_order uuid;
  v_number text;
  v_customer uuid;
  v_item uuid;
  v_stock record;
begin
  if not exists(select 1 from stock_internal.stock_storefront_config where enabled) then
    if jsonb_typeof(p_payload->'items')='array' and (p_payload->'items'->0 ? 'unit_id') then
      raise exception 'חנות המלאי טרם נפתחה.';
    end if;
    return public.submit_legacy_order_request(p_payload,p_key);
  end if;
  if p_key is null then raise exception 'נדרש מזהה בקשה.'; end if;
  if v_name='' then raise exception 'יש למלא שם.'; end if;
  v_phone := public.normalize_phone(p_payload->>'phone');
  if v_delivery not in ('binyamina','sde-nehemia') then raise exception 'איסוף עצמי בלבד.'; end if;
  if jsonb_typeof(p_payload->'items') is distinct from 'array' then raise exception 'אין פריטים בבקשה.'; end if;
  if jsonb_array_length(p_payload->'items') not between 1 and 50 then raise exception 'כמות פריטים לא תקינה.'; end if;
  select array_agg((i->>'unit_id')::uuid order by (i->>'unit_id')::uuid)
    into v_ids from jsonb_array_elements(p_payload->'items') i;
  if array_position(v_ids,null) is not null or cardinality(v_ids)<>(select count(distinct x) from unnest(v_ids) x) then
    raise exception 'יש לבחור כל פריט פיזי פעם אחת בלבד.';
  end if;
  v_hash := md5(jsonb_build_object('name',v_name,'phone',v_phone,'delivery',v_delivery,'notes',v_notes,'units',v_ids)::text);
  perform pg_advisory_xact_lock(hashtext('stock-idempotency:'||p_key::text));
  select id,number,idempotency_payload_hash into v_existing from public.orders where idempotency_key=p_key;
  if found then
    if v_existing.idempotency_payload_hash is distinct from v_hash then raise exception 'מזהה הבקשה כבר שימש להזמנה אחרת.'; end if;
    return jsonb_build_object('order_id',v_existing.id,'number',v_existing.number,'replayed',true);
  end if;
  perform pg_advisory_xact_lock(hashtext('order-request:'||v_phone));
  if (select count(*) from public.orders where customer_phone=v_phone and captured_at>now()-interval '1 hour')>=3
    or (select count(*) from public.orders where customer_phone=v_phone and captured_at>now()-interval '24 hours')>=10 then
    raise exception 'נשלחו יותר מדי בקשות. נסו שוב מאוחר יותר.';
  end if;
  -- Lock in stable order, then recheck stock in a fresh statement.
  foreach v_id in array v_ids loop
    perform 1 from public.ceramic_units where id=v_id for update;
    if not found or not exists(select 1 from public.storefront_stock where id=v_id) then
      raise exception 'אחד הפריטים כבר אינו זמין. רעננו את המלאי.';
    end if;
  end loop;
  insert into public.customers(name,phone) values(v_name,v_phone) on conflict(phone) do nothing;
  select id into v_customer from public.customers where phone=v_phone;
  v_number := public.next_order_number();
  insert into public.orders(number,idempotency_key,idempotency_payload_hash,source,status,stock_only,customer_id,customer_name,customer_phone,delivery_type,customer_notes)
    values(v_number,p_key,v_hash,'website','request',true,v_customer,v_name,v_phone,v_delivery,nullif(v_notes,''))
    returning id into v_order;
  foreach v_id in array v_ids loop
    select s.*,u.applied_artwork_id into strict v_stock from public.storefront_stock s join public.ceramic_units u on u.id=s.id where s.id=v_id;
    insert into public.order_items(order_id,product_id,size_label,material,artwork_id,product_name_snapshot,artwork_name_snapshot,unit_price_ils,quantity)
      values(v_order,v_stock.product_id,v_stock.size_label,v_stock.material,v_stock.applied_artwork_id,v_stock.product_name,v_stock.artwork_name,v_stock.price_ils,1)
      returning id into v_item;
    insert into public.order_item_allocations(order_item_id,ceramic_unit_id,print_status) values(v_item,v_id,'not_needed');
    insert into public.production_events(ceramic_unit_id,stage_id,result,notes) values(v_id,8,'allocated','שוריין בבקשת הזמנה מהאתר');
  end loop;
  insert into public.order_events(order_id,type,to_status,notes) values(v_order,'captured','request','בקשת מלאי מהאתר – הפריטים שוריינו');
  return jsonb_build_object('order_id',v_order,'number',v_number,'replayed',false);
end $$;
revoke all on function public.submit_order_request(jsonb,uuid) from public;
grant execute on function public.submit_order_request(jsonb,uuid) to anon,authenticated;

-- Preserve confirmation of historic/manual orders. Stock orders already have
-- their exact units allocated; confirmation must never make extra units.
alter function public.confirm_order(uuid,jsonb) rename to confirm_production_order;
revoke all on function public.confirm_production_order(uuid,jsonb) from public,anon,authenticated;
create function public.confirm_order(p_order_id uuid,p_artwork_overrides jsonb default null)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_order public.orders;
begin
  if not public.is_artist() then raise exception 'אין הרשאה.'; end if;
  select * into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'ההזמנה לא נמצאה.'; end if;
  if not v_order.stock_only then
    perform public.confirm_production_order(p_order_id,p_artwork_overrides);
    return;
  end if;
  if v_order.status not in ('request','awaiting_confirmation') then raise exception 'לא ניתן לאשר הזמנה במצב זה.'; end if;
  if not public.order_is_ready(p_order_id) then raise exception 'פריט משוריין אינו תקין; יש לבדוק את ההזמנה.'; end if;
  if p_artwork_overrides is not null and p_artwork_overrides<>'{}'::jsonb then raise exception 'לא ניתן להחליף ציור בפריט מוגמר.'; end if;
  update public.orders set status='ready',confirmed_at=now() where id=p_order_id;
  insert into public.order_events(order_id,type,from_status,to_status,actor) values(p_order_id,'confirmed',v_order.status,'ready',auth.uid());
end $$;
revoke all on function public.confirm_order(uuid,jsonb) from public,anon;
grant execute on function public.confirm_order(uuid,jsonb) to authenticated;

-- An allocated, but unconfirmed, stock request must not auto-promote to ready
-- if an artist updates quality/production state. Cancellation already releases
-- the allocation atomically using the existing RPC.
alter function public.refresh_order(uuid) rename to refresh_production_order;
revoke all on function public.refresh_production_order(uuid) from public,anon,authenticated;
create function public.refresh_order(p_order_id uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if exists(select 1 from public.orders where id=p_order_id and stock_only and status in ('request','awaiting_confirmation')) then
    update public.orders set needs_attention=not public.order_is_ready(p_order_id) where id=p_order_id;
    return;
  end if;
  perform public.refresh_production_order(p_order_id);
end $$;
revoke all on function public.refresh_order(uuid) from public,anon,authenticated;

-- A damaged one-of-a-kind unit cannot be silently replaced by production.
alter function public.replace_unit(uuid) rename to replace_production_unit;
revoke all on function public.replace_production_unit(uuid) from public,anon,authenticated;
create function public.replace_unit(p_unit_id uuid)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if not public.is_artist() then raise exception 'אין הרשאה.'; end if;
  if exists(select 1 from public.order_item_allocations al join public.order_items i on i.id=al.order_item_id join public.orders o on o.id=i.order_id
    where al.ceramic_unit_id=p_unit_id and al.released_at is null and o.stock_only) then
    raise exception 'זהו פריט ייחודי; יש לתאם עם הלקוח ולבטל את הבקשה במקום להחליף אוטומטית.';
  end if;
  return public.replace_production_unit(p_unit_id);
end $$;
revoke all on function public.replace_unit(uuid) from public,anon;
grant execute on function public.replace_unit(uuid) to authenticated;
