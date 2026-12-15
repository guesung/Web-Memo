import { QueryClient } from "@tanstack/react-query";

vi.mock("@web-memo/env", () => ({ CONFIG: { webUrl: "https://example.com" } }));

import { describe, expect, it, vi } from "vitest";
import type { MemoSupabaseClient } from "../../../types";
import { USER_QUERY_POLICY, userQueryOptions } from "./useSupabaseUserQuery";

const createClient = (userResponse: unknown) => {
	const getUser = vi.fn().mockResolvedValue(userResponse);

	return {
		client: {
			auth: {
				getSession: vi
					.fn()
					.mockResolvedValue({ data: { session: { access_token: "jwt" } } }),
				getUser,
			},
		} as unknown as MemoSupabaseClient,
		getUser,
	};
};

const runQueryFn = (client: MemoSupabaseClient) => {
	const { queryFn } = userQueryOptions(client);
	if (typeof queryFn !== "function") throw new Error("queryFn이 없다");

	// queryFn은 컨텍스트를 읽지 않는다.
	return queryFn({} as never);
};

describe("userQueryOptions", () => {
	it("사용자가 있으면 응답을 그대로 돌려준다", async () => {
		const response = { data: { user: { id: "u1" } }, error: null };
		const { client, getUser } = createClient(response);

		await expect(runQueryFn(client)).resolves.toBe(response);
		expect(getUser).toHaveBeenCalledWith("jwt");
	});

	it("4xx 거부는 던지지 않고 값으로 돌려준다", async () => {
		const response = {
			data: { user: null },
			error: { name: "AuthApiError", message: "invalid JWT", status: 401 },
		};
		const { client } = createClient(response);

		await expect(runQueryFn(client)).resolves.toBe(response);
	});

	it.each([
		["5xx", { name: "AuthApiError", message: "boom", status: 500 }],
		["429", { name: "AuthApiError", message: "slow", status: 429 }],
		[
			"AuthRetryableFetchError",
			{ name: "AuthRetryableFetchError", message: "x", status: 0 },
		],
	])("일시 오류(%s)는 던진다", async (_label, error) => {
		const { client } = createClient({ data: { user: null }, error });

		await expect(runQueryFn(client)).rejects.toBe(error);
	});

	it("일시 오류만 최대 3회 재시도한다", () => {
		const { client } = createClient({});
		const { retry } = userQueryOptions(client);
		if (typeof retry !== "function") throw new Error("retry는 함수여야 한다");
		const transient = { name: "AuthRetryableFetchError", status: 0 };

		expect(retry(0, transient as unknown as Error)).toBe(true);
		expect(retry(2, transient as unknown as Error)).toBe(true);
		expect(retry(3, transient as unknown as Error)).toBe(false);
		expect(
			retry(0, { name: "AuthApiError", status: 401 } as unknown as Error),
		).toBe(false);
	});

	it("online 복귀 재조회는 구독자가 아니라 패널의 로그인 신호 처리가 맡는다", () => {
		const { client } = createClient({});

		expect(userQueryOptions(client).refetchOnReconnect).toBe(false);
		expect(USER_QUERY_POLICY.refetchOnReconnect).toBe(false);
	});

	it("일시 오류가 계속되면 이전 데이터를 유지한 채 오류로 끝난다", async () => {
		const queryClient = new QueryClient();
		const previous = { data: { user: { id: "u1" } }, error: null };
		const options = userQueryOptions(
			createClient({
				data: { user: null },
				error: { name: "AuthRetryableFetchError", message: "x", status: 0 },
			}).client,
		);
		queryClient.setQueryData(options.queryKey, previous);

		await expect(
			queryClient.fetchQuery({ ...options, retry: false, staleTime: 0 }),
		).rejects.toBeDefined();
		expect(queryClient.getQueryData(options.queryKey)).toBe(previous);
	});
});
