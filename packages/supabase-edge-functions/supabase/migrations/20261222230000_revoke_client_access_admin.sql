-- 관리자 도메인의 클라이언트 직접 접근 회수: 관리자 RPC 9개의 실행 권한과 memo.profiles 의 anon·authenticated 권한·정책을 거둔다.
-- 노션 DB-1337 Phase 5(#10). 대상 플래그: API_SERVER.dataApi.admin.
--
-- **운영 미적용 파일이다. 아래를 모두 확인한 뒤에만 적용한다(하나라도 아니면 적용하지 않는다).**
-- **① 이 파일의 플래그(admin)를 true로 켠 웹 배포가 나가 있다(관리자 화면과 관리자 여부 확인이 /admin/* 로 간다).**
-- **② 확장 스토어 배포 후 구버전 확장 사용자 비율을 확인했다 — 관리자 화면은 웹에만 있지만, 구버전 확장이 관리자 여부(checkIsAdmin)를 직접 조회하면 깨진다.**
-- **③ 앱 스토어 배포 후 구버전 앱 사용자 비율을 확인했다 — 같은 이유다.**
-- **④ 설계서(#10)의 "적용 직전 확인" 항목(남은 직접 접근 재검색, 운영 ACL 재확인)을 마쳤다.**
-- 적용 순서: 20261222190000(관리자 짝 함수·is_admin_for_user)이 먼저 적용돼 있어야 한다 — 아래 확인 블록이 없으면 중단한다.
--
-- 이 파일이 하는 일
--   - 관리자 RPC 9개(get_admin_stats·get_user_growth·get_active_users_stats·get_admin_ga_daily_metrics·get_admin_weekly_retention·
--     get_admin_monthly_rewrite_rate·get_admin_users·get_admin_feedbacks·get_admin_feedback)의 execute 를 public·anon·authenticated 에서 회수한다.
--     API 서버는 짝 함수(*_for_user)로 부르고, 짝 함수는 SECURITY DEFINER 라 원본을 소유자(postgres) 권한으로 부른다 — 영향이 없다.
--     (회수 전에는 public·anon 에게도 실행 권한이 열려 있었다. 함수 안의 관리자 검사가 막아 주고 있었을 뿐이다.)
--   - memo.profiles: anon·authenticated 권한 전부 회수 + 정책 5개 삭제. 클라이언트는 checkIsAdmin 에서만 읽었고(코드 검색 결과 그 한 곳),
--     API 는 is_admin_for_user(SECURITY DEFINER)로 판정한다. 가입 트리거(create_default_user_data 등)는 SECURITY DEFINER 라 영향이 없다.
--
-- **회수하지 않은 것(남은 직접 접근)**
--   - 이 파일의 대상을 쓰는 클라이언트 직접 접근은 admin 플래그가 켜지면 남지 않는다(코드 검색: 플래그 분기 밖의 `.from("profiles")`·관리자 `.rpc(` 호출 없음).
--   - get_public_stats()(public·anon 실행 가능, SECURITY DEFINER): 부르는 곳이 없지만 관리자 도메인이 아니라 이 파일에서 건드리지 않는다. 별도로 정리한다.
--   - service_role·postgres 로 쓰는 것은 이 회수와 무관하다.
--
-- 되돌리기(운영 현재 정의, 2026-12-22 조회)
--   -- profiles ACL: anon·authenticated = arwdDxt(전체)
--   grant all on table memo.profiles to anon, authenticated;
--   create policy "Public profiles viewable by everyone" on memo.profiles for select to public using (true);
--   create policy "Users can insert own profile" on memo.profiles for insert to public with check (auth.uid() = user_id);
--   create policy "Users can update own profile" on memo.profiles for update to public using (auth.uid() = user_id);
--   create policy "insert" on memo.profiles for insert to public with check ((select auth.uid() as uid) = user_id);
--   create policy "profiles can be read by anyone" on memo.profiles for select to authenticated using (true);
--   -- RPC ACL: 아래 6개는 public·anon·authenticated, 나머지 3개(ga_daily_metrics·weekly_retention·monthly_rewrite_rate)는 authenticated 만
--   grant execute on function memo.get_admin_stats(boolean) to public, anon, authenticated;
--   grant execute on function memo.get_user_growth(integer, boolean) to public, anon, authenticated;
--   grant execute on function memo.get_active_users_stats(boolean) to public, anon, authenticated;
--   grant execute on function memo.get_admin_users(text) to public, anon, authenticated;
--   grant execute on function memo.get_admin_feedbacks(text, integer, integer) to public, anon, authenticated;
--   grant execute on function memo.get_admin_feedback(bigint) to public, anon, authenticated;
--   grant execute on function memo.get_admin_ga_daily_metrics(integer) to authenticated;
--   grant execute on function memo.get_admin_weekly_retention(date, integer) to authenticated;
--   grant execute on function memo.get_admin_monthly_rewrite_rate() to authenticated;

do $$
begin
  if to_regprocedure('memo.is_admin_for_user(uuid)') is null
    or to_regprocedure('memo.get_admin_stats_for_user(uuid, boolean)') is null
    or to_regprocedure('memo.get_user_growth_for_user(uuid, integer, boolean)') is null
    or to_regprocedure('memo.get_active_users_stats_for_user(uuid, boolean)') is null
    or to_regprocedure('memo.get_admin_ga_daily_metrics_for_user(uuid, integer)') is null
    or to_regprocedure('memo.get_admin_weekly_retention_for_user(uuid, date, integer)') is null
    or to_regprocedure('memo.get_admin_monthly_rewrite_rate_for_user(uuid)') is null
    or to_regprocedure('memo.get_admin_users_for_user(uuid, text)') is null
    or to_regprocedure('memo.get_admin_feedbacks_for_user(uuid, text, integer, integer)') is null
    or to_regprocedure('memo.get_admin_feedback_for_user(uuid, bigint)') is null
  then
    raise exception '관리자 짝 함수(*_for_user)·is_admin_for_user 가 없다. 20261222190000 을 먼저 적용한다';
  end if;
end
$$;

-- 관리자 여부 조회용 profiles
drop policy if exists "Public profiles viewable by everyone" on memo.profiles;
drop policy if exists "Users can insert own profile" on memo.profiles;
drop policy if exists "Users can update own profile" on memo.profiles;
drop policy if exists "insert" on memo.profiles;
drop policy if exists "profiles can be read by anyone" on memo.profiles;
revoke all on table memo.profiles from anon, authenticated;

-- 관리자 RPC 9개
revoke execute on function memo.get_admin_stats(boolean) from public, anon, authenticated;
revoke execute on function memo.get_user_growth(integer, boolean) from public, anon, authenticated;
revoke execute on function memo.get_active_users_stats(boolean) from public, anon, authenticated;
revoke execute on function memo.get_admin_ga_daily_metrics(integer) from public, anon, authenticated;
revoke execute on function memo.get_admin_weekly_retention(date, integer) from public, anon, authenticated;
revoke execute on function memo.get_admin_monthly_rewrite_rate() from public, anon, authenticated;
revoke execute on function memo.get_admin_users(text) from public, anon, authenticated;
revoke execute on function memo.get_admin_feedbacks(text, integer, integer) from public, anon, authenticated;
revoke execute on function memo.get_admin_feedback(bigint) from public, anon, authenticated;
