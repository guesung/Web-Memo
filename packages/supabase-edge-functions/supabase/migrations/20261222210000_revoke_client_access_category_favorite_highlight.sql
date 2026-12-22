-- 카테고리·즐겨찾기·하이라이트 도메인의 클라이언트 직접 접근 회수: 즐겨찾기·하이라이트 메모 연결 테이블과 카테고리 뷰의 anon·authenticated 권한,
-- client 용 RLS 정책, 원본 RPC(create_memo_from_highlight·get_highlight_counts)의 실행 권한을 거둔다.
-- 노션 DB-1337 Phase 5(#10). 대상 플래그: API_SERVER.dataApi.category · favorite · highlight.
--
-- **운영 미적용 파일이다. 아래를 모두 확인한 뒤에만 적용한다(하나라도 아니면 적용하지 않는다).**
-- **① 이 파일의 플래그(category·favorite·highlight)를 true로 켠 웹 배포가 나가 있다.**
-- **② 확장 스토어 배포 후 구버전 확장 사용자 비율을 확인했다 — 구버전은 Supabase에 직접 접근하므로 회수하면 깨진다.**
-- **③ 앱 스토어 배포 후 구버전 앱 사용자 비율을 확인했다 — 앱이 이 도메인을 직접 부르면 같은 이유로 깨진다.**
-- **④ 설계서(#10)의 "적용 직전 확인" 항목(남은 직접 접근 재검색, 운영 ACL 재확인)을 마쳤다.**
-- 적용 순서: 20261222170000(api_server 정책·권한·create_memo_from_highlight_for_user)이 먼저 적용돼 있어야 한다 — 아래 확인 블록이 없으면 중단한다.
--
-- 이 파일이 하는 일
--   - memo.favorite·memo.highlight_memo_source·memo.category_with_count(뷰): anon·authenticated 권한 전부 회수 + client 용 정책 삭제.
--     api_server 는 자기 정책(api_server_*)과 권한으로 계속 쓴다. 정책은 `to public` 인 것도 지운다 — public 정책은 api_server 에도 걸리지만
--     auth.uid() 가 없어 어차피 통과하지 못했고, api_server 정책이 따로 허용한다.
--   - memo.create_memo_from_highlight(bigint, text)·memo.get_highlight_counts(text[]): execute 를 public·anon·authenticated 에서 회수한다.
--     API 서버는 짝 함수(create_memo_from_highlight_for_user)와 직접 집계 쿼리를 쓴다.
--   - category_with_count 는 어디서도 부르지 않는 security_invoker 뷰다(코드 검색 결과 없음). 그래도 anon·authenticated 에 전체 권한이 열려 있어 함께 거둔다.
--
-- **회수하지 않은 것(남은 직접 접근) — 이 파일에서 일부러 뺐다**
--   - memo.category·memo.highlight 테이블: e2e(`e2e/tests/lib/cleanup.ts`의 globalTeardown·정리, `tab-scroll.real.test.ts`,
--     `side-panel-guest-migration.real.test.ts`)가 테스트 계정 JWT(authenticated)로 직접 insert·delete·select 한다.
--     e2e 를 API 경유로 바꾼 뒤 아래 "보류" 블록의 주석을 풀어 적용한다.
--   - memo.get_highlight_counts_by_page_keys(text[]): 지금 코드에서 부르는 곳이 없지만(API 가 같은 집계를 직접 한다) 구버전 클라이언트가 부를 수 있고,
--     SECURITY INVOKER 라 highlight 의 RLS 를 그대로 타서 남의 데이터는 보이지 않는다. highlight 테이블 회수와 함께 정리한다.
--   - service_role·postgres 로 쓰는 것은 이 회수와 무관하다.
--
-- 되돌리기(운영 현재 정의, 2026-12-22 조회)
--   -- 테이블·뷰 ACL: anon·authenticated = arwdDxt(전체)
--   grant all on table memo.favorite to anon, authenticated;
--   grant all on table memo.category_with_count to anon, authenticated;
--   -- highlight_memo_source: authenticated = r(select)
--   grant select on table memo.highlight_memo_source to authenticated;
--   create policy favorite_delete_own on memo.favorite for delete to public using (auth.uid() = user_id);
--   create policy favorite_insert_own on memo.favorite for insert to public with check (auth.uid() = user_id);
--   create policy favorite_select_own on memo.favorite for select to public using (auth.uid() = user_id);
--   create policy favorite_update_own on memo.favorite for update to public using (auth.uid() = user_id) with check (auth.uid() = user_id);
--   create policy highlight_memo_source_select_own on memo.highlight_memo_source for select to authenticated using (auth.uid() = user_id);
--   -- RPC ACL: create_memo_from_highlight = authenticated 만, get_highlight_counts = public·anon·authenticated
--   grant execute on function memo.create_memo_from_highlight(bigint, text) to authenticated;
--   grant execute on function memo.get_highlight_counts(text[]) to public, anon, authenticated;

do $$
begin
  if not has_table_privilege('api_server', 'memo.favorite', 'select')
    or not has_table_privilege('api_server', 'memo.highlight_memo_source', 'select')
    or not has_table_privilege('api_server', 'memo.highlight', 'select')
    or not exists (select 1 from pg_policies where schemaname = 'memo' and tablename = 'favorite' and policyname = 'api_server_select_favorite')
    or not exists (select 1 from pg_policies where schemaname = 'memo' and tablename = 'highlight_memo_source' and policyname = 'api_server_select_highlight_memo_source')
    or to_regprocedure('memo.create_memo_from_highlight_for_user(uuid, bigint, text)') is null
  then
    raise exception 'api_server 의 즐겨찾기·하이라이트 권한·정책이 없다. 20261222170000 을 먼저 적용한다';
  end if;
end
$$;

-- 즐겨찾기
drop policy if exists favorite_delete_own on memo.favorite;
drop policy if exists favorite_insert_own on memo.favorite;
drop policy if exists favorite_select_own on memo.favorite;
drop policy if exists favorite_update_own on memo.favorite;
revoke all on table memo.favorite from anon, authenticated;

-- 하이라이트 → 메모 연결(읽기 전용 테이블)
drop policy if exists highlight_memo_source_select_own on memo.highlight_memo_source;
revoke all on table memo.highlight_memo_source from anon, authenticated;

-- 카테고리 뷰(security_invoker, 사용처 없음)
revoke all on table memo.category_with_count from anon, authenticated;

-- 원본 RPC
revoke execute on function memo.create_memo_from_highlight(bigint, text) from public, anon, authenticated;
revoke execute on function memo.get_highlight_counts(text[]) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- [보류] memo.category·memo.highlight — e2e 가 API 경유로 바뀐 뒤 주석을 풀어 적용한다.
--
--   drop policy if exists "all" on memo.category;
--   revoke all on table memo.category from anon, authenticated;
--   drop policy if exists highlight_delete_own on memo.highlight;
--   drop policy if exists highlight_insert_own on memo.highlight;
--   drop policy if exists highlight_select_own on memo.highlight;
--   drop policy if exists highlight_update_own on memo.highlight;
--   revoke all on table memo.highlight from anon, authenticated;
--   revoke execute on function memo.get_highlight_counts_by_page_keys(text[]) from public, anon, authenticated;
--
--   되돌리기(운영 현재 정의, 2026-12-22 조회: 테이블 ACL anon·authenticated = arwdDxt, get_highlight_counts_by_page_keys = public·anon·authenticated)
--     grant all on table memo.category to anon, authenticated;
--     create policy "all" on memo.category for all to authenticated
--       using ((select auth.uid() as uid) = user_id) with check ((select auth.uid() as uid) = user_id);
--     grant all on table memo.highlight to anon, authenticated;
--     create policy highlight_delete_own on memo.highlight for delete to public using (auth.uid() = user_id);
--     create policy highlight_insert_own on memo.highlight for insert to public with check (auth.uid() = user_id);
--     create policy highlight_select_own on memo.highlight for select to public using (auth.uid() = user_id);
--     create policy highlight_update_own on memo.highlight for update to public using (auth.uid() = user_id) with check (auth.uid() = user_id);
--     grant execute on function memo.get_highlight_counts_by_page_keys(text[]) to public, anon, authenticated;
-- ---------------------------------------------------------------------------------------------------------------------
