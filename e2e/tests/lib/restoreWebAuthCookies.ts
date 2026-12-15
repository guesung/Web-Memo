import { readFile } from "node:fs/promises";
import type { BrowserContext } from "@playwright/test";
import { AUTH_STORAGE_STATE_PATH } from "./constants";

/** setup 프로젝트가 저장한 로그인 쿠키를 이미 열린 비로그인 탭에 주입한다. */
export async function restoreWebAuthCookies(context: BrowserContext) {
	const storageState = JSON.parse(
		await readFile(AUTH_STORAGE_STATE_PATH, "utf8"),
	) as { cookies: Parameters<BrowserContext["addCookies"]>[0] };
	await context.addCookies(storageState.cookies);
}
