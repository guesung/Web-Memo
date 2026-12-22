import { API_SERVER } from "@web-memo/shared/constants";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	registerPushToken,
	removePushToken,
	syncNotificationTimezone,
} from "./registerPushToken";

const mocks = vi.hoisted(() => ({
	from: vi.fn(),
}));

vi.mock("expo-constants", () => ({
	default: { expoConfig: { extra: { eas: { projectId: "p1" } } } },
}));
vi.mock("expo-device", () => ({ isDevice: true }));
vi.mock("expo-notifications", () => ({
	getExpoPushTokenAsync: vi.fn(async () => ({ data: "ExpoToken[abc]" })),
}));
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("@/lib/supabase/client", () => ({
	supabase: {
		auth: {
			getSession: vi.fn(async () => ({
				data: { session: { access_token: "t1", user: { id: "u1" } } },
			})),
		},
		from: mocks.from,
	},
}));

const mockFetch = (status: number, body: unknown) => {
	const fetchMock = vi.fn(
		async () => new Response(JSON.stringify(body), { status }),
	);
	vi.stubGlobal("fetch", fetchMock);
	return fetchMock;
};

const requestAt = (fetchMock: ReturnType<typeof mockFetch>, index = 0) => {
	const [url, init] = fetchMock.mock.calls[index] as unknown as [
		string,
		RequestInit,
	];
	return {
		url: new URL(url),
		method: init.method,
		body: init.body ? JSON.parse(String(init.body)) : undefined,
	};
};

describe("알림 API 전환 플래그", () => {
	beforeEach(() => {
		mocks.from.mockReset();
	});

	afterEach(() => {
		API_SERVER.dataApi.notification = false;
		vi.unstubAllGlobals();
	});

	it("플래그가 꺼져 있으면 API를 부르지 않고 Supabase를 쓴다", async () => {
		const upsert = vi.fn(async () => ({ error: null }));
		mocks.from.mockReturnValue({ upsert });
		const fetchMock = mockFetch(200, { data: null });

		await registerPushToken();

		expect(upsert).toHaveBeenCalledOnce();
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("푸시 토큰 등록은 PUT /push-tokens로 보낸다", async () => {
		API_SERVER.dataApi.notification = true;
		const fetchMock = mockFetch(200, { data: null });

		await registerPushToken();

		expect(requestAt(fetchMock)).toMatchObject({
			method: "PUT",
			body: { token: "ExpoToken[abc]", platform: "ios" },
		});
		expect(requestAt(fetchMock).url.pathname).toBe("/push-tokens");
		expect(mocks.from).not.toHaveBeenCalled();
	});

	it("푸시 토큰 등록은 409 push_token_taken이어도 던지지 않는다", async () => {
		API_SERVER.dataApi.notification = true;
		mockFetch(409, { error: "push_token_taken" });

		await expect(registerPushToken()).resolves.toBeUndefined();
	});

	it("푸시 토큰 삭제는 DELETE /push-tokens?token=으로 보낸다", async () => {
		API_SERVER.dataApi.notification = true;
		const fetchMock = mockFetch(200, { data: null });

		await removePushToken();

		expect(requestAt(fetchMock).method).toBe("DELETE");
		expect(requestAt(fetchMock).url.searchParams.get("token")).toBe(
			"ExpoToken[abc]",
		);
	});

	it("시간대가 같으면 저장하지 않고, 다르면 PUT /notification-settings로 보낸다", async () => {
		API_SERVER.dataApi.notification = true;
		const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

		const same = mockFetch(200, { data: { timezone } });
		await syncNotificationTimezone();
		expect(same).toHaveBeenCalledTimes(1);

		const different = mockFetch(200, { data: { timezone: "Asia/Nowhere" } });
		await syncNotificationTimezone();
		expect(different).toHaveBeenCalledTimes(2);
		expect(requestAt(different, 1)).toMatchObject({
			method: "PUT",
			body: { timezone },
		});
	});
});
