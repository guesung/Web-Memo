import { afterEach, describe, expect, it, vi } from "vitest";
import { API_SERVER } from "../../constants";
import type { MemoSupabaseClient } from "../../types";
import { ApiRequestError } from "../apiServer";
import { HighlightMemoService } from "./highlightMemoService";

const makeClient = () => {
	const query = {
		select: vi.fn().mockReturnThis(),
		in: vi.fn().mockResolvedValue({ data: [], error: null }),
	};
	const rpc = vi.fn();
	const from = vi.fn().mockReturnValue(query);
	const schema = vi.fn().mockReturnValue({ rpc, from });
	return {
		service: new HighlightMemoService({
			schema,
		} as unknown as MemoSupabaseClient),
		schema,
		rpc,
		from,
		query,
	};
};

describe("하이라이트 연결 메모 서비스", () => {
	it("처음 저장한 메모의 ID와 생성 여부를 반환한다", async () => {
		const { service, rpc, schema } = makeClient();
		rpc.mockResolvedValue({
			data: { memo_id: 20, highlight_id: 7, created: true, deleted_at: null },
			error: null,
		});
		expect(await service.create(7, "생각")).toEqual({
			memo_id: 20,
			highlight_id: 7,
			created: true,
			deleted_at: null,
		});
		expect(schema).toHaveBeenCalledWith("memo");
		expect(rpc).toHaveBeenCalledWith("create_memo_from_highlight", {
			p_highlight_id: 7,
			p_memo: "생각",
		});
	});

	it("저장 재시도에서 기존 메모가 반환되면 생성되지 않은 것으로 반환한다", async () => {
		const { service, rpc } = makeClient();
		rpc.mockResolvedValue({
			data: {
				memo_id: 20,
				highlight_id: 7,
				created: false,
				deleted_at: "2026-10-11T00:00:00Z",
			},
			error: null,
		});
		expect((await service.create(7, "다시 저장")).created).toBe(false);
	});

	it("RPC 오류와 잘못된 반환 값은 성공으로 취급하지 않는다", async () => {
		const { service, rpc } = makeClient();
		const databaseError = new Error("write failed");
		rpc.mockResolvedValueOnce({ data: null, error: databaseError });
		await expect(service.create(7, "생각")).rejects.toBe(databaseError);
		rpc.mockResolvedValueOnce({
			data: { memo_id: "20", highlight_id: 7, created: true, deleted_at: null },
			error: null,
		});
		await expect(service.create(7, "생각")).rejects.toThrow(
			"Invalid highlight memo response",
		);
	});

	it("중복 ID를 제거하고 100개씩 조회한 뒤 모든 연결을 합친다", async () => {
		const { service, query, from } = makeClient();
		const ids = Array.from({ length: 101 }, (_, index) => index + 1);
		query.in
			.mockResolvedValueOnce({ data: [{ memo_id: 11 }], error: null })
			.mockResolvedValueOnce({ data: [{ memo_id: 12 }], error: null });
		expect(await service.getByHighlightIds([1, ...ids])).toEqual([
			{ memo_id: 11 },
			{ memo_id: 12 },
		]);
		expect(from).toHaveBeenCalledWith("highlight_memo_source");
		expect(query.select).toHaveBeenCalledWith(
			"*, memo:memo_id(id,memo,deleted_at)",
		);
		expect(query.in.mock.calls).toEqual([
			["highlight_id", ids.slice(0, 100)],
			["highlight_id", ids.slice(100)],
		]);
	});

	it("메모 ID 조회는 같은 연결 테이블을 사용하고, 부분 조회 실패를 숨기지 않는다", async () => {
		const { service, query } = makeClient();
		const databaseError = new Error("load failed");
		query.in.mockResolvedValueOnce({ data: null, error: databaseError });
		await expect(service.getByMemoIds([20])).rejects.toBe(databaseError);
		expect(query.in).toHaveBeenCalledWith("memo_id", [20]);
	});

	it("빈 ID 목록은 데이터베이스에 접근하지 않는다", async () => {
		const { service, query } = makeClient();
		expect(await service.getByHighlightIds([])).toEqual([]);
		expect(query.in).not.toHaveBeenCalled();
	});
});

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

describe("HighlightMemoService의 API 전환 플래그", () => {
	afterEach(() => {
		API_SERVER.dataApi.highlight = false;
		vi.unstubAllGlobals();
	});

	it("플래그가 꺼져 있으면 API를 부르지 않는다", async () => {
		const fetchMock = mockFetch(200, { data: [] });
		const { service, query } = makeClient();

		await service.getByMemoIds([1]);

		expect(fetchMock).not.toHaveBeenCalled();
		expect(query.in).toHaveBeenCalled();
	});

	it("켜져 있으면 POST /highlight-memos로 저장한다", async () => {
		API_SERVER.dataApi.highlight = true;
		const result = {
			memo_id: 20,
			highlight_id: 7,
			created: true,
			deleted_at: null,
		};
		const fetchMock = mockFetch(200, { data: result });

		const created = await new HighlightMemoService(createApiClient()).create(
			7,
			"생각",
		);

		expect(created).toEqual(result);
		expect(requestAt(fetchMock)).toMatchObject({
			method: "POST",
			body: { highlightId: 7, memo: "생각" },
		});
		expect(requestAt(fetchMock).url.pathname).toBe("/highlight-memos");
	});

	it("404 highlight_not_found는 던진다", async () => {
		API_SERVER.dataApi.highlight = true;
		mockFetch(404, { error: "highlight_not_found", message: "없음" });

		await expect(
			new HighlightMemoService(createApiClient()).create(7, "생각"),
		).rejects.toMatchObject({ status: 404, code: "highlight_not_found" });
	});

	it("연결 조회는 중복을 없애고 500개씩 by-highlights·by-memos로 보낸다", async () => {
		API_SERVER.dataApi.highlight = true;
		const fetchMock = mockFetch(200, { data: [{ memo_id: 1 }] });
		const service = new HighlightMemoService(createApiClient());
		const ids = Array.from({ length: 501 }, (_, index) => index + 1);

		const links = await service.getByHighlightIds([1, ...ids]);
		await service.getByMemoIds([3]);

		expect(links).toHaveLength(2);
		expect(requestAt(fetchMock, 0).url.pathname).toBe(
			"/highlight-memos/by-highlights",
		);
		expect(requestAt(fetchMock, 0).body.ids).toHaveLength(500);
		expect(requestAt(fetchMock, 1).body.ids).toHaveLength(1);
		expect(requestAt(fetchMock, 2).url.pathname).toBe(
			"/highlight-memos/by-memos",
		);
	});

	it("연결 조회 실패는 숨기지 않고 던진다", async () => {
		API_SERVER.dataApi.highlight = true;
		mockFetch(500, { error: "internal_error", message: "실패" });

		await expect(
			new HighlightMemoService(createApiClient()).getByMemoIds([1]),
		).rejects.toBeInstanceOf(ApiRequestError);
	});
});
