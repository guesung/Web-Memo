import { afterEach, describe, expect, it, vi } from "vitest";
import { API_SERVER } from "../../constants/ApiServer";
import type { MemoSupabaseClient } from "../../types";
import {
	BlogReadingError,
	getBlogReadingPage,
	getBlogReadingSummary,
	requestBlogSync,
	setBlogSubscription,
	toBlogReadingError,
} from "./blogReadingService";

const createClient = (response: { data: unknown; error: unknown }) => {
	const rpc = vi.fn().mockResolvedValue(response);
	const schema = vi.fn().mockReturnValue({ rpc });

	return {
		rpc,
		schema,
		supabaseClient: { schema } as unknown as MemoSupabaseClient,
	};
};

const PAGE = {
	items: [],
	nextCursor: null,
	catalogVersion: "2026-09-30T00:00:00+00:00",
	newArticleCount: 0,
	sources: [],
};

describe("블로그 정주행 RPC 호출", () => {
	it("페이지 조회는 memo 스키마에 기본값(과거순·30개·커서 없음)을 넘긴다", async () => {
		const { rpc, schema, supabaseClient } = createClient({
			data: PAGE,
			error: null,
		});

		expect(await getBlogReadingPage({ supabaseClient })).toEqual(PAGE);
		expect(schema).toHaveBeenCalledWith("memo");
		expect(rpc).toHaveBeenCalledWith("get_blog_reading_page", {
			p_blog_id: null,
			p_sort: "oldest",
			p_page_size: 30,
			p_cursor: null,
			p_catalog_version: null,
		});
	});

	it("페이지 조회는 커서와 카탈로그 시점을 그대로 넘긴다", async () => {
		const { rpc, supabaseClient } = createClient({ data: PAGE, error: null });
		const cursor = {
			blogId: "toss" as const,
			providerId: "10",
			publishedAt: "2021-04-28T00:00:00+00:00",
		};

		await getBlogReadingPage({
			supabaseClient,
			blogId: "toss",
			sort: "newest",
			cursor,
			catalogVersion: PAGE.catalogVersion,
		});

		expect(rpc).toHaveBeenCalledWith("get_blog_reading_page", {
			p_blog_id: "toss",
			p_sort: "newest",
			p_page_size: 30,
			p_cursor: cursor,
			p_catalog_version: PAGE.catalogVersion,
		});
	});

	it("요약·구독·재개 요청은 계약된 RPC 이름과 인자를 쓴다", async () => {
		const { rpc, supabaseClient } = createClient({ data: {}, error: null });

		await getBlogReadingSummary({ supabaseClient });
		await setBlogSubscription({
			supabaseClient,
			blogId: "daangn",
			active: false,
		});
		await requestBlogSync({ supabaseClient, blogId: "daangn" });

		expect(rpc.mock.calls).toEqual([
			["get_blog_reading_summary", undefined],
			["set_blog_subscription", { p_blog_id: "daangn", p_active: false }],
			["request_blog_sync", { p_blog_id: "daangn" }],
		]);
	});

	it("RPC 오류는 사용자 친화 오류로 던진다", async () => {
		const { supabaseClient } = createClient({
			data: null,
			error: { code: "22023", message: "invalid_cursor" },
		});

		await expect(getBlogReadingPage({ supabaseClient })).rejects.toMatchObject({
			name: "BlogReadingError",
			code: "invalid_request",
			reason: "invalid_cursor",
		});
	});

	it("빈 응답은 알 수 없는 오류다", async () => {
		const { supabaseClient } = createClient({ data: null, error: null });

		await expect(
			getBlogReadingSummary({ supabaseClient }),
		).rejects.toBeInstanceOf(BlogReadingError);
	});
});

