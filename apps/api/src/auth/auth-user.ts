/** 검증된 요청의 사용자. Supabase Auth(GoTrue)가 확인해 준 값만 담는다 */
export interface AuthUser {
	id: string;
	/** 이메일이 없는 계정(전화번호 가입 등)이면 null */
	email: string | null;
}

/** 토큰을 Supabase Auth가 거절했다(만료·위조·사용자 삭제). 응답은 401 */
export class TokenRejectedError extends Error {}

/** 토큰을 확인하지 못했다(설정 없음·네트워크·Auth 서버 장애). 거절이 아니므로 응답은 503 */
export class AuthUnavailableError extends Error {}
