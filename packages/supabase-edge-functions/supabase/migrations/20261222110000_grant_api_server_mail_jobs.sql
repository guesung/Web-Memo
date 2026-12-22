-- 메일·푸시 발송 작업(주간 리포트·resurface·일일 리마인더)을 API 서버(apps/api)로 옮기면서
-- 전용 DB 역할 api_server에 그 작업이 읽고 쓰는 테이블·함수의 권한과 정책을 준다. 노션 DB-1337 Phase 3.
--
-- 지금까지는 Edge Function(weekly-memo-report·daily-article-reminder)이 service_role로 읽고 썼다.
-- api_server는 RLS를 건너뛰지 못하므로 아래 정책이 허용한 것만 할 수 있다(허용 정책은 OR로 합쳐진다).
--
-- 운영 적용 전 확인 필요
--   - 이 파일은 pg_cron 전환 파일(20261222120000_route_mail_jobs_cron_to_api.sql)보다 먼저 적용한다.
--   - 메모 본문(memo.memo)을 api_server가 읽게 된다. 메일 본문을 만들려면 불가피하다.
--     대신 읽을 수 있는 컬럼을 메일·알림에 쓰는 것으로 좁혔다.
--   - 로그인 이메일은 auth.users를 직접 열지 않고, id로만 조회하는 security definer 함수로 준다.
--
-- 되돌리기
--   drop policy api_server_select_memo on memo.memo;
--   revoke select on memo.memo from api_server;
--   drop policy api_server_select_report_log on memo.weekly_report_log;
--   drop policy api_server_insert_report_log on memo.weekly_report_log;
--   revoke all on memo.weekly_report_log from api_server;
--   drop policy api_server_select_notification_schedule on memo.notification_schedule;
--   revoke all on memo.notification_schedule from api_server;
--   drop policy api_server_select_notification_setting on memo.notification_setting;
--   revoke all on memo.notification_setting from api_server;
--   drop policy api_server_select_notification_log on memo.notification_log;
--   drop policy api_server_insert_notification_log on memo.notification_log;
--   revoke all on memo.notification_log from api_server;
--   revoke usage on sequence memo.notification_log_id_seq from api_server;
--   drop policy api_server_select_push_token on memo.push_token;
--   drop policy api_server_delete_push_token on memo.push_token;
--   revoke all on memo.push_token from api_server;
--   drop policy api_server_select_blog_subscription on memo.blog_subscription;
--   revoke all on memo.blog_subscription from api_server;
--   drop policy api_server_select_blog_digest_log on memo.blog_digest_log;
--   drop policy api_server_insert_blog_digest_log on memo.blog_digest_log;
--   revoke all on memo.blog_digest_log from api_server;
--   revoke execute on function memo.weekly_resurface_candidates(date, timestamptz, timestamptz) from api_server;
--   revoke execute on function memo.get_blog_digest_candidates(uuid, text) from api_server;
--   drop function memo.get_auth_user_emails(uuid[]);
--   alter role api_server reset timezone;

-- 세션 시간대를 UTC로 고정한다. Prisma의 pg 어댑터는 timestamptz를 세션 시간대로 받은 문자열을 UTC로 잘못 읽고,
-- 시각 파라미터도 같은 만큼 어긋나게 보낸다(시간대가 KST인 로컬 DB에서 9시간 밀리는 것을 확인). 기간 경계로 메모를
-- 고르는 주간 리포트가 엉뚱한 주를 읽지 않도록 이 역할의 기본 시간대를 못 박는다.
alter role api_server set timezone to 'UTC';

-- 메모: 읽기만. 메일 본문·후보 선별에 쓰는 컬럼으로 좁힌다.
grant select (id, user_id, title, url, memo, created_at, deleted_at, "isWish") on memo.memo to api_server;

drop policy if exists api_server_select_memo on memo.memo;
create policy api_server_select_memo on memo.memo
  for select to api_server using (true);

