-- 가입 안내 메일을 Edge Function(send-welcome-email) 대신 API 서버(POST /webhooks/welcome-email)로 보낸다.
-- 노션 DB-1337 Phase 3. 가입 Slack 알림 블록은 그대로 둔다.
--
-- 적용 전에 확인할 것: API에 RESEND_API_KEY를 등록(GitHub Secret)하고 배포한 뒤 적용한다.
-- 키 없이 먼저 적용하면 API가 503으로 답해 그동안 가입한 사용자에게 안내 메일이 가지 않는다(가입은 막지 않는다).
-- Vault의 api_base_url·api_webhook_secret은 20261123120000_route_slack_webhooks_to_api.sql에서 이미 쓰고 있어 새로 필요한 값이 없다.
--
-- 되돌리기: 아래 함수 정의를 다시 적용한다(Edge Function으로 보내던 20261123120000의 정의와 같다).
--   create or replace function memo.send_welcome_email()
--   returns trigger
--   language plpgsql
--   security definer
--   set search_path = ''
--   as $rollback$
--   begin
--     begin
--       perform net.http_post(
--         url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
--           || '/functions/v1/send-welcome-email',
--         headers := jsonb_build_object(
--           'Content-Type', 'application/json',
--           'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
--         ),
--         body := jsonb_build_object(
--           'record', jsonb_build_object(
--             'id', new.id,
--             'email', new.email,
--             'name', coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'),
--             'created_at', new.created_at
--           )
--         )
--       );
--     exception when others then
--       raise warning 'send_welcome_email 실패 (user %): %', new.id, sqlerrm;
--     end;
--
--     begin
--       perform net.http_post(
--         url := (select decrypted_secret from vault.decrypted_secrets where name = 'api_base_url')
--           || '/webhooks/signup',
--         headers := jsonb_build_object(
--           'Content-Type', 'application/json',
--           'x-webhook-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'api_webhook_secret')
--         ),
--         body := jsonb_build_object(
--           'record', jsonb_build_object('id', new.id, 'created_at', new.created_at)
--         ),
--         timeout_milliseconds := 5000
--       );
--     exception when others then
--       raise warning 'send_signup_slack_notification 실패 (user %): %', new.id, sqlerrm;
--     end;
--
--     return new;
--   end;
--   $rollback$;
--   comment on function memo.send_welcome_email() is
--     'Queues a one-time welcome email via send-welcome-email (Edge Function) and a Slack signup notification via the API server (POST /webhooks/signup). Both calls are async (pg_net) and independently guarded, so signup never blocks on either delivery.';
-- Edge Function(send-welcome-email)은 되돌릴 수 있도록 지우지 않고 둔다.

create or replace function memo.send_welcome_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- 가입 안내 메일과 Slack 알림은 서로 다른 관심사다. 각각 자체 sub-block에서
  -- exception을 잡아, 한쪽이 실패해도 다른 쪽 시도와 가입 트랜잭션에 영향을 주지 않는다.
  begin
    perform net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'api_base_url')
        || '/webhooks/welcome-email',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-webhook-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'api_webhook_secret')
      ),
      body := jsonb_build_object(
        'record', jsonb_build_object(
          'id', new.id,
          'email', new.email,
          'name', coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'),
          'created_at', new.created_at
        )
      ),
      timeout_milliseconds := 5000
    );
  exception when others then
    -- 트리거는 가입 INSERT와 같은 트랜잭션에서 돈다. 여기서 던지면 가입이 롤백되므로
    -- Vault 값이 비었거나 pg_net이 거부해도 경고만 남기고 가입은 통과시킨다.
    raise warning 'send_welcome_email 실패 (user %): %', new.id, sqlerrm;
  end;

  begin
    perform net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'api_base_url')
        || '/webhooks/signup',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-webhook-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'api_webhook_secret')
      ),
      body := jsonb_build_object(
        'record', jsonb_build_object(
          'id', new.id,
          'created_at', new.created_at
        )
      ),
      timeout_milliseconds := 5000
    );
  exception when others then
    -- 이메일 발송과 별개 관심사다. Slack 알림이 실패해도 가입 안내 메일 발송 결과와
    -- 무관하게 경고만 남기고 가입은 통과시킨다.
    raise warning 'send_signup_slack_notification 실패 (user %): %', new.id, sqlerrm;
  end;

  return new;
end;
$$;

comment on function memo.send_welcome_email() is
  'Queues a one-time welcome email (POST /webhooks/welcome-email) and a Slack signup notification (POST /webhooks/signup) via the API server. Both calls are async (pg_net) and independently guarded, so signup never blocks on either delivery.';
