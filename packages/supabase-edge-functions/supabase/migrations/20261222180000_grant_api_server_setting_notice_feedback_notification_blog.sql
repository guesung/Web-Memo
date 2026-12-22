-- 설정·공지·피드백·알림 설정·푸시 토큰·알림 시각·블로그 정주행 API(/settings, /notices, /feedbacks, /notification-settings, /push-tokens,
-- /notification-schedules, /blog-reading)를 API 서버(apps/api)로 옮기면서 전용 DB 역할 api_server가 그 테이블을 읽고 쓸 수 있게 한다.
-- 노션 DB-1337 Phase 5(도메인 ③).
--
-- 20261222150000·160000·170000에 이어지는 파일이다. api_server는 RLS를 건너뛰지 못하지만 아래 정책이 행을 모두 열어 두므로
-- (using/with check (true)) 누구의 데이터인지는 서버 코드가 확인한다 — 모든 쿼리는 `user_id = 토큰의 사용자`를 조건으로 가진다
-- (apps/api/src/{settings,notifications,feedback,blog-reading}). 원본 정책(`auth.uid() = user_id`)은 api_server 접속에서
-- auth.uid()가 null이라 아무 행도 통과시키지 못하므로 이 역할 전용 정책이 따로 필요하다.
--
-- 선행: 20261124120000(setting 읽기·일부 쓰기)과 20261222110000(notification_schedule·notification_setting 읽기, push_token 읽기·삭제)이
-- 먼저 적용돼 있어야 한다(파일 순서대로 적용하면 된다). 이 파일은 그 위에 쓰기 권한을 더한다.
--
-- 테이블별 처리
--   - memo.setting          : 열 단위로 쓰기를 연다(메모 화면 토글·주간 리포트 설정). user_id는 만들 때만, id는 DB가 정한다.
--   - memo.notice           : 읽기만. 원본도 anon·authenticated에게 SELECT만 열려 있었다(공개 공지).
--   - feedback.feedbacks    : INSERT만. 원본 정책 `t`(대상 public, with check true)가 anon에게도 열어 둔 익명 제출을 API가 이어받는다.
--   - memo.notification_setting·push_token·notification_schedule : 쓰기를 열 단위로 더한다.
--
-- 트리거 확인(운영 DB)
--   - feedback.feedbacks: notify_feedback_to_api(AFTER INSERT)는 SECURITY DEFINER라 api_server에 vault·pg_net 권한이 필요 없다.
--     insert가 끝나면 지금처럼 POST /webhooks/feedback이 불린다(Slack 알림 흐름 유지). 알림이 실패해도 저장은 되돌리지 않는다(함수 안에서 경고만).
--   - memo.notification_schedule: enforce_notification_schedule_limit(BEFORE INSERT)는 SECURITY DEFINER가 **아니다**.
--     같은 테이블의 행 수만 세므로 api_server에 있는 notification_schedule SELECT 권한(20261222110000)과 아래 SELECT 정책이면 돈다
--     (advisory lock 함수는 기본 실행 권한). 5개를 넘기면 check_violation(23514), 같은 시각은 UNIQUE(23505)로 API가 409로 바꾼다.
--   - memo.setting·notification_setting·push_token·notice: 트리거 없음.
--
-- RPC 처리 (블로그 정주행)
--   네 함수 모두 `auth.uid()`로 사용자를 정해 api_server 접속에서는 쓸 수 없다(항상 PT401).
--   - get_blog_reading_page·get_blog_reading_summary: SECURITY INVOKER지만 `auth.uid()` 필터로 구독·메모를 고르고, 하위 함수
--     (blog_valid_memo_keys → memo.memo, blog_completed_articles)도 `auth.uid()`에 기댄다. 이 계산을 TS로 옮기면 복사본이 두 곳이 된다.
--   - set_blog_subscription·request_blog_sync: SECURITY DEFINER이고 본문이 `auth.uid()`를 쓴다.
--   그래서 #7(create_memo_from_highlight_for_user)처럼 사용자를 인자로 받는 짝 함수 `*_for_user`를 더하되, 본문을 **복사하지 않고**
--   요청 범위의 `request.jwt.claims`에 그 사용자를 심고 **원본 함수를 그대로 부른다**(`auth.uid()`가 그 설정을 읽는다).
--   원본이 바뀌어도 짝 함수는 같이 따라가므로 "원본을 고치면 복사본도 고친다"는 부담이 없다. 짝 함수는 SECURITY DEFINER라 블로그 테이블·함수 권한이
--   api_server에 따로 필요 없고, 호출이 끝나면 설정을 원래 값으로 되돌린다. 인자의 사용자를 믿을 수 있어야 하므로 api_server 외에는 실행할 수 없다.
--   !! 원본 함수의 인자(이름·타입·순서)를 바꾸면 이 함수들도 함께 고쳐야 한다 !!
--   원본의 오류 코드(22023 invalid_* · 42501 subscription_required)는 그대로 전달되고, API가 400·403으로 옮긴다.
--
-- 운영 적용 순서
--   1) 이 파일을 적용한다(권한과 함수만 늘어난다. 지금 동작은 바뀌지 않는다). API 배포보다 먼저여도 늦어도 된다.
--      해당 도메인 플래그(API_SERVER.dataApi)를 켜기 전에만 적용되어 있으면 된다.
--
-- 되돌리기
--   drop function memo.get_blog_reading_page_for_user(uuid, text, text, integer, jsonb, timestamptz);
--   drop function memo.get_blog_reading_summary_for_user(uuid);
--   drop function memo.set_blog_subscription_for_user(uuid, text, boolean);
--   drop function memo.request_blog_sync_for_user(uuid, text);
--   drop policy api_server_insert_notification_schedule on memo.notification_schedule;
--   drop policy api_server_update_notification_schedule on memo.notification_schedule;
--   drop policy api_server_delete_notification_schedule on memo.notification_schedule;
--   revoke insert, update, delete on memo.notification_schedule from api_server;
--   drop policy api_server_insert_push_token on memo.push_token;
--   drop policy api_server_update_push_token on memo.push_token;
--   revoke insert, update on memo.push_token from api_server;
--   drop policy api_server_insert_notification_setting on memo.notification_setting;
--   drop policy api_server_update_notification_setting on memo.notification_setting;
--   revoke insert, update on memo.notification_setting from api_server;
--   drop policy api_server_insert_feedback on feedback.feedbacks;
--   revoke insert on feedback.feedbacks from api_server;
--   revoke usage on schema feedback from api_server;
--   drop policy api_server_select_notice on memo.notice;
--   revoke select on memo.notice from api_server;
--   revoke insert, update on memo.setting from api_server;   (열 권한도 함께 거둬지므로 아래 두 줄로 20261124120000의 원래 범위를 되돌린다)
--   grant insert (user_id, weekly_report_enabled) on memo.setting to api_server;
--   grant update (weekly_report_enabled) on memo.setting to api_server;
--   (시퀀스 usage 권한은 남겨도 무해하다)

