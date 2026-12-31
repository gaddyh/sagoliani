-- Read-only list of additional public photos for available physical units.
-- Only explicitly named, uploaded angle files are included; no other bucket objects.
create view public.storefront_stock_photos as
select s.id as unit_id, o.name as photo_path
from public.storefront_stock s
join storage.objects o on o.bucket_id='stock-photos'
  and split_part(o.name,'/',1)=s.id::text
  and o.name ~ ('^' || s.id::text || '/angle-[0-9]{2}[.]webp$')
where o.name <> s.photo_path;
revoke all on public.storefront_stock_photos from public,anon,authenticated;
grant select on public.storefront_stock_photos to anon,authenticated;
