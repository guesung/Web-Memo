-- 블로그 카탈로그 수집(blog-catalog-ingest)을 API 서버(apps/api, POST /blog-catalog/ingest)로 옮기면서
-- 전용 DB 역할 api_server가 수집 RPC 5개를 실행할 수 있게 한다. 노션 DB-1337 Phase 3.
--
-- 지금까지는 Edge Function이 service_role로 이 함수들을 불렀다(20260930_add_blog_reading.sql에서 service_role에만 열었다).
-- 함수는 모두 security definer(소유자 권한으로 실행)이고 lease·세대·종료 증거 검증을 본문에서 한다.
-- 그래서 api_server에는 실행 권한만 주면 되고, 테이블 권한·RLS 정책은 따로 주지 않는다.
-- blog_assert_lease 등 내부 보조 함수는 definer 본문이 부르므로 열지 않는다.
--
-- 운영 적용 순서
--   1) 이 파일을 적용한다(권한만 늘어난다. 지금 동작은 바뀌지 않는다).
--   2) GitHub Secrets에 BLOG_CATALOG_INGEST_SECRET이 있는 채로 API를 배포한다(cd-api-oracle.yml이 api.env에 싣는다).
--   3) 수집기를 API로 돌린다 — chore-blog-catalog.yml의 BLOG_CATALOG_INGEST_URL(GitHub 변수)을 https://api.webmemo.xyz/blog-catalog/ingest로 정한다.
--
-- 되돌리기
--   revoke execute on function
--     memo.claim_blog_sync(text, text, boolean, integer),
--     memo.ingest_blog_batch(text, bigint, uuid, jsonb),
--     memo.save_blog_checkpoint(text, bigint, uuid, jsonb),
--     memo.finish_blog_sync(text, bigint, uuid, jsonb),
--     memo.fail_blog_sync(text, bigint, uuid, text, jsonb, boolean)
--   from api_server;

grant execute on function
  memo.claim_blog_sync(text, text, boolean, integer),
  memo.ingest_blog_batch(text, bigint, uuid, jsonb),
  memo.save_blog_checkpoint(text, bigint, uuid, jsonb),
  memo.finish_blog_sync(text, bigint, uuid, jsonb),
  memo.fail_blog_sync(text, bigint, uuid, text, jsonb, boolean)
to api_server;
