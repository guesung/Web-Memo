import { API_SERVER } from "@web-memo/shared/constants";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	createClient: vi.fn(),
	from: vi.fn(),
	select: vi.fn(),
	eq: vi.fn(),
	is: vi.fn(),
	order: vi.fn(),
	range: vi.fn(),
	ilike: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));

const { getMemoPage } = await import("./getMemoPage");

beforeEach(() => {
	vi.resetAllMocks();
	mocks.createClient.mockReturnValue(mocks);
	mocks.from.mockReturnValue(mocks);
	mocks.select.mockReturnValue(mocks);
	mocks.eq.mockReturnValue(mocks);
	mocks.is.mockReturnValue(mocks);
	mocks.order.mockReturnValue(mocks);
	mocks.ilike.mockReturnValue(mocks);
});

describe("getMemoPage", () => {
	it("사용자 토큰과 비삭제 필터로 최소 필드만 조회하고 페이지 경계를 포함한다", async () => {
		const memo = {
			id: 42,
			title: "제목",
			url: "https://blog.com",
			favIconUrl: null,
			updated_at: null,
		};
		mocks.range.mockResolvedValue({ data: [memo], error: null });

		const result = await getMemoPage({
			accessToken: "user-token",
			userId: "owner",
			offset: 200,
			pageSize: 200,
		});

		expect(result).toEqual([memo]);
		expect(mocks.createClient).toHaveBeenCalledWith(
			expect.any(String),
			expect.any(String),
			{
				global: { headers: { Authorization: "Bearer user-token" } },
				db: { schema: "memo" },
				auth: { persistSession: false, autoRefreshToken: false },
			},
		);
		expect(mocks.from).toHaveBeenCalledWith("memo");
		expect(mocks.select).toHaveBeenCalledWith(
			"id,title,url,favIconUrl,updated_at",
		);
		expect(mocks.eq).toHaveBeenCalledWith("user_id", "owner");
		expect(mocks.is).toHaveBeenCalledWith("deleted_at", null);
		expect(mocks.order.mock.calls).toEqual([
			["updated_at", { ascending: false, nullsFirst: false }],
			["id", { ascending: false }],
		]);
		expect(mocks.range).toHaveBeenCalledWith(200, 399);
		expect(mocks.ilike).not.toHaveBeenCalled();
	});

	it("urlPattern을 주면 원본 URL을 ILIKE로 좁힌다", async () => {
		mocks.range.mockResolvedValue({ data: [], error: null });

		await getMemoPage({
			accessToken: "token",
			userId: "owner",
			offset: 0,
			pageSize: 50,
			urlPattern: "%blog.com/post%",
		});

		expect(mocks.ilike).toHaveBeenCalledWith("url", "%blog.com/post%");
		expect(mocks.range).toHaveBeenCalledWith(0, 49);
	});

	it("조회 오류를 상위 fail-open 처리로 전달한다", async () => {
		const error = new Error("query failed");
		mocks.range.mockResolvedValue({ data: null, error });

		await expect(
			getMemoPage({
				accessToken: "token",
				userId: "owner",
				offset: 0,
				pageSize: 200,
			}),
		).rejects.toBe(error);
	});
});

describe("getMemoPage의 API 전환 플래그", () => {
	afterEach(() => {
		API_SERVER.dataApi.memo = false;
		vi.unstubAllGlobals();
	});

	it("플래그가 꺼져 있으면 API를 부르지 않는다", async () => {
		const fetchMock = vi.fn();
		vi.stubGlobal("fetch", fetchMock);
		mocks.range.mockResolvedValue({ data: [], error: null });

		await getMemoPage({
			accessToken: "token",
			userId: "owner",
			offset: 0,
			pageSize: 200,
		});

		expect(fetchMock).not.toHaveBeenCalled();
		expect(mocks.createClient).toHaveBeenCalled();
	});

	it("플래그가 켜져 있으면 GET /memos/candidates를 사용자 토큰으로 부른다", async () => {
		API_SERVER.dataApi.memo = true;
		const memos = [{ id: 1, title: "a", url: "https://a.com" }];
		const fetchMock = vi.fn(
			async () => new Response(JSON.stringify({ data: memos })),
		);
		vi.stubGlobal("fetch", fetchMock);

		const result = await getMemoPage({
			accessToken: "user-token",
			userId: "owner",
			offset: 200,
			pageSize: 100,
			urlPattern: "%blog.com%",
		});

		const [url, init] = fetchMock.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];
		expect(result).toEqual(memos);
		expect(mocks.createClient).not.toHaveBeenCalled();
		expect(new URL(url).pathname).toBe("/memos/candidates");
		expect(Object.fromEntries(new URL(url).searchParams)).toEqual({
			offset: "200",
			limit: "100",
			urlPattern: "%blog.com%",
		});
		expect(init.headers).toMatchObject({ Authorization: "Bearer user-token" });
	});

	it("API 오류는 던져서 상위 fail-open 처리로 넘긴다", async () => {
		API_SERVER.dataApi.memo = true;
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response(JSON.stringify({ error: "unauthorized" }), {
						status: 401,
					}),
			),
		);

		await expect(
			getMemoPage({
				accessToken: "token",
				userId: "owner",
				offset: 0,
				pageSize: 200,
			}),
		).rejects.toMatchObject({ status: 401, code: "unauthorized" });
	});
});
