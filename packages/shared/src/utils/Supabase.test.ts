import { afterEach, describe, expect, it, vi } from "vitest";
import { API_SERVER } from "../constants";
import type { MemoSupabaseClient } from "../types";
import {
	HighlightService,
	MemoService,
	memosInfiniteQueryOptions,
} from "./Supabase";

vi.mock("../modules/analytics", () => ({
	analytics: { trackEvent: vi.fn() },
}));

/** 가짜 빌더가 기록한 호출 인자 */
interface IFRecordedCalls {
	schema: string[];
	from: string[];
	select: string[];
	selectOptions: unknown[];
	eq: [string, unknown][];
	in: [string, unknown][];
	is: [string, unknown][];
	like: [string, string][];
	not: [string, string, unknown][];
	lt: [string, unknown][];
	gt: [string, unknown][];
	or: string[];
	filter: [string, string, unknown][];
	range: [number, number][];
	order: [string, unknown][];
	limit: number[];
	rpc: [string, unknown][];
}

/**
 * Supabase 쿼리 빌더를 흉내 내는 최소 목.
 * @description 체이닝 메서드는 자기 자신을 돌려주고, await 되는 시점에 빈 결과를 반환한다.
 * 서비스가 실제로 쓰는 메서드만 구현한다.
 */
const createMockClient = (): {
	client: MemoSupabaseClient;
	calls: IFRecordedCalls;
} => {
	const calls: IFRecordedCalls = {
		schema: [],
		from: [],
		select: [],
		selectOptions: [],
		eq: [],
		in: [],
		is: [],
		like: [],
		not: [],
		lt: [],
		gt: [],
		or: [],
		filter: [],
		range: [],
		order: [],
		limit: [],
		rpc: [],
	};

	const builder = {
		select: (columns: string, options?: unknown) => {
			calls.select.push(columns);
			calls.selectOptions.push(options);
			return builder;
		},
		eq: (column: string, value: unknown) => {
			calls.eq.push([column, value]);
			return builder;
		},
		in: (column: string, value: unknown) => {
			calls.in.push([column, value]);
			return builder;
		},
		is: (column: string, value: unknown) => {
			calls.is.push([column, value]);

			return builder;
		},
		not: (column: string, operator: string, value: unknown) => {
			calls.not.push([column, operator, value]);
			return builder;
		},
		like: (column: string, pattern: string) => {
			calls.like.push([column, pattern]);

			return builder;
		},
		lt: (column: string, value: unknown) => {
			calls.lt.push([column, value]);

			return builder;
		},
		gt: (column: string, value: unknown) => {
			calls.gt.push([column, value]);

			return builder;
		},
		or: (filter: string) => {
			calls.or.push(filter);
			return builder;
		},
		filter: (column: string, operator: string, value: unknown) => {
			calls.filter.push([column, operator, value]);
			return builder;
		},
		range: (from: number, to: number) => {
			calls.range.push([from, to]);
			return builder;
		},
		order: (column: string, options: unknown) => {
			calls.order.push([column, options]);
			return builder;
		},
		limit: (count: number) => {
			calls.limit.push(count);
			return builder;
		},
		insert: () => builder,
		update: () => builder,
		delete: () => builder,
		/** await 되면 빈 결과를 준다. 이 테스트는 반환값이 아니라 전달 인자를 검증한다. */
		// biome-ignore lint/suspicious/noThenProperty: Supabase 쿼리 빌더는 실제로 thenable이라 await 가능해야 하는 목이다.
		then: (resolve: (value: { data: unknown[]; error: null }) => unknown) =>
			resolve({ data: [], error: null }),
	};

	const client = {
		schema: (name: string) => {
			calls.schema.push(name);
			return {
				from: (table: string) => {
					calls.from.push(table);
					return builder;
				},
				rpc: (fn: string, params: unknown) => {
					calls.rpc.push([fn, params]);
					return builder;
				},
			};
		},
	} as unknown as MemoSupabaseClient;

	return { client, calls };
};

