create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  -- No role is ever granted by email here: sign-up no longer verifies the address.
  insert into public.profiles (id, email, status, approval_requested_at)
  values (new.id, lower(coalesce(new.email, '')), 'pending', now())
  on conflict (id) do nothing;
  return new;
end;
$function$;