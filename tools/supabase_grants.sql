-- 追加分だけ（先に supabase_setup.sql を実行済みの場合はこれだけ実行する。Database モードで Run）
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.shelf    to authenticated;
grant select, insert, update, delete on public.history  to authenticated;