describe("HighlightService.getHighlightsPaginated", () => {
	it("검색어가 있으면 exact_text와 note를 대상으로 필터를 건다", async () => {
		const { client, calls } = createMockClient();
		await new HighlightService(client).getHighlightsPaginated({
			searchQuery: "리액트",
		});

		expect(calls.or).toContainEqual(
			expect.stringContaining("exact_text.ilike.%리액트%"),
		);
		expect(calls.or).toContainEqual(
			expect.stringContaining("note.ilike.%리액트%"),
		);
	});

	it("커서가 있으면 (created_at, id) 복합 조건으로 다음 페이지를 요청한다", async () => {
		const { client, calls } = createMockClient();
		await new HighlightService(client).getHighlightsPaginated({
			cursor: { value: "2026-08-15T00:00:00Z", id: 42 },
		});

		expect(calls.or).toContainEqual(
			"created_at.lt.2026-08-15T00:00:00Z,and(created_at.eq.2026-08-15T00:00:00Z,id.lt.42)",
		);
	});

	it("색상 필터가 있으면 color로 eq 조건을 건다", async () => {
		const { client, calls } = createMockClient();
		await new HighlightService(client).getHighlightsPaginated({
			color: "yellow",
		});

		expect(calls.eq).toContainEqual(["color", "yellow"]);
	});

	it("정렬은 created_at 내림차순 뒤에 id 내림차순을 보조로 건다", async () => {
		const { client, calls } = createMockClient();
		await new HighlightService(client).getHighlightsPaginated({});

		expect(calls.order.map(([column]) => column)).toEqual(["created_at", "id"]);
	});

	it("limit을 주지 않으면 기본값 20을 쓴다", async () => {
		const { client, calls } = createMockClient();
		await new HighlightService(client).getHighlightsPaginated({});

		expect(calls.limit).toContainEqual(20);
	});
});

describe("HighlightService.getHighlightsByUrl", () => {
	it("추적 파라미터를 제외한 page_key로 조회하고 id 오름차순으로 정렬한다", async () => {
		const { client, calls } = createMockClient();
		await new HighlightService(client).getHighlightsByUrl(
			"https://a.com/?utm_source=mail&id=1",
		);

		expect(calls.in).toContainEqual(["page_key", ["https://a.com/?id=1", ""]]);
		expect(calls.like).toContainEqual(["url", "https://a.com/%"]);
		expect(calls.order).toContainEqual(["id", { ascending: true }]);
	});
});

describe("MemoService.getMemoByUrl", () => {
	it("같은 page_key의 후보를 최신 수정 순으로 조회한다", async () => {
		const { client, calls } = createMockClient();
		await new MemoService(client).getMemoByUrl(
			"https://a.com/?utm_source=mail&id=1",
		);

		expect(calls.in).toContainEqual(["page_key", ["https://a.com/?id=1", ""]]);
		// 키가 비어 있는 옛 행을 전부 읽지 않도록 원본 URL 접두로 서버에서 좁힌다.
		expect(calls.like).toContainEqual(["url", "https://a.com/%"]);
		expect(calls.order).toEqual([["id", { ascending: true }]]);
	});
});

describe("HighlightService.getHighlightCounts", () => {
	it("URL 배열을 target_urls 파라미터로 넘긴다", async () => {
		const { client, calls } = createMockClient();
		await new HighlightService(client).getHighlightCounts([
			"https://a.com",
			"https://b.com",
		]);

		expect(calls.rpc).toContainEqual([
			"get_highlight_counts",
			{ target_urls: ["https://a.com", "https://b.com"] },
		]);
	});

	it("memo 스키마에서 호출한다", async () => {
		const { client, calls } = createMockClient();
		await new HighlightService(client).getHighlightCounts(["https://a.com"]);

		expect(calls.schema).toContain("memo");
	});
});

describe("HighlightService.getHighlightCountsByPageKeys", () => {
	it("키와 기존 빈 키를 한 조회에서 집계한다", async () => {
		const { client, calls } = createMockClient();
		await new HighlightService(client).getHighlightCountsByPageKeys([
			"https://a.com",
		]);

		expect(calls.in).toContainEqual(["page_key", ["https://a.com", ""]]);
		expect(calls.rpc).toEqual([]);
	});
	it("여러 페이지의 개수 조회를 20개씩 나눈다", async () => {
		const { client, calls } = createMockClient();
		const pageKeys = Array.from(
			{ length: 41 },
			(_, index) => `https://a.com/${index}`,
		);
		await new HighlightService(client).getHighlightCountsByPageKeys(pageKeys);
		expect(calls.in.map(([, values]) => (values as string[]).length)).toEqual([
			21, 21, 2,
		]);
	});
});

