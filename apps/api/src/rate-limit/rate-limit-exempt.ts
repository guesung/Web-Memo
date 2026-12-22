/**
 * 전역 rate limit에서 빼는 경로. 사람이 부르는 API가 아니라 서버·메일 클라이언트가 부르는 것들이다.
 * - `/health`: 배포 헬스체크(Caddy·Docker)가 몇 초마다 부른다
 * - `/webhooks/*`: Supabase DB 트리거(pg_net)가 부른다. 가입이 몰리면 한도에 걸려 알림이 유실된다
 * - `/jobs/*`: pg_cron이 부른다
 * - `/weekly-report/click`·`/weekly-report/unsubscribe`: 메일 보안 스캐너가 링크를 한꺼번에 따라간다
 * - `/blog-catalog/ingest`: 수집기가 배치로 부른다(전용 비밀 헤더로 인증)
 * 호출자는 공유 비밀·서명 토큰으로 이미 확인하므로 한도 없이 둔다.
 */
const EXEMPT_EXACT = new Set([
	"/health",
	"/weekly-report/click",
	"/weekly-report/unsubscribe",
	"/blog-catalog/ingest",
]);
const EXEMPT_PREFIXES = ["/webhooks/", "/jobs/"];

/** Express는 대소문자와 끝 슬래시를 무시하고 라우팅하므로 같은 기준으로 맞춰 비교한다 */
const normalize = (path: string) =>
	path.toLowerCase().replace(/\/+$/, "") || "/";

export const isRateLimitExempt = (path: string) => {
	const normalized = normalize(path);

	return (
		EXEMPT_EXACT.has(normalized) ||
		EXEMPT_PREFIXES.some((prefix) => normalized.startsWith(prefix))
	);
};
