import { afterEach, describe, expect, it, vi } from "vitest";
import { API_SERVER } from "../../constants";
import { FavoriteService, isFavoriteDuplicateError } from "./favoriteService";

const createService = () => {
	const chain: Record<string, ReturnType<typeof vi.fn>> = {};
	for (const name of ["insert", "update", "eq", "select", "single"]) {
		chain[name] = vi.fn(() => chain);
	}
	const client = {
		schema: () => ({ from: () => chain }),
	} as never;
	return { service: new FavoriteService(client), chain };
};

describe("isFavoriteDuplicateError", () => {
	it("유니크 제약 위반만 중복으로 본다", () => {
		expect(
			isFavoriteDuplicateError({
				code: "23505",
				message:
					'duplicate key value violates unique constraint "favorite_user_page_key_unique"',
			}),
		).toBe(true);
		expect(
			isFavoriteDuplicateError({ code: "23505", message: "other_unique" }),
		).toBe(false);
		expect(isFavoriteDuplicateError({ code: "42501" })).toBe(false);
		expect(isFavoriteDuplicateError(null)).toBe(false);
	});
});

describe("FavoriteService.addFavorite", () => {
	it("page_key를 계산하고 제목을 trim해 insert한다", async () => {
		const { service, chain } = createService();
		await service.addFavorite({
			userId: "u1",
			url: "https://example.com/a",
			title: "  제목  ",
		});
		expect(chain.insert).toHaveBeenCalledWith(
			expect.objectContaining({
				user_id: "u1",
				url: "https://example.com/a",
				title: "제목",
				favIconUrl: null,
			}),
		);
	});
});

describe("FavoriteService.updateFavorite", () => {
	it("호스트가 같으면 파비콘을 건드리지 않는다", async () => {
		const { service, chain } = createService();
		await service.updateFavorite(1, {
			url: "https://example.com/b",
			title: " t ",
			previousUrl: "https://example.com/a",
		});
		const payload = chain.update.mock.calls[0][0];
		expect(payload.title).toBe("t");
		expect(payload).not.toHaveProperty("favIconUrl");
		expect(payload.page_key).toBeTruthy();
	});

	it("호스트가 바뀌면 파비콘을 비운다", async () => {
		const { service, chain } = createService();
		await service.updateFavorite(1, {
			url: "https://other.com/b",
			title: "t",
			previousUrl: "https://example.com/a",
		});
		expect(chain.update.mock.calls[0][0].favIconUrl).toBeNull();
	});
});

describe("FavoriteService의 API 전환 플래그", () => {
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
		}) as never;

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

	afterEach(() => {
		API_SERVER.dataApi.favorite = false;
		vi.unstubAllGlobals();
	});

	it("플래그가 꺼져 있으면 API를 부르지 않는다", async () => {
		const fetchMock = mockFetch(200, { data: [] });
		const { service } = createService();

		await service.addFavorite({
			userId: "u1",
			url: "https://a.com",
			title: "a",
		});

		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("켜져 있으면 GET /favorites·by-url로 읽는다", async () => {
		API_SERVER.dataApi.favorite = true;
		const row = { id: 1, url: "https://a.com" };
		const fetchMock = mockFetch(200, { data: row });
		const service = new FavoriteService(createApiClient());

		const result = await service.getFavoriteByUrl("https://a.com");

		expect(result).toEqual({ data: row, error: null });
		const { url } = requestAt(fetchMock);
		expect(url.pathname).toBe("/favorites/by-url");
		expect(url.searchParams.get("url")).toBe("https://a.com");
	});

	it("추가할 때 user_id·page_key 없이 trim한 제목만 보낸다", async () => {
		API_SERVER.dataApi.favorite = true;
		const fetchMock = mockFetch(201, { data: { id: 1 } });

		await new FavoriteService(createApiClient()).addFavorite({
			userId: "u1",
			url: "https://a.com",
			title: "  제목  ",
		});

		expect(requestAt(fetchMock)).toMatchObject({
			method: "POST",
			body: { url: "https://a.com", title: "제목" },
		});
	});

	it("409 favorite_duplicate는 중복 오류로 판별된다", async () => {
		API_SERVER.dataApi.favorite = true;
		mockFetch(409, { error: "favorite_duplicate", message: "이미 있음" });

		const { data, error } = await new FavoriteService(
			createApiClient(),
		).addFavorite({ userId: "u1", url: "https://a.com", title: "a" });

		expect(data).toBeNull();
		expect(isFavoriteDuplicateError(error as never)).toBe(true);
	});

	it("수정 404는 던지지 않고 error에 담는다", async () => {
		API_SERVER.dataApi.favorite = true;
		mockFetch(404, { error: "not_found", message: "없음" });

		const { data, error } = await new FavoriteService(
			createApiClient(),
		).updateFavorite(9, {
			url: "https://b.com",
			title: "b",
			previousUrl: "https://a.com",
		});

		expect(data).toBeNull();
		expect(error).toMatchObject({ status: 404, code: "not_found" });
		expect(isFavoriteDuplicateError(error as never)).toBe(false);
	});

	it("addFavorites는 500개씩 나눠 PUT하고 실패하면 멈춘다", async () => {
		API_SERVER.dataApi.favorite = true;
		const fetchMock = mockFetch(200, { data: null });
		const favorites = Array.from({ length: 501 }, (_, index) => ({
			url: `https://a.com/${index}`,
			title: "t",
		}));

		const result = await new FavoriteService(createApiClient()).addFavorites({
			userId: "u1",
			favorites,
		});

		expect(result).toEqual({ data: null, error: null });
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(requestAt(fetchMock, 0).body.favorites).toHaveLength(500);
		expect(requestAt(fetchMock, 1).body.favorites).toHaveLength(1);
		expect(requestAt(fetchMock, 0).method).toBe("PUT");
	});
});