describe("MemoService.getMemoDomains", () => {
	it("삭제되지 않은 메모의 url만 최근 수정 순으로 1000건씩 읽는다", async () => {
		const { client, calls } = createMockClient();
		const result = await new MemoService(client).getMemoDomains();

		expect(calls.select).toEqual(["url"]);
		expect(calls.is).toEqual([["deleted_at", null]]);
		expect(calls.order).toEqual([
			["updated_at", { ascending: false, nullsFirst: false }],
			["id", { ascending: false }],
		]);
		expect(calls.range).toEqual([[0, 999]]);
		expect(result).toEqual({ data: [], error: null });
	});

	it("탭·카테고리 조건을 목록 조회와 같은 방식으로 건다", async () => {
		const { client, calls } = createMockClient();
		await new MemoService(client).getMemoDomains({
			category: "Work",
			isWish: false,
			isStar: true,
		});

		expect(calls.select).toEqual(["url,category!inner(name)"]);
		expect(calls.eq).toEqual([
			["isWish", false],
			["isStar", true],
			["category.name", "Work"],
		]);
	});

	/** 배치(range 시작 위치)마다 다른 행을 돌려주는 목. 동시에 읽는 배치를 구분하려고 빌더를 매번 새로 만든다. */
	const createBatchClient = (rowsByFrom: Record<number, { url: string }[]>) => {
		const ranges: number[] = [];
		const createBuilder = () => {
			let from = 0;
			const builder = {
				select: () => builder,
				is: () => builder,
				eq: () => builder,
				order: () => builder,
				range: (start: number) => {
					from = start;
					ranges.push(start);
					return builder;
				},
				// biome-ignore lint/suspicious/noThenProperty: Supabase 쿼리 빌더는 실제로 thenable이라 await 가능해야 하는 목이다.
				then: (resolve: (value: { data: unknown[]; error: null }) => unknown) =>
					resolve({ data: rowsByFrom[from] ?? [], error: null }),
			};
			return builder;
		};
		const client = {
			schema: () => ({ from: () => createBuilder() }),
		} as unknown as MemoSupabaseClient;

		return { client, ranges };
	};

	const fullBatch = (domain: string) =>
		Array.from({ length: 1000 }, (_, index) => ({
			url: `https://${domain}/${index}`,
		}));

	it("첫 배치가 꽉 차면 나머지 4배치를 함께 읽어 도메인을 합친다", async () => {
		const { client, ranges } = createBatchClient({
			0: fullBatch("b.com"),
			1000: [{ url: "https://a.com/1" }],
		});
		const result = await new MemoService(client).getMemoDomains();

		expect(ranges).toEqual([0, 1000, 2000, 3000, 4000]);
		expect(result).toEqual({ data: ["a.com", "b.com"], error: null });
	});

	it("첫 배치가 덜 차면 더 읽지 않는다", async () => {
		const { client, ranges } = createBatchClient({
			0: [{ url: "https://a.com/1" }],
		});
		await new MemoService(client).getMemoDomains();

		expect(ranges).toEqual([0]);
	});
});

