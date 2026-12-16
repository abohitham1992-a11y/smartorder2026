alter table public.profiles add column trial_started_at timestamptz;

-- Access = approved for good, or still waiting and inside the 48 hours after the trial began.
create or replace function public.is_approved(_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
     where id = _user_id
       and (
         status = 'approved'
         or (
           status = 'pending'
           and trial_started_at is not null
           and now() < trial_started_at + interval '48 hours'
         )
       )
  )
$$;

-- First sign-in starts the trial once, on the database clock, and files the approval request.
create or replace function public.start_account_trial()
returns table (started_at timestamptz, server_now timestamptz)
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  update public.profiles p
     set trial_started_at = now(),
         approval_requested_at = coalesce(p.approval_requested_at, now()),
         updated_at = now()
   where p.id = auth.uid() and p.status = 'pending' and p.trial_started_at is null;
  return query
    select p.trial_started_at, now() from public.profiles p where p.id = auth.uid();
end;
$$;
revoke execute on function public.start_account_trial() from public, anon;
grant execute on function public.start_account_trial() to authenticated;