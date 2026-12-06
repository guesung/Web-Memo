import { describe, expect, it, vi } from "vitest";
import { QUERY_KEY } from "../../../constants";
import type { MemoSupabaseClient } from "../../../types";
import { activeUsersStatsQueryOptions } from "./useActiveUsersStatsQuery";
import { adminStatsQueryOptions } from "./useAdminStatsQuery";
import { adminUsersQueryOptions } from "./useAdminUsersQuery";
import { userGrowthQueryOptions } from "./useUserGrowthQuery";

vi.mock("./useSupabaseClientQuery", () => ({ default: vi.fn() }));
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
