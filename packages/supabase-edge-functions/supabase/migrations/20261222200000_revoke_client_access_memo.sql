-- 메모 도메인의 클라이언트 직접 접근 회수: 소개 페이지 메모 수 RPC(memo.get_memo_count)를 anon·authenticated에서 거둔다.
-- 노션 DB-1337 Phase 5(#10). 대상 플래그: API_SERVER.dataApi.memo · memoList · weeklyReportTest.
--
-- **운영 미적용 파일이다. 아래를 모두 확인한 뒤에만 적용한다(하나라도 아니면 적용하지 않는다).**
-- **① 이 파일의 플래그(memo·memoList·weeklyReportTest)를 true로 켠 웹 배포가 나가 있다(소개 페이지 메모 수가 GET /public/memo-count로 간다).**
-- **② 확장 스토어 배포 후 구버전 확장 사용자 비율을 확인했다 — 구버전은 Supabase에 직접 접근하므로 회수하면 깨진다.**
-- **③ 앱 스토어 배포 후 구버전 앱 사용자 비율을 확인했다 — 이 파일이 거두는 RPC는 앱이 부르지 않아 해당 없음이지만, 같은 조건으로 확인한다.**
-- **④ 설계서(#10)의 "적용 직전 확인" 항목(남은 직접 접근 재검색, 운영 ACL 재확인)을 마쳤다.**
-- 적용 순서: 20261222160000(api_server의 get_memo_count 실행 권한)이 먼저 적용돼 있어야 한다 — 아래 확인 블록이 없으면 중단한다.
--
-- 이 파일이 하는 일
--   memo.get_memo_count() 의 execute 를 public·anon·authenticated 에서 회수한다. API 서버는 api_server 역할에 따로 받은 실행 권한(20261222160000)으로 계속 부른다.
--   SECURITY DEFINER 라 get_public_stats() 같은 다른 DB 함수가 내부에서 부르는 것은 영향이 없다(소유자 postgres 권한).
--
-- **회수하지 않은 것(남은 직접 접근) — 이 파일에서 일부러 뺐다**
--   - memo.memo 테이블(anon·authenticated 직접 권한과 RLS 정책): e2e(`e2e/tests/lib/cleanup.ts`의 globalTeardown·정리, `*.real.test.ts`)가
--     테스트 계정 JWT(authenticated)로 memo.memo 를 직접 insert·delete·select 한다. e2e 를 API 경유로 바꾸기 전에 회수하면 e2e 정리가 실패한다.
--     바꾼 뒤 아래 "보류" 블록의 주석을 풀어 적용한다.
--   - service_role·postgres 로 쓰는 것(Edge Function, .github/scripts, backfillPageKeys.mjs)은 이 회수와 무관하다(권한이 그대로다).
--
-- 되돌리기(실행 전 운영 ACL: get_memo_count = {=X/postgres, postgres=X, anon=X, authenticated=X, service_role=X, api_server=X})
--   grant execute on function memo.get_memo_count() to public, anon, authenticated;

do $$
begin
  if not has_function_privilege('api_server', 'memo.get_memo_count()', 'execute') then
    raise exception 'api_server 가 memo.get_memo_count() 를 실행할 수 없다. 20261222160000 을 먼저 적용한다';
  end if;
end
$$;

revoke execute on function memo.get_memo_count() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- [보류] memo.memo — e2e 가 API 경유로 바뀐 뒤 주석을 풀어 적용한다.
--
--   drop policy if exists "All" on memo.memo;
--   drop policy if exists "Public memos viewable by everyone" on memo.memo;
--   drop policy if exists "Select own memos" on memo.memo;
--   drop policy if exists "Users can delete own memos" on memo.memo;
--   drop policy if exists "Users can insert own memos" on memo.memo;
--   drop policy if exists "Users can update own memos" on memo.memo;
--   revoke all on table memo.memo from anon, authenticated;
--
--   되돌리기(운영 현재 정의, 2026-12-22 조회: 테이블 ACL anon·authenticated = arwdDxt)
--     grant all on table memo.memo to anon, authenticated;
--     create policy "All" on memo.memo for all to public
--       using ((select auth.uid() as uid) = user_id) with check ((select auth.uid() as uid) = user_id);
--     create policy "Public memos viewable by everyone" on memo.memo for select to public
--       using ((is_public = true) or (auth.uid() = user_id));
--     create policy "Select own memos" on memo.memo for select to authenticated
--       using ((select auth.uid() as uid) = user_id);
--     create policy "Users can delete own memos" on memo.memo for delete to public using (auth.uid() = user_id);
--     create policy "Users can insert own memos" on memo.memo for insert to public with check (auth.uid() = user_id);
--     create policy "Users can update own memos" on memo.memo for update to public using (auth.uid() = user_id);
-- ---------------------------------------------------------------------------------------------------------------------
