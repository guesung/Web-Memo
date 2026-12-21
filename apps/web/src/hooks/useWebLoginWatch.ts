import { getSupabaseClient } from "@web-memo/shared/utils/web";
import { useEffect, useState } from "react";

/** 웹 세션이 생겼는지 확인하는 간격. 사이드 패널 로그인은 이 탭 밖에서 끝나 알림이 오지 않는다. */
export const WEB_LOGIN_POLL_MS = 1_000;

/**
 * 이 탭 밖에서 끝난 로그인을 알아챈다.
 * @description 사이드 패널 로그인은 웹 로그인 흐름을 거쳐 웹 쿠키에 세션을 만든다.
 * 그 쿠키는 다른 창에서 생겨 이 탭의 Supabase 클라이언트가 이벤트를 받지 못하므로,
 * 주기적으로 쿠키의 세션을 읽는다. 로그인을 확인하면 확인을 멈춘다.
 * `isChecked`는 세션을 처음 읽어 로그인 여부가 정해졌는지다. 읽지 못하면 다음 주기까지 false다.
 */
export function useWebLoginStatus() {
	const [isLoggedIn, setIsLoggedIn] = useState(false);
	const [isChecked, setIsChecked] = useState(false);

	useEffect(() => {
		if (isLoggedIn) return;

		const supabaseClient = getSupabaseClient();
		const checkSession = () => {
			supabaseClient.auth
				.getSession()
				.then(({ data }) => {
					if (data.session) setIsLoggedIn(true);
					setIsChecked(true);
				})
				.catch(() => {
					// 세션을 읽지 못해도 다음 주기에 다시 확인한다.
				});
		};

		checkSession();
		const intervalId = setInterval(checkSession, WEB_LOGIN_POLL_MS);

		return () => clearInterval(intervalId);
	}, [isLoggedIn]);

	return { isLoggedIn, isChecked };
}

export default function useWebLoginWatch() {
	return useWebLoginStatus().isLoggedIn;
}
