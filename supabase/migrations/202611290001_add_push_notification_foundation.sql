-- Push notification foundation for Hogar Feliz.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  expo_push_token text not null unique,
  platform text not null check (platform in ('android', 'ios', 'web')),
  device_label text,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_enabled_idx on public.push_subscriptions (user_id, enabled);
alter table public.push_subscriptions enable row level security;
create policy "Users can view their own push subscriptions" on public.push_subscriptions for select to authenticated using (auth.uid() = user_id);
create policy "Users can register their own push subscriptions" on public.push_subscriptions for insert to authenticated with check (auth.uid() = user_id);
create policy "Users can update their own push subscriptions" on public.push_subscriptions for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can delete their own push subscriptions" on public.push_subscriptions for delete to authenticated using (auth.uid() = user_id);

create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  task_assignments boolean not null default true,
  task_reminders boolean not null default true,
  task_completions boolean not null default true,
  shopping_updates boolean not null default true,
  household_updates boolean not null default true,
  hogarbot_suggestions boolean not null default true,
  quiet_hours_enabled boolean not null default false,
  quiet_hours_start time not null default '22:00',
  quiet_hours_end time not null default '07:00',
  updated_at timestamptz not null default now()
);
alter table public.notification_preferences enable row level security;
create policy "Users can view their own notification preferences" on public.notification_preferences for select to authenticated using (auth.uid() = user_id);
create policy "Users can create their own notification preferences" on public.notification_preferences for insert to authenticated with check (auth.uid() = user_id);
create policy "Users can update their own notification preferences" on public.notification_preferences for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);