-- 카테고리·즐겨찾기·하이라이트·하이라이트 메모 연결 API(/categories, /favorites, /highlights, /highlight-memos)를 API 서버(apps/api)로
-- 옮기면서 전용 DB 역할 api_server가 그 테이블을 읽고 쓸 수 있게 한다. 노션 DB-1337 Phase 5(도메인 ②).
--
-- 20261222150000·160000(메모)에 이어지는 파일이다. api_server는 RLS를 건너뛰지 못하지만 아래 정책이 행을 모두 열어 두므로
-- (using/with check (true)) 누구의 데이터인지는 서버 코드가 확인한다 — 모든 쿼리는 `user_id = 토큰의 사용자`를 조건으로 가진다
-- (apps/api/src/{categories,favorites,highlights,highlight-memos}). 원본 정책(`auth.uid() = user_id`)은 api_server 접속에서
-- auth.uid()가 null이라 아무 행도 통과시키지 못하므로 이 역할 전용 정책이 따로 필요하다.
--
-- RPC 처리
--   - memo.get_highlight_counts: SECURITY INVOKER + RLS 의존이라 api_server에는 쓰지 않는다. 같은 집계를
--     `user_id = 토큰의 사용자` 조건의 SQL로 API가 직접 한다(함수 권한을 열지 않는다).
--   - memo.create_memo_from_highlight: SECURITY DEFINER지만 본문이 `auth.uid()`로 사용자를 정한다(api_server 접속에서는 null이라
--     항상 PT401로 실패). 로직은 그대로 두고 사용자를 인자로 받는 짝 함수 create_memo_from_highlight_for_user를 더한다.
--     SECURITY DEFINER라 메모·연결 테이블 쓰기와 memo.memo 트리거(category.memo_count 갱신 포함)는 함수 소유자 권한으로 돈다.
--     인자의 사용자를 믿을 수 있어야 하므로 api_server 외에는 실행할 수 없다.
--     !! 원본 함수를 고치면 이 함수도 같은 수정이 필요하다(복사본이다) !!
--
-- 트리거 확인(운영 DB)
--   - memo.highlight: ensure_memo_for_highlight(AFTER INSERT)는 SECURITY DEFINER라 api_server에 memo.memo 쓰기 권한이 필요 없다.
--     highlight_invalidate_page_key(BEFORE UPDATE OF url)는 NEW 행만 바꾸고, API는 url을 바꾸지 않아 돌지도 않는다.
--   - memo.category, memo.favorite, memo.highlight_memo_source: 트리거 없음.
--   - 카테고리를 지우면 FK(ON DELETE SET NULL)가 memo.memo.category_id를 비우고 update_category_memo_count 트리거가 돈다.
--     FK 동작은 테이블 소유자 권한으로 돌아 api_server에 memo.memo 권한이 더 필요하지 않다.
--
-- 운영 적용 순서
--   1) 이 파일을 적용한다(권한과 함수만 늘어난다. 지금 동작은 바뀌지 않는다). API 배포보다 먼저여도 늦어도 된다.
--      해당 도메인 플래그(API_SERVER.dataApi)를 켜기 전에만 적용되어 있으면 된다.
--
-- 되돌리기
--   drop function memo.create_memo_from_highlight_for_user(uuid, bigint, text);
--   drop policy api_server_select_highlight_memo_source on memo.highlight_memo_source;
--   revoke select on memo.highlight_memo_source from api_server;
--   drop policy api_server_select_highlight on memo.highlight;
--   drop policy api_server_insert_highlight on memo.highlight;
--   drop policy api_server_update_highlight on memo.highlight;
--   drop policy api_server_delete_highlight on memo.highlight;
--   revoke select, insert, update, delete on memo.highlight from api_server;
--   drop policy api_server_select_favorite on memo.favorite;
--   drop policy api_server_insert_favorite on memo.favorite;
--   drop policy api_server_update_favorite on memo.favorite;
--   drop policy api_server_delete_favorite on memo.favorite;
--   revoke select, insert, update, delete on memo.favorite from api_server;
--   drop policy api_server_insert_category on memo.category;
--   drop policy api_server_delete_category on memo.category;
--   revoke insert, delete on memo.category from api_server;
--   revoke update (name, color) on memo.category from api_server;
--   (memo.category의 select·update(memo_count)·update 정책은 메모 마이그레이션 것이라 남긴다. 시퀀스 usage 권한은 남겨도 무해하다)