-- 설정: 읽기·weekly_report_enabled 쓰기(20261124120000)는 이미 있다. 메모 화면 토글과 주간 리포트 메일 주소를 더한다.
-- 소유자(user_id)는 만들 때만 정하고 수정할 수 없다. id는 DB가 정한다(identity).
grant insert (
  user_id, show_impression, show_action_item, truncate_memo_content, show_summary,
  show_ai_chat, weekly_report_enabled, weekly_report_email
) on memo.setting to api_server;
grant update (
  show_impression, show_action_item, truncate_memo_content, show_summary,
  show_ai_chat, weekly_report_enabled, weekly_report_email
) on memo.setting to api_server;

-- 공지: 읽기만. 운영자가 service_role(대시보드)로 쓴다.
grant select on memo.notice to api_server;

drop policy if exists api_server_select_notice on memo.notice;
create policy api_server_select_notice on memo.notice
  for select to api_server using (true);

-- 피드백: 쌓기만 한다(읽기·수정·삭제 없음). 작성자(user_id)는 토큰의 사용자이거나 익명(null)이고, id·created_at은 DB가 정한다.
-- 원본 정책 `t`(대상 public)가 이 역할에도 걸리지만, 이름 없는 정책에 기대지 않도록 전용 정책을 따로 둔다.
grant usage on schema feedback to api_server;
grant insert (content, email, source_path, user_id) on feedback.feedbacks to api_server;

