-- 설정·공지·피드백·알림·블로그 정주행 도메인의 클라이언트 직접 접근 회수: 테이블 권한(anon·authenticated), client 용 RLS 정책, 원본 블로그 RPC 4개의 실행 권한을 거둔다.
-- 노션 DB-1337 Phase 5(#10). 대상 플래그: API_SERVER.dataApi.setting · notice · feedback · notification · blogReading.
--
-- **운영 미적용 파일이다. 아래를 모두 확인한 뒤에만 적용한다(하나라도 아니면 적용하지 않는다).**
-- **① 이 파일의 플래그(setting·notice·feedback·notification·blogReading)를 true로 켠 웹 배포가 나가 있다.**
-- **② 확장 스토어 배포 후 구버전 확장 사용자 비율을 확인했다 — 구버전은 Supabase에 직접 접근하므로 회수하면 깨진다
--    (설정 저장·공지·피드백 전송·블로그 정주행이 실패한다. 특히 로그인 전 피드백은 anon INSERT 를 거두므로 구버전에서 실패한다).**
-- **③ 앱 스토어 배포 후 구버전 앱 사용자 비율을 확인했다 — 구버전 앱은 푸시 토큰·알림 설정·알림 시각을 Supabase에 직접 쓰므로 회수하면 알림 등록이 깨진다.**
-- **④ 설계서(#10)의 "적용 직전 확인" 항목(남은 직접 접근 재검색, 운영 ACL 재확인)을 마쳤다.**
-- 적용 순서: 20261222180000(api_server 정책·권한·블로그 짝 함수)이 먼저 적용돼 있어야 한다 — 아래 확인 블록이 없으면 중단한다.
--
-- 이 파일이 하는 일
--   - memo.setting·memo.notice·feedback.feedbacks·memo.notification_setting·memo.notification_schedule·memo.push_token·memo.notification_log·
--     memo.blog_article·memo.blog_article_alias·memo.blog_subscription: anon·authenticated 권한 전부 회수 + client 용 정책 삭제.
--     api_server 는 자기 정책(api_server_*)과 권한으로 계속 쓴다. `to public` 인 정책(setting_owner_access, feedback 의 "t")도 지운다 —
--     api_server 에도 걸리지만 auth.uid() 가 없어 통과하지 못했고, api_server 정책이 따로 허용한다.
--   - memo.get_blog_reading_page·get_blog_reading_summary·set_blog_subscription·request_blog_sync: execute 를 authenticated 에서 회수한다.
--     API 서버는 짝 함수(*_for_user)로 부른다(SECURITY DEFINER 짝 함수가 원본을 소유자 권한으로 부르므로 원본의 테이블 읽기는 영향이 없다).
--   - memo.notification_log 는 클라이언트가 직접 쓰는 곳이 없지만(코드 검색 결과 없음) 알림 도메인의 테이블이고 anon·authenticated 에 전체 권한이 열려 있어 함께 거둔다.
--   - blog_* 테이블은 클라이언트가 RPC 로만 읽었다(테이블 직접 조회 없음). 헬퍼 함수(blog_completed_articles 등, authenticated 실행)는 클라이언트가 직접 부르지 않아 이 파일에서 건드리지 않는다.
--
-- **회수하지 않은 것(남은 직접 접근)**
--   - 이 파일의 테이블·RPC 를 쓰는 클라이언트 직접 접근은 플래그가 모두 켜지면 남지 않는다(코드 검색: 플래그 분기 밖의 `.from(`·`.rpc(` 호출 없음).
--   - service_role 로 쓰는 것(Edge Function weekly-report-unsubscribe·weekly-memo-report·daily-article-reminder, .github/scripts 의 feedbacks 읽기)과
--     DB 트리거(notify_feedback_to_api 는 SECURITY DEFINER)는 이 회수와 무관하다.
--
-- 되돌리기(운영 현재 정의, 2026-12-22 조회)
--   -- 테이블 ACL: 아래 7개는 anon·authenticated = arwdDxt(전체), notice 는 anon·authenticated = rxt(select·references·trigger), blog_* 3개는 authenticated = r(select)
--   grant all on table memo.setting, feedback.feedbacks, memo.notification_setting, memo.notification_schedule, memo.push_token, memo.notification_log to anon, authenticated;
--   grant select, references, trigger on table memo.notice to anon, authenticated;
--   grant select on table memo.blog_article, memo.blog_article_alias, memo.blog_subscription to authenticated;
--   create policy setting_owner_access on memo.setting for all to public using (auth.uid() = user_id) with check (auth.uid() = user_id);
--   create policy notice_select_all on memo.notice for select to anon, authenticated using (true);
--   create policy "t" on feedback.feedbacks for insert to public with check (true);
--   create policy notification_setting_own_rows on memo.notification_setting for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
--   create policy notification_schedule_own_rows on memo.notification_schedule for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
--   create policy push_token_own_rows on memo.push_token for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
--   create policy notification_log_own_rows on memo.notification_log for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
--   create policy blog_article_select_authenticated on memo.blog_article for select to authenticated using (true);
--   create policy blog_article_alias_select_authenticated on memo.blog_article_alias for select to authenticated using (true);
--   create policy blog_subscription_select_own on memo.blog_subscription for select to authenticated using (auth.uid() = user_id);
--   -- RPC ACL: 블로그 RPC 4개는 authenticated 만(PUBLIC·anon 없음)
--   grant execute on function memo.get_blog_reading_page(text, text, integer, jsonb, timestamptz) to authenticated;
--   grant execute on function memo.get_blog_reading_summary() to authenticated;
--   grant execute on function memo.set_blog_subscription(text, boolean) to authenticated;
--   grant execute on function memo.request_blog_sync(text) to authenticated;

do $$
begin
  if not has_table_privilege('api_server', 'memo.setting', 'select')
    or not has_table_privilege('api_server', 'memo.notice', 'select')
    or not has_table_privilege('api_server', 'memo.notification_setting', 'select')
    or not has_table_privilege('api_server', 'memo.notification_schedule', 'select')
    or not has_table_privilege('api_server', 'memo.push_token', 'select')
    or not has_table_privilege('api_server', 'memo.notification_log', 'select')
    or not has_any_column_privilege('api_server', 'feedback.feedbacks', 'insert')
    or not exists (select 1 from pg_policies where schemaname = 'memo' and tablename = 'setting' and policyname = 'api_server_insert_setting')
    or not exists (select 1 from pg_policies where schemaname = 'memo' and tablename = 'notice' and policyname = 'api_server_select_notice')
    or not exists (select 1 from pg_policies where schemaname = 'feedback' and tablename = 'feedbacks' and policyname = 'api_server_insert_feedback')
    or not exists (select 1 from pg_policies where schemaname = 'memo' and tablename = 'push_token' and policyname = 'api_server_insert_push_token')
    or not exists (select 1 from pg_policies where schemaname = 'memo' and tablename = 'notification_schedule' and policyname = 'api_server_insert_notification_schedule')
    or not exists (select 1 from pg_policies where schemaname = 'memo' and tablename = 'notification_setting' and policyname = 'api_server_insert_notification_setting')
    or to_regprocedure('memo.get_blog_reading_page_for_user(uuid, text, text, integer, jsonb, timestamptz)') is null
    or to_regprocedure('memo.get_blog_reading_summary_for_user(uuid)') is null
    or to_regprocedure('memo.set_blog_subscription_for_user(uuid, text, boolean)') is null
    or to_regprocedure('memo.request_blog_sync_for_user(uuid, text)') is null
  then
    raise exception 'api_server 의 설정·공지·피드백·알림·블로그 권한·정책·짝 함수가 없다. 20261222180000 을 먼저 적용한다';
  end if;
end
$$;

-- 설정
drop policy if exists setting_owner_access on memo.setting;
revoke all on table memo.setting from anon, authenticated;

-- 공지
drop policy if exists notice_select_all on memo.notice;
revoke all on table memo.notice from anon, authenticated;

-- 피드백(정책 이름이 "t"인 것은 운영에 그렇게 만들어져 있어서다)
drop policy if exists "t" on feedback.feedbacks;
revoke all on table feedback.feedbacks from anon, authenticated;

-- 알림
drop policy if exists notification_setting_own_rows on memo.notification_setting;
drop policy if exists notification_schedule_own_rows on memo.notification_schedule;
drop policy if exists push_token_own_rows on memo.push_token;
drop policy if exists notification_log_own_rows on memo.notification_log;
revoke all on table memo.notification_setting, memo.notification_schedule, memo.push_token, memo.notification_log from anon, authenticated;

-- 블로그 정주행
drop policy if exists blog_article_select_authenticated on memo.blog_article;
drop policy if exists blog_article_alias_select_authenticated on memo.blog_article_alias;
drop policy if exists blog_subscription_select_own on memo.blog_subscription;
revoke all on table memo.blog_article, memo.blog_article_alias, memo.blog_subscription from anon, authenticated;

revoke execute on function memo.get_blog_reading_page(text, text, integer, jsonb, timestamptz) from public, anon, authenticated;
revoke execute on function memo.get_blog_reading_summary() from public, anon, authenticated;
revoke execute on function memo.set_blog_subscription(text, boolean) from public, anon, authenticated;
revoke execute on function memo.request_blog_sync(text) from public, anon, authenticated;
