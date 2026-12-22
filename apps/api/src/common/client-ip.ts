import type { Request } from "express";

/**
 * 호출자 IP. 배포에서는 Caddy가 Cloudflare가 알려 준 실제 IP를 `X-Real-IP`로 덮어써 보내므로(infra/oracle/caddy/Caddyfile) 그 값을 먼저 본다.
 * @description Caddy를 거치지 않는 경로(로컬·테스트)를 위해 `CF-Connecting-IP` → `X-Forwarded-For`의 첫 값 → 소켓 주소 순으로 이어서 본다.
 * 운영 VM은 Cloudflare를 거치지 않은 연결을 Caddy가 403으로 막고 API 컨테이너는 Caddy만 접근하므로, 앞의 두 헤더는 클라이언트가 위조할 수 없다.
 */
export const readClientIp = (request: Request): string =>
	request.header("x-real-ip")?.trim() ||
	request.header("cf-connecting-ip")?.trim() ||
	request.header("x-forwarded-for")?.split(",")[0]?.trim() ||
	request.socket?.remoteAddress ||
	"unknown";
