-- 메모 한도·AI 무료 체험 DB 규칙 검증. harness.sql 안내의 순서로 실행한다.
insert into auth.users (id, created_at) values
  ('00000000-0000-0000-0000-0000000000a1', now() - interval '100 days'),
  ('00000000-0000-0000-0000-0000000000a2', now() - interval '100 days'),
  ('00000000-0000-0000-0000-0000000000a3', now() - interval '100 days'),
  ('00000000-0000-0000-0000-0000000000a4', now());

-- 시행 전(notice 없음): 50개를 넘어도 막지 않는다.
insert into memo.memo (user_id, memo, title, url)
select '00000000-0000-0000-0000-0000000000a1', 'm', 't', 'https://e.com/' || g from generate_series(1, 55) g;
select test.ok((select count(*) from memo.memo where user_id = '00000000-0000-0000-0000-0000000000a1') = 55,
  'notice 설정 전에는 한도를 시행하지 않는다');
delete from memo.memo;

-- 시행: 고지 시각이 어제(기존 계정은 30일 유예), 고지 이후 가입한 a4는 바로 적용
insert into vault.secrets_stub values ('memo_limit_notice_at', (now() - interval '1 day')::text);
select test.ok(
  (select applies from billing.memo_limit_policy('00000000-0000-0000-0000-0000000000a1')) = false
  and (select grace_until from billing.memo_limit_policy('00000000-0000-0000-0000-0000000000a1')) is not null,
  '기존 계정은 유예 중 한도 미적용');
select test.ok(
  (select applies from billing.memo_limit_policy('00000000-0000-0000-0000-0000000000a4')) = true,
  '고지 이후 가입 계정은 즉시 적용');

-- 유예가 끝난 상태
update vault.secrets_stub set decrypted_secret = (now() - interval '31 days')::text where name = 'memo_limit_notice_at';
select test.ok((select applies from billing.memo_limit_policy('00000000-0000-0000-0000-0000000000a1')) = true,
  '유예 종료 후 기존 계정도 적용');

-- 일괄 insert: 한 문장으로 51개는 전부 롤백
select test.fails($q$
  insert into memo.memo (user_id, memo, title, url)
  select '00000000-0000-0000-0000-0000000000a1', 'm', 't', 'https://e.com/' || g from generate_series(1, 51) g
$q$, 'PT402', '한 문장으로 51개를 넣으면 거절');
select test.ok((select count(*) from memo.memo where user_id = '00000000-0000-0000-0000-0000000000a1') = 0,
  '거절된 일괄 insert는 전부 롤백');
insert into memo.memo (user_id, memo, title, url)
select '00000000-0000-0000-0000-0000000000a1', 'm', 't', 'https://e.com/' || g from generate_series(1, 50) g;
select test.fails($q$insert into memo.memo (user_id, memo, title, url) values ('00000000-0000-0000-0000-0000000000a1', 'm', 't', 'x')$q$,
  'PT402', '51번째 insert 거절');

-- 휴지통은 보유 수에 포함
update memo.memo set deleted_at = now() where user_id = '00000000-0000-0000-0000-0000000000a1';
select test.fails($q$insert into memo.memo (user_id, memo, title, url) values ('00000000-0000-0000-0000-0000000000a1', 'm', 't', 'x')$q$,
  'PT402', '휴지통 50개도 한도에 포함');

-- 기존 행 upsert(휴지통 되살리기·편집)는 통과
insert into memo.memo (id, user_id, memo, title, url) overriding system value
select id, user_id, 'edited', title, url from memo.memo where user_id = '00000000-0000-0000-0000-0000000000a1' limit 3
on conflict (id) do update set memo = excluded.memo, deleted_at = null;
select test.ok((select count(*) from memo.memo where user_id = '00000000-0000-0000-0000-0000000000a1' and deleted_at is null) = 3,
  '휴지통 되살리기 upsert는 한도와 무관하게 통과');
