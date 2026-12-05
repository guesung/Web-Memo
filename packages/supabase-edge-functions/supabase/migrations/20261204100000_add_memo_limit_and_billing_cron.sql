-- 무료 메모 50개 한도(휴지통 포함), 무료 AI 체험, 구독 청구 Cron.
--
-- 선행 조건(사람 작업, 값은 이 파일에 적지 않는다)
--   Vault에 아래 이름으로 등록한다.
--     web_base_url           웹 서버 주소(예: https://www.webmemo.xyz) — 구독 청구 작업 호출 대상
--     billing_jobs_secret    웹 서버 BILLING_JOBS_SECRET과 같은 값 — 작업 인증 헤더
--     memo_limit_notice_at   메모 한도 사전 고지 시작 시각(ISO 8601, 예: 2026-12-10T00:00:00+09:00). 서버 설정값이다.
--   memo_limit_notice_at이 없으면 한도는 아직 시행하지 않는다(기존 동작 유지).
--   있으면 그 시각 이전에 가입한 기존 계정은 시각 + 30일까지 유예(한도 미적용), 이후 가입 계정은 바로 적용한다.
--   유료 활성 구독은 언제나 한도가 없다.
-- 이 세 값 중 하나라도 없으면 해당 기능만 조용히 비활성이다(메모·가입·결제 흐름은 막지 않는다).
--
-- 클라이언트의 한도 오류 식별
--   SQLSTATE 'PT402' + message 'MEMO_LIMIT' (PostgREST는 HTTP 402로 돌려준다).
--
-- 되돌리기
--   drop trigger enforce_free_memo_limit on memo.memo;
--   drop trigger enforce_free_memo_limit_on_owner_change on memo.memo;
--   select cron.unschedule('billing-jobs');
--   (ai_usage.plan 컬럼과 새 함수는 남겨도 무해하다. reserve_ai_usage는 20261204090000의 정의를 다시 적용한다.)

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 유료 권한 -----------------------------------------------------------------------------------
-- 활성 기간 안이면 유료다(is_paid_user). 갱신 청구 결과가 아직 불명(pending·unknown)이면 기간이 끝난 뒤에도
-- 재조정이 결론 낼 때까지 기존 권한을 유지한다. 단 기간 종료 후 3일을 넘기지 않는다.
create or replace function billing.has_paid_access(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select billing.is_paid_user(target_user_id) or exists (
    select 1
    from billing.subscriptions s
    where s.user_id = target_user_id
      and s.status = 'active'
      and not s.cancel_at_period_end
      and s.current_period_end > pg_catalog.now() - interval '3 days'
      and exists (
        select 1 from billing.charges c
        where c.user_id = target_user_id
          and c.status in ('pending', 'unknown')
          and c.requested_at >= s.current_period_end - interval '1 day'
      )
  );
$$;
revoke all on function billing.has_paid_access(uuid) from public, anon, authenticated;
grant execute on function billing.has_paid_access(uuid) to service_role;

-- 메모 한도 정책 ---------------------------------------------------------------------------
-- applies=true이면 이 계정에 50개 한도가 걸린다. grace_until은 유예 중일 때만 채운다(웹 설정 공지용).
create or replace function billing.memo_limit_policy(target_user_id uuid)
returns table (applies boolean, grace_until timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_notice_text text;
  v_notice_at timestamptz;
  v_created_at timestamptz;
begin
  if billing.has_paid_access(target_user_id) then
    return query select false, null::timestamptz;
    return;
  end if;

  select decrypted_secret into v_notice_text
  from vault.decrypted_secrets where name = 'memo_limit_notice_at';
  if nullif(btrim(v_notice_text), '') is null then
    return query select false, null::timestamptz;
    return;
  end if;

  begin
    v_notice_at := v_notice_text::timestamptz;
  exception when others then
    -- 설정이 잘못돼도 메모 저장을 막지 않는다. 시행 전과 같이 한도 없이 둔다.
    raise warning 'memo_limit_notice_at 값을 읽지 못했습니다';
    return query select false, null::timestamptz;
    return;
  end;

  select created_at into v_created_at from auth.users where id = target_user_id;
  if v_created_at is not null and v_created_at < v_notice_at
     and pg_catalog.now() < v_notice_at + interval '30 days' then
    return query select false, v_notice_at + interval '30 days';
    return;
  end if;

  return query select true, null::timestamptz;
end;
$$;
revoke all on function billing.memo_limit_policy(uuid) from public, anon, authenticated;
grant execute on function billing.memo_limit_policy(uuid) to service_role;

-- 메모 한도 트리거 -------------------------------------------------------------------------
-- 보유 수는 휴지통 행을 포함한다. 계정별 advisory lock 아래에서 세므로 동시 저장도 50개를 넘지 못한다.
create or replace function billing.enforce_memo_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('memo-limit:' || new.user_id::text, 0)
  );

  if tg_op = 'INSERT' then
    -- ON CONFLICT DO UPDATE(휴지통 되살리기·편집 upsert)도 BEFORE INSERT를 거친다.
    -- 같은 소유자의 기존 행이면 보유 수가 늘지 않으므로 통과시킨다.
    if exists (
      select 1 from memo.memo existing
      where existing.id = new.id and existing.user_id = new.user_id
    ) then
      return new;
    end if;
  elsif new.user_id is not distinct from old.user_id then
    return new;
  end if;

  -- 50개를 넘는지만 알면 되므로 센다고 해도 50행에서 멈춘다.
  select count(*) into v_count from (
    select 1 from memo.memo where user_id = new.user_id limit 50
  ) limited;
  if v_count < 50 then
    return new;
  end if;

  if not (select p.applies from billing.memo_limit_policy(new.user_id) p) then
    return new;
  end if;

  raise exception using
    errcode = 'PT402',
    message = 'MEMO_LIMIT',
    detail = 'Free accounts can keep up to 50 memos including trash.',
    hint = 'limit=50';
end;
$$;
revoke all on function billing.enforce_memo_limit() from public, anon, authenticated;

drop trigger if exists enforce_free_memo_limit on memo.memo;
create trigger enforce_free_memo_limit
  before insert on memo.memo
  for each row execute function billing.enforce_memo_limit();

-- 소유자 변경은 받는 계정의 한도를 같은 규칙으로 검사한다(한도 우회 경로 차단).
drop trigger if exists enforce_free_memo_limit_on_owner_change on memo.memo;
create trigger enforce_free_memo_limit_on_owner_change
  before update of user_id on memo.memo
  for each row when (old.user_id is distinct from new.user_id)
  execute function billing.enforce_memo_limit();

-- 하이라이트 자동 메모 -----------------------------------------------------------------------
-- 한도에 닿으면 빈 메모만 만들지 않는다. 하이라이트 저장은 그대로 성공한다.
-- (create_memo_from_highlight RPC는 memo insert가 한도 오류를 던지면 호출 전체가 롤백되지만,
--  하이라이트 행은 그 전에 별도로 저장돼 있어 그대로 남는다. 오류는 PT402/MEMO_LIMIT로 전달된다.)
create or replace function memo.ensure_memo_for_highlight()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_page_key text;
begin
  v_page_key := coalesce(
    nullif(new.page_key, ''),
    memo.legacy_page_key_from_normalized_url(new.url)
  );
  -- No matching row can be locked yet. Serialize highlights for the same user and page.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'highlight_memo:' || new.user_id::text || ':' ||
      coalesce(v_page_key, new.url),
      0
    )
  );

  if exists (
    select 1
    from memo.memo existing
    where existing.user_id = new.user_id
      and existing.deleted_at is null
      and (
        (v_page_key is not null and existing.page_key = v_page_key)
        or (existing.page_key = '' and v_page_key is not null and
            memo.legacy_page_key_from_normalized_url(existing.url) = v_page_key)
        or existing.url = new.url
      )
  ) then
    return new;
  end if;

  begin
    insert into memo.memo (user_id, memo, title, url, "favIconUrl", page_key)
    values (
      new.user_id,
      '',
      coalesce(nullif(new.title, ''), new.url),
      new.url,
      new."favIconUrl",
      new.page_key
    );
  exception when sqlstate 'PT402' then
    -- 무료 한도: 빈 메모 카드만 생략한다. 하이라이트는 저장한다.
    null;
  end;

  return new;
