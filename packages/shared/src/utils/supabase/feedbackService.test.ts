import { afterEach, describe, expect, it, vi } from "vitest";
import { API_SERVER } from "../../constants";
import type { FeedbackSupabaseClient } from "../../types";
import { ApiRequestError } from "../apiServer";
import { FeedbackService } from "./feedbackService";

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
	API_SERVER.dataApi.feedback = false;
	vi.unstubAllGlobals();
});

describe("FeedbackService의 API 전환 플래그", () => {
	it("플래그가 꺼져 있으면 Supabase에 insert한다", async () => {
		const fetchMock = mockFetch(201, { data: null });
		const insert = vi.fn(async () => ({ error: null }));
		const client = {
			from: () => ({ insert }),
		} as unknown as FeedbackSupabaseClient;

		await new FeedbackService(client).insertFeedback({ content: "hi" });

		expect(insert).toHaveBeenCalledWith({ content: "hi" });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("세션이 있으면 Bearer를 붙여 POST /feedbacks로 보낸다", async () => {
		API_SERVER.dataApi.feedback = true;
		const fetchMock = mockFetch(201, { data: null });

		const result = await new FeedbackService(
			createApiClient() as FeedbackSupabaseClient,
		).insertFeedback({ content: "hi", email: "a@b.c", source_path: "/ko" });

		expect(result).toEqual({ data: null, error: null });
		expect(requestAt(fetchMock)).toMatchObject({
			method: "POST",
			headers: { Authorization: "Bearer token-1" },
			body: { content: "hi", email: "a@b.c", source_path: "/ko" },
		});
	});

	it("세션이 없으면 Authorization 헤더를 아예 보내지 않는다", async () => {
		API_SERVER.dataApi.feedback = true;
		const fetchMock = mockFetch(201, { data: null });

		await new FeedbackService(
			createApiClient(null) as FeedbackSupabaseClient,
		).insertFeedback({ content: "hi" });

		expect(requestAt(fetchMock).headers).not.toHaveProperty("Authorization");
	});

	it("429는 던지지 않고 rate_limited 오류로 돌려준다", async () => {
		API_SERVER.dataApi.feedback = true;
		mockFetch(429, { error: "rate_limited" }, { "Retry-After": "30" });

		const { data, error } = await new FeedbackService(
			createApiClient(null) as FeedbackSupabaseClient,
		).insertFeedback({ content: "hi" });

		expect(data).toBeNull();
		expect(error).toBeInstanceOf(ApiRequestError);
		expect(error).toMatchObject({ status: 429, code: "rate_limited" });
	});
});