describe("MemoService.getMemosPaginated", () => {
	it.each(["created_at", "updated_at"] as const)(
		"%s가 없는 메모도 id로 다음 페이지를 이어 읽는다",
		async (sortBy) => {
			const { client, calls } = createMockClient();
			await new MemoService(client).getMemosPaginated({
				sortBy,
				cursor: { value: null, id: 42 },
			});

			expect(calls.is).toEqual([
				["deleted_at", null],
				[sortBy, null],
			]);
			expect(calls.lt).toEqual([["id", 42]]);
			expect(calls.or).toEqual([]);
			expect(calls.order[0]).toEqual([
				sortBy,
				{ ascending: false, nullsFirst: false },
			]);
		},
	);

	it.each(["created_at", "updated_at"] as const)(
		"%s가 같은 메모를 누락하지 않도록 id까지 비교한다",
		async (sortBy) => {
			const { client, calls } = createMockClient();
			await new MemoService(client).getMemosPaginated({
				sortBy,
				cursor: { value: "2026-09-23T01:02:03.123456+00:00", id: 42 },
			});

			expect(calls.or).toEqual([
				`${sortBy}.lt."2026-09-23T01:02:03.123456+00:00",and(${sortBy}.eq."2026-09-23T01:02:03.123456+00:00",id.lt.42),${sortBy}.is.null`,
			]);
			expect(calls.order).toEqual([
				[sortBy, { ascending: false, nullsFirst: false }],
				["id", { ascending: false }],
			]);
			expect(calls.lt).toEqual([]);
		},
	);

	it("검색과 필터를 커서 조건에 함께 적용하고 휴지통 메모를 제외한다", async () => {
		const { client, calls } = createMockClient();
		await new MemoService(client).getMemosPaginated({
			sortBy: "created_at",
			cursor: { value: "2026-09-23T00:00:00Z", id: 42 },
			searchQuery: "리액트",
			category: "개발",
			isWish: true,
			isStar: false,
			isReading: true,
		});

		expect(calls.or).toHaveLength(2);
		expect(calls.or[1]).toContain("title.ilike.%리액트%");
		expect(calls.select).toEqual(["*, category!inner(id, name, color)"]);
		expect(calls.eq).toEqual([
			["isWish", true],
			["isStar", false],
			["isReading", true],
			["category.name", "개발"],
		]);
		expect(calls.is).toEqual([["deleted_at", null]]);
	});

	it("도메인은 url 정규식 조건 하나로 다른 필터와 함께 적용한다", async () => {
		const { client, calls } = createMockClient();
		await new MemoService(client).getMemosPaginated({
			domain: "youtube.com",
			isStar: true,
			searchQuery: "리액트",
		});

		expect(calls.filter).toEqual([
			["url", "imatch", "^https?://(www\\.)?youtube\\.com([/:?#]|$)"],
		]);
		expect(calls.eq).toEqual([["isStar", true]]);
		expect(calls.or).toHaveLength(1);
	});

	it("도메인이 없으면 url 조건을 걸지 않는다", async () => {
		const { client, calls } = createMockClient();
		await new MemoService(client).getMemosPaginated({});

		expect(calls.filter).toEqual([]);
	});

	it("첫 페이지는 커서 필터 없이 최신 수정순 20건을 조회한다", async () => {
		const { client, calls } = createMockClient();
		await new MemoService(client).getMemosPaginated({});

		expect(calls.or).toEqual([]);
		expect(calls.order).toEqual([
			["updated_at", { ascending: false, nullsFirst: false }],
			["id", { ascending: false }],
		]);
		expect(calls.limit).toEqual([20]);
	});

	it("기본으로 전체 개수를 함께 센다", async () => {
		const { client, calls } = createMockClient();
		await new MemoService(client).getMemosPaginated({});

		expect(calls.selectOptions).toEqual([{ count: "exact" }]);
	});

	it("개수가 필요 없으면 COUNT를 요청하지 않는다", async () => {
		const { client, calls } = createMockClient();
		await new MemoService(client).getMemosPaginated({ withCount: false });

		expect(calls.selectOptions).toEqual([undefined]);
	});

	it("기존 모바일 문자열 날짜 커서를 계속 지원한다", async () => {
		const { client, calls } = createMockClient();
		await new MemoService(client).getMemosPaginated({ cursor: "2026-09-23" });

		expect(calls.lt).toEqual([["updated_at", "2026-09-23"]]);
	});

	it("제목 정렬의 문자열 커서는 오름차순으로 조회한다", async () => {
		const { client, calls } = createMockClient();
		await new MemoService(client).getMemosPaginated({
			sortBy: "title",
			cursor: "메모 제목",
		});

		expect(calls.gt).toEqual([["title", "메모 제목"]]);
		expect(calls.order).toEqual([
			["title", { ascending: true }],
			["id", { ascending: true }],
		]);
	});
});