select test.fails($q$
  insert into memo.memo (id, user_id, memo, title, url) overriding system value
  select * from (
    (select id, user_id, 'x', title, url from memo.memo where user_id = '00000000-0000-0000-0000-0000000000a1' limit 2)
    union all select 999999, '00000000-0000-0000-0000-0000000000a1'::uuid, 'new', 't', 'u'
  ) mixed
  on conflict (id) do update set memo = excluded.memo
$q$, 'PT402', '새 행이 섞인 upsert 거절');

-- 하이라이트: 한도 도달 시 빈 메모만 생략, 하이라이트는 저장
insert into memo.highlight (user_id, url, title, exact_text, page_key)
values ('00000000-0000-0000-0000-0000000000a1', 'https://new.example.com/p', 'p', 'text', 'https://new.example.com/p');
select test.ok((select count(*) from memo.highlight where user_id = '00000000-0000-0000-0000-0000000000a1') = 1,
  '한도에서도 하이라이트 저장은 성공');
select test.ok((select count(*) from memo.memo where user_id = '00000000-0000-0000-0000-0000000000a1') = 50,
  '한도에서 빈 메모는 생략');

-- RPC: 한도 거절 시 하이라이트 보존
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select test.fails($q$select memo.create_memo_from_highlight((select id from memo.highlight limit 1), 'hello')$q$,
  'PT402', 'RPC도 한도 적용');
reset role;
select test.ok((select count(*) from memo.highlight where user_id = '00000000-0000-0000-0000-0000000000a1') = 1,
  'RPC 거절 후에도 하이라이트 보존');

-- 소유자 변경: 받는 계정 한도 적용
insert into memo.memo (user_id, memo, title, url) values ('00000000-0000-0000-0000-0000000000a2', 'm', 't', 'x');
select test.fails($q$update memo.memo set user_id = '00000000-0000-0000-0000-0000000000a1'
  where user_id = '00000000-0000-0000-0000-0000000000a2'$q$, 'PT402', '소유자 변경도 한도 적용');

-- 유료 활성 구독은 한도 없음
insert into billing.subscriptions (user_id, status, current_period_start, current_period_end)
values ('00000000-0000-0000-0000-0000000000a1', 'active', now() - interval '1 day', now() + interval '29 days');
insert into memo.memo (user_id, memo, title, url) values ('00000000-0000-0000-0000-0000000000a1', 'm', 't', 'paid-ok');
select test.ok((select count(*) from memo.memo where user_id = '00000000-0000-0000-0000-0000000000a1') = 51,
  '유료 활성은 한도 미적용');

-- AI: 유료 30회/100원, 동시 1요청
select test.ok((select plan from billing.ai_entitlement('00000000-0000-0000-0000-0000000000a1')) = 'paid', '유료 entitlement');
select test.ok((select count_limit from billing.ai_entitlement('00000000-0000-0000-0000-0000000000a1')) = 30, '유료 30회');
do $$
declare v uuid;
begin
  v := billing.reserve_ai_usage('00000000-0000-0000-0000-0000000000a1', 'summary', 3000000);
  perform test.ok(v is not null, '유료 예약 성공');
  perform test.fails($q$select billing.reserve_ai_usage('00000000-0000-0000-0000-0000000000a1', 'chat', 3000000)$q$,
    'P0001', '진행 중 예약이 있으면 동시 요청 거절');
  perform billing.release_ai_usage(v);
  perform test.ok((select used_count from billing.ai_entitlement('00000000-0000-0000-0000-0000000000a1')) = 0, '해제하면 횟수 반환');
  v := billing.reserve_ai_usage('00000000-0000-0000-0000-0000000000a1', 'summary', 3000000);
  perform billing.settle_ai_usage(v, 1000000);
  perform test.ok((select used_cost_micros from billing.ai_entitlement('00000000-0000-0000-0000-0000000000a1')) = 1000000, '정산 비용 반영');
end $$;

