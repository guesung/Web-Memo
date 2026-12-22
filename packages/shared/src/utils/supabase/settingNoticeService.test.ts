import { afterEach, describe, expect, it, vi } from "vitest";
import { API_SERVER } from "../../constants";
import type { MemoSupabaseClient } from "../../types";
import { NoticeService } from "./noticeService";
import { SettingService } from "./settingService";

const createApiClient = (accessToken: string | null = "token-1") =>
	({
		auth: {
			getSession: vi.fn(async () => ({
				data: { session: accessToken ? { access_token: accessToken } : null },
			})),
		},
		schema: () => {
			throw new Error("Supabase 경로를 타면 안 된다");
		},
		from: () => {
			throw new Error("Supabase 경로를 타면 안 된다");
		},
	}) as unknown;

const mockFetch = (status: number, body: unknown, headers?: HeadersInit) => {
	const fetchMock = vi.fn(
		async () => new Response(JSON.stringify(body), { status, headers }),
	);
	vi.stubGlobal("fetch", fetchMock);
	return fetchMock;
};

const requestAt = (fetchMock: ReturnType<typeof mockFetch>) => {
	const [url, init] = fetchMock.mock.calls[0] as unknown as [
		string,
		RequestInit,
	];
	return {
		url: new URL(url),
		method: init.method,
		headers: init.headers as Record<string, string>,
		body: init.body ? JSON.parse(String(init.body)) : undefined,
	};
};

afterEach(() => {
	API_SERVER.dataApi.setting = false;
	API_SERVER.dataApi.notice = false;
	vi.unstubAllGlobals();
});

describe("SettingService의 API 전환 플래그", () => {
	it("플래그가 꺼져 있으면 API를 부르지 않고 Supabase를 쓴다", async () => {
		const fetchMock = mockFetch(200, { data: null });
		const maybeSingle = vi.fn(async () => ({ data: { id: 1 }, error: null }));
		const client = {
			schema: () => ({
				from: () => ({ select: () => ({ maybeSingle }) }),
			}),
		} as unknown as MemoSupabaseClient;

		await new SettingService(client).getSetting();

		expect(maybeSingle).toHaveBeenCalledOnce();
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("조회는 GET /settings로 보내고 결과를 그대로 돌려준다", async () => {
		API_SERVER.dataApi.setting = true;
		const fetchMock = mockFetch(200, { data: { show_summary: true } });

		const result = await new SettingService(
			createApiClient() as MemoSupabaseClient,
		).getSetting();

		expect(result).toEqual({ data: { show_summary: true }, error: null });
		expect(requestAt(fetchMock)).toMatchObject({
			method: "GET",
			headers: { Authorization: "Bearer token-1" },
		});
		expect(requestAt(fetchMock).url.pathname).toBe("/settings");
	});

	it("저장은 PUT /settings에 바꿀 필드만 보내고, 실패하면 던진다", async () => {
		API_SERVER.dataApi.setting = true;
		const fetchMock = mockFetch(200, { data: { show_summary: false } });
		const service = new SettingService(createApiClient() as MemoSupabaseClient);

		await service.upsertSetting({ show_summary: false });

		expect(requestAt(fetchMock)).toMatchObject({
			method: "PUT",
			body: { show_summary: false },
		});

		mockFetch(400, { error: "invalid_setting" });
		await expect(
			service.upsertSetting({ show_summary: false }),
		).rejects.toEqual(
			expect.objectContaining({ code: "invalid_setting", status: 400 }),
		);
	});
});

describe("NoticeService의 API 전환 플래그", () => {
	it("플래그가 켜져 있으면 토큰 없이 GET /notices/latest를 부른다", async () => {
		API_SERVER.dataApi.notice = true;
		const fetchMock = mockFetch(200, { data: { id: 3 } });

		const result = await new NoticeService(
			createApiClient() as MemoSupabaseClient,
		).getLatestActiveNotice();

		expect(result).toEqual({ data: { id: 3 }, error: null });
		expect(requestAt(fetchMock).url.pathname).toBe("/notices/latest");
		expect(requestAt(fetchMock).headers).not.toHaveProperty("Authorization");
	});

	it("플래그가 꺼져 있으면 Supabase를 쓴다", async () => {
		const fetchMock = mockFetch(200, { data: null });
		const maybeSingle = vi.fn(async () => ({ data: null, error: null }));
		const chain: Record<string, unknown> = { maybeSingle };
		for (const name of ["select", "or", "order", "limit"]) {
			chain[name] = vi.fn(() => chain);
		}
		const client = {
			schema: () => ({ from: () => chain }),
		} as unknown as MemoSupabaseClient;

		await new NoticeService(client).getLatestActiveNotice();

		expect(maybeSingle).toHaveBeenCalledOnce();
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
