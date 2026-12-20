# GA 수집 현황

GA4로 무엇을 수집하고 있는지, 그중 무엇을 보고서 차원으로 조회할 수 있는지를 적습니다.

**이벤트 정의의 원천은 코드입니다** — `packages/shared/src/modules/analytics/type.ts`의 판별
유니온(`TAnalyticsEvent`)과 그 아래 `EVENT_CATEGORY`가 단일 진실 원천이고, 이 문서는 그것을
GA4 속성 설정과 대조한 결과입니다. 코드와 이 문서가 어긋나면 코드가 맞고 이 문서를 고칩니다.

## 속성

| 항목 | 값 |
| --- | --- |
| GA4 속성 | `properties/471860782` (web-memo, 표준 속성, Asia/Seoul) |
| 측정 ID | `G-6HHNP7KJM5` — gtag용입니다. **Data API에 넣으면 403/404가 납니다** |
| GTM | `GTM-WSDF6FQ2` |
| 웹 전송 | `window.gtag("event", ...)` |
| 확장 전송 | Measurement Protocol `POST /mp/collect` |
| 앱 전송 | Measurement Protocol `POST /mp/collect` — 앱 전용 모듈 `apps/app/lib/analytics/` |
| 전송 게이트 | `buildEnv !== "development"` **그리고** 만든 사람 본인이 아닐 것 (앱은 `__DEV__`가 아닐 것) |

`development` 빌드는 커스텀 이벤트를 보내지 않습니다. `staging`은 보냅니다 — 테스트 서버에서
도착을 눈으로 확인해야 하기 때문이며, 그 트래픽은 `build_env` 차원으로 걸러 냅니다.

웹 온보딩은 `guide_choice(action=start|skip)`로 시작 선택을,
`guide_exit(step_name)`로 진행 중 종료를 구분합니다. `guide_finish`는 사용 가능한
마지막 단계까지 완료한 경우에만 기록하며 건너뛰기·중도 종료·언마운트는 제외합니다.
첫 메모 저장은 기존 `memo_content_saved`·`memo_save_result`를 사용합니다.
각 이벤트의 발생·제외 조건은 [이벤트 명세](events.md)의 가이드 절을 따릅니다.

주간 메모 리포트 메일의 웹 메모 링크에는 UTM이 붙습니다(`weekly-memo-report/template.ts`의 `withUtm`).
커스텀 이벤트가 아니라 GA4 유입 경로로 집계되므로 "트래픽 획득"에서 소스 `weekly_report` · 매체 `email`로 봅니다.
캠페인은 정기 `weekly_memo_report` · 다시 꺼내기 `weekly_memo_resurface` / 테스트는 각각 `_test`, `utm_content`는 누른 자리
(`organize` · `view_all` · `footer_web` · `footer_setting` · `empty_open` · 다시 꺼내기 메모 카드 `memo_1`~`memo_3`)입니다.
메모의 **원문 페이지** 링크에는 붙이지 않습니다. 우리 링크는 모두 `weekly-report-click` 엣지 함수를 거쳐
`memo.weekly_report_click`에 기록된 뒤 302되고, 로그인 뒤 도착은 커스텀 이벤트 `email_return`(campaign·content)으로도 잡습니다.
로그인 화면을 거치면 UTM이 `next` 안으로 들어가 세션 유입이 `weekly_report`로 안 잡힐 수 있으니 유입 경로보다 `email_return`을 기준으로 봅니다.

## 홍보 링크 UTM 규약

Threads·X 게시물과 유료 광고에서 웹으로 보내는 링크는 아래 규약으로 만듭니다. 채널을 GA4 "트래픽 획득"과
주간 리포트의 유입 채널 블록에서 따로 보려면 값이 이 목록과 정확히 같아야 합니다(대소문자 포함).

| 파라미터 | 값 | 예 |
| --- | --- | --- |
| `utm_source` | `threads` · `x` (광고도 게재된 플랫폼 이름) | `threads` |
| `utm_medium` | 자연 게시 `social` · 유료 광고 `paid_social` | `social` |
| `utm_campaign` | 월 단위 `promo_YYYYMM` | `promo_202611` |
| `utm_content` | 게시물·광고 소재 식별자 (선택) | `t01` |
| `utm_term` | 광고 키워드 (선택) | — |

```
https://www.webmemo.xyz/ko/introduce?utm_source=threads&utm_medium=social&utm_campaign=promo_202611&utm_content=t01
```

### 웹스토어로 넘기기

비로그인 페이지의 설치 버튼(`TrackInstallClick`으로 감싼 웹스토어 링크)은 클릭하는 순간 UTM을 웹스토어
링크에 그대로 붙입니다(`(no-auth)/_utils/campaignUtm.ts`). 순서는 현재 URL의 utm_* → 이번 세션에
저장된 값(`sessionStorage` `web-memo:campaign-utm`, 마지막 접촉으로 묶음 전체를 덮어씀) → 없으면 그대로입니다.
`utm_source`가 없으면 저장하지도 붙이지도 않습니다. 서버가 렌더링한 href는 바뀌지 않으므로 페이지는 정적으로 남습니다.
로그인 후 화면·Footer·JsonLD의 웹스토어 링크에는 붙이지 않습니다.

웹스토어 개발자 대시보드는 UTM이 붙은 리스팅 조회를 source/medium/campaign으로 나눠 보여 줍니다. **실제 설치를
채널별로 보려면 대시보드의 Google Analytics 연동(opt-in)이 켜져 있어야 합니다** — 켜면 utm 값이 설치 이벤트의
세션 소스/매체로 GA에 넘어갑니다. 확장의 `extension_installed`(Measurement Protocol)는 웹 세션과 이어지지
않으므로 이 경로가 채널별 설치를 볼 유일한 방법입니다.

### 주간 리포트 유입 채널 블록

주간 Slack 리포트(`report-weekly-ga.mjs`)는 퍼널 블록 다음에 **유입 채널** 블록을 냅니다.

- 행: `소스 / 매체 — 방문자 n명 · 설치 클릭 n명`. 방문자는 세션 소스/매체별 활성 사용자, 설치 클릭은
  운영 필터를 건 `extension_install_click` 사용자 수입니다.
- 방문자 수 내림차순 상위 8행 + `threads`·`x` 행은 항상 표시합니다(데이터가 없으면 `/ social` 0명 행).
- 조회 결과가 없으면 `유입 데이터 없음`, 조회가 실패하면 `유입 데이터 조회 실패` 한 줄만 내고 나머지 리포트는 그대로 보냅니다.
- 지난주 비교와 GA 시트 기록은 하지 않습니다. 광고비는 작업 카드에 손으로 적고, 설치 클릭 1건당 비용은 이 블록 숫자로 계산합니다.

## 이벤트 명세와 분석 방법의 경계

