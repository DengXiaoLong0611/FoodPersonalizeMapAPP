-- Keep the reservation outside data/rev so editing a shop cannot overwrite it.
alter table private.books add column payment_intent jsonb;
create function food_internal.checkout(secret text,who text,op text,arg jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  pending jsonb;
  purchase text := arg->>'id';
begin
  -- Verify the server credential before acquiring a row lock.
  perform food_internal.food_call(secret,who,'read','{}');
  select b.payment_intent into pending from private.books b
    where b.owner=who and who ~ '^(test|live):[a-f0-9]{64}$'
      and jsonb_array_length(b.data->'records')>0 for update;
  if not found then return '{"error":"empty"}'; end if;
  if food_internal.has_export(secret,who) then return '{"error":"paid"}'; end if;
  if op='reserve' then
    if (pending->>'expires')::timestamptz>now() then
      if pending->>'url' is null then return '{"error":"busy"}'; end if;
      if exists(select from private.food_orders o where o.owner=who
        and o.checkout=pending->>'id' and o.tx is null)
        and pending->>'product'=arg->>'product' then
        return jsonb_build_object('url',pending->>'url');
      end if;
    end if;
    update private.books set payment_intent=jsonb_build_object(
      'nonce',arg->>'nonce','product',arg->>'product','expires',now()+interval '45 seconds'
    ) where owner=who;
    return '{"reserved":true}';
  end if;
  if op='finish' and pending->>'nonce'=arg->>'nonce' and pending->>'url' is null
    and purchase ~ '^ch_[a-zA-Z0-9_-]+$' and arg->>'url' like 'https://%' then
    insert into private.food_orders(checkout,owner) values(purchase,who)
      on conflict do nothing;
    if exists(select from private.food_orders o where o.owner=who and o.checkout=purchase and o.tx is null) then
      update private.books set payment_intent=pending||jsonb_build_object(
        'id',purchase,'url',arg->>'url','expires',now()+interval '20 minutes'
      ) where owner=who;
      return '{"saved":true}';
    end if;
  end if;
  return '{"error":"busy"}';
end $$;
revoke all on function food_internal.checkout from public, authenticated;
grant execute on function food_internal.checkout to anon;
create or replace function public.food_call(secret text,who text,op text,arg jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select case
    when op='entitled' then to_jsonb(food_internal.has_export(secret,who))
    when op in ('reserve','finish') then food_internal.checkout(secret,who,op,arg)
    else food_internal.dispatch(secret,who,op,arg) end
$$;
