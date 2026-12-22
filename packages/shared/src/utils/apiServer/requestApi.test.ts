import { afterEach, describe, expect, it, vi } from "vitest";
import { API_SERVER } from "../../constants";
import { isLoggedOutError } from "../errorReporter";
import {
	ApiRequestError,
	ApiSessionMissingError,
	requestApi,
} from "./requestApi";

const createClient = (accessToken: string | null = "token-1") =>
	({
		auth: {
			getSession: vi.fn(async () => ({
				data: { session: accessToken ? { access_token: accessToken } : null },
				error: null,
			})),
		},
	}) as never;

const mockFetch = (status: number, body: unknown) => {
	const fetchMock = vi.fn(
		async () =>
			new Response(body === undefined ? null : JSON.stringify(body), {
				status,
			}),
	);
	vi.stubGlobal("fetch", fetchMock);
	return fetchMock;
};

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("requestApi", () => {
	it("세션의 액세스 토큰을 Bearer로 보내고 JSON 응답을 돌려준다", async () => {
		const fetchMock = mockFetch(200, { data: [1], count: 1 });

		const result = await requestApi(createClient(), "/memos");

		expect(result).toEqual({ data: [1], count: 1 });
		expect(fetchMock).toHaveBeenCalledWith(`${API_SERVER.url}/memos`, {
			method: "GET",
			headers: { Authorization: "Bearer token-1" },
			body: undefined,
		});
	});

	it("쿼리는 undefined·null을 빼고 직렬화하며 값은 인코딩한다", async () => {
		const fetchMock = mockFetch(200, {});

		await requestApi(createClient(), "/memos", {
			query: {
				limit: 20,
				isWish: false,
				category: undefined,
				domain: null,
				searchQuery: "a b&c",
				cursorValue: "2026-09-23T01:02:03.123456+00:00",
			},
		});

		const [url] = fetchMock.mock.calls[0] as unknown as [string];
		expect(url).toBe(
			`${API_SERVER.url}/memos?limit=20&isWish=false&searchQuery=a+b%26c&cursorValue=2026-09-23T01%3A02%3A03.123456%2B00%3A00`,
		);
	});

	it("본문이 있으면 JSON으로 보내고 Content-Type을 붙인다", async () => {
		const fetchMock = mockFetch(200, { status: "ok" });

		await requestApi(createClient(), "/weekly-report/test-send", {
			method: "POST",
			body: {},
		});

		expect(fetchMock).toHaveBeenCalledWith(
			`${API_SERVER.url}/weekly-report/test-send`,
			{
				method: "POST",
				headers: {
					Authorization: "Bearer token-1",
					"Content-Type": "application/json",
				},
				body: "{}",
			},
		);
	});

	it("2xx가 아니면 상태 코드와 { error, message }를 담은 ApiRequestError를 던진다", async () => {
		mockFetch(400, { error: "invalid_query", message: "limit이 잘못됨" });

		const error = await requestApi(createClient(), "/memos").catch(
			(caught) => caught,
		);

		expect(error).toBeInstanceOf(ApiRequestError);
		expect(error).toMatchObject({
			status: 400,
			code: "invalid_query",
			message: "limit이 잘못됨",
		});
	});

	it("JSON이 아닌 오류 응답도 상태 코드를 담아 던진다", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response("Bad Gateway", { status: 502 })),
		);

		const error = await requestApi(createClient(), "/memos").catch(
			(caught) => caught,
		);

		expect(error).toMatchObject({ status: 502, code: null });
	});

	it("세션이 없으면 요청 없이 로그아웃 오류로 던진다", async () => {
		const fetchMock = mockFetch(200, {});

		const error = await requestApi(createClient(null), "/memos").catch(
			(caught) => caught,
		);

		expect(error).toBeInstanceOf(ApiSessionMissingError);
		expect(isLoggedOutError(error)).toBe(true);
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