end;
$$;
revoke all on function memo.ensure_memo_for_highlight() from public, anon, authenticated;

-- AI 사용량 -----------------------------------------------------------------------------------
-- plan: 유료 구독 주기('paid')와 무료 체험('free_trial') 사용량을 섞어 세지 않기 위한 구분이다.
-- 기존 행은 모두 유료 주기라 기본값 'paid'가 맞다.
alter table billing.ai_usage
  add column if not exists plan text not null default 'paid'
  check (plan in ('paid', 'free_trial'));

-- 지금 이 계정에 적용되는 AI 권한과 주기 사용량(서버가 호출 전 판정·표시에 쓴다).
--   paid       : 활성 구독 기간. 30회 · 100원(100,000,000 micros) 중 먼저 닿는 쪽
--   free_trial : 무료·만료 계정. KST 달력 월. 10회 · 40원(40,000,000 micros)
-- 한도 수치의 원천은 이 함수 하나다(reserve_ai_usage도 이 함수를 쓴다).
create or replace function billing.ai_entitlement(target_user_id uuid)
returns table (
  plan text,
  period_start timestamptz,
  period_end timestamptz,
  used_count integer,
  used_cost_micros bigint,
  count_limit integer,
  cost_limit_micros bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_subscription billing.subscriptions%rowtype;
  v_plan text;
  v_start timestamptz;
  v_end timestamptz;
  v_count_limit integer;
  v_cost_limit bigint;
  v_kst_month timestamp;
begin
  select * into v_subscription from billing.subscriptions s
  where s.user_id = target_user_id and s.status = 'active' and billing.has_paid_access(target_user_id);

  if found then
    v_plan := 'paid';
    v_start := v_subscription.current_period_start;
    v_end := v_subscription.current_period_end;
    v_count_limit := 30;
    v_cost_limit := 100000000;
  else
    v_plan := 'free_trial';
    v_kst_month := pg_catalog.date_trunc('month', pg_catalog.now() at time zone 'Asia/Seoul');
    v_start := v_kst_month at time zone 'Asia/Seoul';
    v_end := (v_kst_month + interval '1 month') at time zone 'Asia/Seoul';
    v_count_limit := 10;
    v_cost_limit := 40000000;
  end if;

  return query
  select v_plan, v_start, v_end,
    count(*)::integer,
    coalesce(sum(coalesce(u.actual_cost_micros, u.estimated_cost_micros)), 0)::bigint,
    v_count_limit, v_cost_limit
  from billing.ai_usage u
  where u.user_id = target_user_id
    and u.plan = v_plan
    and u.period_start = v_start
    and u.period_end = v_end
    and u.status <> 'released';
end;
$$;
revoke all on function billing.ai_entitlement(uuid) from public, anon, authenticated;
grant execute on function billing.ai_entitlement(uuid) to service_role;

-- 같은 시그니처로 교체한다(운영의 기존 함수 대체). 유료 구독이 없으면 무료 체험 주기로 예약한다.
create or replace function billing.reserve_ai_usage(
  target_user_id uuid,
  target_feature text,
  target_estimated_cost_micros integer
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entitlement record;
  v_reservation_id uuid;
begin
  -- 계정당 동시 1요청: 같은 계정의 예약을 직렬화한다.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('ai-usage:' || target_user_id::text, 0)
  );

  -- 호출 중인 예약이 있으면 새 요청을 받지 않는다. 비정상 종료로 남은 예약이 계정을 영원히 막지 않도록 2분이 지나면 무시한다.
  if exists (
    select 1 from billing.ai_usage u
    where u.user_id = target_user_id and u.status = 'reserved'
      and u.created_at > pg_catalog.now() - interval '2 minutes'
  ) then
    raise exception using errcode = 'P0001', message = 'AI_REQUEST_IN_FLIGHT';
  end if;

  select * into v_entitlement from billing.ai_entitlement(target_user_id);

  if v_entitlement.plan = 'free_trial' and target_estimated_cost_micros > v_entitlement.cost_limit_micros then
    raise exception using errcode = 'P0001', message = 'AI_TRIAL_UNAVAILABLE';
  end if;

  if v_entitlement.used_count >= v_entitlement.count_limit then
    raise exception using errcode = 'P0001',
      message = case when v_entitlement.plan = 'paid' then 'AI_USAGE_LIMIT_EXCEEDED' else 'AI_TRIAL_EXHAUSTED' end;
  end if;
  if v_entitlement.used_cost_micros + target_estimated_cost_micros > v_entitlement.cost_limit_micros then
    raise exception using errcode = 'P0001',
      message = case when v_entitlement.plan = 'paid' then 'AI_COST_LIMIT_EXCEEDED' else 'AI_TRIAL_EXHAUSTED' end;
  end if;

  insert into billing.ai_usage(
    user_id, period_start, period_end, feature, estimated_cost_micros, status, plan
  ) values (
    target_user_id, v_entitlement.period_start, v_entitlement.period_end, target_feature,
    target_estimated_cost_micros, 'reserved', v_entitlement.plan
  ) returning id into v_reservation_id;
  return v_reservation_id;
end;
$$;
revoke all on function billing.reserve_ai_usage(uuid, text, integer) from public, anon, authenticated;
grant execute on function billing.reserve_ai_usage(uuid, text, integer) to service_role;

-- 호출 전에 실패한 예약만 돌려준다(횟수·예상 비용 반환). 스트림 중단·비용 불명은 반환하지 않는다.
create or replace function billing.release_ai_usage(target_reservation_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update billing.ai_usage set status = 'released'
  where id = target_reservation_id and status = 'reserved';
$$;
revoke all on function billing.release_ai_usage(uuid) from public, anon, authenticated;
grant execute on function billing.release_ai_usage(uuid) to service_role;

-- 구독 청구 Cron --------------------------------------------------------------------------------
-- 10분마다 웹 서버 jobs API(만기 청구 + 불명 청구 재조정)를 부른다. 주소·비밀은 Vault에서 읽는다.
-- Vault 값이 하나라도 없으면 호출하지 않는다.
do $$
begin
  perform cron.unschedule('billing-jobs');
exception when others then
  null;
end $$;

-- 옛 PR이 등록했을 수 있는 호출 대상 없는 잡을 정리한다(없으면 무시).
do $$
begin
  perform cron.unschedule('billing-reconcile-unknown-charges');
exception when others then
  null;
end $$;
do $$
begin
  perform cron.unschedule('billing-renew-subscriptions');
exception when others then
  null;
end $$;

select cron.schedule(
  'billing-jobs',
  '*/10 * * * *',
  $cron$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'web_base_url')
           || '/api/billing/jobs',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-billing-jobs-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'billing_jobs_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  )
  where exists (select 1 from vault.decrypted_secrets where name = 'web_base_url')
    and exists (select 1 from vault.decrypted_secrets where name = 'billing_jobs_secret');
  $cron$
);
