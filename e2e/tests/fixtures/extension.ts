import { readFile } from "node:fs/promises";
import path from "node:path";
import type { BrowserContext, Page } from "@playwright/test";
import { test as base, chromium } from "@playwright/test";
import { SUPABASE } from "@web-memo/shared/constants";
import { AUTH_STORAGE_STATE_PATH } from "../lib/constants";
import { channelTalkGuardFixture } from "../lib/mocks/channelTalkGuard";
import { supabaseGuardFixture } from "../lib/mocks/supabaseGuard";

process.env.PW_CHROMIUM_ATTACH_TO_OTHER = "1";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";

/** 확장이 설치 탭을 늦게 여는 부하 상황까지 기다리는 최대 시간. 확장이 탭을 안 여는 환경에서는 이만큼만 지연된다. */
const INSTALL_TAB_WAIT_MS = 20000;
const pathToExtension = path.join(path.resolve(), "..", "dist");

type ExtensionFixture = {
	context: BrowserContext;
	skipInitialGuide: boolean;
	/** `*.real.test.ts`가 아니면 목이 처리하지 않은 Supabase 요청을 막고 테스트를 실패시킨다(supabaseGuard.ts). */
	supabaseGuard: undefined;
	/** 채널톡 SDK 요청을 막는다. 외부 SDK boot 실패 토스트가 Escape를 가로채는 흔들림을 없앤다(channelTalkGuard.ts). */
	channelTalkGuard: undefined;
	reuseWebAuth: boolean;
};

export const test = base.extend<ExtensionFixture>({
	reuseWebAuth: [true, { option: true }],
	skipInitialGuide: [true, { option: true }],
	context: async ({ reuseWebAuth, skipInitialGuide }, use) => {
		const context = await chromium.launchPersistentContext("", {
			// 확장이 설치 때 여는 `/install` 탭은 언어 경로가 없어 브라우저 언어(Accept-Language)로
			// 언어가 정해지고, 웹은 그 언어를 `i18next` 쿠키에 쓴다. 개발 기기가 한국어면 이
			// 탭이 쿠키를 ko로 써서, 이후 로그인 콜백(`/memos`)이 `/ko/memos`로 떨어진다.
			locale: "en-US",
			headless: false,
			args: [
				`--headless=new`,
				// locale 에뮬레이션은 Playwright가 붙은 페이지에만 걸려, 확장이 여는 설치 탭의 첫 요청은
				// OS 언어로 나간다. 브라우저 기본 Accept-Language를 en으로 고정해 설치 탭도 `/en`으로 가게 한다.
				"--accept-lang=en-US",
				`--disable-extensions-except=${pathToExtension}`,
				`--load-extension=${pathToExtension}`,
			],
		});
		const installTabWatcher = watchInstallTab(context);
		try {
			await installTabWatcher.waitForFirstInstallTab();
			await restoreLanguageCookie(context);
			if (reuseWebAuth) {
				await restoreWebAuthCookies(context);
			}
			if (skipInitialGuide) {
				await context.addInitScript((origin) => {
					if (window.location.origin === origin) {
						localStorage.setItem("guide", JSON.stringify(true));
					}
				}, new URL(BASE_URL).origin);
			}
			await use(context);
		} finally {
			installTabWatcher.stop();
			await context.close();
		}
	},
	baseURL: BASE_URL,
	supabaseGuard: [supabaseGuardFixture, { auto: true }],
	channelTalkGuard: [channelTalkGuardFixture, { auto: true }],
});
export const expect = test.expect;

/**
 * setup 프로젝트가 만든 웹 인증 쿠키만 새 확장 컨텍스트에 복사한다. 프로필과 확장 저장소는 공유하지 않는다.
 * @description `reuseWebAuth: false`로 비로그인으로 시작한 테스트가 중간에 로그인하는 장면을 만들 때도 쓴다.
 */
export const restoreWebAuthCookies = async (context: BrowserContext) => {
	const state = JSON.parse(
		await readFile(AUTH_STORAGE_STATE_PATH, "utf8"),
	) as Awaited<ReturnType<BrowserContext["storageState"]>>;
	const authCookieNames = new Set<string>([
		SUPABASE.authToken,
		SUPABASE.authCookie.accessToken,
		SUPABASE.authCookie.refreshToken,
	]);
	const authCookies = state.cookies.filter((cookie) =>
		authCookieNames.has(cookie.name),
	);
	const accessToken = authCookies.find(
		(cookie) => cookie.name === SUPABASE.authCookie.accessToken,
	);
	if (
		!accessToken ||
		!authCookies.some(
			(cookie) => cookie.name === SUPABASE.authCookie.refreshToken,
		)
	) {
		throw new Error("웹 인증 상태에 확장 세션 복원용 쿠키가 없습니다.");
	}
	const payload = JSON.parse(
		Buffer.from(accessToken.value.split(".")[1], "base64url").toString("utf8"),
	) as { exp?: number };
	if (
		typeof payload.exp !== "number" ||
		payload.exp * 1000 <= Date.now() + 5 * 60 * 1000
	) {
		throw new Error("웹 인증 토큰이 곧 만료됩니다. setup을 다시 실행하세요.");
	}

	await context.addCookies(authCookies);
};

