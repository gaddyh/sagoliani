-- Price-only correction; preserve stock filters, grants, orders and reservation logic.
update public.product_sizes s
set price_ils = v.price
from (values ('ella-platter','מגש',180::numeric),('mika-plate','צלחת',180::numeric),('river-stones','גדול',210::numeric),('river-stones','בינוני',165::numeric)) v(product_id,label,price)
where s.product_id=v.product_id and s.label=v.label;

create or replace view stock_internal.stock_eligible as
select u.id,u.product_id,
  case when u.product_id='river-stones' then 'צלחת הגשה ״אבני נחל״ – ' || case u.size_label when 'גדול' then 'גדולה' else 'בינונית' end else p.name end as product_name,
  case when u.product_id='ella-platter' then 'מגש הגשה בעבודת יד · כ־33×14 ס״מ' else p.description end as description,
  u.size_label,u.material,a.name as artwork_name,
  case when u.product_id='gaddy-plate' then 140
    when u.product_id='shay-bowl' and u.size_label='קוטר 20' then 98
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
