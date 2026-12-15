import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	markLoggedIn,
	recordLogoutSignal,
	takeLoginMarker,
} from "./loginMarker";

vi.mock("@web-memo/env", () => ({ CONFIG: { webUrl: "https://example.com" } }));

const KEY = "loginMarker";
let store: Record<string, unknown>;

beforeEach(() => {
	store = {};
	vi.stubGlobal("chrome", {
		storage: {
			local: {
				get: async (key: string) => (key in store ? { [key]: store[key] } : {}),
				set: async (items: Record<string, unknown>) => {
					Object.assign(store, items);
				},
				remove: async (key: string) => {
					delete store[key];
				},
			},
		},
	});
});

afterEach(() => vi.unstubAllGlobals());

describe("loginMarker", () => {
	it("표식이 없으면 take는 null이다", async () => {
		expect(await takeLoginMarker()).toBeNull();
	});

	it("markLoggedIn은 표식을 남기고 take가 읽으면서 지운다", async () => {
		await markLoggedIn();

		expect(await takeLoginMarker()).toEqual({});
		expect(KEY in store).toBe(false);
		expect(await takeLoginMarker()).toBeNull();
	});

	it("표식이 이미 있으면 markLoggedIn이 로그아웃 신호 시각을 지우지 않는다", async () => {
		await markLoggedIn();
		await recordLogoutSignal();
		await markLoggedIn();

		expect(await takeLoginMarker()).toEqual({
			logoutSignalAt: expect.any(Number),
		});
	});

	it("표식이 없으면 로그아웃 신호를 기록하지 않는다", async () => {
		await recordLogoutSignal();

		expect(KEY in store).toBe(false);
	});

	it("저장소 오류는 삼킨다", async () => {
		vi.stubGlobal("chrome", undefined);

		await expect(markLoggedIn()).resolves.toBeUndefined();
		await expect(recordLogoutSignal()).resolves.toBeUndefined();
		await expect(takeLoginMarker()).resolves.toBeNull();
	});
});
