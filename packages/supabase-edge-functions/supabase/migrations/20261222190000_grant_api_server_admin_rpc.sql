-- 관리자 API(/admin/*)를 API 서버(apps/api)로 옮기면서, 관리자 RPC 9개를 api_server가 부를 수 있게 사용자를 인자로 받는 짝 함수를 더한다.
-- 노션 DB-1337 Phase 5(도메인 ④).
--
-- 20261222180000과 같은 방식이다. 원본 RPC 9개(get_admin_stats·get_user_growth·get_active_users_stats·get_admin_ga_daily_metrics·
-- get_admin_weekly_retention·get_admin_monthly_rewrite_rate·get_admin_users·get_admin_feedbacks·get_admin_feedback)는 모두 SECURITY DEFINER이고
-- 본문 첫머리에서 `memo.profiles`에 `user_id = auth.uid() and role = 'admin'` 행이 있는지로 관리자를 판정한다. api_server 접속에서는
-- auth.uid()가 null이라 항상 "Unauthorized: Admin access required"가 난다.
-- 그래서 본문을 **복사하지 않고** 요청 범위의 `request.jwt.claims`에 인자의 사용자를 심고 원본을 그대로 부르는 짝 함수 `memo.*_for_user`를 둔다.
-- 원본의 관리자 검사가 그대로 돌고(관리자가 아니면 같은 문구로 P0001), 원본이 바뀌어도 짝 함수가 따라간다.
--   - 원본이 json·jsonb·TABLE로 제각각이라 짝 함수는 모두 jsonb를 돌려준다. TABLE을 돌려주는 둘(weekly_retention·monthly_rewrite_rate)은
--     PostgREST가 만들던 모양(행 객체 배열, 날짜는 'YYYY-MM-DD' 문자열)과 같게 `jsonb_agg(to_jsonb(행))`로 모으고, 행이 없으면 `[]`다.
--   - get_admin_feedback은 행이 없으면 원본처럼 null이다.
--
-- API의 AdminGuard가 쓰는 판정 함수 `memo.is_admin_for_user(uuid)`도 더한다. 원본 RPC에는 판정만 하는 함수가 없고, api_server에
-- `memo.profiles` 읽기를 열지 않으려고 이 함수 하나로 좁힌다. 기준은 원본 RPC의 검사와 글자 그대로 같다(`user_id = ? and role = 'admin'`).
-- 가드 뒤에도 원본이 한 번 더 검사하므로 둘이 어긋나도 더 느슨해지지는 않는다.
--
-- 짝 함수는 SECURITY DEFINER라 profiles·memo·auth.users·feedback·ga_daily_metrics 권한이 api_server에 따로 필요 없다(테이블 권한 변경 없음).
-- 인자의 사용자를 믿는 함수이므로 api_server 외에는 실행할 수 없다.
--   !! 원본 함수의 인자(이름·타입·순서)나 반환 모양을 바꾸면 이 함수들도 함께 고쳐야 한다 !!
--
-- 운영 적용 순서
--   1) 이 파일을 적용한다(함수만 늘어난다. 지금 동작은 바뀌지 않는다). API 배포보다 먼저여도 늦어도 된다.
--      관리자 화면의 API 전환(adminService)을 켜기 전에만 적용되어 있으면 된다.
--
-- 되돌리기
--   drop function memo.is_admin_for_user(uuid);
--   drop function memo.get_admin_stats_for_user(uuid, boolean);
--   drop function memo.get_user_growth_for_user(uuid, integer, boolean);
--   drop function memo.get_active_users_stats_for_user(uuid, boolean);
--   drop function memo.get_admin_ga_daily_metrics_for_user(uuid, integer);
--   drop function memo.get_admin_weekly_retention_for_user(uuid, date, integer);
--   drop function memo.get_admin_monthly_rewrite_rate_for_user(uuid);
--   drop function memo.get_admin_users_for_user(uuid, text);
--   drop function memo.get_admin_feedbacks_for_user(uuid, text, integer, integer);
--   drop function memo.get_admin_feedback_for_user(uuid, bigint);

create function memo.is_admin_for_user(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from memo.profiles p
    where p.user_id = p_user_id and p.role = 'admin'
  );
$$;

create function memo.get_admin_stats_for_user(p_user_id uuid, p_include_admin boolean default false)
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

  v_result := memo.get_admin_stats(p_include_admin)::jsonb;

  perform set_config('request.jwt.claims', v_claims, true);
  perform set_config('request.jwt.claim.sub', v_sub, true);

  return v_result;
end;
$$;

create function memo.get_user_growth_for_user(p_user_id uuid, p_days_ago integer default 30, p_include_admin boolean default false)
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

  v_result := memo.get_user_growth(p_days_ago, p_include_admin)::jsonb;

  perform set_config('request.jwt.claims', v_claims, true);
  perform set_config('request.jwt.claim.sub', v_sub, true);

  return v_result;
end;
$$;

create function memo.get_active_users_stats_for_user(p_user_id uuid, p_include_admin boolean default false)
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

  v_result := memo.get_active_users_stats(p_include_admin)::jsonb;

  perform set_config('request.jwt.claims', v_claims, true);
  perform set_config('request.jwt.claim.sub', v_sub, true);

  return v_result;
end;
$$;

create function memo.get_admin_ga_daily_metrics_for_user(p_user_id uuid, p_days integer default 90)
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

  v_result := memo.get_admin_ga_daily_metrics(p_days);

  perform set_config('request.jwt.claims', v_claims, true);
  perform set_config('request.jwt.claim.sub', v_sub, true);

  return v_result;
end;
$$;

create function memo.get_admin_weekly_retention_for_user(p_user_id uuid, p_week_start date, p_weeks integer default 8)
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

  select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into v_result
  from memo.get_admin_weekly_retention(p_week_start, p_weeks) r;

  perform set_config('request.jwt.claims', v_claims, true);
  perform set_config('request.jwt.claim.sub', v_sub, true);

  return v_result;
end;
$$;

create function memo.get_admin_monthly_rewrite_rate_for_user(p_user_id uuid)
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

  select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into v_result
  from memo.get_admin_monthly_rewrite_rate() r;

  perform set_config('request.jwt.claims', v_claims, true);
  perform set_config('request.jwt.claim.sub', v_sub, true);

  return v_result;
end;
$$;

create function memo.get_admin_users_for_user(p_user_id uuid, p_search_query text default null)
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

  v_result := memo.get_admin_users(p_search_query)::jsonb;

  perform set_config('request.jwt.claims', v_claims, true);
  perform set_config('request.jwt.claim.sub', v_sub, true);

  return v_result;
end;
$$;

create function memo.get_admin_feedbacks_for_user(p_user_id uuid, p_search_query text default null, p_page_offset integer default 0, p_page_limit integer default 20)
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

  v_result := memo.get_admin_feedbacks(p_search_query, p_page_offset, p_page_limit)::jsonb;

  perform set_config('request.jwt.claims', v_claims, true);
  perform set_config('request.jwt.claim.sub', v_sub, true);

  return v_result;
end;
$$;

create function memo.get_admin_feedback_for_user(p_user_id uuid, p_feedback_id bigint)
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

  v_result := memo.get_admin_feedback(p_feedback_id)::jsonb;

  perform set_config('request.jwt.claims', v_claims, true);
  perform set_config('request.jwt.claim.sub', v_sub, true);

  return v_result;
end;
$$;

-- 기본 권한이 anon·authenticated·service_role에도 실행을 열어 두므로 모두 거둔다. 인자의 사용자를 믿는 함수라 api_server만 부른다.
revoke all on function memo.is_admin_for_user(uuid)
  from public, anon, authenticated, service_role;
grant execute on function memo.is_admin_for_user(uuid) to api_server;

revoke all on function memo.get_admin_stats_for_user(uuid, boolean)
  from public, anon, authenticated, service_role;
grant execute on function memo.get_admin_stats_for_user(uuid, boolean) to api_server;

revoke all on function memo.get_user_growth_for_user(uuid, integer, boolean)
  from public, anon, authenticated, service_role;
grant execute on function memo.get_user_growth_for_user(uuid, integer, boolean) to api_server;

revoke all on function memo.get_active_users_stats_for_user(uuid, boolean)
  from public, anon, authenticated, service_role;
grant execute on function memo.get_active_users_stats_for_user(uuid, boolean) to api_server;

revoke all on function memo.get_admin_ga_daily_metrics_for_user(uuid, integer)
  from public, anon, authenticated, service_role;
grant execute on function memo.get_admin_ga_daily_metrics_for_user(uuid, integer) to api_server;

revoke all on function memo.get_admin_weekly_retention_for_user(uuid, date, integer)
  from public, anon, authenticated, service_role;
grant execute on function memo.get_admin_weekly_retention_for_user(uuid, date, integer) to api_server;

revoke all on function memo.get_admin_monthly_rewrite_rate_for_user(uuid)
  from public, anon, authenticated, service_role;
grant execute on function memo.get_admin_monthly_rewrite_rate_for_user(uuid) to api_server;

revoke all on function memo.get_admin_users_for_user(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function memo.get_admin_users_for_user(uuid, text) to api_server;

revoke all on function memo.get_admin_feedbacks_for_user(uuid, text, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function memo.get_admin_feedbacks_for_user(uuid, text, integer, integer) to api_server;

revoke all on function memo.get_admin_feedback_for_user(uuid, bigint)
  from public, anon, authenticated, service_role;
grant execute on function memo.get_admin_feedback_for_user(uuid, bigint) to api_server;