describe("memosInfiniteQueryOptions", () => {
	const runQueryFn = async (pageParam: unknown) => {
		const { client, calls } = createMockClient();
		const { queryFn } = memosInfiniteQueryOptions(client);
		await queryFn?.({ pageParam } as never);
		return calls;
	};

	it("첫 페이지는 전체 개수를 센다", async () => {
		const calls = await runQueryFn(undefined);

		expect(calls.selectOptions).toEqual([{ count: "exact" }]);
	});

	it("다음 페이지는 전체 개수를 다시 세지 않는다", async () => {
		const calls = await runQueryFn({ value: "2026-09-23T00:00:00Z", id: 42 });

		expect(calls.selectOptions).toEqual([undefined]);
	});

	it("select는 페이지를 한 목록으로 펼치고 첫 페이지의 개수·오류를 꺼낸다", () => {
		const { client } = createMockClient();
		const { select } = memosInfiniteQueryOptions(client);
		const error = { message: "x" };
		const data = {
			pages: [
				{ data: [{ id: 1 }], count: 2, error },
				{ data: [{ id: 2 }], count: 0, error: null },
			],
			pageParams: [undefined, { value: "v", id: 1 }],
		} as never;

		expect(select?.(data)).toEqual({
			memos: [{ id: 1 }, { id: 2 }],
			totalCount: 2,
			error,
		});
	});
});

describe("MemoService.getMemosPaginated의 API 전환 플래그", () => {
	const createApiClient = () => {
		const select = vi.fn(() => {
			throw new Error("Supabase 경로를 타면 안 된다");
		});
		return {
			auth: {
				getSession: vi.fn(async () => ({
					data: { session: { access_token: "token-1" } },
				})),
			},
			schema: () => ({ from: () => ({ select }) }),
		} as never;
	};

	const mockFetch = (status: number, body: unknown) => {
		const fetchMock = vi.fn(
			async () => new Response(JSON.stringify(body), { status }),
		);
		vi.stubGlobal("fetch", fetchMock);
		return fetchMock;
	};

	const requestedUrl = (fetchMock: ReturnType<typeof mockFetch>) =>
		new URL((fetchMock.mock.calls[0] as unknown as [string])[0]);

	afterEach(() => {
		API_SERVER.dataApi.memoList = false;
		vi.unstubAllGlobals();
	});

	it("플래그가 꺼져 있으면 API를 부르지 않고 Supabase 쿼리를 만든다", () => {
		const fetchMock = mockFetch(200, { data: [], count: 0 });
		const { client, calls } = createMockClient();

		new MemoService(client).getMemosPaginated({ limit: 5 });

		expect(fetchMock).not.toHaveBeenCalled();
		expect(calls.is).toEqual([["deleted_at", null]]);
	});

	it("플래그가 켜져 있으면 GET /memos로 읽고 { data, count, error }를 돌려준다", async () => {
		API_SERVER.dataApi.memoList = true;
		const memos = [{ id: 1, title: "a" }];
		const fetchMock = mockFetch(200, { data: memos, count: 7 });

		const result = await new MemoService(createApiClient()).getMemosPaginated({
			limit: 20,
			category: "작업",
			isStar: true,
			searchQuery: "리액트",
			domain: "a.com",
			sortBy: "created_at",
			withCount: false,
		});

		expect(result).toEqual({ data: memos, count: 7, error: null });
		const url = requestedUrl(fetchMock);
		expect(url.pathname).toBe("/memos");
		expect(Object.fromEntries(url.searchParams)).toEqual({
			limit: "20",
			category: "작업",
			isStar: "true",
			searchQuery: "리액트",
			domain: "a.com",
			sortBy: "created_at",
			withCount: "false",
		});
	});

	it("문자열 커서는 cursor로 보낸다", async () => {
		API_SERVER.dataApi.memoList = true;
		const fetchMock = mockFetch(200, { data: [], count: null });

		await new MemoService(createApiClient()).getMemosPaginated({
			sortBy: "title",
			cursor: "마지막 제목",
		});

		const { searchParams } = requestedUrl(fetchMock);
		expect(searchParams.get("cursor")).toBe("마지막 제목");
		expect(searchParams.has("cursorId")).toBe(false);
	});

	it("복합 커서는 시각 문자열을 그대로 cursorValue·cursorId로 보낸다", async () => {
		API_SERVER.dataApi.memoList = true;
		const fetchMock = mockFetch(200, { data: [], count: null });

		await new MemoService(createApiClient()).getMemosPaginated({
			cursor: { value: "2026-09-23T01:02:03.123456+00:00", id: 42 },
		});

		const { searchParams } = requestedUrl(fetchMock);
		expect(searchParams.get("cursorValue")).toBe(
			"2026-09-23T01:02:03.123456+00:00",
		);
		expect(searchParams.get("cursorId")).toBe("42");
		expect(searchParams.has("cursor")).toBe(false);
	});

	it("정렬 값이 null인 커서는 cursorId만 보낸다", async () => {
		API_SERVER.dataApi.memoList = true;
		const fetchMock = mockFetch(200, { data: [], count: null });

		await new MemoService(createApiClient()).getMemosPaginated({
			cursor: { value: null, id: 42 },
		});

		const { searchParams } = requestedUrl(fetchMock);
		expect(searchParams.get("cursorId")).toBe("42");
		expect(searchParams.has("cursorValue")).toBe(false);
	});

	it("API 오류는 던지지 않고 error에 담는다", async () => {
		API_SERVER.dataApi.memoList = true;
		mockFetch(500, { error: "internal_error" });

		const result = await new MemoService(createApiClient()).getMemosPaginated(
			{},
		);

		expect(result.data).toBeNull();
		expect(result.count).toBeNull();
		expect(result.error).toMatchObject({ status: 500, code: "internal_error" });
	});

	it("세션이 없으면 요청하지 않고 로그아웃 오류를 error에 담는다", async () => {
		API_SERVER.dataApi.memoList = true;
		const fetchMock = mockFetch(200, {});
		const client = {
			auth: { getSession: vi.fn(async () => ({ data: { session: null } })) },
		} as never;

		const result = await new MemoService(client).getMemosPaginated({});

		expect(fetchMock).not.toHaveBeenCalled();
		expect(result.error?.name).toBe("AuthSessionMissingError");
	});
});