이벤트별 발생·제외 조건, 필수/선택 속성, 집계 단위·중복 제거, 호출 코드·테스트,
해석 한계와 이력은 **[이벤트 명세](events.md)**에서 관리합니다. 이 문서에는 이벤트 목록과
속성 정의를 복제하지 않고, GA 등록 스냅샷·운영 필터·퍼널·코호트·비교 방법만 둡니다.

`TAnalyticsEvent`와 `EVENT_CATEGORY`는 코드 계약이며, 실제 발생 조건은 호출부로 확인합니다.
`core_action`은 분류이지 저장 성공·실제 읽음의 증명이 아닙니다. 자동 수집 `page_view`,
서버 Measurement Protocol, 확장 전송은 경로가 다르므로 명세의 공통 계약과 개별 예외를 함께 봅니다.

**신규 이벤트 (9종 — 이 중 `plan_past_section_expand`·`blog_reading_sort_change`·`blog_source_filter_change` 3종은 DB-1378에서 제거)**

| 이름 | 분류 | 속성 |
| --- | --- | --- |
| `email_unsubscribe` | `engagement` | `result: "ok" \| "invalidToken" \| "failed"` |
| `memo_candidate_select` | `core_action` | `action: "select" \| "new"`, `candidate_count: number` |
| `plan_past_section_expand` | `engagement` | `past_memo_count: number` |
| `highlight_bubble_position_change` | `engagement` | `position: "above" \| "below"` |
| `blog_reading_sort_change` | `engagement` | `sort: TBlogReadingSort` |
| `blog_source_filter_change` | `engagement` | `is_all: boolean` |
| `category_filter_apply` | `engagement` | 없음 |
| `install_guide_step_reach` | `engagement` | `step_name: "panel_open"` (DB-1383 배포 이후. 이전에는 `step: number`) |
| `install_guide_memo_saved` | `engagement` | `source: "guest" \| "server"` |

## 앱(apps/app)

앱은 공용 `Analytics.ts`를 쓰지 않습니다. 그 모듈이 `@web-memo/env`를 import해 EAS iOS 빌드가
깨지기 때문입니다. 대신 `apps/app/lib/analytics/`가 확장과 같은 형태의 Measurement Protocol
payload를 직접 보냅니다. 이벤트 정의의 원천은 `analyticsCore.ts`의 `TAppAnalyticsEvent`와
`APP_EVENT_CATEGORY`이고, 이름과 파라미터는 웹·확장의 같은 이벤트와 맞춰 합쳐 볼 수 있게 했습니다.

| 항목 | 앱의 동작 |
| --- | --- |
| `client_id` | AsyncStorage `webmemo:analyticsClientId`에 한 번 만든 UUID. 웹·확장과 이어지지 않습니다 |
| `session_id` | 메모리. 마지막 이벤트로부터 30분이 지나면 새로 발급합니다 |
| `user_id` | `AuthProvider` 세션과 동기화합니다. 로그인 직후 `login`은 결과의 user id를 먼저 설정한 뒤 보냅니다 |
| 게이트 | `__DEV__`면 콘솔에만 찍고 보내지 않습니다. 앱은 환경 변수를 쓰지 않아 staging을 구분하지 못합니다 |
| 공통 파라미터 | `event_category` · `engagement_time_msec` · `build_env` · `app_version` · `app_platform`(`ios`·`android`) |
| 화면 조회 | expo-router pathname이 바뀔 때마다 `page_view`(`page_location`은 `webmemo://app<pathname>`). 세션 복원이 끝난 뒤부터 보냅니다 |

보내는 이벤트는 `page_view` · `memo_first_write` · `memo_write` · `memo_status_toggle` ·
`memo_delete` · `memo_restore` · `login` · `highlight_create`입니다. 공유 인텐트로 위시리스트에
저장하면 `memo_status_toggle`에 `source: share_intent`가 붙습니다.

**앱 트래픽을 가르려면 `app_platform`을 봐야 합니다.** 그런데 `app_version`·`app_platform`은
아직 커스텀 차원으로 등록되지 않아 보고서에서 조회할 수 없습니다. `build_env=production`에는
develop push로 Play 내부 테스트에 올라간 빌드도 섞입니다.

## 커스텀 차원·측정항목

파라미터를 **보내는 것**과 GA4가 그것을 **보고서 차원으로 제공하는 것**은 별개입니다. 등록돼
있지 않으면 Data API 요청에서 차원 이름으로 쓸 수 없습니다.

2026-10-28 14:39 KST에 속성의 Data API `metadata`를 읽기 전용 조회해 아래 이름을 확인했습니다.
등록 여부의 스냅샷이며 이벤트의 운영 발생·값 수신·소급 조회 가능성을 보증하지 않습니다.
관리자 설정이 바뀌면 다시 조회합니다. 코드의 `params?`/필드 `?`와 GA 등록 여부는 별개입니다.

### 등록된 이벤트 범위 커스텀 차원 (26개 · 2026-10-28 조회)

`build_env` · `ext_client_id` · `method` · `fields` · `from` · `status` · `enabled` ·
`is_success` · `is_new_category` · `has_search_query` · `reason` · `search_target` ·
`setting_keys` · `keys` · `tab_name` · `view` · `action` · `position` · `step_name` ·
`event_category` · `source` · `extension_version` · `is_new` · `intro_pending` · `scope` · `notice_id`

`position`은 2026-09-24에 `설치 버튼 위치`로 등록했습니다. `extension_install_click`의
`hero`·`recommendation`·`final`·`install_check_dialog` 값을 구분합니다.
같은 날 `step_name`(`가이드 단계`), `event_category`(`이벤트 분류`),
`source`(`메모 카테고리 변경 경로`)도 이벤트 범위로 등록했습니다.

설치 가이드 이벤트(DB-1383)는 등록된 `source`·`position`·`step_name`을 재사용하며, GA 표시 이름과 이 이벤트에서의 의미가 다릅니다.
`install_guide_memo_saved`의 `source`(표시 이름 `메모 카테고리 변경 경로`)는 `guest`(로그인 전 기기 메모에서 감지)·`server`(로그인 상태의 서버 조회에서 감지),
`install_guide_login_click`의 `position`(표시 이름 `설치 버튼 위치`)은 `notice`(하단 로그인 안내)·`after_save`(첫 메모 저장 뒤 버튼),
`install_guide_step_reach`의 `step_name`(표시 이름 `가이드 단계`)은 `panel_open`입니다. 표시 이름만 보고 다른 이벤트의 값과 합치지 않습니다.

`extension_version`은 2026-09-26에 `확장 버전`으로 등록했습니다. 확장이 보내는 모든 커스텀
이벤트에 매니페스트 버전(`chrome.runtime.getManifest().version`)을 공통 파라미터로 싣고, 웹
이벤트에는 붙이지 않습니다. 배포 전후를 버전으로 가르는 기준이며, 등록 이전 버전의 이벤트는
`(not set)`입니다.

