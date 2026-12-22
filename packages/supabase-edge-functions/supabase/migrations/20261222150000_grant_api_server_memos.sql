-- 내 메모 목록(GET /memos)을 API 서버(apps/api)로 옮기면서 전용 DB 역할 api_server가 메모와 카테고리를 읽을 수 있게 한다.
-- 노션 DB-1337 Phase 4(RLS -> 서버 권한 검사).
--
-- 지금까지는 웹·확장이 사용자 JWT로 supabase-js를 불러 RLS가 "내 메모"만 돌려줬다. api_server는 RLS를 건너뛰지 못하지만
-- 아래 정책이 모든 행을 열어 두므로(using (true)) 누구의 메모인지는 서버 코드가 확인한다 —
-- GET /memos의 모든 쿼리는 `user_id = 토큰의 사용자`로 시작한다(apps/api/src/memos/memos.store.ts).
--
-- 운영 적용 순서
--   1) 이 파일을 적용한다(권한만 늘어난다. 지금 동작은 바뀌지 않는다). API 배포보다 먼저여도 늦어도 된다 —
--      GET /memos만 이 권한이 필요하고, 메일 작업은 읽는 컬럼을 코드에서 고정해 영향이 없다.
--   2) SUPABASE_ANON_KEY가 api.env에 실리도록 cd-api-oracle.yml로 API를 배포한다.
--
-- 되돌리기
--   -- 메일 작업이 읽는 컬럼만 남긴다(20261222110000의 상태)
--   revoke select on memo.memo from api_server;
--   grant select (id, user_id, title, url, memo, created_at, deleted_at, "isWish") on memo.memo to api_server;
--   drop policy api_server_select_category on memo.category;
--   revoke select on memo.category from api_server;

-- 메모: 목록이 행 전체(*)를 돌려주므로 열 단위 권한(메일 작업용으로 좁혀 둔 것)을 테이블 전체 읽기로 넓힌다. 쓰기는 주지 않는다.
-- 이미 있는 정책 api_server_select_memo(20261222110000)가 읽기 행을 모두 연다.
grant select on memo.memo to api_server;

-- 카테고리: 읽기만. 메모에 붙여 이름·색을 돌려준다.
grant select on memo.category to api_server;

drop policy if exists api_server_select_category on memo.category;
create policy api_server_select_category on memo.category
  for select to api_server using (true);
