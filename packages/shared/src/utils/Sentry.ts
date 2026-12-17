import {
	browserProfilingIntegration,
	browserTracingIntegration,
	init,
	setUser,
} from "@sentry/react";
import { CONFIG } from "@web-memo/env";
import { SENTRY } from "../constants";
import { isExtension, isProduction } from "./Environment";
import { getSupabaseClient } from "./extension/Supabase";
import { AuthService } from "./Supabase";

const SENTRY_DSN = isExtension() ? SENTRY.dsnExtension : SENTRY.dsnWeb;

/**
 * 로그인된 확장 사용자의 id를 Sentry 스코프에 붙인다.
 *
 * @description 웹(`InitSentryUserInfo`)은 인증 상태가 바뀔 때 `setUser`를 부르지만,
 * 확장은 그 훅이 없어 이슈에 누가 겪었는지가 안 남았다. 로그인 전이거나 세션
 * 조회가 실패해도 초기화 자체를 막으면 안 되므로 실패는 조용히 넘어간다.
 */
const setSentryUserForExtension = async () => {
	try {
		const supabaseClient = await getSupabaseClient();
		const { data } = await new AuthService(supabaseClient).getUser();

		if (data.user?.id) {
			setUser({ id: data.user.id });
		}
	} catch {
		// 로그인 전이거나 세션이 없는 상태. 보고 자체는 계속되어야 하므로 무시한다.
	}
};

export const initSentry = async () => {
	if (!isProduction()) return;

	init({
		dsn: SENTRY_DSN,
		environment: CONFIG.buildEnv,
		integrations: [browserTracingIntegration(), browserProfilingIntegration()],

		tracesSampleRate: 1.0,
		release: isExtension() ? chrome.runtime.getManifest().version : undefined,
		beforeSend: (event) => {
			const exception = event.exception?.values?.[0];

			// supabase-js가 자동 등록한 onAuthStateChange가 auth-js 락 획득 타임아웃 때 catch 없이 흘리는 AbortError라 사용자 영향 없는 노이즈다.
			const isUnhandledAbortError =
				exception?.type === "AbortError" &&
				exception.value === "signal is aborted without reason" &&
				exception.mechanism?.type ===
					"auto.browser.global_handlers.onunhandledrejection";

			if (isUnhandledAbortError) {
				return null;
			}

			// 토큰 자동 갱신 중 세션을 저장할 때 Chrome 내부 스토리지(LevelDB)가 디스크 공간 부족으로 쓰기에
			// 실패한 것이다. 사용자 기기 디스크 문제라 코드로 고칠 수 없고, supabase-js도 이미 재시도 가능한
			// transient 오류로 보고 넘긴다.
			const isStorageOutOfSpaceError =
				exception?.type === "Error" &&
				typeof exception.value === "string" &&
				exception.value.includes("FILE_ERROR_NO_SPACE");

			if (isStorageOutOfSpaceError) {
				return null;
			}

			return event;
		},
	});

	if (isExtension()) {
		await setSentryUserForExtension();
	}
};
