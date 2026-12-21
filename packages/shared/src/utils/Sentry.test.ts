import { CONFIG } from "@web-memo/env";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@web-memo/env", () => ({
	CONFIG: { webUrl: "https://webmemo.example", buildEnv: "production" },
}));

const mocks = vi.hoisted(() => ({
	init: vi.fn(),
	setUser: vi.fn(),
}));

vi.mock("@sentry/react", () => ({
	browserProfilingIntegration: vi.fn(),
	browserTracingIntegration: vi.fn(),
	init: mocks.init,
	setUser: mocks.setUser,
}));
vi.mock("./extension/Supabase", () => ({
	getSupabaseClient: vi.fn().mockRejectedValue(new Error("no session")),
}));
vi.mock("./Supabase", () => ({ AuthService: vi.fn() }));

import { initSentry } from "./Sentry";

beforeEach(() => {
	mocks.init.mockClear();
	CONFIG.buildEnv = "production";
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("initSentry", () => {
	it.each<{ environment: "staging" | "production" }>([
		{ environment: "staging" },
		{ environment: "production" },
	])(
		"$environment 빌드는 같은 이름의 Sentry 환경을 보낸다",
		async ({ environment }) => {
			CONFIG.buildEnv = environment;
			vi.stubGlobal("chrome", {
				runtime: {
					id: "extension-id",
					getManifest: () => ({ version: "1.10.19" }),
				},
			});

			await initSentry();

			expect(mocks.init).toHaveBeenCalledWith(
				expect.objectContaining({ environment }),
			);
		},
	);

	it("development 빌드는 Sentry를 초기화하지 않는다", async () => {
		CONFIG.buildEnv = "development";

		await initSentry();

		expect(mocks.init).not.toHaveBeenCalled();
	});

	it("확장에서는 manifest 버전을 release로 보낸다", async () => {
		vi.stubGlobal("chrome", {
			runtime: {
				id: "extension-id",
				getManifest: () => ({ version: "1.10.19" }),
			},
		});

		await initSentry();

		expect(mocks.init).toHaveBeenCalledWith(
			expect.objectContaining({ release: "1.10.19" }),
		);
	});

	it("확장이 아니면 release를 지정하지 않는다", async () => {
		vi.stubGlobal("chrome", undefined);

		await initSentry();

		expect(mocks.init).toHaveBeenCalledWith(
			expect.objectContaining({ release: undefined }),
		);
	});

	describe("beforeSend", () => {
		const getBeforeSend = async () => {
			vi.stubGlobal("chrome", undefined);

			await initSentry();

			const { beforeSend } = mocks.init.mock.calls[0][0];

			return beforeSend;
		};

		it("auth-js 락 타임아웃이 흘린 미처리 AbortError는 버린다", async () => {
			const beforeSend = await getBeforeSend();

			const event = {
				exception: {
					values: [
						{
							type: "AbortError",
							value: "signal is aborted without reason",
							mechanism: {
								type: "auto.browser.global_handlers.onunhandledrejection",
							},
						},
					],
				},
			};

			expect(beforeSend(event)).toBeNull();
		});

		it("디스크 공간 부족으로 인한 스토리지 쓰기 실패 오류는 버린다", async () => {
			const beforeSend = await getBeforeSend();

			const event = {
				exception: {
					values: [
						{
							type: "Error",
							value:
								"IO error: .../000003.log: FILE_ERROR_NO_SPACE (ChromeMethodBFE: 3::WritableFileAppend::8)",
						},
					],
				},
			};

			expect(beforeSend(event)).toBeNull();
		});

		it("다른 오류는 그대로 보낸다", async () => {
			const beforeSend = await getBeforeSend();

			const event = {
				exception: {
					values: [{ type: "TypeError", value: "something broke" }],
				},
			};

			expect(beforeSend(event)).toBe(event);
		});
	});
});