describe("MemoService의 memo API 전환 플래그", () => {
	const createApiClient = () => {
		const guard = () => {
			throw new Error("Supabase 경로를 타면 안 된다");
		};
		return {
			auth: {
				getSession: vi.fn(async () => ({
					data: { session: { access_token: "token-1" } },
				})),
			},
			schema: guard,
		} as never;
	};

	const mockFetch = (status: number, body: unknown) => {
		const fetchMock = vi.fn(
			async () => new Response(JSON.stringify(body), { status }),
		);
		vi.stubGlobal("fetch", fetchMock);
		return fetchMock;
	};

	const lastRequest = (fetchMock: ReturnType<typeof mockFetch>) => {
		const [url, init] = fetchMock.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];
		return { url: new URL(url), init };
	};

	afterEach(() => {
		API_SERVER.dataApi.memo = false;
		vi.unstubAllGlobals();
	});

	it("플래그가 꺼져 있으면 API를 부르지 않고 Supabase 쿼리를 만든다", async () => {
		const fetchMock = mockFetch(200, { data: [] });
		const { client, calls } = createMockClient();

		await new MemoService(client).restoreMemos([1, 2]);

		expect(fetchMock).not.toHaveBeenCalled();
		expect(calls.in).toEqual([["id", [1, 2]]]);
	});

	it("insertMemo는 POST /memos로 보내고 page_key·user_id는 싣지 않는다", async () => {
		API_SERVER.dataApi.memo = true;
		const rows = [{ id: 1 }];
		const fetchMock = mockFetch(201, { data: rows });

		const result = await new MemoService(createApiClient()).insertMemo({
			title: "제목",
			url: "https://a.com/x",
			memo: "본\u0000문",
			user_id: "someone",
			page_key: "a.com/x",
		});

		const { url, init } = lastRequest(fetchMock);
		expect(result).toEqual({ data: rows, error: null });
		expect(url.pathname).toBe("/memos");
		expect(init.method).toBe("POST");
		expect(JSON.parse(init.body as string)).toEqual({
			title: "제목",
			url: "https://a.com/x",
			memo: "본문",
		});
	});

	it("updateMemo는 PATCH /memos/:id로 바꿀 필드만 보낸다", async () => {
		API_SERVER.dataApi.memo = true;
		const fetchMock = mockFetch(200, { data: [{ id: 5 }] });

		await new MemoService(createApiClient()).updateMemo({
			id: 5,
			request: { title: "새 제목" },
		});

		const { url, init } = lastRequest(fetchMock);
		expect(url.pathname).toBe("/memos/5");
		expect(init.method).toBe("PATCH");
		expect(JSON.parse(init.body as string)).toEqual({ title: "새 제목" });
	});

	it("deleteMemos는 DELETE /memos에 ids 본문을 싣는다", async () => {
		API_SERVER.dataApi.memo = true;
		const fetchMock = mockFetch(200, { data: [] });

		await new MemoService(createApiClient()).deleteMemo(3);

		const { url, init } = lastRequest(fetchMock);
		expect(url.pathname).toBe("/memos");
		expect(init.method).toBe("DELETE");
		expect(JSON.parse(init.body as string)).toEqual({ ids: [3] });
	});

	it("restoreMemos는 POST /memos/restore, deleteMemosPermanently는 DELETE /memos/permanent", async () => {
		API_SERVER.dataApi.memo = true;
		const fetchMock = mockFetch(200, { data: [] });
		const service = new MemoService(createApiClient());

		await service.restoreMemos([1, 2]);
		await service.deleteMemosPermanently([2]);

		const [restore, permanent] = fetchMock.mock.calls as unknown as [
			string,
			RequestInit,
		][];
		expect(new URL(restore[0]).pathname).toBe("/memos/restore");
		expect(restore[1].method).toBe("POST");
		expect(JSON.parse(restore[1].body as string)).toEqual({ ids: [1, 2] });
		expect(new URL(permanent[0]).pathname).toBe("/memos/permanent");
		expect(permanent[1].method).toBe("DELETE");
	});

	it("getMemoByUrl은 GET /memos/by-url?url=로 읽는다", async () => {
		API_SERVER.dataApi.memo = true;
		const memos = [{ id: 1, category: null }];
		const fetchMock = mockFetch(200, { data: memos });

		const result = await new MemoService(createApiClient()).getMemoByUrl(
			"https://a.com/x?y=1",
		);

		const { url } = lastRequest(fetchMock);
		expect(result).toEqual({ data: memos, error: null });
		expect(url.pathname).toBe("/memos/by-url");
		expect(url.searchParams.get("url")).toBe("https://a.com/x?y=1");
	});

	it("upsertMemos는 category를 { id }로 줄이고 user_id를 뺀다", async () => {
		API_SERVER.dataApi.memo = true;
		const fetchMock = mockFetch(200, { data: [] });

		await new MemoService(createApiClient()).upsertMemos([
			{
				id: 1,
				title: "t",
				user_id: "u",
				category: { id: 9, name: "작업", color: "red" },
			} as never,
		]);

		const { url, init } = lastRequest(fetchMock);
		expect(url.pathname).toBe("/memos");
		expect(init.method).toBe("PUT");
		expect(JSON.parse(init.body as string)).toEqual([
			{ id: 1, title: "t", category: { id: 9 } },
		]);
	});

	it("getMyMemoCount는 숫자를 돌려주고 실패하면 던진다", async () => {
		API_SERVER.dataApi.memo = true;
		const service = new MemoService(createApiClient());
		const fetchMock = mockFetch(200, { data: 12 });

		await expect(service.getMyMemoCount("u")).resolves.toBe(12);
		expect(lastRequest(fetchMock).url.pathname).toBe("/memos/count");

		mockFetch(500, { error: "internal_error" });
		await expect(service.getMyMemoCount("u")).rejects.toMatchObject({
			status: 500,
		});
	});

	it("API 오류는 던지지 않고 error에 담는다", async () => {
		API_SERVER.dataApi.memo = true;
		mockFetch(400, { error: "invalid_body" });

		const result = await new MemoService(createApiClient()).restoreMemos([1]);

		expect(result.data).toBeNull();
		expect(result.error).toMatchObject({ status: 400, code: "invalid_body" });
	});
});