drop policy if exists api_server_insert_feedback on feedback.feedbacks;
create policy api_server_insert_feedback on feedback.feedbacks
  for insert to api_server with check (true);

-- 알림 설정(기기 시간대): 읽기는 20261222110000에 있다. 만들기와 시간대 수정을 더한다. user_id는 만들 때만.
grant insert (user_id, timezone, updated_at) on memo.notification_setting to api_server;
grant update (timezone, updated_at) on memo.notification_setting to api_server;

drop policy if exists api_server_insert_notification_setting on memo.notification_setting;
create policy api_server_insert_notification_setting on memo.notification_setting
  for insert to api_server with check (user_id is not null);

drop policy if exists api_server_update_notification_setting on memo.notification_setting;
create policy api_server_update_notification_setting on memo.notification_setting
  for update to api_server using (true) with check (true);

-- 푸시 토큰: 읽기·삭제는 20261222110000에 있다. 등록(upsert)을 더한다. 충돌한 토큰은 플랫폼·갱신 시각만 바꾸고 소유자는 못 바꾼다.
grant insert (user_id, token, platform, updated_at) on memo.push_token to api_server;
grant update (platform, updated_at) on memo.push_token to api_server;

drop policy if exists api_server_insert_push_token on memo.push_token;
create policy api_server_insert_push_token on memo.push_token
  for insert to api_server with check (user_id is not null);

drop policy if exists api_server_update_push_token on memo.push_token;
create policy api_server_update_push_token on memo.push_token
  for update to api_server using (true) with check (true);

-- 알림 시각: 읽기는 20261222110000에 있다. 추가·시각/켜짐 수정·삭제를 더한다. 소유자는 만들 때만, 켜짐 여부 기본값은 true(열을 안 보내면).
grant insert (user_id, "notifyTime") on memo.notification_schedule to api_server;
grant update ("notifyTime", "isEnabled") on memo.notification_schedule to api_server;
grant delete on memo.notification_schedule to api_server;

drop policy if exists api_server_insert_notification_schedule on memo.notification_schedule;
create policy api_server_insert_notification_schedule on memo.notification_schedule
  for insert to api_server with check (user_id is not null);

drop policy if exists api_server_update_notification_schedule on memo.notification_schedule;
create policy api_server_update_notification_schedule on memo.notification_schedule
  for update to api_server using (true) with check (true);

drop policy if exists api_server_delete_notification_schedule on memo.notification_schedule;
create policy api_server_delete_notification_schedule on memo.notification_schedule
  for delete to api_server using (true);

-- push_token·notification_schedule의 id는 bigserial(시퀀스 기본값)이라 새 행을 만들려면 nextval 권한이 필요하다.
-- setting·feedbacks의 id는 identity라 필요 없다.
grant usage on sequence memo.push_token_id_seq to api_server;
grant usage on sequence memo.notification_schedule_id_seq to api_server;

-- 블로그 정주행: 원본 함수를 요청 범위의 사용자로 실행하는 짝 함수들.
-- 짝 함수는 `auth.uid()`가 읽는 `request.jwt.claims`·`request.jwt.claim.sub`를 이 트랜잭션 동안만 인자의 사용자로 바꾸고, 끝나면 원래 값으로 되돌린다
-- (is_local = true라 트랜잭션이 끝나도 사라지지만, 같은 트랜잭션의 뒤따르는 문장이 이 사용자로 오해받지 않게 직접 되돌린다).
-- 오류가 나면 문장 전체가 중단되므로 되돌리는 코드가 안 돌아도 설정이 남지 않는다.
create function memo.get_blog_reading_page_for_user(
  p_user_id uuid,
  p_blog_id text default null,
  p_sort text default 'oldest',
  p_page_size integer default 30,
  p_cursor jsonb default null,
  p_catalog_version timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claims text := coalesce(current_setting('request.jwt.claims', true), '');
  v_sub text := coalesce(current_setting('request.jwt.claim.sub', true), '');
  v_result jsonb;
begin
  if p_user_id is null then
    raise exception 'unauthenticated' using errcode = 'PT401';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user_id)::text, true);
  perform set_config('request.jwt.claim.sub', p_user_id::text, true);

  v_result := memo.get_blog_reading_page(p_blog_id, p_sort, p_page_size, p_cursor, p_catalog_version);

  perform set_config('request.jwt.claims', v_claims, true);
  perform set_config('request.jwt.claim.sub', v_sub, true);

  return v_result;