/**
 * 확장이 설치 직후 여는 웹 메모 탭인지 판별한다.
 * @description 설치 탭은 공개 `/install`로 열린다. `ext_cid`를 얻지 못해도
 * 닫아야 하므로 경로로 판별한다. hybrid 테스트는 직접 이 경로를 열지 않는다.
 */
const isInstallTab = (page: Page) => {
	try {
		const url = new URL(page.url());

		return url.origin === BASE_URL && url.pathname.endsWith("/install");
	} catch {
		// 탭이 열리는 도중에는 URL이 비어 있을 수 있다.
		return false;
	}
};

/**
 * 웹이 언어를 기억하는 `i18next` 쿠키를 en으로 다시 쓴다.
 * @description 설치 탭은 언어 경로 없이 열려 브라우저 언어로 이동하고, 웹이 그 언어를 이 쿠키에 쓴다.
 * `--accept-lang=en-US`로 그 언어를 en으로 고정했으므로 이 복구는 그 고정이 듣지 않을 때를 위한 방어선이다. 탭을 닫아도 이미 쓴 쿠키는 남고, 로그인 콜백이 언어 없는
 * `/memos`로 보내므로 남은 ko 쿠키가 `/ko/memos`를 고르게 한다. 이름과 속성은
 * `apps/web/src/modules/i18n`의 `cookieName`과 `util.client.ts`의 `setCookie`를 따른다.
 */
const restoreLanguageCookie = async (context: BrowserContext) => {
	await context.addCookies([
		{
			name: "i18next",
			value: "en",
			url: BASE_URL,
			sameSite: "Strict",
			expires: Math.floor(Date.now() / 1000) + 365 * 24 * 60 * 60,
		},
	]);
};

/**
 * 컨텍스트가 살아 있는 동안 확장이 여는 설치 탭을 감시해 열리는 즉시 닫고 언어 쿠키를 복구한다.
 * @description 설치 탭은 확장 로드보다 늦게 비동기로 열리고, 부하가 크면 대기 시간 뒤에 열리기도 한다.
 * 그래서 이미 열린 탭과 나중에 열리는 탭을 모두 `framenavigated`로 잡는다.
 * `stop` 뒤나 컨텍스트가 닫힌 뒤의 실패는 무시한다.
 */
const watchInstallTab = (context: BrowserContext) => {
	let isWatching = true;
	let resolveFirstInstallTab: () => void = () => {};
	const firstInstallTab = new Promise<void>((resolve) => {
		resolveFirstInstallTab = resolve;
	});

	const closeIfInstallTab = async (page: Page) => {
		if (!isWatching || !isInstallTab(page)) {
			return;
		}

		try {
			await page.close();
			await restoreLanguageCookie(context);
		} catch {
			// 컨텍스트가 이미 닫혔다면 정리할 것이 없다.
		}

		resolveFirstInstallTab();
	};

	const watchPage = (page: Page) => {
		page.on("framenavigated", (frame) => {
			if (frame === page.mainFrame()) {
				void closeIfInstallTab(page);
			}
		});
		void closeIfInstallTab(page);
	};

	for (const page of context.pages()) {
		watchPage(page);
	}
	context.on("page", watchPage);

	return {
		/** 첫 설치 탭을 닫을 때까지, 최대 INSTALL_TAB_WAIT_MS만큼 기다린다. 탭이 일찍 열리면 바로 반환한다. */
		waitForFirstInstallTab: async () => {
			let timeoutId: ReturnType<typeof setTimeout> | undefined;
			const timeout = new Promise<void>((resolve) => {
				timeoutId = setTimeout(resolve, INSTALL_TAB_WAIT_MS);
			});

			await Promise.race([firstInstallTab, timeout]);
			clearTimeout(timeoutId);
		},
		/** 감시를 멈춘다. 컨텍스트를 닫기 직전에 부른다. */
		stop: () => {
			isWatching = false;
			context.off("page", watchPage);
		},
	};
};
