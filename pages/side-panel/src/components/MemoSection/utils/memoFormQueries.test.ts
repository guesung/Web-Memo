import { QueryClient } from "@tanstack/react-query";
import { QUERY_KEY } from "@web-memo/shared/constants";
import type { MemoSupabaseClient } from "@web-memo/shared/types";
import { describe, expect, it, vi } from "vitest";
import { hasMemoFormQueries, memoFormQueryOptions } from "./memoFormQueries";

vi.mock("@web-memo/shared/hooks", () => ({
	supabaseClientQueryOptions: () => ({
		queryKey: ["supabaseClient"],
	}),
	userQueryOptions: () => ({ queryKey: ["user"] }),
	settingQueryOptions: () => ({ queryKey: ["setting"] }),
	categoryQueryOptions: () => ({ queryKey: ["cateogory"] }),
}));

const supabaseClient = {} as MemoSupabaseClient;

describe("memoFormQueryOptions", () => {
	it("user·setting·category 조회 순서로 묶는다", () => {
		expect(
			memoFormQueryOptions(supabaseClient).map(({ queryKey }) => queryKey),
		).toEqual([QUERY_KEY.user(), QUERY_KEY.setting(), QUERY_KEY.category()]);
	});
});

describe("hasMemoFormQueries", () => {
	const seed = (queryClient: QueryClient, keys: readonly unknown[][]) => {
		for (const key of keys) {
			queryClient.setQueryData(key, { data: key[0] });
		}
	};

	it("캐시에 supabaseClient가 없으면 false다", () => {
		const queryClient = new QueryClient();
		seed(queryClient, [
			QUERY_KEY.user(),
			QUERY_KEY.setting(),
			QUERY_KEY.category(),
		]);

		expect(hasMemoFormQueries(queryClient)).toBe(false);
	});

	it("user 캐시만 있으면 false다", () => {
		const queryClient = new QueryClient();
		seed(queryClient, [QUERY_KEY.supabaseClient(), QUERY_KEY.user()]);

		expect(hasMemoFormQueries(queryClient)).toBe(false);
	});

	it("묶음의 모든 조회가 캐시에 있으면 true다", () => {
		const queryClient = new QueryClient();
		seed(queryClient, [
			QUERY_KEY.supabaseClient(),
			QUERY_KEY.user(),
			QUERY_KEY.setting(),
			QUERY_KEY.category(),
		]);

		expect(hasMemoFormQueries(queryClient)).toBe(true);
	});
});