-- 주간 리포트 발송 기록: 읽고 쌓기만 한다(수정·삭제 없음).
-- Prisma createMany는 INSERT ... ON CONFLICT DO NOTHING으로 유니크 인덱스(주당 한 통)에 걸린 행을 건너뛴다.
grant select, insert on memo.weekly_report_log to api_server;

drop policy if exists api_server_select_report_log on memo.weekly_report_log;
create policy api_server_select_report_log on memo.weekly_report_log
  for select to api_server using (true);

drop policy if exists api_server_insert_report_log on memo.weekly_report_log;
create policy api_server_insert_report_log on memo.weekly_report_log
  for insert to api_server with check (true);

-- 리마인더 알림 시각·시간대: 읽기만.
grant select on memo.notification_schedule to api_server;

drop policy if exists api_server_select_notification_schedule on memo.notification_schedule;
create policy api_server_select_notification_schedule on memo.notification_schedule
  for select to api_server using (true);

grant select on memo.notification_setting to api_server;

drop policy if exists api_server_select_notification_setting on memo.notification_setting;
create policy api_server_select_notification_setting on memo.notification_setting
  for select to api_server using (true);

-- 위시 리마인더 발송 기록: 읽고 쌓기만 한다. id가 bigserial이라 시퀀스 권한이 필요하다.
grant select, insert on memo.notification_log to api_server;
grant usage on sequence memo.notification_log_id_seq to api_server;

drop policy if exists api_server_select_notification_log on memo.notification_log;
create policy api_server_select_notification_log on memo.notification_log
  for select to api_server using (true);

drop policy if exists api_server_insert_notification_log on memo.notification_log;
create policy api_server_insert_notification_log on memo.notification_log
  for insert to api_server with check (true);

-- 푸시 토큰: 읽고, 죽은 토큰(DeviceNotRegistered)만 지운다.
grant select, delete on memo.push_token to api_server;

drop policy if exists api_server_select_push_token on memo.push_token;
create policy api_server_select_push_token on memo.push_token
  for select to api_server using (true);

drop policy if exists api_server_delete_push_token on memo.push_token;
create policy api_server_delete_push_token on memo.push_token
  for delete to api_server using (true);

-- 블로그 구독: 읽기만. 묶음 알림 발송 기록: 읽고 쌓기만(id는 identity라 시퀀스 권한이 필요 없다).
grant select on memo.blog_subscription to api_server;

drop policy if exists api_server_select_blog_subscription on memo.blog_subscription;
create policy api_server_select_blog_subscription on memo.blog_subscription
  for select to api_server using (true);

grant select, insert on memo.blog_digest_log to api_server;

drop policy if exists api_server_select_blog_digest_log on memo.blog_digest_log;
create policy api_server_select_blog_digest_log on memo.blog_digest_log
  for select to api_server using (true);

drop policy if exists api_server_insert_blog_digest_log on memo.blog_digest_log;
create policy api_server_insert_blog_digest_log on memo.blog_digest_log
  for insert to api_server with check (true);

-- resurface 후보 선별(security invoker). 위 메모·설정·발송 기록 읽기 권한으로 돈다.
grant execute on function memo.weekly_resurface_candidates(date, timestamptz, timestamptz) to api_server;

-- 블로그 묶음 후보 집계(security definer라 이 함수가 안에서 읽는 테이블 권한은 필요 없다).
grant execute on function memo.get_blog_digest_candidates(uuid, text) to api_server;

-- 로그인 이메일 조회. 주간 리포트 수신 주소를 따로 안 정한 사용자에게 로그인 이메일로 보낸다.
-- auth.users 전체를 열지 않으려고 id 목록으로만 조회하는 함수로 준다.
create or replace function memo.get_auth_user_emails(p_user_ids uuid[])
returns table (user_id uuid, email text)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.email::text
  from auth.users u
  where u.id = any(p_user_ids);
$$;

revoke all on function memo.get_auth_user_emails(uuid[]) from public, anon, authenticated;
grant execute on function memo.get_auth_user_emails(uuid[]) to api_server;

comment on function memo.get_auth_user_emails(uuid[]) is
  'Returns login emails for the given user ids. Only the API server role (api_server) may execute it.';
