import { createClient } from "@supabase/supabase-js";
import { CONFIG } from "@web-memo/env";
import { SUPABASE } from "../../constants";
import type { StorageKeyType } from "../../modules/chrome-storage";
import { ChromeSyncStorage } from "../../modules/chrome-storage";
import type { Database } from "../../types";

const createMemoSupabaseClient = () =>
	createClient<Database, "memo">(SUPABASE.url, SUPABASE.anonKey, {
		db: { schema: SUPABASE.schema.memo },
		auth: {
			storage: {
				getItem: async (key) => {
					return (await ChromeSyncStorage.get(key as StorageKeyType)) ?? null;
				},
				setItem: async (key, value) => {
					return await ChromeSyncStorage.set(key as StorageKeyType, value);
				},
				removeItem: async (key) => {
					return await ChromeSyncStorage.remove(key as StorageKeyType);
				},
			},
		},
	});

const createFeedbackSupabaseClient = () =>
	createClient<Database, "feedback">(SUPABASE.url, SUPABASE.anonKey, {
		db: { schema: SUPABASE.schema.feedback },
	});

const createPublicMemoSupabaseClient = () =>
	createClient<Database, "memo">(SUPABASE.url, SUPABASE.anonKey, {
		db: { schema: SUPABASE.schema.memo },
		/** 로그인 클라이언트와 같은 storageKey를 쓰면 GoTrueClient 중복 경고가 나므로 키를 나눈다. */
		auth: {
			persistSession: false,
			autoRefreshToken: false,
			storageKey: "web-memo-public",
		},
	});

let publicMemoSupabaseClient: ReturnType<
	typeof createPublicMemoSupabaseClient
> | null = null;

let memoSupabaseClient: ReturnType<typeof createMemoSupabaseClient> | null =
	null;

let feedbackSupabaseClient: ReturnType<
	typeof createFeedbackSupabaseClient
> | null = null;

/** 로그인 쿠키와 저장 세션이 모두 없는 경우. 다른 인증 장애와 구분한다. */
export class SupabaseSessionRequiredError extends Error {}

/**
 * Supabase 인증 서버가 세션을 거부한 오류인지 판별한다.
 *
 * @description 웹 쿠키 refresh token 만료·이미 사용됨 같은 4xx(429 제외) 거부와 세션 부재는
 * 장애가 아니라 로그인 만료 상태다. 네트워크·5xx(`AuthRetryableFetchError` 포함)는 제외한다.
 * `supabase-js` 모듈 의존을 피하려고 name·status로 덕타이핑한다.
 */
const isAuthRejectionError = (error: unknown): boolean => {
	if (!(error instanceof Error)) {
		return false;
	}
	if (error.name === "AuthSessionMissingError") {
		return true;
	}
	if (error.name !== "AuthApiError") {
		return false;
	}

	const status = (error as { status?: unknown }).status;

	return (
		typeof status === "number" &&
		status >= 400 &&
		status < 500 &&
		status !== 429
	);
};

/**
 * `getSupabaseClient`가 던진 오류가 인증 거부가 아닌 세션 복원 실패인지 판별한다.
 *
 * @description 쿠키가 없는 순수 로그아웃(원인 없는 `SupabaseSessionRequiredError`)과 인증 서버의
 * 거부(원인이 4xx `AuthApiError`·`AuthSessionMissingError`)는 정상 로그아웃 상태다. 원인이 네트워크·5xx·예상 밖
 * 오류면 사용자는 로그인돼 있을 수 있는데 패널이 로그인 화면을 띄운 것이라 보고 대상이다.
 * 두 경우 모두 메시지가 "로그인을 먼저 해주세요"라 `isLoggedOutError`로는 구분되지 않는다.
 */
export const isSessionRestoreFailure = (error: unknown): boolean =>
	error instanceof Error &&
	error.cause !== undefined &&
	!isAuthRejectionError(error.cause);

/** 인증 거부는 로그인 필요 오류로 바꾸고, 그 외는 원본을 그대로 돌려준다. */
const toSessionRequiredError = (error: unknown): unknown => {
	if (isAuthRejectionError(error)) {
		return new SupabaseSessionRequiredError("로그인을 먼저 해주세요", {
			cause: error,
		});
	}

	return error;
};

/** 확장 세션을 복원하고 안전한 사용자용 오류 메시지와 원인 정보를 유지한다. */
export const getSupabaseClient = async () => {
	try {
		if (!memoSupabaseClient) {
			memoSupabaseClient = createMemoSupabaseClient();
		}

		const {
			data: { session },
			error: sessionError,
		} = await memoSupabaseClient.auth.getSession();
		if (sessionError) {
			throw toSessionRequiredError(sessionError);
		}
		if (session) {
			// getSession은 저장된 세션을 서버 확인 없이 돌려준다. 웹에서 로그아웃하면 서버가 세션을 폐기하지만
			// 확장에 저장된 세션은 남으므로, 서버가 거부하면 지우고 웹 쿠키로 다시 복원을 시도한다.
			const { error: userError } = await memoSupabaseClient.auth.getUser(
				session.access_token,
			);
			if (!isAuthRejectionError(userError)) {
				return memoSupabaseClient;
			}
			await memoSupabaseClient.auth.signOut({ scope: "local" });
		}

		const accessTokenFromWeb = await chrome.cookies.get({
			name: SUPABASE.authCookie.accessToken,
			url: CONFIG.webUrl,
		});
		const refreshTokenCookieFromWeb = await chrome.cookies.get({
			name: SUPABASE.authCookie.refreshToken,
			url: CONFIG.webUrl,
		});

		if (!accessTokenFromWeb || !refreshTokenCookieFromWeb) {
			throw new SupabaseSessionRequiredError("로그인을 먼저 해주세요");
		}

		const { error: restoreError } = await memoSupabaseClient.auth.setSession({
			access_token: accessTokenFromWeb.value,
			refresh_token: refreshTokenCookieFromWeb.value,
		});
		if (restoreError) {
			throw toSessionRequiredError(restoreError);
		}

		return memoSupabaseClient;
	} catch (error) {
		if (error instanceof SupabaseSessionRequiredError) {
			throw error;
		}
		throw new Error("로그인을 먼저 해주세요", { cause: error });
	}
};

/**
 * 세션 없이 공개 행만 읽는 memo 스키마 클라이언트를 재사용한다.
 * @description 로그인 클라이언트와 저장소를 공유하지 않아 세션을 건드리지 않는다. 공지처럼 anon에게 열린 테이블 전용이다.
 */
export const getPublicMemoSupabaseClient = () => {
	if (!publicMemoSupabaseClient) {
		publicMemoSupabaseClient = createPublicMemoSupabaseClient();
	}

	return publicMemoSupabaseClient;
};

/** 피드백 스키마 전용 클라이언트를 재사용한다. */
export const getFeedbackSupabaseClient = () => {
	if (!feedbackSupabaseClient) {
		feedbackSupabaseClient = createFeedbackSupabaseClient();
	}

	return feedbackSupabaseClient;
};