-- 카테고리: 읽기(20261222150000)·memo_count 갱신(160000)은 이미 있다. 이름·색 수정, 만들기, 지우기를 더한다.
-- memo_count와 소유자(user_id)는 만들 때만 정한다(수정 불가). id는 일괄 저장(PUT /categories)이 기존 행을 가리킬 때 쓴다.
grant insert (id, name, user_id, color) on memo.category to api_server;
grant update (name, color) on memo.category to api_server;
grant delete on memo.category to api_server;

-- 소유자 없는 카테고리를 만들 수 없게 DB도 한 번 막는다(원본은 default auth.uid()가 채웠고, api_server에서는 null이다).
drop policy if exists api_server_insert_category on memo.category;
create policy api_server_insert_category on memo.category
  for insert to api_server with check (user_id is not null);

drop policy if exists api_server_delete_category on memo.category;
create policy api_server_delete_category on memo.category
  for delete to api_server using (true);

-- 즐겨찾기: 소유자(user_id)·id는 만들 때만. 수정은 주소·제목·파비콘(page_key는 주소에서 서버가 다시 계산한다)만.
grant select, delete on memo.favorite to api_server;
grant insert (user_id, url, page_key, title, "favIconUrl", created_at) on memo.favorite to api_server;
grant update (url, page_key, title, "favIconUrl") on memo.favorite to api_server;

drop policy if exists api_server_select_favorite on memo.favorite;
create policy api_server_select_favorite on memo.favorite
  for select to api_server using (true);

drop policy if exists api_server_insert_favorite on memo.favorite;
create policy api_server_insert_favorite on memo.favorite
  for insert to api_server with check (true);

drop policy if exists api_server_update_favorite on memo.favorite;
create policy api_server_update_favorite on memo.favorite
  for update to api_server using (true) with check (true);

drop policy if exists api_server_delete_favorite on memo.favorite;
create policy api_server_delete_favorite on memo.favorite
  for delete to api_server using (true);

-- 하이라이트: 수정은 색·메모·수정 시각만(원본 클라이언트가 쓰는 것). 주소를 바꾸지 않으므로 page_key 무효화 트리거는 돌지 않는다.
grant select, delete on memo.highlight to api_server;
grant insert (
  user_id, url, title, "favIconUrl", exact_text, prefix_text, suffix_text,
  text_position_start, color, note, page_key
) on memo.highlight to api_server;
grant update (color, note, updated_at) on memo.highlight to api_server;

drop policy if exists api_server_select_highlight on memo.highlight;
create policy api_server_select_highlight on memo.highlight
  for select to api_server using (true);

drop policy if exists api_server_insert_highlight on memo.highlight;
create policy api_server_insert_highlight on memo.highlight
  for insert to api_server with check (true);

drop policy if exists api_server_update_highlight on memo.highlight;
create policy api_server_update_highlight on memo.highlight
  for update to api_server using (true) with check (true);

drop policy if exists api_server_delete_highlight on memo.highlight;
create policy api_server_delete_highlight on memo.highlight
  for delete to api_server using (true);

-- 하이라이트-메모 연결: 읽기만. 만들기는 아래 함수가 한다.
grant select on memo.highlight_memo_source to api_server;

drop policy if exists api_server_select_highlight_memo_source on memo.highlight_memo_source;
create policy api_server_select_highlight_memo_source on memo.highlight_memo_source
  for select to api_server using (true);

-- 새 행의 id가 identity(시퀀스)라 만들려면 nextval 권한이 필요하다.
do $$
declare
  sequence_name text;
  table_name text;
begin
  foreach table_name in array array['memo.category', 'memo.favorite', 'memo.highlight'] loop
    sequence_name := pg_get_serial_sequence(table_name, 'id');
    if sequence_name is not null then
      execute format('grant usage on sequence %s to api_server', sequence_name);
    end if;
  end loop;
