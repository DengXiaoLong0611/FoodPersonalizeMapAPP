-- Keep the privileged implementation outside the exposed API schema.
-- The existing secret check still runs before every book or payment operation.
create schema food_internal;
revoke all on schema food_internal from public, anon, authenticated;
grant usage on schema food_internal to anon;
alter function public.food_call(text,text,text,jsonb) set schema food_internal;

create table private.food_orders (
  checkout text primary key,
  owner text not null references private.books(owner),
  tx text unique,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index food_orders_owner on private.food_orders(owner,created_at desc);
alter table private.food_orders enable row level security;
revoke all on private.food_orders from public, anon, authenticated;

create function food_internal.dispatch(secret text, who text, op text, arg jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  book jsonb;
  txid text := arg->>'tx';
  checkout_id text := arg->>'id';
begin
  if op not in ('register','settle','entitled') then
    return food_internal.food_call(secret,who,op,arg);
  end if;
  book := food_internal.food_call(secret,who,'read','{}');
  if who !~ '^(test|live):[a-f0-9]{64}$' or (book->>'rev')::bigint = 0 then return 'false'; end if;
  if op='entitled' then
    return to_jsonb(exists(
      select from private.food_orders o where o.owner=who and o.tx is not null
        and not exists(select from private.books b where b.owner='refund:'||o.tx and b.rev>0)
    ) or (book->'data'->>'transaction' is not null and not exists(
      select from private.books b where b.owner='refund:'||(book->'data'->>'transaction') and b.rev>0
    )));
  end if;
  if checkout_id is null or checkout_id !~ '^ch_[a-zA-Z0-9_-]+$' then return 'false'; end if;
  if op='register' then
    insert into private.food_orders(checkout,owner) values(checkout_id,who)
      on conflict do nothing;
    return to_jsonb(exists(select from private.food_orders o where o.checkout=checkout_id and o.owner=who and o.tx is null));
  end if;
  if txid is null or txid !~ '^(tran|tx)_[a-zA-Z0-9_]+$' then return 'false'; end if;
  -- A delayed payment remains valid after another checkout was started.
  -- Legacy open checkouts were stored inside the book.
  if book->'data'->>'checkout'=checkout_id then
    insert into private.food_orders(checkout,owner) values(checkout_id,who) on conflict do nothing;
  end if;
  update private.food_orders set tx=txid,paid_at=coalesce(paid_at,now())
    where checkout=checkout_id and owner=who and (tx is null or tx=txid);
  return to_jsonb(found or coalesce(book->'data'->>'transaction'=txid,false));
end $$;
revoke all on function food_internal.dispatch from public, authenticated;
grant execute on function food_internal.dispatch to anon;
create function public.food_call(secret text, who text, op text, arg jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select food_internal.dispatch(secret, who, op, arg)
$$;
revoke all on function public.food_call from public, authenticated;
grant execute on function public.food_call to anon;
