-- 주간 리포트·resurface·일일 리마인더 크론의 호출 대상을 Edge Function에서 API 서버(apps/api)로 바꾼다.
-- 노션 DB-1337 Phase 3. 스케줄(시각)은 그대로 두고 호출 대상과 인증 헤더만 바꾼다.
--
--   weekly-memo-report      0 1 * * 6       POST {api_base_url}/jobs/weekly-memo-report       본문 {}
--   weekly-memo-resurface   30 1 * * 6,0,1  POST {api_base_url}/jobs/weekly-memo-report       본문 {"kind":"resurface"}
--   daily-article-reminder  */30 * * * *    POST {api_base_url}/jobs/daily-article-reminder   본문 {}
--
-- 운영 적용 전 확인 필요 (이 순서를 지킨다. 어기면 메일·푸시가 조용히 멈춘다)
--   1. 20261222110000_grant_api_server_mail_jobs.sql 을 먼저 적용했다(api_server 권한·정책·함수).
--   2. API에 RESEND_API_KEY를 등록하고 배포했다(GitHub Secret RESEND_API_KEY → 배포 때 VM env/api.env).
--      키가 없으면 /jobs/weekly-memo-report 가 503이라 주간 리포트가 발송되지 않는다.
--      Edge Function의 같은 이름 secret 값을 그대로 쓴다.
--   3. 크론을 켜 두고 있던 기능 플래그를 API에도 같은 값으로 맞췄다. 없으면 꺼짐으로 동작한다.
--        RESURFACE_ENABLED   (Edge Function에서 true였다면 API에도 true)
--        BLOG_DIGEST_ENABLED (Edge Function에서 true였다면 API에도 true)
--   4. Vault에 api_base_url, api_webhook_secret 이 있다(Phase 1-C에서 등록, 이 파일이 없으면 중단한다).
--   5. 크론이 도는 시각(토 10:00·10:30 KST, 매시 정각·30분) 직전·직후는 피해서 적용한다.
--      전환 순간 두 경로가 겹쳐도 같은 주·같은 사용자의 발송 기록이 중복 발송을 막지만, 겹침 자체를 피하는 편이 안전하다.
--   6. 적용 후 첫 실행을 확인한다.
--        select jobname, status, return_message, start_time from cron.job_run_details order by start_time desc limit 10;
--        select id, status_code, timed_out, error_msg, left(content, 200) from net._http_response order by created desc limit 10;
--      status_code 가 200 이면 정상, 401 이면 api_webhook_secret 불일치, 503 이면 RESEND_API_KEY 미등록이다.
--
-- 호출은 pg_net이라 비동기다. 작업은 API가 끝까지 처리하고, 응답을 기다리다 timeout이 나도 작업은 멈추지 않는다.
-- 작업이 도중에 끊겨도(컨테이너 교체 등) 같은 호출을 다시 하면 이미 발송한 사용자는 건너뛴다.
--   수동 재발송 예: select net.http_post(url := ... || '/jobs/weekly-memo-report', headers := ..., body := '{"weekStart":"2026-12-19"}'::jsonb);
--
-- 되돌리기: 아래 SQL을 그대로 실행하면 원래 Edge Function 호출로 돌아간다(Edge Function·Vault의 project_url, cron_secret은 지우지 않았다).
--
--   do $$ begin perform cron.unschedule('weekly-memo-report'); exception when others then null; end $$;
--   do $$ begin perform cron.unschedule('weekly-memo-resurface'); exception when others then null; end $$;
--   do $$ begin perform cron.unschedule('daily-article-reminder'); exception when others then null; end $$;
--
--   select cron.schedule('weekly-memo-report', '0 1 * * 6', $cron$
--     select net.http_post(
--       url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
--              || '/functions/v1/weekly-memo-report',
--       headers := jsonb_build_object(
--         'Content-Type', 'application/json',
--         'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
--       ),
--       body := '{}'::jsonb
--     );
--   $cron$);
--
--   select cron.schedule('weekly-memo-resurface', '30 1 * * 6,0,1', $cron$
--     select net.http_post(
--       url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
--              || '/functions/v1/weekly-memo-report',
--       headers := jsonb_build_object(
--         'Content-Type', 'application/json',
--         'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
--       ),
--       body := '{"kind":"resurface"}'::jsonb
--     );
--   $cron$);
--
--   select cron.schedule('daily-article-reminder', '*/30 * * * *', $cron$
--     select net.http_post(
--       url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
--              || '/functions/v1/daily-article-reminder',
--       headers := jsonb_build_object(
--         'Content-Type', 'application/json',
--         'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
--       ),
--       body := '{}'::jsonb
--     );
--   $cron$);

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Vault 값이 없으면 크론이 URL 없이 돌아 조용히 실패한다. 값이 없으면 여기서 멈춘다(아무것도 바뀌지 않는다).
do $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'api_base_url')
     or not exists (select 1 from vault.decrypted_secrets where name = 'api_webhook_secret') then
    raise exception 'Vault에 api_base_url 또는 api_webhook_secret 이 없습니다. 등록한 뒤 다시 적용하세요.';
  end if;
end
$$;

-- 주간 리포트: 매주 토요일 01:00 UTC(= 10:00 KST)
do $$
begin
  perform cron.unschedule('weekly-memo-report');
exception when others then
  null;
end $$;

select cron.schedule(
  'weekly-memo-report',
  '0 1 * * 6',
  $cron$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'api_base_url')
           || '/jobs/weekly-memo-report',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'api_webhook_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 300000
  );
  $cron$
);

-- resurface: 토·일·월 01:30 UTC(= 10:30 KST). report와 Resend 호출이 겹치지 않게 30분 늦춘다
do $$
begin
  perform cron.unschedule('weekly-memo-resurface');
exception when others then
  null;
end $$;

select cron.schedule(
  'weekly-memo-resurface',
  '30 1 * * 6,0,1',
  $cron$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'api_base_url')
           || '/jobs/weekly-memo-report',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'api_webhook_secret')
    ),
    body := '{"kind":"resurface"}'::jsonb,
    timeout_milliseconds := 300000
  );
  $cron$
);

-- 일일 아티클 리마인더: 30분마다
do $$
begin
  perform cron.unschedule('daily-article-reminder');
exception when others then
  null;
end $$;

select cron.schedule(
  'daily-article-reminder',
  '*/30 * * * *',
  $cron$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'api_base_url')
           || '/jobs/daily-article-reminder',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'api_webhook_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $cron$
);
