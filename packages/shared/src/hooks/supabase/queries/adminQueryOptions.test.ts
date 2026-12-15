import { describe, expect, it, vi } from "vitest";
import { QUERY_KEY } from "../../../constants";
import type { MemoSupabaseClient } from "../../../types";
import { activeUsersStatsQueryOptions } from "./activeUsersStatsQueryOptions";
import { adminStatsQueryOptions } from "./adminStatsQueryOptions";
import { adminUsersQueryOptions } from "./adminUsersQueryOptions";
import { userGrowthQueryOptions } from "./userGrowthQueryOptions";

vi.mock("../../../utils", () => ({ AdminService: class {} }));

const supabaseClient = {} as MemoSupabaseClient;

describe("관리자 통계 queryOptions", () => {
	it("queryKey가 기존 QUERY_KEY와 같다", () => {
		expect(adminStatsQueryOptions(supabaseClient).queryKey).toEqual(
			QUERY_KEY.adminStats(false),
		);
		expect(
			adminStatsQueryOptions(supabaseClient, { includeAdmin: true }).queryKey,
		).toEqual(QUERY_KEY.adminStats(true));
		expect(
			activeUsersStatsQueryOptions(supabaseClient, { includeAdmin: true })
				.queryKey,
		).toEqual(QUERY_KEY.activeUsersStats(true));
		expect(userGrowthQueryOptions(supabaseClient).queryKey).toEqual(
			QUERY_KEY.userGrowth(30, false),
		);
		expect(
			userGrowthQueryOptions(supabaseClient, { days: 7, includeAdmin: true })
				.queryKey,
		).toEqual(QUERY_KEY.userGrowth(7, true));
		expect(
			adminUsersQueryOptions(supabaseClient, { searchQuery: "kim" }).queryKey,
		).toEqual(QUERY_KEY.adminUsers("kim"));
	});
});

describe("관리자 사용자 목록 select", () => {
	const select = adminUsersQueryOptions(supabaseClient).select;
	type TResponse = Parameters<NonNullable<typeof select>>[0];

	it("응답에서 사용자 목록과 전체 수를 꺼낸다", () => {
		const users = [{ id: "user-1" }];
		const response = {
			data: { users, totalCount: 12 },
		} as unknown as TResponse;

		expect(select?.(response)).toEqual({ users, totalCount: 12 });
	});

	it("응답이 비면 빈 목록과 0을 돌려준다", () => {
		const response = { data: null } as unknown as TResponse;

		expect(select?.(response)).toEqual({ users: [], totalCount: 0 });
	});
});
