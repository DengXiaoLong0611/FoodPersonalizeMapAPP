-- Sandbox transactions keep the legacy refund key. Live refunds are distinct
-- even if the payment processor issues identical IDs in both environments.
create or replace function food_internal.has_export(secret text,who text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  book jsonb := food_internal.food_call(secret,who,'read','{}');
  prefix text := case when who like 'live:%' then 'refund:live:' else 'refund:' end;
begin
  return exists (
    select from (
      select o.tx from private.food_orders o where o.owner=who
      union all select book->'data'->>'transaction'
    ) purchases
    where tx is not null and not exists (
      select from private.books b where b.owner=prefix||purchases.tx and b.rev>0
    )
  );
end $$;
revoke all on function food_internal.has_export from public, authenticated;
grant execute on function food_internal.has_export to anon;
create or replace function public.food_call(secret text,who text,op text,arg jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select case when op='entitled' then to_jsonb(food_internal.has_export(secret,who))
    else food_internal.dispatch(secret,who,op,arg) end
$$;