`ext_client_id`는 등록만 남아 있고 더는 보내지 않습니다. gtag가 이 이름을 예약 필드(`excid`)로
바꿔 보내 커스텀 차원에 값이 한 번도 도달하지 않았기 때문입니다. 확장과 웹을 잇는 방법은
[지표를 읽을 때 주의할 것](#지표를-읽을-때-주의할-것)을 보세요.

`past_memo_*` 이벤트는 `kind`를 전송하지만, `kind`는 아직 이벤트 범위 맞춤 측정기준으로
등록되지 않았습니다. 등록 전에는 Data API에서 중복·관련 종류별 열기 비율을 조회할 수 없으며,
등록 이전 값도 소급해 조회할 수 없습니다. 등록 확인 전에는 종류별 개선을 판정하지 않습니다.

### 과거 메모 패널 열람 계측 (DB-1251)

기존 `past_memo_open`은 조회 전에 찍히는 클릭 의도입니다. 중복 안내는 확장 1.11.0부터
패널 메모 보기, 관련 추천은 원문 탭 이동이므로 하나의 재열람 성공 지표로 묶지 않습니다.
`past_memo_show/open`은 URL·kind 기준의 중복 제거를 사용하지만 신규 `view_start/result`는
직접 클릭으로 만든 로컬 시도 단위입니다. 두 이벤트 집합의 건수를 같은 분모로 나누지 않습니다.

신규 `past_memo_view_result`의 성공은 비공백 기록이 활성 문서 DOM에 렌더된 것을 뜻합니다.
현재 설정에서 숨긴 느낀 점·액션 아이템이나 제목만 있는 메모는 내용으로 세지 않습니다.
스크롤 영역 안의 본문 전체 가시성·정독·효용을 증명하지 않습니다. 시도 시작보다 24시간 이상 전에
생성된 기록은 `action=existing`, 그 이후부터 시작 시각까지는 `recent`, 시각 불명·미래·미조회는
`unknown`입니다. 나이는 클라이언트에서 분류하며 원시 생성 시각은 보내지 않습니다.

주 지표는 신규 버전 production의 `result(is_success=true, action=existing)` 건수·고유 사용자
수입니다. 보조는 관측된 결과의 성공비, `start` 대비 `result` 완료 관찰비, 실패·취소 사유별
건수와 `past_memo_reuse`(기존 기록 렌더 후 원문 탭 생성 성공)입니다. 계정 전환·프로세스 종료·
전송 누락은 start와 result의 차이를 만들 수 있습니다. 전체 기존 기록 보유자 재열람률이나
같은 사용자의 순차 전환율로 해석하지 않습니다. 공통 `engagement_time_msec`도 실제 읽기 시간이 아닙니다.

신규 이벤트 속성은 이미 등록된 `source/action/is_success/reason`의 열거값만 사용합니다.
메모 ID·시도 토큰·제목·본문·URL·검색어·사용자 ID를 신규 params에 넣지 않습니다.
기존 전송층의 인증 식별 정책은 유지합니다. 계정 전환을 인지한 뒤에는 과거 시도의 전송 호출을
생략하지만, 호출 이후 공통 전송층의 비동기 사용자 해석까지 개인별 귀속을 보장하지는 않습니다.
전송 성공 응답도 GA 보고서 반영의 보장은 아닙니다.

신규 버전 출시 후 4주를 최초 기준선으로 모으고, 마지막 날 종료 후 처리 시간 48시간을 기다립니다.
`existing` 성공 사용자가 5명 미만이거나 관측 완료 시도가 20회 미만이면 판단을 보류합니다.
최대 8주 후에도 부족하면 효과 미확인으로 종료합니다. 이는 운영상 표본 확보 기준이며 통계적
유의성 기준이 아닙니다. 반복 시도를 독립 표본으로 간주하거나 인과 효과를 확정하지 않습니다.
운영 호스트 허용 목록과 `build_env=production`, 해당 계측이 포함된 확장 버전을 함께 필터링하고,
샘플링·임곗값·other 손실·잘림 메타데이터를 보존합니다. 단계별 사용자 수를 따로 조회해 나눈 값을
정확한 코호트 전환율로 표기하지 않습니다.

### 등록된 커스텀 측정항목 (4종 × 3형태 · 2026-10-28 조회)

`duration_msec`(요약 소요 시간) · `memo_count`(처리한 메모 수) · `query_length`(검색어 길이) ·
`selection_length`(말풍선을 끌 때 선택한 글자 수).
각각 원값·`average`·`count` 세 형태로 등록돼 있습니다.

등록된 맞춤 측정기준은 **소급 적용되지 않으므로** 등록 이후의 데이터부터 조회됩니다.

### 공지 재방문 계측

`notice_return`은 공지가 실제 표시된 KST 날짜를 확장 `chrome.storage.local`에 처음 기록한 뒤,
**D1–D7에 사이드 패널을 다시 연 최초 전송 시도**입니다. D0·D8 이후는 보내지 않습니다.
로컬 저장소 실패·확장 재설치·여러 기기·네트워크 누락은 재방문 수를 낮출 수 있고,
서로 다른 패널의 동시 실행은 중복 시도를 만들 수 있습니다. 보고서는 이벤트 건수 대신
`totalUsers`로 고유 사용자를 셉니다. 이 이벤트는 패널 안에서 생기므로 공지가 패널 밖의
사용자를 다시 불렀다는 증거가 아닙니다.
만료된 공지의 로컬 키는 현재 자동 삭제하지 않습니다. 공지가 일시적으로 다른 공지에
가려졌다가 다시 표시될 수 있어 ID 기록을 지우면 재노출을 새 첫 노출로 잘못 셀 수
있습니다. 공지 종료가 확정되는 정리 경로를 마련할 때 삭제합니다.

공지별 조회에는 이벤트 범위 커스텀 차원 `notice_id`가 필요합니다. **2026-10-04
15:51 KST에 GA4 속성 471860782에 등록하고 재조회로 확인했습니다**
(`properties/471860782/customDimensions/16038714798`, [실행 기록](https://github.com/guesung/Web-Memo/actions/runs/37184037854)).
GA4 처리 24~48시간을 확인하고,
그 뒤 계측이 배포된 상태에서 처음 시작한 공지만 완결된 관찰 대상으로 삼습니다.
기존 하이라이트 공지는 마이그레이션상 2026-11-01까지 활성이고, 더 최근 공지가 끝나면
다시 보일 수 있습니다. 운영 실험에서는 활성 공지 기간을 겹치지 않게 관리합니다.

공지 노출 기간을 `[S,E]`(Asia/Seoul)로 정했다면 분모는 그 기간의 `notice_view` 고유 사용자,
분자는 `[S+1,E+7]`의 같은 `notice_id`를 가진 `notice_return` 고유 사용자입니다.
두 수는 독립된 `totalUsers` 집계이므로 분자 사용자가 모두 분모에 속한다고 증명하지는
못합니다. 비율은 공지별 **노출 대비 재방문 관찰비**로만 읽고, 정확한 첫 노출 코호트
재방문율로 부르지 않습니다.
**E+7일이 끝난 뒤 GA 처리 48시간을 더 기다려** 조회합니다. 저장소·전송 누락이나
GA 임곗값·샘플링이 있으면 결과를 `효과 미확인`으로 읽습니다. 메모 보조 지표는
`notice_return` 이후 24시간 안의 `memo_first_write`(새 메모 생성) 또는
`memo_write`(기존 메모 수정) 순서 퍼널이며, D1–D7 메모율로 부르지 않습니다.

과거 `notice_view → side_panel_open` 168시간 퍼널에는 D0가 포함됩니다. 공지별 첫 노출
코호트를 소급 복원할 수 없으므로 `재방문율`이나 `공지 효과`로 표기하지 않습니다.
2026-10-04 15:52 KST의 [실제 조회](https://github.com/guesung/Web-Memo/actions/runs/37184062182)는
9/30~10/1 노출자 17명 중 168시간 이내 후속 `side_panel_open` 12명,
메모 행동 2명을 반환했습니다. **168시간 창과 GA 처리 시간이 끝나지 않은 잠정값**이고
하이라이트 출시가 겹쳤으므로 효과는 미확인입니다. 같은 기간의 최종 탐색값은
2026-10-11 00:00 KST 이후 다시 조회합니다.

### 오프라인 큐 계약 (DB-1255)

이름과 기존 필수 필드는 유지하며 새 필드는 선택적으로 추가합니다. `memo_offline_queued`는
`chrome.storage.local.set` 성공 응답 후에만 보냅니다. 큐 조회 오류를 빈 큐로 취급하거나,
서버 응답만으로 로컬 ACK까지 끝났다고 판단하지 않습니다.

| 필드 | v2 정의 |
| --- | --- |
| `attempted_count` | revision별 첫 서버 호출이 시작되면 1. GET 뒤 UPDATE/INSERT는 같은 시도이고, 동일 내용 GET(no-op)도 포함 |
| `network_error_count` / `other_error_count` | 서버 호출을 시작한 revision의 최종 실패. 서버 성공 후 로컬 ACK 실패는 other. 서버 호출 전 저장소·잠금 실패는 두 수치 0, `has_other_error=true` |
| `synced_count` | 서버 확인과 로컬 ACK 저장을 모두 마쳐 제거한 revision 수. 충돌 복사와 no-op 포함. 전송 중 더 최신 revision으로 대체된 항목은 제외 |
| `conflict_count` / `no_op_count` | ACK 완료 중 충돌 복사 / 이미 같은 서버 내용 확인의 수. `synced_count`의 부분집합 |
| `remaining_count` | 마지막 조회 시 현재 사용자에게 남은 보류 항목 수. 조회 실패면 생략하며 0으로 추정하지 않음 |
| `ack_latency_sum_ms` / `ack_latency_count` | ACK로 제거한 revision의 `로컬 ACK 저장 완료 시각 - queuedAt` 합과 개수. queuedAt은 enqueue 스냅샷 시각이며 로컬 set 응답 시각은 아님 |

관측 전송 실패 비율은 v2 수치가 있는 표본에서
`(Σnetwork_error_count + Σother_error_count) / (Σattempted_count - Σno_op_count)`로 계산합니다.
분모 0은 비율을 계산하지 않습니다. 서버 호출 전 오류는 이 비율에서 빠지므로 별도로
`attempted_count=0 && has_other_error=true`인 결과를 관찰합니다. ACK 실패도 포함하는 동기화
시도 실패 비율이며, 클라우드 write 실패율·사용자 유실률과는 다릅니다.

같은 revision의 GET과 write는 한 번만 세고, 하나의 flush에서 같은 revision을 반복 시도하지
않습니다. 명시 재시도·재연결로 실제 다시 시작한 시도는 별개입니다. 이벤트 생성은 flush당
한 번이지만 GA 수집 누락·중복까지 막는 서버 dedup은 없으므로 정확한 운영 실패율이라고
부르지 않습니다. 서버 전송 전 대체된 revision은 시도 분모에 추가하지 않습니다.

ACK 지연 평균은 `Σack_latency_sum_ms / Σack_latency_count`입니다. 성공 표본만의 평균이며,
실패·잔여 항목을 함께 봐야 합니다. 이 집계로 p95나 사용자 입력부터 클라우드 저장까지의 지연을
복원할 수 없습니다. 종료·미응답은 성공으로 간주하지 않습니다.

로컬 복구 진단은 관찰 시작의 보류 operation을 고정하고 24시간 동안 최종 최신 revision의
서버 확인·ACK를 봅니다. 사용자+대상+큐 episode로 중복 제거하며 중간 superseded revision은
분모를 늘리지 않습니다. 충돌·실패·종료로 관찰이 끊긴 표본은 따로 기록합니다. 24시간은
진단 창이며 운영 TTL·삭제 정책이 아닙니다. 이 로컬 성공률을 GA의 큐 등록/동기화 이벤트 비로
대신 계산하지 않습니다. 실제 운영 24시간 관찰은 이번 구현 검증에서 수행하지 않았습니다.

큐 수정은 동일 일반 프로필의 확장 origin에서 짧은 Web Lock으로 직렬화하고, 사용자별 flush
잠금은 서버 전송을 직렬화합니다. API 미지원·저장소 오류는 기존 실패 상태로 처리하며 잠금 없이
쓰지 않습니다. 계정·대상·revision이 일치한 완료만 삭제합니다. 신규 insert 응답과 로컬 ID 연결이
모두 성공하면 후속 입력은 같은 메모로 이어집니다. 서버 성공 뒤 응답 손실·로컬 ACK 실패에는
중복/충돌 복사가 남을 수 있습니다. split incognito·강제 종료 전 미완료 입력의 내구성과 다른
기기의 동시편집 원자성은 보장하지 않습니다.

이 두 이벤트의 추가 속성에는 제목·본문·검색어·URL·인증정보·사용자/메모 ID·revision·오류 원문을
보내지 않습니다. 기존 공통 analytics 식별자 처리는 바꾸지 않습니다. DB-1250의 공용 클라우드
write 계측과 별도이며, 그 이벤트를 이 작업에서 중복 생성하지 않습니다.

## 지표를 읽을 때 주의할 것

**`hostName`으로 걸러야 합니다.** 최근 30일 활성 사용자의 대부분이 `localhost`입니다. 이
레포는 공개돼 있어 클론한 사람이 로컬에서 돌리면 그 트래픽이 운영 속성으로 들어옵니다.

**확장은 `hostName`에 잡히지 않습니다.** 사이드 패널은 `chrome-extension://` 문서라 호스트가
비어 `(not set)` 또는 빈 문자열로 들어옵니다. `extension_installed`·`side_panel_open`·
`memo_write`가 전부 그 두 호스트에 몰려 있는 것이 근거입니다. **운영 도메인만 남기는 필터는
이 서비스의 주된 사용 경로를 통째로 지웁니다.**

**확장→웹 퍼널은 `client_id`를 맞춰서 잇습니다.** 확장은 Measurement Protocol로 자체
`client_id`를, 웹은 gtag의 `_ga` 쿠키를 써서 그냥 두면 서로 다른 사용자입니다. 사이드패널이
로그인 탭을 `?ext_cid=<확장 client_id>`로 열면, 웹 루트 레이아웃의 `beforeInteractive` 스크립트가
gtag보다 먼저 `_ga` 쿠키에 그 값을 심어 이후 웹 이벤트가 같은 사용자로 집계됩니다. UUID 형식이
아니면 무시합니다. 이미 웹에 방문한 적 있는 사람이 이 링크로 들어오면 `_ga`가 덮어써져 이전 웹
방문 기록은 다른 사용자로 갈라집니다. 이 연결은 배포 이후 데이터부터 유효합니다.

gtag가 `_ga`에 심은 UUID를 cid로 받아 주는 것은 문서에 없는 동작이라, Google이 쿠키 해석을
바꾸면 에러 없이 새 cid가 발급되고 이 연결이 조용히 끊깁니다. GA Data API에는 `client_id`
차원이 없어 수집된 데이터로는 알 수 없으므로, `audit-ga-cid-adoption.yml`이 매주 월요일
09:13(KST)에 운영 로그인 페이지를 프로브 전용 `ext_cid`로 열어 확인합니다
(`e2e/probes/gaClientIdAdoption.probe.ts`). GA로 가는 요청은 모두 abort해 운영 데이터에 흔적을
남기지 않습니다. 실패 메시지의 ①은 `_ga` 쿠키가 심기지 않은 경우(우리 코드 회귀), ②는 쿠키는
심겼지만 gtag가 그 값을 cid로 쓰지 않은 경우(gtag 변화)입니다. 로컬에서는
`pnpm -F e2e exec playwright test --config playwright.probe.config.ts`로 돌립니다.

**운영 커스텀 이벤트는 `hostName` 허용 목록과 `build_env=production`을 함께 적용합니다.**
확장은 staging과 production에서 같은 hostName을 사용하므로 hostName만으로 구분할 수 없습니다.
반대로 `activeUsers` 같은 지표는 gtag 자동 수집 기반이라 `build_env` 파라미터가 없습니다.
따라서 활성 사용자 분모에는 hostName만 적용하며, 커스텀 이벤트 집계와 모수가 완전히 같지 않습니다.

**개발 빌드의 자동 수집은 전송 게이트가 막지 않습니다.** 게이트는 커스텀 이벤트만 봅니다.
그래서 웹은 `isProduction()`이 아니면 GA 스크립트를 아예 싣지 않는 방식으로 막고 있습니다.

## 만든 사람 본인의 트래픽

사용자가 적은 지금은 본인의 사용이 섞이면 지표가 통째로 흔들려, 두 경로 모두에서 막습니다.

| 경로 | 막는 곳 |
| --- | --- |
| 커스텀 이벤트 50종 | `Analytics.ts`의 전송 게이트 — 메모리와 확장 storage의 `user_id`를 먼저 해석하고, 값이 `ANALYTICS_EXCLUDED_USER_ID`면 보내지 않습니다 |
| gtag 자동 수집 | 웹 루트 레이아웃 — 브라우저에 남은 표식을 읽어 gtag보다 먼저 `ga-disable-<측정ID>`를 켭니다 |

판정 기준이 `profiles.role`이 아니라 UUID 상수인 이유는 **확장이 role을 모르기 때문입니다.**
role을 읽는 코드는 `checkIsAdmin` 하나이고 호출부가 웹 서버 컴포넌트뿐이며, 생성된 `profiles`
타입에는 role 컬럼조차 없습니다.

**한계 두 가지.** 로그인하지 않은 상태의 트래픽은 어느 쪽으로도 걸러지지 않습니다. 그리고
로그인 직후 그 세션의 첫 `page_view`는 이미 나간 뒤라 막히지 않습니다 — 표식이 남은 다음
방문부터 자동 수집이 완전히 꺼집니다.

**이미 쌓인 과거 데이터는 그대로입니다.** GA4 데이터 필터도, 이 방식도 소급 적용되지 않습니다.

확장은 이벤트 전송 전에 storage의 user ID까지 확인합니다. storage 조회 중 로그인이나 로그아웃이
발생하면 가장 최근에 메모리에 설정된 값을 우선하고, 로그아웃 뒤에는 이전 storage 값을 다시
복구하지 않습니다. 전송 여부와 Measurement Protocol payload가 같은 user ID를 사용합니다.

### 대상 기간의 사용자 확인

표준 이벤트 보고서와 Data API는 원본 `user_id`를 차원으로 제공하지 않습니다. 개별 사용자 확인이
필요하면 GA4의 `탐색 > 사용자 개별화 분석`에서 `Effective user ID`를 봅니다. User-ID가 수집된
로그인 사용자는 User-ID가, 그렇지 않은 사용자는 기기 기반 식별자가 표시됩니다.

1. 기간을 확인할 주간으로 설정합니다.
2. `이벤트 이름`과 `build_env=production` 조건으로 사용자 집합을 나눕니다.
3. 알려진 운영자 UUID와만 대조합니다.
4. 결과에는 운영자 일치·운영자 외·기기 기반 식별자의 **집계만** 남기고 원문 ID는 기록하지 않습니다.

권한, Reporting identity, 데이터 임계값, 보관기간 때문에 값이 가려지거나 `(not set)`이면 해당
범위를 운영자 외 사용자로 단정하지 않습니다. 반복 가능한 이벤트 수준 원시 데이터가 필요하면
BigQuery export를 별도로 연결해야 하며, 연결 전 데이터는 소급되지 않습니다.

## 조회 스크립트

### 설치 후 첫 유효 메모 관측 (DB-1250)

기존 `memo_first_write`는 insert마다 발생하고 `memo_write`에는 제목·공백·본문 삭제도
포함될 수 있습니다. 둘을 생애 첫 유효 본문 작성으로 바꾸거나 과거 수치를 소급하지 않습니다.
새 계측은 확장 메모 폼의 온라인 저장과 오프라인 대기열의 실제 클라우드 write만 봅니다.
웹·앱 저장과 하이라이트 단독 생성은 이 지표의 범위 밖입니다.

신규 3종의 발생·제외 조건, 속성, 중복 제거, 계정 경계와 코드·테스트 근거는
[이벤트 명세](events.md#memo_editor_ready)에서 관리합니다.
기존 등록 차원 source/is_success/reason과 공통 build_env/extension_version을 재사용하므로
새 GA 차원을 등록할 필요가 없습니다.

로컬 큐 적재는 서버 성공이 아닙니다. 나중에 실제 sync write가 끝났을 때만 유효 기록을
세므로 설치 7일 뒤 동기화한 기록은 7일 지표 밖입니다. 서버에 같은 내용이 이미 있는
no-op flush는 새 write로 세지 않습니다. 큐 삭제 실패·재시도·네트워크 응답 유실 때문에
서버 반영과 이벤트를 정확히 한 번 대응시킬 수는 없습니다.
새 계측과 사이드 패널의 기존 작성 이벤트 전송은 저장 결과를 기다리게 하지 않습니다.

**정식 지표명: 신규 설치 식별자 중 설치 후 7일 이내 유효 메모 본문 저장 관측률.**
실제 사람의 신규 가입률·생애 최초 작성률과 다릅니다. 재설치·기기 변경·이벤트 유실이 있고,
GA 사용자 식별은 설치 ID와 일대일임을 보장하지 않습니다.

`.github/scripts/ga/measure-first-memo.mjs`는 다음을 읽기 전용 JSON으로 출력합니다.

- 주 지표는 `extension_installed → memo_content_saved`의 닫힌 **2단계** 퍼널입니다.
  후속은 설치부터 604800초 이내로 제한하며 로그인 버튼·가입 이벤트를 필수로 두지 않습니다.
- 설치 단계만 코호트 기간 C로 제한하고 전체 조회는 C끝+7일까지 읽습니다.
  마지막 설치일 전체+7일이 끝난 뒤 GA 처리 48시간을 더 기다립니다.
- `--instrumented-on`은 실제 계측 게시일입니다. 부분 배포일을 피하기 위해 C는 그 다음
  온전한 날짜부터 시작합니다. `--versions`는 실제 계측이 있는 버전을 명시해야 하며,
  관찰 중 업그레이드한 후속 버전도 포함해야 합니다. 버전별 사용자 수를 합산하지 않습니다.
- 진단용 패널/편집 준비는 각각 별도의 설치→목표 2단계 7일 퍼널입니다.
  다단계 간 7일 조건을 전체 설치 후 7일로 해석하지 않습니다.
- 보호 지표는 같은 대상 버전·조회 기간의 **전체 수집 write 결과**를 source별로 나눈
  실패 eventCount / 전체 결과 eventCount입니다. 설치 코호트로 한정한 집계가 아니며,
  실제 전체 저장 실패율로 부르지 않습니다. 미관측·분모 0은 비율 null입니다.
- 표본 추출·임곗값 적용 대상·잘린 행·잘못된 헤더/집계는 `incomplete`와 이유를 출력하며
  비율을 확정하지 않습니다. 퍼널 응답에는 threshold 필드가 없어 그 부재로 임계값 미적용을
  확인할 수 없습니다. API 오류를 0건으로 바꾸지 않습니다.

```bash
# GA4_PROPERTY_ID, GA4_SERVICE_ACCOUNT_JSON은 기존 읽기 전용 인증을 사용합니다.
# 아래 날짜와 버전은 예시입니다. 실제 계측 게시일·버전·관찰 완료일로 바꿉니다.
node .github/scripts/ga/measure-first-memo.mjs \
  --from 2026-11-02 --to 2026-11-29 \
  --instrumented-on 2026-11-01 --versions 1.11.4,1.11.5
```

첫 기준선은 계측 게시 후부터만 측정합니다. 28일 설치 관찰과 마지막 설치자의 7일+48시간
후 검토를 제안하되, 이는 예약 작업이나 A/B 실험 개시가 아닙니다. 이전 insert 3/70을 새 정의의
기준선으로 대입하지 않습니다. 최신 UI는 소표본 관찰과 동의 기반 사용성 관찰로 후보를 좁히고,
후속 화면 변경은 별도 시각 목업 승인 뒤에 진행합니다. 관찰만으로 인과 효과를 선언하지 않습니다.

`.github/scripts/ga/`에 다음 GA 조회 스크립트가 있습니다. 커스텀 이벤트는 호스트 허용 목록과
`build_env=production`을 함께 적용하고, 활성 사용자는 호스트 허용 목록만 적용합니다. 이벤트
목록의 원본과 사람 수 집계는 `ga/ga4-client.mjs`·`ga/ga4-weekly.mjs`의 같은 조각을 함께 써서
서로 다른 숫자를 내지 않습니다.

| 스크립트 | 답하는 질문 | 실행 |
| --- | --- | --- |
| `report-daily-ga.mjs` | 로깅이 살아 있는가 | 매일 크론 |
| `report-weekly-ga.mjs` | 직전 토~금 한 주에 무엇을 얼마나 썼고 어디서 새는가 | 매주 토요일 07:23 크론 |
| `measure-feature-usage.mjs` | 이 기간에 이 기능을 몇 명이 몇 번 썼는가 | 손으로, 터미널 |
| `measure-notice-return.mjs` | 공지 이후 후속 행동 또는 향후 공지별 D1–D7 관찰값은? | 손으로, 터미널 |
| `measure-first-memo.mjs` | 계측 이후 신규 설치 식별자의 7일 내 유효 본문 저장 관측률과 저장 결과는? | 손으로, 터미널 |
| `query-ga-insight.mjs` | (AI 인사이트 단계 전용) 리포트 수치를 차원별로 더 나누면 어떻게 보이는가 | 워크플로의 Claude 단계 |

### Slack 채널과 AI 인사이트 댓글

| 리포트 | 채널 | 게시 |
| --- | --- | --- |
| 일일 (`report-ga-daily.yml`) | `#ga-리포트` (`C0C19MXDLKD`) | 봇 `Web Memo CI` |
| 주간 (`report-ga-weekly.yml`) | `#ga-주간-리포트` (`C0CJ1031UAV`) | 봇 `Web Memo CI` |

두 리포트는 봇(`SLACK_BOT_TOKEN`)으로 올립니다. 채널 ID는 비밀이 아니라 워크플로의 `GA_REPORT_CHANNEL_ID`에
상수로 둡니다. 봇 게시가 실패하면 예전 경로인 웹훅(`SLACK_REPORT_WEBHOOK_URL`)으로 본문만 올립니다. 웹훅은
채널이 `#ga-리포트`로 고정이라 **폴백으로 나간 주간 리포트는 일일 채널에 올라갑니다.** 채널을 새로 만들면
봇을 그 채널에 초대해야 합니다.

리포트가 봇으로 올라가면 같은 실행에서 Claude(`anthropics/claude-code-action/base-action`, 구독 토큰)가 그 수치를 해석해
리포트 메시지의 **스레드 댓글**로 인사이트를 답니다.

- 입력은 리포트 스크립트가 남긴 `artifacts/ga/insight-context.json`입니다(리포트와 같은 조회 결과 + 메시지 ts).
  주간은 누적 시트 요약 탭의 최근 8주가 추이로 함께 들어갑니다. 실행 아티팩트로 14일 보관합니다.
- 일일은 어제의 특이점 3~5개와 각 행동 제안, 주간은 ① 추이 ② 가장 임팩트가 컸던 것 ③ 보완해야 할 것
  ④ 제거(정리)를 검토해도 될 기능의 네 부분입니다. 프롬프트는 `.github/scripts/ga/prompts/`에 있습니다.
- Claude는 파일 읽기와 `query-ga-insight.mjs` 실행만 할 수 있습니다. 이 스크립트가 리포트와 같은 호스트 허용
  목록·`build_env=production` 조건을 강제하고, 차원·지표는 허용 목록 안에서만, 기간은 최대 120일로 받습니다.
- 모델 출력은 `send-ga-insight.mjs`가 검증한 뒤에만 나갑니다(형태가 맞는 항목만, 길이 제한, 멘션 문법 제거).
  댓글 맨 아래에 `AI 생성 · 워크플로 런` 링크가 붙습니다.
- **해석은 틀릴 수 있습니다.** 숫자는 입력에 있는 것만 쓰게 했지만 원인은 추정입니다. 판단 전에 리포트 본문과
  워크플로 런의 입력 아티팩트를 함께 봅니다.
- AI 단계가 실패하거나 구독 한도가 떨어져도 리포트와 잡은 성공입니다. 인사이트 댓글만 빠지고 실행 로그에
  경고가 남습니다. 백필 실행과 웹훅 폴백으로 나간 실행에서는 AI 단계가 돌지 않습니다.

주간 퍼널은 순서 강제입니다(`runFunnelReport`). 그 주에 설치한 사람이 같은 사용자로 `설치 →
사이드 패널 열기 → 로그인하러가기 클릭 → 로그인 버튼 클릭 → 가입 → 메모 작성`을 밟은 수를
셉니다. 확장→웹 구간은 웹이 확장의 `client_id`를 `_ga` 쿠키로 이어받는 변경이 배포된 뒤의
데이터부터 이어집니다. 그 전 기간에는 이 구간이 실제보다 낮게 나옵니다.

두 리포트 모두 `신규 메모 작성` 줄로 `memo_first_write`의 사람 수와 건수(새로 만든 메모 수)를 따로 보여 줍니다. 일일은 퍼널
섹션의 마지막 줄, 주간은 기능별 사용자 수 섹션의 맨 위 고정 줄입니다. 이 이벤트는 사이드 패널 저장과
하이라이트 생성에서만 발화하고 웹 블로그 화면·오프라인 대기열에서 만든 새 메모는 빠지므로, 실제
신규 작성자보다 적게 나옵니다.

일일 리포트의 퍼널과 핵심 이벤트 8종은 사람 수와 건수를 함께 적고(`N명 · M건`), 두 지표의 직전 7일 일평균도 함께 표시합니다.
증감률은 퍼널에서는 사람 수, 핵심 이벤트에서는 기존과 같이 발생 건수 기준입니다. 주간 퍼널은 순서
강제 퍼널 조회가 단계별 사람 수만 돌려주므로 사람 수만 적습니다.

예외로 퍼널의 `메모 작성`(`memo_write`) 줄은 건수 대신 **작성한 분**을 적습니다(`N명 · M분 작성`, 7일 평균
`x명 · y분`). `memo_write`는 자동저장(입력 후 300ms 멈춤)마다 발생해 한두 명이 하루 수천 건을 내므로 건수가
작성량으로 읽히지 않습니다. "분"은 그날 `memo_write`가 1번 이상 발생한 분(minute)의 개수이며, 운영 필터
(`build_env=production`)로 `dateHourMinute` 차원을 따로 조회해 셉니다. 사람별 합이 아닙니다 — 두 사람이 같은 분에
저장하면 1분으로 셉니다(`memo_write`에 `ext_client_id`가 비어 있어 사람별로 나눌 수 없습니다). 이 조회만 실패하면
리포트는 그대로 나가고 그 줄은 사람 수만 적습니다. 이상치 판정은 여전히 건수 기준이라 `memo_write`가 🔺로 걸릴 수 있습니다.

기능별 사용량은 기간을 정해 묻습니다. `--from`·`--to`를 생략하면 주간 리포트와 같은 직전 토~금 7일이고, 직전 같은 길이
기간과 비교합니다. `--format`은 `table`(기본)·`csv`·`json`입니다.

```bash
GA4_PROPERTY_ID=471860782 \
GA4_SERVICE_ACCOUNT_JSON="$(cat ~/ga4-service-account.json)" \
node .github/scripts/ga/measure-feature-usage.mjs --from 2026-09-11 --to 2026-09-17
```

공지 조회는 같은 `GA4_PROPERTY_ID`·`GA4_SERVICE_ACCOUNT_JSON`을 읽습니다. 날짜는
GA4 속성의 Asia/Seoul 기준입니다. 과거 모드의 `--from`·`--to`는 **첫 노출 코호트가
아니라** 탐색할 이벤트 시작 구간입니다.
로컬 인증이 없으면 `report-ga-daily.yml`의 수동 실행에서 `notice_task=historical`로
9/30~10/1 과거 퍼널을 다시 조회하거나 `notice_task=register-dimension`으로 차원
등록 여부를 확인할 수 있습니다. 수동 작업은 일일 Slack 리포트를 보내지 않습니다.

```bash
node .github/scripts/ga/measure-notice-return.mjs \
  --mode historical --from 2026-09-30 --to 2026-10-01

# 새 공지가 끝나고 7일 관찰 + 48시간 처리까지 완료된 뒤
node .github/scripts/ga/measure-notice-return.mjs \
  --mode prospective --from <공지-시작일> --to <공지-종료일> \
  --notice-id <공지-ID> --dimension-registered-on <notice_id-차원-등록일>
```

두 번째 명령은 차원 등록일·관찰 기간을 검사합니다. 계측 배포일과 공지 기간 비중복은
운영 기록과 함께 확인해야 합니다. 현재 작업에서는 새 공지를 발행하지 않습니다.

### 후속 공지 운영 실험안 (미발행)

- (DB-1378에서 웹의 블로그 정주행 화면이 제거됐다. 진행한다면 앱 대상으로만 다시 검토한다.) 소식 한 건: **블로그 정주행에서 지원 블로그의 글을 이어 읽고 메모로 남길 수 있음**을 기존 공지 카드로 알립니다. 게시 전 실제 기능 제공과 문구를 확인합니다.
- 후보 노출 기간: **2026-11-03~11-05 KST**. 현재 하이라이트 공지가 11-01까지 살아 있으므로, 종료를 확인하고 새 공지가 끝난 뒤 이전 공지가 다시 나타나지 않는지 확인합니다. 계측 배포·`notice_id` 차원 등록 후 48시간이 지나지 않았다면 시작일과 종료일을 함께 뒤로 옮깁니다. 다른 공지와 기간을 겹치지 않게 합니다.
- 판정 시점: 후보 기간이 그대로면 **2026-11-15 00:00 KST 이후**(E+7일 종료+48시간). 공지 ID, 실제 S/E, 차원 등록일, 배포일과 동시 기능 출시 여부를 기록하고 위 명령으로 조회합니다.
- 노출 사용자가 30명 미만이면 작은 표본으로 기록하고 정기 운영 판단을 보류합니다. 임곗값·표본 추출·식별 누락이 있으면 `효과 미확인`입니다. 노출이 적을 것으로 보이면 E 전에 종료일을 최대 7일 연장하고, 관찰 종료 시점도 다시 계산합니다. 그래도 부족하면 다음 비중복 공지에서 같은 절차를 반복합니다. 숫자가 확보돼도 이 한 번의 관찰비만으로 공지의 인과 효과나 정기 운영 성공을 선언하지 않습니다.

## 주간 수치 누적 (Google Sheets)

Slack 주간 리포트는 그 주와 전주만 보여 줍니다. 몇 달에 걸친 추이를 보려고 `report-weekly-ga.mjs`가
같은 조회 결과를 Google Sheets에도 씁니다. **GA에서 다시 뽑으면 되지 않느냐**고 볼 수 있지만,
집계 기준(필터)이 바뀌면 과거 주의 숫자도 같이 바뀝니다. 시트는 그 주에 실제로 본 숫자를 남깁니다.

| 탭 | 한 행 | 키 | 열 |
| --- | --- | --- | --- |
| `요약` | 한 주 | `주 시작일` | `주 종료일` · `활성 사용자` · `퍼널: <단계 이벤트>` · `기록 시각` · `기록 경위` |
| `이벤트` | 한 주의 이벤트 하나 | `주 시작일` + `이벤트` | `주 종료일` · `사용자 수` · `기록 시각` · `기록 경위` |

- 같은 주를 다시 쓰면 그 행을 **덮어씁니다.** 행이 늘지 않습니다.
- `기록 경위`는 `정기`(토요일 크론) · `재실행`(입력 없이 수동 실행) · `백필`입니다. `정기`만 "그 주에
  본 숫자"이고, 나머지 둘은 다시 쓴 시점의 기준으로 계산한 값입니다.
- 퍼널 단계가 바뀌면 새 단계 열이 끝에 붙고 옛 열은 그대로 남습니다. 과거 행을 다시 쓰지 않습니다.
- 이벤트 탭은 추적 이벤트 전부를 씁니다. 그 주에 아무도 안 쓴 이벤트도 `0`으로 남습니다.
- **주 경계가 2026-11에 바뀌었습니다.** 리포트를 토요일 아침에 받으면서 한 주를 월~일에서 토~금으로
  바꿨습니다(첫 정기 행은 `2026-11-14` 주). 그 전에 쌓인 행은 `주 시작일`이 월요일이라 새 행과 기간이
  겹칩니다. 추이를 한 기준으로 보려면 토요일 기준으로 백필한 뒤 월요일 행을 손으로 지웁니다.
  메모 리텐션 RPC(`memo.weekly_creation_retention`)도 같은 때 `p_week_start`의 요일에 맞춰 주를
  자르도록 바뀌었습니다(월요일을 넘기면 예전과 같은 값).

### 백필

워크플로를 손으로 실행하면서 `from`·`to`(둘 다 토요일, `YYYY-MM-DD`)를 넣으면 그 사이 주들을
채웁니다. Slack에는 게시하지 않습니다. 둘 다 비우면 평소처럼 직전 토~금 리포트를 게시하고 씁니다.

**지표마다 채울 수 있는 시작점이 다릅니다.**

| 지표 | 시작 주 | 이유 |
| --- | --- | --- |
| 활성 사용자 | 2025-10-18 | 확장 트래픽이 2025-10-11(토) 하루 중간부터 처음 찍혀, 온전한 첫 토~금 주는 그다음 토요일부터입니다 |
| 이벤트·퍼널 | 2026-09-12 | 커스텀 이벤트의 `build_env=production` 값이 2026-09-07(월)부터만 있어, 그날을 온전히 포함하는 첫 토~금 주입니다 |

이벤트·퍼널은 `build_env=production` 조건으로 거르는데, 그 전 주의 이벤트는 전부 `(not set)`입니다.
그대로 소급하면 과거가 0명으로 채워져 9월에 갑자기 급성장한 것처럼 보입니다. 그래서 2026-09-12
이전 주는 요약 탭의 퍼널 칸을 비우고 이벤트 탭에는 행을 만들지 않습니다. 빈칸은 차트에서 끊긴
선으로 보여 "측정 전"과 "0명"이 구분됩니다.

활성 사용자는 운영 웹 도메인이 바뀐 것도 감안합니다. 운영 웹은 2026-09-02에 `www.webmemo.site`에서
`www.webmemo.xyz`로 옮겼는데, 지금 호스트 허용 목록에는 새 도메인만 있습니다. 그대로 세면 그 전 주는
웹 사용자가 통째로 빠집니다. 그래서 2026-09-12 이전 주는 허용 목록에 `www.webmemo.site`를 더해
셉니다. 2025-10-18 이전은 확장 사용자가 어느 호스트로 잡혔는지 확인되지 않아(`localhost`에 개발
환경과 섞여 있습니다) 채우지 않고, `from`에 그보다 이른 날짜를 넣으면 실행이 시작 전에 멈춥니다.

### 처음 설정

코드 밖에서 사람이 한 번 해야 합니다.

1. 서비스 계정(`GA4_SERVICE_ACCOUNT_JSON`)이 속한 GCP 프로젝트에서 Google Sheets API를 켭니다.
2. 본인 Google 계정으로 스프레드시트를 만들고, 서비스 계정 이메일에 **편집자**로 공유합니다.
   탭은 없으면 스크립트가 만듭니다.
3. 스프레드시트 ID(URL의 `/d/`와 `/edit` 사이)를 GitHub Secret `GA_SHEET_ID`로 등록합니다.
4. `Weekly GA Report` 워크플로를 `from=2025-10-18`, `to=<직전 주 토요일>`로 실행해 백필합니다.

`GA_SHEET_ID`는 GA 전용 스프레드시트입니다. SEO 하네스는 `SEO_SHEET_ID`로 다른 시트에 쌓습니다 —
한 ID를 두 작업이 나눠 쓰면 한쪽이 Secret을 바꿨을 때 다른 쪽이 경고 없이 남의 시트에 씁니다.

`GA_SHEET_ID`가 없으면 시트 쓰기만 경고를 남기고 건너뜁니다. 시트 쓰기가 실패하면 Slack 게시는
그대로 하고, 잡은 실패로 끝나 실패 알림이 갑니다.

주간 Slack 리포트 맨 아래 줄에 이 시트로 가는 `누적 시트` 링크가 붙습니다. 몇 주에 걸친 추이는
메시지가 아니라 시트에서 봅니다. `GA_SHEET_ID`가 없는 실행에는 링크를 싣지 않습니다.

## Data API 쿼터

표준 속성 기준 속성당 하루 200,000 토큰, 시간당 40,000 토큰입니다. 무료입니다.

`date` 차원 하나에 `activeUsers` 지표 하나짜리 단순 조회는 **한 건에 2토큰**을 씁니다(실측).
6시간 캐시까지 감안하면 대시보드를 하루 100번 열어도 일일 쿼터의 0.1%에 닿지 않습니다.
요청에 `returnPropertyQuota: true`를 넣으면 실제 소모량을 응답으로 되받아 볼 수 있습니다.
