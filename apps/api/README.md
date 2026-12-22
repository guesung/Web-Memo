# @web-memo/api

Supabase 백엔드를 옮겨 받을 NestJS 서버입니다. 이전 계획은 노션 작업 카드
[Supabase → NestJS 백엔드 마이그레이션](https://app.notion.com/p/Supabase-NestJS-42189de02fde8183a3f9c992154e7bc9)에 있습니다.

```bash
pnpm -F @web-memo/api dev        # 개발 서버 (기본 포트 4000, PORT로 변경)
pnpm -F @web-memo/api build      # dist/로 빌드
pnpm -F @web-memo/api start      # 빌드 결과 실행
pnpm -F @web-memo/api test       # 단위 테스트 (src/**/*.spec.ts)
pnpm -F @web-memo/api test:e2e   # E2E 테스트 (test/**/*.e2e-spec.ts)
```

## 알아둘 것

- **ESM 프로젝트입니다.** NestJS 12는 ESM 전용이라 상대 경로 import에 `.js` 확장자를 붙입니다
  (`./app.module.js`). 소스는 `.ts`지만 실행되는 건 빌드된 `.js`이기 때문입니다.
- **주입받는 클래스를 `import type`으로 가져오지 않습니다.** Nest는 생성자 인자의 타입 정보
  (`emitDecoratorMetadata`)로 주입할 클래스를 찾는데, `import type`은 컴파일 결과에서 그 참조를 지웁니다.
  그래서 `biome.json`에서 이 폴더만 `style/useImportType`을 껐습니다.
- **`@Body()` 같은 파라미터 데코레이터는 TC39 표준이 아닙니다.** Biome가 기본으로는 파싱하지 못해
  `biome.json`에서 이 폴더만 `unsafeParameterDecoratorsEnabled`를 켰습니다.
- **환경 변수는 서버가 뜰 때 검증합니다**(`src/config/env.validation.ts`). 필수 값이 빠지면 요청을 받기 전에
  시작이 실패합니다. 로컬 실행에는 `WEBHOOK_SECRET`(32자 이상)·`SLACK_FEEDBACK_WEBHOOK_URL`·`SLACK_SIGNUP_WEBHOOK_URL`·
  `DATABASE_URL`·`UNSUBSCRIBE_SECRET`(32자 이상)이 필요합니다.
  `RESEND_API_KEY`·`RESURFACE_ENABLED`·`BLOG_DIGEST_ENABLED`는 선택입니다. 키가 없으면 서버는 뜨고
  메일을 보내는 `POST /jobs/weekly-memo-report`만 503으로 답합니다.
- **`/jobs/*`는 pg_cron이 부르는 발송 작업입니다**(`x-webhook-secret` 헤더). 주간 리포트·resurface(`weekly-memo-report`)와
  일일 리마인더(`daily-article-reminder`)를 Edge Function에서 옮겨 왔고, 같은 종류의 작업은 한 번에 하나만 돕니다(겹치면 409).
  작업이 끊겨도 같은 호출을 다시 하면 발송 기록이 있는 사용자는 건너뜁니다. 로컬 DB 시간대와 무관하게 `api_server` 역할의
  세션 시간대는 UTC로 고정돼 있어야 합니다(Prisma의 pg 어댑터가 timestamptz를 세션 시간대로 읽으면 시각이 어긋납니다).
- **가입 안내 메일·카카오 로그인·블로그 카탈로그 수집도 이 서버에 있습니다.** `POST /webhooks/welcome-email`(가입 트리거, `x-webhook-secret`,
  `RESEND_API_KEY` 없으면 503), `POST /auth/kakao`(공개, 앱이 카카오 토큰을 보내면 `{ email, token }`을 돌려줌.
  `SUPABASE_URL`·`SUPABASE_SERVICE_ROLE_KEY`가 없으면 503 `auth_not_configured`, 브라우저 호출자가 없어 CORS는 열지 않음),
  `POST /blog-catalog/ingest`(수집기 전용 `x-blog-catalog-ingest-secret`, `BLOG_CATALOG_INGEST_SECRET`이 없거나 32자 미만이면 503).
  모두 선택 환경 변수라 비어 있어도 서버는 뜹니다. JSON 본문 한도는 1MB입니다(`src/http/body-parser.ts`, 수집 배치 때문).
- **로그인 사용자용 엔드포인트는 `SupabaseAuthGuard`로 막습니다**(`src/auth`). `Authorization: Bearer <Supabase access_token>`을
  GoTrue `GET /auth/v1/user`로 확인하고, 컨트롤러는 `@CurrentUser()`로 `{ id, email }`을 받습니다. 이 프로젝트의 JWT는
  레거시 HS256 서명이라 공개 키(JWKS)가 비어 있고 서명 비밀이 API에 없어서, 토큰을 직접 검증하지 않고 Auth 서버에 묻습니다.
  성공 결과는 토큰 해시를 키로 최대 60초(토큰 `exp`가 더 빠르면 그때까지)·1000개까지 메모리에 기억합니다 — 로그아웃·계정 삭제가
  그 시간 안에는 반영되지 않을 수 있습니다. 응답은 토큰 없음·거절 401 `{ error: "unauthorized" }`,
  Auth 서버 장애·`SUPABASE_URL`/`SUPABASE_ANON_KEY` 없음 503 `{ error: "auth_unavailable" }`입니다.
- **CORS는 허용 목록입니다**(`src/http/cors.ts`): 운영·스테이징·로컬 웹, `WEB_URL`의 출처, 배포된 크롬 확장.
  쿠키가 아니라 Bearer 헤더로 인증하므로 credentials는 열지 않습니다. 웹훅·카카오 로그인은 서버·앱 호출이라 영향이 없고,
  수신 거부(`/weekly-report/unsubscribe`)는 자체 `*` CORS 응답을 유지합니다.
- **`GET /memos`는 로그인 사용자의 메모 목록입니다**(`src/memos`). 클라이언트 `getMemosPaginated`와 같은 필터·정렬·커서·`withCount`
  의미이고, 행은 DB가 `to_jsonb`로 만들어 PostgREST 응답과 같은 모양(snake_case, 시각은 마이크로초까지)입니다 — 시각을 `Date`로 읽으면
  마이크로초가 잘려 다음 페이지 커서가 같은 시각의 행을 건너뜁니다. `api_server`는 메모 읽기 정책이 모든 행을 열어 두므로
  쿼리의 `user_id = 토큰의 사용자` 조건이 유일한 소유자 확인입니다. 새 쿼리를 더할 때 이 조건을 빼먹지 마세요.
- **메모 도메인은 `/memos` 아래에 있습니다**(`src/memos`, 모두 `SupabaseAuthGuard`). 클라이언트 `MemoService`의 메서드와 1:1이고, 응답은 `{ data }`이며
  `data`는 원본 supabase-js 호출 결과의 `data`와 같은 모양입니다(snake_case, `category(id, name, color)` 조인 포함). 읽기: `GET /memos/count`·`/by-url?url=`·`/same-path?url=`·`/all`(최대 2000건)·`/domains`·`/candidates`(과거 메모 판정 후보)·`/trash`·`/:id`.
  쓰기: `POST /memos`(새 메모, `user_id`·`page_key`는 서버가 채움)·`PUT /memos`(배열 upsert)·`PATCH /memos/:id`. 휴지통: `DELETE /memos`(`{ ids }`, deleted_at만 찍음)·`POST /memos/restore`·`DELETE /memos/permanent`(휴지통 행만).
  `GET /public/memo-count`는 로그인 없는 공개 통계(RPC `get_memo_count`, 60초 기억)입니다. `api_server`는 메모 정책이 모든 행을 열어 두므로 **모든 쿼리의 `user_id = 토큰의 사용자`가 유일한 소유자 확인**입니다 —
  남의 id를 보내도 404가 아니라 영향 0행(원본 RLS와 같음). 본문 검증은 DTO whitelist이고 실패는 400 `{ error: "invalid_body" | "invalid_memo" | "invalid_query", message }`입니다.
  `page_key` 계산(`src/memos/page-key.ts`)은 `packages/shared/src/utils/Url.ts`의 복사본이라 그쪽 규칙이 바뀌면 함께 고칩니다.
- **카테고리·즐겨찾기·하이라이트도 같은 방식입니다**(`src/categories`·`src/favorites`·`src/highlights`·`src/highlight-memos`, 모두 `SupabaseAuthGuard`).
  클라이언트 `CategoryService`·`FavoriteService`·`HighlightService`·`HighlightMemoService`의 메서드와 1:1이고 응답은 `{ data }`(원본 supabase-js의 `data`와 같은 모양)입니다.
  `/categories`(GET·POST·PUT·PATCH `/:id`·DELETE `/:id`), `/favorites`(GET·`/by-url`·PUT 일괄·POST·PATCH `/:id`·DELETE `/by-url`·DELETE `/:id`),
  `/highlights`(GET 페이지·`/by-url`·POST `/by-urls`·`/counts`·`/counts-by-page-keys`·GET `/:id`·POST·PATCH `/:id`·DELETE `/:id`),
  `/highlight-memos`(POST·POST `/by-highlights`·POST `/by-memos`). 소유자 확인은 메모와 같이 **모든 쿼리의 `user_id = 토큰의 사용자`가 유일합니다**
  (`api_server`용 RLS 정책이 모든 행을 열어 둡니다). 남의 id는 404가 아니라 빈 결과이고(단건은 `null`), 즐겨찾기 수정만 원본 `.single()`처럼 행이 없으면 404 `not_found`입니다.
  `page_key`는 주소에서 서버가 계산하고(`src/memos/page-key.ts`), 키가 빈 옛 하이라이트는 읽은 뒤 주소로 다시 판정합니다.
  RPC는 둘 다 API 코드로 옮겼습니다: `get_highlight_counts`는 RLS에 기대는 함수라 같은 집계를 사용자 조건과 함께 직접 하고,
  `create_memo_from_highlight`는 `auth.uid()`로 사용자를 정해 `api_server` 접속에서는 쓸 수 없어 사용자를 인자로 받는 짝 함수
  `memo.create_memo_from_highlight_for_user`(SECURITY DEFINER, `api_server`만 실행)를 마이그레이션 `20261222170000`에 더했습니다 — **원본 함수를 고치면 이 함수도 같이 고칩니다.**
  오류 코드는 도메인별로 `invalid_category`·`invalid_favorite`·`invalid_highlight`·`invalid_highlight_memo`(400), `favorite_duplicate`(409), `highlight_not_found`(404)입니다(`src/common/db-errors.ts`).
- **설정·공지·피드백·알림·블로그 정주행도 같은 방식입니다**(`src/settings`·`src/notices`·`src/feedback`·`src/notifications`·`src/blog-reading`). 클라이언트 `SettingService`·`NoticeService`·
  `FeedbackService`·앱의 알림 호출(`registerPushToken`·`useNotificationSchedules`)·`blogReadingService`의 호출과 1:1이고 응답은 `{ data }`(원본 supabase-js·RPC의 `data`와 같은 모양)입니다.
  `GET·PUT /settings`(바꿀 필드만 보내는 upsert), `GET /notices/latest`(**로그인 없는 공개**, 지금 노출 중인 최신 공지 또는 `null`),
  `POST /feedbacks`(**로그인 선택**), `GET·PUT /notification-settings`(기기 시간대), `PUT·DELETE /push-tokens`(삭제는 `?token=`),
  `GET·POST /notification-schedules`·`PATCH·DELETE /notification-schedules/:id`,
  `POST /blog-reading/page`(커서가 객체라 읽기도 POST)·`GET /blog-reading/summary`·`PUT /blog-reading/subscriptions/:blogId`·`POST /blog-reading/sync-requests`.
  소유자 확인은 역시 **모든 쿼리의 `user_id = 토큰의 사용자`가 유일합니다**.
  `POST /feedbacks`는 `Authorization` 헤더를 빼면 익명(원본 RLS가 anon에게도 INSERT를 열어 두었음), 보내면 작성자로 기록하며(본문의 `user_id`는 무시)
  **거절된 토큰은 익명으로 받지 않고 401**입니다 — 익명으로 보낼 때는 헤더 자체를 빼야 합니다(anon key를 Bearer로 보내면 401).
  남용 방지로 이 엔드포인트에만 IP당 분당 5회 제한(초과 429 `{ error: "rate_limited" }` + `Retry-After`)이 있고, 상태는 메모리라 재시작하면 초기화됩니다.
  IP는 Caddy가 덮어써 보내는 `X-Real-IP`(`infra/oracle/caddy/Caddyfile`)에서 읽습니다. 저장하면 지금처럼 DB 트리거가 `POST /webhooks/feedback`을 불러 Slack으로 알립니다(트리거는 SECURITY DEFINER).
  `PUT /push-tokens`는 이미 **다른 사용자**가 등록한 토큰이면 409 `push_token_taken`(원본 RLS가 거절하던 경우, 로그아웃 때 `DELETE /push-tokens`로 지우면 다시 등록됩니다).
  알림 시각은 같은 시각 409 `schedule_duplicate`·5개 초과 409 `schedule_limit_reached`(DB 트리거의 23505·23514를 옮김)입니다.
  원본이 데이터를 돌려주지 않던 쓰기는 `{ data: null }`이고, 없거나 남의 알림 시각·푸시 토큰을 바꾸거나 지우면 영향 0행으로 같은 응답을 줍니다(원본 RLS와 같음).
  블로그 정주행 RPC 4개는 `auth.uid()`에 기대 api_server에서 쓸 수 없어, 본문을 복사하지 않고 **요청 범위의 `request.jwt.claims`에 사용자를 심고 원본을 그대로 부르는**
  짝 함수 `memo.*_for_user`(SECURITY DEFINER, `api_server`만 실행)를 마이그레이션 `20261222180000`에 더했습니다 — 원본 함수의 **인자를 바꾸면 짝 함수도 같이 고칩니다.**
  오류는 입력 거절 400 `{ error: "invalid_request", message: "invalid_cursor" | "invalid_blog_id" | "invalid_sort" | "invalid_page_size" }`(`message`가 원본 `reason`),
  구독 안 한 블로그의 수집 재개 403 `subscription_required`입니다. 도메인별 오류 코드는 `invalid_setting`·`invalid_feedback`·`invalid_notification_setting`·`invalid_push_token`·`invalid_notification_schedule`(400)입니다.
- **관리자 API는 `/admin` 아래에 있습니다**(`src/admin`). 클라이언트 `AdminService`의 RPC 9개와 `checkIsAdmin`을 옮겼고 응답은 `{ data }`(원본 RPC의 `data`와 같은 모양)입니다.
  `GET /admin/me`(로그인만 필요, 관리자가 아니어도 `{ data: false }`)를 뺀 모든 엔드포인트는 `SupabaseAuthGuard` 뒤의 `AdminGuard`로 막고, 관리자가 아니면 403 `{ error: "forbidden" }`입니다.
  관리자 판정 기준은 원본 RPC와 같은 `memo.profiles`의 `role = 'admin'`이며 DB의 `memo.is_admin_for_user`가 갖습니다(api_server에 `profiles` 읽기를 열지 않으려고 함수로 좁힘).
  RPC는 `auth.uid()`에 기대 api_server에서 쓸 수 없어, 블로그 정주행과 같은 방식의 짝 함수 `memo.*_for_user`(마이그레이션 `20261222190000`, `request.jwt.claims`에 사용자를 심고 **원본을 그대로 호출** — 원본의 관리자 검사도 한 번 더 돌고,
  그 오류는 403으로 옮김)를 부릅니다. **원본 함수의 인자·반환 모양을 바꾸면 짝 함수도 같이 고칩니다.** 모두 읽기 전용입니다.
  `GET /admin/stats`·`/active-users-stats`(`?includeAdmin=true|false`), `/user-growth`(`?daysAgo=0~3650`, 기본 30), `/ga-daily-metrics`(`?days=`, 기본 90, 1~365 보정은 DB),
  `/weekly-retention`(`?weekStart=YYYY-MM-DD` 필수, `?weeks=1~520` 기본 8), `/monthly-rewrite-rate`, `/users`(`?searchQuery=`), `/feedbacks`(`?searchQuery=&page=1&pageSize=25`, 1~100), `/feedbacks/:id`(없으면 `{ data: null }`).
  잘못된 쿼리는 400 `{ error: "invalid_query", message }`입니다. 원본과 달라진 점: `pageSize` 100 초과는 DB가 조용히 100으로 자르던 것을 400으로 거절하고, `daysAgo` 상한(3650)을 둡니다.
- **`POST /weekly-report/test-send`는 설정 화면의 "테스트 발송"입니다**(로그인 필요, Edge Function `weekly-memo-report`의 `mode:"test"`를 옮김).
  본문 `{ kind?: "report" | "resurface" }`, 성공 `{ status: "ok", email }`. 호출 제한(60초에 한 번)은 DB의 테스트 발송 기록 기준이라 서버를
  다시 띄워도 이어지고, 같은 사용자의 동시 요청은 메모리에서도 막습니다. `RESEND_API_KEY`가 없으면 503 `mail_not_configured`입니다.
- **OpenAPI 문서는 `OPENAPI_ENABLED=true`일 때만 열립니다**(`src/openapi`). 켜면 `/docs`(Swagger UI)와 `/docs-json`이 생기고, 꺼져 있으면(기본) 둘 다 404입니다.
  스테이징과 운영이 같은 서버라 켜면 운영에도 공개되므로 접근을 막은 뒤에만 켭니다. 컨트롤러마다 태그·Bearer(또는 `x-webhook-secret`) 보안 스키마·공통 오류 응답(400·401·429·500·503)을
  데코레이터(`src/openapi/api-docs.ts`)로 답니다 — **새 컨트롤러를 만들면 `ApiUserController`·`ApiPublicController`·`ApiWebhookController` 중 하나를 같이 답니다.**
  요청 본문(DTO)의 필드 스키마는 싣지 않습니다(Nest CLI의 swagger 플러그인을 쓰지 않아 `@ApiProperty`가 없으면 본문이 빈 객체로 보입니다). 본문 형태는 DTO와 이 README를 봅니다.
  `pnpm -F @web-memo/api openapi`가 `apps/api/openapi.json`을 다시 만듭니다(서버를 띄우지 않고 앱만 초기화, DB 연결 없음). 컨트롤러·라우트를 바꾸면 다시 만들어 함께 커밋합니다(CI가 어긋남을 검사하지는 않습니다).
- **전역 rate limit이 모든 엔드포인트에 걸려 있습니다**(`src/rate-limit`, `APP_GUARD`). 토큰이 확인된 로그인 사용자는 사용자 id로 분당 120회, 그 밖(비로그인·거절된 토큰)은 클라이언트 IP로 분당 60회이고,
  넘으면 429 `{ error: "rate_limited" }`와 `Retry-After`(초)입니다. 컨트롤러 가드보다 먼저 돌아 토큰을 직접 확인하지만(`SupabaseTokenVerifier`가 60초 기억하므로 컨트롤러 가드가 다시 묻지 않음),
  거절된 토큰은 IP 한도로 세어 위조 토큰으로 인증 서버를 두드릴 수 없게 합니다. **제외 경로**(`rate-limit-exempt.ts`): `/health`, `/webhooks/*`, `/jobs/*`, `/weekly-report/click`·`/weekly-report/unsubscribe`, `/blog-catalog/ingest` —
  서버·pg_cron·메일 스캐너가 부르는 경로라 한도에 걸리면 알림·발송이 유실됩니다. **새 서버 호출 전용 경로를 만들면 제외 목록에도 넣습니다.** 한도는 `RATE_LIMIT_USER_PER_MINUTE`·`RATE_LIMIT_IP_PER_MINUTE`(선택)로 바꿉니다.
  IP는 `X-Real-IP`(Caddy가 덮어씀) → `CF-Connecting-IP` → `X-Forwarded-For` 첫 값 → 소켓 순입니다(`src/common/client-ip.ts`). 상태는 메모리(키 2만 개 상한)라 재시작하면 초기화되고 서버를 여러 대로 늘리면 대수만큼 한도가 늘어납니다.
  `POST /feedbacks`의 IP당 분당 5회 제한은 그대로 따로 걸립니다.
- **클라이언트(anon·authenticated)의 직접 접근 회수 마이그레이션은 `20261222200000`~`20261222230000`이고 운영에는 아직 적용하지 않았습니다**(도메인 플래그별 4개:
  memo · category_favorite_highlight · setting_notice_feedback_notification_blog · admin). 파일 머리의 **적용 조건**(플래그를 켠 웹 배포, 구버전 확장·앱 사용자 비율, 직전 확인)을 모두 확인한 뒤에만
  적용합니다 — 구버전 클라이언트는 Supabase에 직접 접근해서 회수하면 깨집니다. 각 파일에 롤백 SQL이 주석으로 있고, 앞선 `*_for_user`·api_server 권한 마이그레이션이 없으면 시작 부분에서 중단합니다.
  **`memo.memo`·`memo.category`·`memo.highlight`는 아직 회수하지 않았습니다** — e2e(`e2e/tests/lib/cleanup.ts`, `*.real.test.ts`)가 테스트 계정 JWT로 직접 쓰기 때문입니다. e2e를 API 경유로 바꾼 뒤
  해당 파일의 "[보류]" 블록 주석을 풀어 적용합니다. 새 클라이언트 직접 접근(`.from(`·`.rpc(`)을 추가하지 마세요 — 회수 대상이 늘어납니다.
- **테스트 파일은 `*.test.ts`가 아니라 `*.spec.ts`입니다.** 루트 Vitest는 `*.test.ts`를 SWC 없이
  돌리는데, 그러면 데코레이터 메타데이터가 없어 DI가 깨집니다. 이 앱의 테스트는 SWC 플러그인을 쓰는
  `apps/api/vitest.config*.ts`로만 돌립니다.

## DB (Prisma)

```
요청 → Controller → Service → PrismaService → 커넥션 풀(pg) → Supabase 풀러 → Postgres
```

- **Prisma는 읽고 쓰는 용도로만 씁니다.** 테이블을 만들고 바꾸는 원본은
  `packages/supabase-edge-functions/supabase/migrations`의 SQL 파일입니다. `prisma migrate`·`prisma db push`는 쓰지 않고,
  컬럼이 바뀌면 SQL 마이그레이션과 `prisma/schema.prisma`를 함께 고칩니다.
- **스키마에는 이 서버가 쓰는 테이블과 컬럼만 적습니다.** 적지 않은 컬럼은 DB의 기본값을 그대로 씁니다.
- **생성된 클라이언트(`src/generated`)는 커밋하지 않습니다.** `dev`·`build`·`type-check`·`test` 스크립트가
  먼저 `prisma generate`를 돌립니다. 생성은 DB에 붙지 않아 `DATABASE_URL` 없이도 됩니다.
- **전용 DB 역할(`api_server`)로 붙습니다.** `postgres`·`service_role`과 달리 RLS를 건너뛰지 못하고,
  마이그레이션이 허용한 테이블·동작만 할 수 있습니다. 새 테이블을 쓰려면 그 역할에 권한과 정책을 주는 마이그레이션이 필요합니다.
  반대로 말하면, 이 서버에서는 "누구의 데이터인가"를 RLS가 아니라 서버 코드가 확인해야 합니다(지금은 메일의 서명 토큰).
- **운영 접속은 TLS로 서버 신원까지 확인합니다**(`sslmode=verify-full`). Supabase 풀러의 인증서는 Supabase 자체 CA가
  서명해서, 공개된 루트 CA(`certs/supabase-prod-ca-2021.crt`, 2031-04 만료)를 이미지에 넣고 `NODE_EXTRA_CA_CERTS`로 알려 줍니다.
  `sslmode`를 빼면 평문으로 붙고, `require`만 쓰면 이 CA 없이는 검증에 실패합니다. 로컬 Postgres에는 `sslmode` 없이 붙습니다.
- **서버가 뜰 때 DB에 미리 붙지 않습니다.** 연결은 첫 쿼리 때 풀이 만듭니다. DB가 잠깐 죽어 있어도 서버는 뜨고,
  DB를 쓰지 않는 요청(Slack 웹훅·`/health`)은 그대로 처리합니다.
- **테스트는 `PrismaService`를 가짜로 바꿉니다.** 실제 쿼리는 로컬 Postgres 컨테이너로 따로 확인했습니다.
