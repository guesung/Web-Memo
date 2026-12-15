import { requireServerEnv } from "@src/utils/serverEnv";

/**
 * Slack ↔ GitHub 연동에 필요한 서버 전용 설정.
 *
 * @description 이 값들은 의도적으로 `@web-memo/env`의 CONFIG에 넣지 않았습니다.
 * CONFIG는 `packages/env/.env.*`에서 오는데, 그 파일들은 공개돼도 되는 값만 담는다는
 * 전제로 **레포에 추적되고** 확장 프로그램 빌드도 함께 읽습니다. GitHub PAT나 Slack
 * 시크릿을 거기 두면 그대로 커밋되거나 확장 번들에 섞여 들어갑니다.
 * 여기서는 Vercel 환경변수를 서버에서만 직접 읽습니다.
 */

/** Slack 요청 서명 검증 키. Slack App > Basic Information > Signing Secret. */
export const getSlackSigningSecret = (): string =>
	requireServerEnv("SLACK_SIGNING_SECRET");

/** 모달을 여는 데 필요한 봇 토큰(`xoxb-`). views.open 스코프가 필요합니다. */
export const getSlackBotToken = (): string =>
	requireServerEnv("SLACK_BOT_TOKEN");

/** release.yml / versions.yml / deploy-preview.yml을 실행할 수 있는 PAT (`actions: write`). */
export const getGithubDispatchToken = (): string =>
	requireServerEnv("GITHUB_DISPATCH_TOKEN");

/** 제안 버튼이 업무 로그 카드를 갱신할 때 쓰는 노션 내부 통합 토큰. */
export const getNotionToken = (): string => requireServerEnv("NOTION_TOKEN");

/**
 * 제안 버튼([만들자]·[보류]·[다신 제안 X])을 누를 수 있는 유일한 사람(웹 메모 Slack 멤버 ID).
 * 환경과 무관한 고정값이라 환경변수가 아닌 상수로 둡니다.
 */
export const SLACK_APPROVER_USER_ID = "U0BRTBF6EP5";

/** 배포를 트리거할 대상 레포지토리. 환경마다 다르지 않아 환경변수 없이 상수로 둡니다. */
export const GITHUB_REPOSITORY = "guesung/Web-Memo";

/** 워크플로를 실행할 기본 브랜치. release.yml은 여기서 dispatch됩니다. */
export const GITHUB_DEFAULT_BRANCH = "master";
