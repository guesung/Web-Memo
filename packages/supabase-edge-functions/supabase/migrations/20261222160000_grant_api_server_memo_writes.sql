-- 메모 쓰기·휴지통·통계(POST/PUT/PATCH/DELETE /memos 등)를 API 서버(apps/api)로 옮기면서 전용 DB 역할 api_server가
-- 메모를 만들고 고치고 지울 수 있게 한다. 노션 DB-1337 Phase 5(메모 도메인).
--
-- 20261222150000(읽기)에 이어지는 파일이다. api_server는 RLS를 건너뛰지 못하지만 아래 정책이 행을 모두 열어 두므로
-- (using/with check (true)) 누구의 메모인지는 서버 코드가 확인한다 — 모든 쓰기 쿼리는 `user_id = 토큰의 사용자`를 조건으로 가진다
-- (apps/api/src/memos/memos.store.ts). 예외로 DELETE 정책만 DB가 한 번 더 막는다: 영구 삭제는 휴지통(deleted_at)에 있는 행만 된다.
--
-- 운영 적용 전 확인 필요
--   1) memo.memo의 트리거 함수는 전부 SECURITY DEFINER가 아니라 쓰는 역할(api_server)의 권한으로 돈다(운영 DB 확인).
--      public.update_category_memo_count가 INSERT/UPDATE/DELETE 때 `UPDATE memo.category SET memo_count = memo_count ± 1`을
--      하므로 아래에서 memo.category의 memo_count 열 UPDATE 권한과 정책을 준다. 그 밖의 트리거는 memo.memo의 NEW 행만 바꾼다.
--      마지막 DO 블록은 SECURITY DEFINER가 아닌 트리거를 NOTICE로 계속 알려 준다(새 트리거가 생겼을 때를 위해).
--   2) 이 파일은 API 배포보다 먼저여도 늦어도 된다. 메모 쓰기 플래그(API_SERVER.dataApi)를 켜기 전에만 적용되어 있으면 된다.
--
-- 되돌리기
--   drop policy api_server_insert_memo on memo.memo;
--   drop policy api_server_update_memo on memo.memo;
--   drop policy api_server_delete_memo on memo.memo;
--   revoke insert, update, delete on memo.memo from api_server;
--   revoke execute on function memo.get_memo_count() from api_server;
--   drop policy api_server_update_category on memo.category;
--   revoke update (memo_count) on memo.category from api_server;
--   (id 시퀀스 usage 권한은 남겨도 무해하다)

-- 쓸 수 있는 열을 API가 받는 필드로 좁힌다. 공유 기능이 관리하는 열(is_public·shared_at·*_count)과 소유자(user_id)는
-- 바꿀 수 없다. user_id는 새 행을 만들 때만 넣는다.
grant insert (
  id, user_id, title, url, memo, "favIconUrl", impression, "actionItem",
  "isWish", "isStar", "isReading", "plannedDate", category_id, page_key,
  created_at, updated_at, deleted_at
) on memo.memo to api_server;

grant update (
  title, url, memo, "favIconUrl", impression, "actionItem",
  "isWish", "isStar", "isReading", "plannedDate", category_id, page_key,
  created_at, updated_at, deleted_at
) on memo.memo to api_server;

-- 영구 삭제는 DELETE 권한이 필요하다. 정책이 deleted_at이 찍힌 행으로 한정한다.
grant delete on memo.memo to api_server;

-- id 기본값이 시퀀스(serial/identity)라 새 메모를 만들려면 nextval 권한이 필요하다.
do $$
declare
  sequence_name text := pg_get_serial_sequence('memo.memo', 'id');
begin
  if sequence_name is not null then
    execute format('grant usage on sequence %s to api_server', sequence_name);
  end if;
end
$$;

drop policy if exists api_server_insert_memo on memo.memo;
create policy api_server_insert_memo on memo.memo
  for insert to api_server with check (true);

drop policy if exists api_server_update_memo on memo.memo;
create policy api_server_update_memo on memo.memo
  for update to api_server using (true) with check (true);

drop policy if exists api_server_delete_memo on memo.memo;
create policy api_server_delete_memo on memo.memo
  for delete to api_server using (deleted_at is not null);

-- 카테고리: update_category_memo_count 트리거가 memo_count만 갱신한다. 열 권한을 그 하나로 좁혀 정책이 넓어도(using true)
-- 이름·색·소유자는 바꿀 수 없다. 트리거가 남의 카테고리를 건드리는 경우는 메모의 category_id가 남의 것일 때뿐이다.
grant select (id, memo_count) on memo.category to api_server;
grant update (memo_count) on memo.category to api_server;

drop policy if exists api_server_update_category on memo.category;
create policy api_server_update_category on memo.category
  for update to api_server using (true) with check (true);

-- 소개 화면의 공개 메모 수(GET /public/memo-count)는 지금 anon이 RPC로 부르는 같은 함수를 쓴다.
grant execute on function memo.get_memo_count() to api_server;

-- 확인용: SECURITY DEFINER가 아닌 트리거 함수를 알려 준다(위 "운영 적용 전 확인 필요" 1)
do $$
declare
  trigger_row record;
begin
  for trigger_row in
    select t.tgname, p.proname
    from pg_trigger t
    join pg_proc p on p.oid = t.tgfoid
    where t.tgrelid = 'memo.memo'::regclass
      and not t.tgisinternal
      and not p.prosecdef
  loop
    raise notice 'memo.memo 트리거 % (함수 %)는 SECURITY DEFINER가 아닙니다. 다른 테이블을 쓰는지 확인하세요', trigger_row.tgname, trigger_row.proname;
  end loop;
end
$$;
