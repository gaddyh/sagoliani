-- Stop accepting deliveries on all NEW orders, while retaining historical orders.
create function public.enforce_pickup_only()
returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
  if tg_op='UPDATE' then
    if new.delivery_type is not distinct from old.delivery_type then return new; end if;
  end if;
  if new.delivery_type not in ('binyamina','sde-nehemia') then
    raise exception 'איסוף עצמי בלבד. אין משלוחים.' using errcode='23514';
  end if;
  return new;
end $$;
revoke all on function public.enforce_pickup_only() from public,anon,authenticated;
create trigger enforce_pickup_only
before insert or update of delivery_type on public.orders
for each row execute function public.enforce_pickup_only();
