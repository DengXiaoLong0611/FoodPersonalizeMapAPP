create schema if not exists private;
create table private.books (
 owner text primary key, rev bigint not null default 0, data jsonb not null default '{}'
);
create table private.pictures (
 owner text, id uuid, profile text, body text not null, created timestamptz default now(), primary key(owner,id)
);
create table private.config(hash text not null);
alter table private.books enable row level security;
alter table private.pictures enable row level security;
alter table private.config enable row level security;
revoke all on schema private from public, anon, authenticated;
create function public.food_call(secret text, who text, op text, arg jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if not exists(select from private.config where hash=encode(sha256(convert_to(secret,'UTF8')),'hex')) then
 raise insufficient_privilege;
 end if;
 if op='read' then
 select jsonb_build_object('rev',rev,'data',data) into result from private.books where owner=who;
 return coalesce(result,'{"rev":0,"data":{}}');
 elsif op='write' then
 insert into private.books(owner) values(who) on conflict do nothing;
 update private.books set rev=rev+1,data=arg->'data' where owner=who and rev=(arg->>'rev')::bigint;
 return to_jsonb(found);
 elsif op='photo' then
 select to_jsonb(body) into result from private.pictures where owner=who and id=(arg->>'id')::uuid;
 return result;
 elsif op='upload' then
 perform pg_advisory_xact_lock(hashtext(who));
 delete from private.pictures p where p.owner=who and p.created<now()-interval '24 hours'
 and not exists(select from private.books b where b.owner=who and strpos((b.data->'records')::text,p.id::text)>0);
 if (select count(*) from private.pictures where owner=who)>=40 then return 'false'; end if;
 insert into private.pictures(owner,id,profile,body) values(who,(arg->>'id')::uuid,arg->>'profile',arg->>'body');
 return 'true';
 elsif op='owned' then
 return to_jsonb((select count(*) from private.pictures where owner=who and profile=arg->>'profile' and id::text in (select jsonb_array_elements_text(arg->'ids'))));
 elsif op='release' then
 delete from private.pictures p where owner=who and profile=arg->>'profile' and id::text in (select jsonb_array_elements_text(arg->'ids'))
 and not exists(select from private.books b where b.owner=who and strpos((b.data->'records')::text,p.id::text)>0);
 return 'true';
 end if;
 raise exception 'unknown operation';
end $$;
revoke all on function public.food_call from public, authenticated;
grant execute on function public.food_call to anon;
