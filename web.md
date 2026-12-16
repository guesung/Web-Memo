# 웹 배포 기록

## web · 2026-12-16 12:21 KST · b545a17
<!-- ref: b545a17d877c28711e0f5110dce8b3aaad457561 -->

- #929 [DB-1378] refactor: 읽을 계획·블로그 정주행 제거

## web · 2026-12-16 11:40 KST · 5596ca3
<!-- ref: 5596ca3adf96e5d5420d912d70b0c996a2300218 -->

- #927 [DB-1380] feat: Slack 배포 전 변경사항·검증 리포트 및 master 확장 상시 빌드
- #913 [DB-1324] feat: 로그인 없이 메모·하이라이트 쓰기와 로그인 시 계정으로 옮기기
- #924 feat: GA 이벤트 추가 (category_filter_apply, install_guide_step_reach)
- #918 [DB-1351] feat: 선택형 온보딩과 첫 메모 작성 안내 개선
- #919 [DB-1368] fix: Sentry 환경을 빌드 환경으로 명시해 스테이징 오류 구분
- #923 feat: 관리자 GA 지표를 데일리 스냅샷으로 적재·표시
- #920 [DB-1369] perf: 사이드 패널을 열고 메모를 쓸 수 있기까지 364ms→165ms로 단축

## web · 2026-12-05 11:50 KST · 4c30430
<!-- ref: 4c3043065a892981394dad7065e3ae38e21b8b98 -->

- #912 fix: Sentry WEB-MEMO-WEB-65 apps/web/src/modules/ratelimit/rateLimit.ts의 getRe…
- #911 [DB-1348] feat: 메모 목록 정렬 선택(생성순·수정순) 추가
- #908 [DB-1350] fix: 브라우저 확대 시 드래그 박스 크기 오차 수정
- #907 [DB-1346] fix: 로그인 연동과 첫 메모 작성 가이드 개선
- #910 [DB-1353] feat: 카테고리 팝업 번호 단축키 추가

## web · 2026-12-04 19:33 KST · 4da23fc
<!-- ref: 4da23fc8dc74b15163d7534d3de3092efac098c2 -->

- #906 feat: 백로그 제안 자리 10개 + [Codex로 만들자] 버튼
- #905 [DB-1337] feat: 주간 리포트 메일 링크와 웹 수신 거부 페이지가 API 서버를 부른다 (Phase 2-C)

## web · 2026-12-04 18:15 KST · 1f05eed
<!-- ref: 1f05eed2c04e71c100ea3f386c419334a61f4fe0 -->

- #903 fix: 제안 [만들자]가 Orca 기본값의 에이전트·Mac을 카드에 적고 요청

## web · 2026-12-04 18:02 KST · 5a82d8c
<!-- ref: 5a82d8c64168e43d6754f2b35920207b24079a39 -->

- #901 feat: 근거 기반 백로그 제안 워크플로와 Slack 제안 버튼 추가
- #900 feat: GA 이벤트 추가 (blog_reading_sort_change, blog_source_filter_change)

## web · 2026-11-24 15:43 KST · 345b354
<!-- ref: 345b354c89684dbd1d7a0eb789cb0998f63d686f -->

- #898 [DB-1337] feat: API 서버가 Prisma로 DB에 붙어 주간 리포트 메일 링크를 처리한다 (Phase 2-A·B)
- #895 [DB-1338] fix: 목을 쓰는 E2E에서 메모 목록 서버 prefetch를 건너뛴다
- #894 fix: Sentry WEB-MEMO-4Q packages/shared/src/utils/Sentry.ts의 확장용 initSentr…
- #889 [DB-1327] fix: self-host에서 로그인 후 0.0.0.0으로 이동하지 않게 서비스 주소로 리다이렉트
- #891 [DB-1337] feat: 피드백·가입 Slack 알림 웹훅을 API 서버로 옮긴다 (Phase 1-A)
- #890 [DB-1337] feat: Supabase 백엔드 이전용 NestJS 서버 apps/api 뼈대 추가
- #886 [DB-1336] fix: 로그인 화면 로고가 레티나에서 흐려 보이던 문제 수정
- #883 perf: 공개 정적 페이지를 Cloudflare 엣지에서 캐시한다
- #874 [DB-1327] chore: 웹을 컨테이너로도 띄울 수 있게 standalone 빌드와 Dockerfile을 추가한다
- #878 feat: GA 이벤트 추가 (plan_past_section_expand, highlight_bubble_position_change)

## web · 2026-11-18 15:10 KST · ed4edda
<!-- ref: ed4edda746275c28f8e873d9f8c5d0caa459758e -->

- #872 revert: 파비콘 data-grid-skip을 되돌림
- #871 perf: 분석용 사용자 추적이 받아 둔 사용자를 다시 조회하지 않음
- #870 perf: 도메인 목록의 남은 배치를 동시에 읽음
- #869 perf: 메모 목록 다음 페이지에서는 전체 개수를 세지 않음
- #868 chore: 웹 함수에 Vercel Fluid compute를 켠다
- #866 fix: 메모 목록 첫 렌더의 Suspense 원인(react-i18next 직접 사용) 제거
- #863 perf: 메모 목록을 준비가 끝난 뒤 한 번에 그려 Suspense 공개 지연 제거
- #862 perf: 메모 그리드가 파비콘 로드를 기다리지 않고 카드를 배치
- #861 perf: 메모 목록 첫 페이지를 서버에서 미리 조회
- #860 perf: /memos 진입 시 서버 Supabase Auth 왕복 제거
- #859 [DB-1322] feat: 하이라이트 삭제 발견성 개선과 피드백 출처 전송
- #858 feat: 사이드 패널 로그인·로딩 실패를 Sentry에 보고

## web · 2026-11-16 20:06 KST · 5883dc4
<!-- ref: 5883dc49564e019f7a2361a0815ed18a0b165410 -->

- #851 [DB-1319] feat: 사이드 패널에서 새 탭 없이 로그인 창으로 로그인
- #850 [DB-1319] feat: 사이드 패널에서 카카오·Google로 바로 로그인
- #846 [DB-1263] feat: Sentry 알림에 AI 분석 중 안내 추가
- #841 feat: GA 이벤트 추가 (email_unsubscribe, memo_candidate_select)

## web · 2026-11-07 14:08 KST · 5967a94
<!-- ref: 5967a9458efba1e6381e05b3c57b2f0b6e00a244 -->

기록 시작
