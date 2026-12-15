import { SUPABASE } from "@web-memo/shared/constants";

const EXTENSION_COOKIE_MAX_AGE = 3600 * 24 * 365; // 1년

export interface ExtensionAuthCookie {
	name: string;
	value: string;
	options: {
		maxAge: number;
		httpOnly: true;
		secure: boolean;
		sameSite: "lax";
		path: "/";
	};
}

interface GetExtensionAuthCookiesParams {
	session: { access_token: string; refresh_token: string } | null;
	getCookie: (name: string) => string | undefined;
	secure: boolean;
}

/**
 * 확장이 chrome.cookies로 읽어가는 로그인 쿠키 중, 현재 세션과 값이 다른 것만 돌려준다.
 * 세션이 없으면 지우지 않고 아무것도 돌려주지 않는다. 값이 같으면 Set-Cookie를 내지 않는다.
 * 속성은 `auth/callback-email/route.ts`와 같다.
 */
export function getExtensionAuthCookiesToSet({
	session,
	getCookie,
	secure,
}: GetExtensionAuthCookiesParams): ExtensionAuthCookie[] {
	if (!session) return [];

	const options = {
		maxAge: EXTENSION_COOKIE_MAX_AGE,
		httpOnly: true,
		secure,
		sameSite: "lax",
		path: "/",
	} as const;

	return [
		{ name: SUPABASE.authCookie.accessToken, value: session.access_token },
		{ name: SUPABASE.authCookie.refreshToken, value: session.refresh_token },
	]
		.filter(({ name, value }) => getCookie(name) !== value)
		.map((cookie) => ({ ...cookie, options }));
}