end;
$$;

create function memo.get_blog_reading_summary_for_user(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claims text := coalesce(current_setting('request.jwt.claims', true), '');
  v_sub text := coalesce(current_setting('request.jwt.claim.sub', true), '');
  v_result jsonb;
begin
  if p_user_id is null then
    raise exception 'unauthenticated' using errcode = 'PT401';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user_id)::text, true);
  perform set_config('request.jwt.claim.sub', p_user_id::text, true);

  v_result := memo.get_blog_reading_summary();

  perform set_config('request.jwt.claims', v_claims, true);
  perform set_config('request.jwt.claim.sub', v_sub, true);

  return v_result;
end;
$$;

create function memo.set_blog_subscription_for_user(p_user_id uuid, p_blog_id text, p_active boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claims text := coalesce(current_setting('request.jwt.claims', true), '');
  v_sub text := coalesce(current_setting('request.jwt.claim.sub', true), '');
  v_result jsonb;
begin
  if p_user_id is null then
    raise exception 'unauthenticated' using errcode = 'PT401';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user_id)::text, true);
  perform set_config('request.jwt.claim.sub', p_user_id::text, true);

  v_result := memo.set_blog_subscription(p_blog_id, p_active);

  perform set_config('request.jwt.claims', v_claims, true);
  perform set_config('request.jwt.claim.sub', v_sub, true);

  return v_result;
end;
$$;

create function memo.request_blog_sync_for_user(p_user_id uuid, p_blog_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claims text := coalesce(current_setting('request.jwt.claims', true), '');
  v_sub text := coalesce(current_setting('request.jwt.claim.sub', true), '');
  v_result jsonb;
begin
  if p_user_id is null then
    raise exception 'unauthenticated' using errcode = 'PT401';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user_id)::text, true);
  perform set_config('request.jwt.claim.sub', p_user_id::text, true);

  v_result := memo.request_blog_sync(p_blog_id);

  perform set_config('request.jwt.claims', v_claims, true);
  perform set_config('request.jwt.claim.sub', v_sub, true);

  return v_result;
end;
$$;

-- 기본 권한이 anon·authenticated·service_role에도 실행을 열어 두므로 모두 거둔다. 인자의 사용자를 믿는 함수라 api_server만 부른다.
revoke all on function memo.get_blog_reading_page_for_user(uuid, text, text, integer, jsonb, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function memo.get_blog_reading_page_for_user(uuid, text, text, integer, jsonb, timestamptz) to api_server;

revoke all on function memo.get_blog_reading_summary_for_user(uuid)
  from public, anon, authenticated, service_role;
grant execute on function memo.get_blog_reading_summary_for_user(uuid) to api_server;

revoke all on function memo.set_blog_subscription_for_user(uuid, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function memo.set_blog_subscription_for_user(uuid, text, boolean) to api_server;

revoke all on function memo.request_blog_sync_for_user(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function memo.request_blog_sync_for_user(uuid, text) to api_server;

-- 확인용: SECURITY DEFINER가 아닌 트리거 함수를 알려 준다(위 "트리거 확인" 이후 새 트리거가 생겼을 때를 위해).
-- notification_schedule_limit(enforce_notification_schedule_limit)은 위에서 확인한 알려진 항목이라 이 알림에 나와도 정상이다.
do $$
declare
  trigger_row record;
begin
  for trigger_row in
    select t.tgrelid::regclass as table_name, t.tgname, p.proname
    from pg_trigger t
    join pg_proc p on p.oid = t.tgfoid
    where t.tgrelid in (
        'memo.setting'::regclass,
        'memo.notice'::regclass,
        'memo.notification_setting'::regclass,
        'memo.push_token'::regclass,
        'memo.notification_schedule'::regclass,
        'feedback.feedbacks'::regclass
      )
      and not t.tgisinternal
      and not p.prosecdef
  loop
    raise notice '% 트리거 % (함수 %)는 SECURITY DEFINER가 아닙니다. 다른 테이블을 쓰는지 확인하세요', trigger_row.table_name, trigger_row.tgname, trigger_row.proname;
  end loop;
end
$$;
