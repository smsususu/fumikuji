-- ふみくじ文庫 Googleログイン用：Supabase の SQL Editor で1回だけ実行する（2026-12-24 案）
-- 秘密情報は含まない。実行は角倉さん本人が Supabase 管理画面で行う。

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.shelf (
  user_id uuid not null references auth.users(id) on delete cascade,
  work_id text not null,
  saved boolean not null default false,
  liked boolean not null default false,
  finished boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, work_id)
);

create table if not exists public.history (
  user_id uuid not null references auth.users(id) on delete cascade,
  work_id text not null,
  read_at timestamptz not null,
  primary key (user_id, work_id, read_at)
);

alter table public.profiles enable row level security;
alter table public.shelf    enable row level security;
alter table public.history  enable row level security;

-- 自分の行だけ読み書きできる
create policy "profiles_own" on public.profiles for all using (id = auth.uid()) with check (id = auth.uid());
create policy "shelf_own"    on public.shelf    for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "history_own"  on public.history  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 退会：自分のアカウントを消す（関連行は on delete cascade で消える）
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- 読者数の集計（管理画面の SQL Editor で角倉さんだけが実行。公開しない）
-- 登録ユーザー数:            select count(*) from public.profiles;
-- ログインして読了した人数:   select count(distinct user_id) from public.history;
-- 直近30日に読了した人数:     select count(distinct user_id) from public.history where read_at > now() - interval '30 days';

-- ログイン済みユーザー(authenticated)に表の権限を付ける。
-- 作成時に「新しい表へ自動でAPI権限を付ける」をオフにしたため必要。未ログイン(anon)には付けない。
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.shelf    to authenticated;
grant select, insert, update, delete on public.history  to authenticated;
