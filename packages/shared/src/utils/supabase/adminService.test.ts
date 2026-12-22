import { afterEach, describe, expect, it, vi } from "vitest";
import { API_SERVER } from "../../constants";
import type { MemoSupabaseClient } from "../../types";
import { AdminService } from "./adminService";

const createApiClient = () =>
	({
		auth: {
			getSession: vi.fn(async () => ({
				data: { session: { access_token: "token-1" } },
			})),
		},
		schema: () => {
			throw new Error("Supabase 경로를 타면 안 된다");
		},
	}) as unknown as MemoSupabaseClient;

const mockFetch = (status: number, body: unknown) => {
	const fetchMock = vi.fn(
		async () => new Response(JSON.stringify(body), { status }),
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
		headers: init.headers as Record<string, string>,
	};
};

afterEach(() => {
	API_SERVER.dataApi.admin = false;
	vi.unstubAllGlobals();
});

describe("AdminService의 API 전환 플래그", () => {
	it("플래그가 꺼져 있으면 Supabase RPC를 부른다", async () => {
		const fetchMock = mockFetch(200, { data: {} });
		const rpc = vi.fn(async () => ({ data: { totalUsers: 1 }, error: null }));
		const client = {
			schema: () => ({ rpc }),
		} as unknown as MemoSupabaseClient;

		const result = await new AdminService(client).getAdminStats({
			includeAdmin: true,
		});

		expect(rpc).toHaveBeenCalledWith("get_admin_stats", {
			include_admin: true,
		});
		expect(result.data).toEqual({ totalUsers: 1 });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("플래그가 켜져 있으면 GET /admin/stats로 includeAdmin을 보낸다", async () => {
		API_SERVER.dataApi.admin = true;
		const fetchMock = mockFetch(200, { data: { totalUsers: 3 } });

		const result = await new AdminService(createApiClient()).getAdminStats({
			includeAdmin: true,
		});

		const { url, headers } = requestAt(fetchMock);
		expect(url.pathname).toBe("/admin/stats");
		expect(url.searchParams.get("includeAdmin")).toBe("true");
		expect(headers.Authorization).toBe("Bearer token-1");
		expect(result).toEqual({ data: { totalUsers: 3 }, error: null });
	});

	it("주간 리텐션 인자를 weekStart·weeks 쿼리로 바꾼다", async () => {
		API_SERVER.dataApi.admin = true;
		const fetchMock = mockFetch(200, { data: [] });

		await new AdminService(createApiClient()).getWeeklyRetention({
			weekStart: "2026-09-19",
		});

		const { url } = requestAt(fetchMock);
		expect(url.pathname).toBe("/admin/weekly-retention");
		expect(url.searchParams.get("weekStart")).toBe("2026-09-19");
		expect(url.searchParams.get("weeks")).toBe("8");
	});

	it("403 forbidden은 원본 RPC의 관리자 아님 오류 메시지로 바꾼다", async () => {
		API_SERVER.dataApi.admin = true;
		mockFetch(403, { error: "forbidden" });

		const result = await new AdminService(createApiClient()).getUsers();

		expect(result.data).toBeNull();
		expect(result.error?.message).toBe("Unauthorized: Admin access required");
	});

	it("피드백 목록은 { data, count }를 그대로 돌려주고 pageSize를 100으로 줄인다", async () => {
		API_SERVER.dataApi.admin = true;
		const fetchMock = mockFetch(200, {
			data: { data: [{ id: 1, content: "hi" }], count: 7 },
		});

		const result = await new AdminService(createApiClient()).getFeedbacks({
			searchQuery: "hi",
			page: 2,
			pageSize: 500,
		});

		const { url } = requestAt(fetchMock);
		expect(url.pathname).toBe("/admin/feedbacks");
		expect(url.searchParams.get("page")).toBe("2");
		expect(url.searchParams.get("pageSize")).toBe("100");
		expect(url.searchParams.get("searchQuery")).toBe("hi");
		expect(result).toEqual({ data: [{ id: 1, content: "hi" }], count: 7 });
	});

	it("피드백 목록 403은 던진다", async () => {
		API_SERVER.dataApi.admin = true;
		mockFetch(403, { error: "forbidden" });

		await expect(
			new AdminService(createApiClient()).getFeedbacks(),
		).rejects.toThrow("Unauthorized: Admin access required");
	});

	it("피드백 한 건이 없으면 null이다", async () => {
		API_SERVER.dataApi.admin = true;
		const fetchMock = mockFetch(200, { data: null });

		const result = await new AdminService(createApiClient()).getFeedback(9);

		expect(requestAt(fetchMock).url.pathname).toBe("/admin/feedbacks/9");
		expect(result).toBeNull();
	});

	it("checkIsAdmin은 GET /admin/me의 true/false를 돌려주고 실패는 false다", async () => {
		API_SERVER.dataApi.admin = true;
		mockFetch(200, { data: true });
		expect(await new AdminService(createApiClient()).checkIsAdmin("u1")).toBe(
			true,
		);

		mockFetch(401, { error: "unauthorized" });
		expect(await new AdminService(createApiClient()).checkIsAdmin("u1")).toBe(
			false,
		);
	});
});