-- 무료 체험: 월 10회, 40원, KST 달력 월
select test.ok((select plan from billing.ai_entitlement('00000000-0000-0000-0000-0000000000a3')) = 'free_trial', '구독 없으면 무료 체험');
select test.ok(
  (select period_end - period_start from billing.ai_entitlement('00000000-0000-0000-0000-0000000000a3')) between interval '28 days' and interval '31 days'
  and (select (period_start at time zone 'Asia/Seoul')::time from billing.ai_entitlement('00000000-0000-0000-0000-0000000000a3')) = '00:00',
  '무료 주기는 KST 월 경계');
do $$
declare v uuid; i int;
begin
  for i in 1..10 loop
    v := billing.reserve_ai_usage('00000000-0000-0000-0000-0000000000a3', 'summary', 1000000);
    perform billing.settle_ai_usage(v, 1000000);
  end loop;
  perform test.fails($q$select billing.reserve_ai_usage('00000000-0000-0000-0000-0000000000a3', 'summary', 1000000)$q$,
    'P0001', '11번째 무료 체험 거절');
  perform test.ok((select used_count from billing.ai_entitlement('00000000-0000-0000-0000-0000000000a3')) = 10, '무료 10회 소진');
end $$;
select test.fails($q$select billing.reserve_ai_usage('00000000-0000-0000-0000-0000000000a2', 'summary', 50000000)$q$,
  'P0001', '1회 예상 비용이 무료 상한을 넘으면 체험 불가');
do $$
begin
  perform billing.settle_ai_usage(billing.reserve_ai_usage('00000000-0000-0000-0000-0000000000a2', 'summary', 30000000), 30000000);
  begin
    perform billing.reserve_ai_usage('00000000-0000-0000-0000-0000000000a2', 'summary', 20000000);
    raise exception 'FAIL: 무료 원가 상한을 넘는 예약이 통과';
  exception when sqlstate 'P0001' then
    perform test.ok(sqlerrm = 'AI_TRIAL_EXHAUSTED', '무료 원가 40원 상한: ' || sqlerrm);
  end;
end $$;

-- 권한: 클라이언트 역할은 새 함수를 못 부른다
select test.ok(not has_function_privilege('authenticated', 'billing.reserve_ai_usage(uuid,text,integer)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'billing.ai_entitlement(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'billing.memo_limit_policy(uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'billing.enforce_memo_limit()', 'EXECUTE')
  and has_function_privilege('service_role', 'billing.release_ai_usage(uuid)', 'EXECUTE'), 'EXECUTE 제한');

-- 갱신 결과 불명: 기간이 끝났어도 재조정이 결론 낼 때까지 유료 권한 유지(3일 한도)
insert into auth.users (id, created_at) values ('00000000-0000-0000-0000-0000000000a5', now() - interval '100 days');
insert into billing.subscriptions (user_id, status, current_period_start, current_period_end)
values ('00000000-0000-0000-0000-0000000000a5', 'active', now() - interval '31 days', now() - interval '1 hour');
select test.ok(billing.has_paid_access('00000000-0000-0000-0000-0000000000a5') = false, '불명 청구가 없으면 기간 종료 즉시 무료');
insert into billing.charges (user_id, order_id, idempotency_key, amount_krw, status)
values ('00000000-0000-0000-0000-0000000000a5', 'o-renew', 'renew:a5:x', 500, 'unknown');
select test.ok(billing.has_paid_access('00000000-0000-0000-0000-0000000000a5') = true
  and (select plan from billing.ai_entitlement('00000000-0000-0000-0000-0000000000a5')) = 'paid', '갱신 불명이면 기존 권한 유지');
update billing.charges set status = 'failed' where order_id = 'o-renew';
select test.ok(billing.has_paid_access('00000000-0000-0000-0000-0000000000a5') = false, '실패 확정되면 권한 종료');

-- Cron 등록
select test.ok((select count(*) from cron.jobs_stub where jobname = 'billing-jobs') = 1, 'Cron 등록');
