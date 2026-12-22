import { afterEach, describe, expect, it, vi } from "vitest";
import { API_SERVER } from "../../constants";
import type { MemoSupabaseClient } from "../../types";
import { ApiRequestError } from "../apiServer";
import { CategoryService } from "./categoryService";

const createClient = () => {
	const chain: Record<string, ReturnType<typeof vi.fn>> = {};
	for (const name of ["insert", "upsert", "update", "delete", "select", "eq"]) {
		chain[name] = vi.fn(() => chain);
	}
	chain.order = vi.fn(async () => ({ data: [], error: null }));
	const client = {
		auth: {
			getSession: vi.fn(async () => ({
				data: { session: { access_token: "token-1" } },
			})),
		},
		schema: () => ({ from: () => chain }),
	} as unknown as MemoSupabaseClient;
	return { client, chain };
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
	return {
		url: new URL(url),
		method: init.method,
		body: init.body ? JSON.parse(String(init.body)) : undefined,
	};
};

afterEach(() => {
	API_SERVER.dataApi.category = false;
	vi.unstubAllGlobals();
});

describe("CategoryService의 API 전환 플래그", () => {
	it("플래그가 꺼져 있으면 API를 부르지 않고 Supabase를 쓴다", async () => {
		const fetchMock = mockFetch(200, { data: [] });
		const { client, chain } = createClient();

		await new CategoryService(client).getCategories();

		expect(fetchMock).not.toHaveBeenCalled();
		expect(chain.order).toHaveBeenCalledWith("created_at", {
			ascending: false,
		});
	});

	it("켜져 있으면 GET /categories로 읽고 { data, error }를 돌려준다", async () => {
		API_SERVER.dataApi.category = true;
		const rows = [{ id: 1, name: "작업" }];
		const fetchMock = mockFetch(200, { data: rows });

		const result = await new CategoryService(
			createClient().client,
		).getCategories();

		expect(result).toEqual({ data: rows, error: null });
		expect(lastRequest(fetchMock).url.pathname).toBe("/categories");
	});

	it("추가할 때 user_id를 보내지 않는다", async () => {
		API_SERVER.dataApi.category = true;
		const fetchMock = mockFetch(201, { data: [{ id: 1 }] });

		await new CategoryService(createClient().client).insertCategory({
			name: "작업",
			color: "red",
			user_id: "u1",
		});

		expect(lastRequest(fetchMock)).toMatchObject({
			method: "POST",
			body: { name: "작업", color: "red" },
		});
	});

	it("수정·삭제는 /categories/:id로 보낸다", async () => {
		API_SERVER.dataApi.category = true;
		const fetchMock = mockFetch(200, { data: [] });
		const service = new CategoryService(createClient().client);

		await service.updateCategory({ id: 3, request: { name: "새 이름" } });
		await service.deleteCategory(3);

		const [first, second] = fetchMock.mock.calls as unknown as [
			string,
			RequestInit,
		][];
		expect(new URL(first[0]).pathname).toBe("/categories/3");
		expect(first[1].method).toBe("PATCH");
		expect(second[1].method).toBe("DELETE");
	});

	it("같은 이름 409는 던지지 않고 error에 담는다", async () => {
		API_SERVER.dataApi.category = true;
		mockFetch(409, { error: "conflict", message: "이미 있음" });

		const { data, error } = await new CategoryService(
			createClient().client,
		).insertCategory({ name: "작업" });

		expect(data).toBeNull();
		expect(error).toBeInstanceOf(ApiRequestError);
		expect(error).toMatchObject({ status: 409, code: "conflict" });
	});
});