describe("오류 코드 변환", () => {
	it.each([
		[{ code: "PT401", message: "unauthenticated" }, "unauthenticated"],
		[{ code: "PGRST301", message: "JWT expired" }, "unauthenticated"],
		[
			{
				code: "42501",
				message: "permission denied for function get_blog_reading_page",
			},
			"unauthenticated",
		],
		[
			{ code: "42501", message: "subscription_required" },
			"subscription_required",
		],
		[{ code: "22023", message: "invalid_sort" }, "invalid_request"],
		[{ code: "", message: "TypeError: Failed to fetch" }, "network"],
		[{ code: "", message: "TypeError: Network request failed" }, "network"],
		[{ code: "XX000", message: "internal" }, "unknown"],
	])("%o → %s", (error, expected) => {
		expect(toBlogReadingError(error).code).toBe(expected);
	});
});

describe("블로그 정주행의 API 전환 플래그", () => {
	const createApiClient = () =>
		({
			auth: {
				getSession: vi.fn(async () => ({
					data: { session: { access_token: "token-1" } },
				})),
			},
			schema: () => {
				throw new Error("RPC 경로를 타면 안 된다");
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
			method: init.method,
			body: init.body ? JSON.parse(String(init.body)) : undefined,
		};
	};

	afterEach(() => {
		API_SERVER.dataApi.blogReading = false;
		vi.unstubAllGlobals();
	});

	it("플래그가 꺼져 있으면 API를 부르지 않는다", async () => {
		const fetchMock = mockFetch(200, { data: PAGE });
		const { supabaseClient } = createClient({ data: PAGE, error: null });

		await getBlogReadingPage({ supabaseClient });

		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("페이지 조회는 POST /blog-reading/page에 기본값을 담아 보내고 data를 벗겨 돌려준다", async () => {
		API_SERVER.dataApi.blogReading = true;
		const fetchMock = mockFetch(200, { data: PAGE });

		const page = await getBlogReadingPage({
			supabaseClient: createApiClient(),
		});

		expect(page).toEqual(PAGE);
		expect(requestAt(fetchMock)).toMatchObject({
			method: "POST",
			body: { sort: "oldest", pageSize: 30 },
		});
		expect(requestAt(fetchMock).url.pathname).toBe("/blog-reading/page");
	});

	it("구독 변경은 PUT /blog-reading/subscriptions/:blogId로 보낸다", async () => {
		API_SERVER.dataApi.blogReading = true;
		const result = { blogId: "toss", active: true };
		const fetchMock = mockFetch(200, { data: result });

		expect(
			await setBlogSubscription({
				supabaseClient: createApiClient(),
				blogId: "toss",
				active: true,
			}),
		).toEqual(result);
		expect(requestAt(fetchMock)).toMatchObject({
			method: "PUT",
			body: { active: true },
		});
		expect(requestAt(fetchMock).url.pathname).toBe(
			"/blog-reading/subscriptions/toss",
		);
	});

	it("400 invalid_request는 message를 reason으로 가진 invalid_request 오류가 된다", async () => {
		API_SERVER.dataApi.blogReading = true;
		mockFetch(400, { error: "invalid_request", message: "invalid_cursor" });

		await expect(
			getBlogReadingPage({ supabaseClient: createApiClient() }),
		).rejects.toMatchObject({
			code: "invalid_request",
			reason: "invalid_cursor",
		});
	});

	it("403은 subscription_required, 401은 unauthenticated 오류가 된다", async () => {
		API_SERVER.dataApi.blogReading = true;
		mockFetch(403, { error: "subscription_required" });
		await expect(
			requestBlogSync({ supabaseClient: createApiClient(), blogId: "toss" }),
		).rejects.toMatchObject({ code: "subscription_required" });

		mockFetch(401, { error: "unauthorized" });
		await expect(
			getBlogReadingSummary({ supabaseClient: createApiClient() }),
		).rejects.toMatchObject({ code: "unauthenticated" });
	});

	it("응답을 받지 못하면 network 오류, 빈 data는 empty_response 오류가 된다", async () => {
		API_SERVER.dataApi.blogReading = true;
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => {
				throw new TypeError("Failed to fetch");
			}),
		);
		await expect(
			getBlogReadingSummary({ supabaseClient: createApiClient() }),
		).rejects.toMatchObject({ code: "network" });

		mockFetch(200, { data: null });
		await expect(
			getBlogReadingSummary({ supabaseClient: createApiClient() }),
		).rejects.toMatchObject({ reason: "empty_response" });
	});
});
