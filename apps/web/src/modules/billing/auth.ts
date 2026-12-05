import { readServerEnv } from "@src/utils/serverEnv";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE } from "@web-memo/shared/constants";
import type { NextRequest } from "next/server";

/** 사용자 검증 결과입니다. unavailable은 인증 서버 장애라 401과 구분합니다. */
export type TAuthResult =
	| { status: "ok"; userId: string }
	| { status: "unauthenticated" }
	| { status: "unavailable" };

/** 작업 인증 헤더 이름입니다. Supabase Cron(Vault `billing_jobs_secret`)이 같은 이름으로 보냅니다. */
export const JOBS_SECRET_HEADER = "x-billing-jobs-secret";

/** Authorization 헤더에서 Bearer 토큰을 꺼냅니다. */
export const getBearerToken = (request: NextRequest): string | null => {
	const authorization = request.headers.get("authorization");

	if (!authorization?.startsWith("Bearer ")) {
		return null;
	}

	return authorization.slice("Bearer ".length).trim() || null;
};

const toAuthResult = (
	data: { user: { id: string } | null } | null,
	error: { status?: number } | null,
): TAuthResult => {
	if (data?.user) {
		return { status: "ok", userId: data.user.id };
	}

	// 토큰 자체가 틀린 경우(4xx)만 미인증이다. 인증 서버 5xx·네트워크 오류는 일시 장애다.
	if (error && (error.status === undefined || error.status >= 500)) {
		return { status: "unavailable" };
	}

	return { status: "unauthenticated" };
};

/**
 * 요청의 사용자를 서버에서 검증합니다. Bearer(확장·앱)를 먼저 보고, 없으면 웹 세션 쿠키를 봅니다.
 * @description 사용자 ID는 토큰에서 검증된 값만 씁니다. 요청 본문의 ID는 신뢰하지 않습니다.
 */
export const authenticateRequest = async (
	request: NextRequest,
): Promise<TAuthResult> => {
	const accessToken = getBearerToken(request);

	try {
		if (accessToken) {
			const supabase = createClient(SUPABASE.url, SUPABASE.anonKey, {
				auth: { persistSession: false, autoRefreshToken: false },
			});
			const { data, error } = await supabase.auth.getUser(accessToken);

			return toAuthResult(data, error);
		}

		if (request.cookies.getAll().length === 0) {
			return { status: "unauthenticated" };
		}

		const supabase = createServerClient(SUPABASE.url, SUPABASE.anonKey, {
			cookies: {
				getAll: () => request.cookies.getAll(),
				// 세션 갱신은 미들웨어가 맡는다. 여기서는 읽기만 한다.
				setAll: () => {},
			},
		});
		const { data, error } = await supabase.auth.getUser();

		return toAuthResult(data, error);
	} catch (error) {
		console.error("Billing auth check failed", error);

		return { status: "unavailable" };
	}
};

/** 두 문자열을 길이와 무관하게 같은 시간으로 비교합니다. */
export const safeEqual = (left: string, right: string): boolean => {
	const length = Math.max(left.length, right.length);
	let difference = left.length ^ right.length;

	for (let index = 0; index < length; index += 1) {
		difference |=
			(left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
	}

	return difference === 0;
};

/** Supabase Cron이 보낸 작업 비밀 헤더를 검증합니다. 사용자 토큰으로는 통과할 수 없습니다. */
export const verifyJobsRequest = (request: NextRequest): boolean => {
	const expected = readServerEnv("BILLING_JOBS_SECRET");
	const provided = request.headers.get(JOBS_SECRET_HEADER);

	if (!expected || !provided) {
		return false;
	}

	return safeEqual(expected, provided);
};