end
$$;

-- memo.create_memo_from_highlight(p_highlight_id, p_memo)의 사용자 인자 판. 본문은 사용자를 auth.uid() 대신 인자로 받는 것만 다르다.
-- 하이라이트가 내 것일 때만 행을 잠그고(for update) 연결이 이미 있으면 그대로 돌려주며, 없으면 메모와 연결을 한 트랜잭션에서 만든다.
-- 실패 SQLSTATE는 원본과 같다: 22023(필수 값 누락) · P0002(내 하이라이트가 아님). 사용자 없음(PT401)은 서버가 항상 사용자를 넘기므로 22023으로 둔다.
create function memo.create_memo_from_highlight_for_user(p_user_id uuid, p_highlight_id bigint, p_memo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := p_user_id;
  v_highlight memo.highlight%rowtype;
  v_memo_id bigint;
  v_deleted_at timestamptz;
begin
  if v_user_id is null or p_highlight_id is null or nullif(btrim(p_memo), '') is null then
    raise sqlstate '22023' using message = 'User, highlight and memo text are required';
  end if;

  select * into v_highlight
  from memo.highlight
  where id = p_highlight_id and user_id = v_user_id
  for update;

  if not found then
    raise sqlstate 'P0002' using message = 'Highlight not found';
  end if;

  select source.memo_id, existing.deleted_at
    into v_memo_id, v_deleted_at
  from memo.highlight_memo_source source
  join memo.memo existing on existing.id = source.memo_id
  where source.highlight_id = p_highlight_id and source.user_id = v_user_id;

  if found then
    return jsonb_build_object(
      'memo_id', v_memo_id,
      'highlight_id', p_highlight_id,
      'created', false,
      'deleted_at', v_deleted_at
    );
  end if;

  insert into memo.memo (user_id, memo, title, url, "favIconUrl", page_key)
  values (
    v_user_id,
    p_memo,
    coalesce(nullif(v_highlight.title, ''), v_highlight.url),
    v_highlight.url,
    v_highlight."favIconUrl",
    v_highlight.page_key
  )
  returning id into v_memo_id;

  insert into memo.highlight_memo_source (
    memo_id, highlight_id, user_id, exact_text, url, prefix_text,
    suffix_text, text_position_start, color
  ) values (
    v_memo_id, p_highlight_id, v_user_id, v_highlight.exact_text,
    v_highlight.url, v_highlight.prefix_text, v_highlight.suffix_text,
    v_highlight.text_position_start, v_highlight.color
  );

  return jsonb_build_object(
    'memo_id', v_memo_id,
    'highlight_id', p_highlight_id,
    'created', true,
    'deleted_at', null
  );
end;
$$;

-- 기본 권한이 anon·authenticated·service_role에도 실행을 열어 두므로 모두 거둔다. 인자의 사용자를 믿는 함수라 api_server만 부른다.
revoke all on function memo.create_memo_from_highlight_for_user(uuid, bigint, text)
  from public, anon, authenticated, service_role;
grant execute on function memo.create_memo_from_highlight_for_user(uuid, bigint, text) to api_server;

-- 확인용: SECURITY DEFINER가 아닌 트리거 함수를 알려 준다(위 "트리거 확인" 이후 새 트리거가 생겼을 때를 위해)
do $$
declare
  trigger_row record;
begin
  for trigger_row in
    select t.tgrelid::regclass as table_name, t.tgname, p.proname
    from pg_trigger t
    join pg_proc p on p.oid = t.tgfoid
    where t.tgrelid in (
        'memo.category'::regclass,
        'memo.favorite'::regclass,
        'memo.highlight'::regclass,
        'memo.highlight_memo_source'::regclass
      )
      and not t.tgisinternal
      and not p.prosecdef
  loop
    raise notice '% 트리거 % (함수 %)는 SECURITY DEFINER가 아닙니다. 다른 테이블을 쓰는지 확인하세요', trigger_row.table_name, trigger_row.tgname, trigger_row.proname;
  end loop;
end
$$;
