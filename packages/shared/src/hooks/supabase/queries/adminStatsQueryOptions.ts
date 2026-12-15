import { queryOptions } from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";
import type { MemoSupabaseClient } from "../../../types";
import {
	AdminService,
	type AdminStats,
	type IFAdminStatsParams,
} from "../../../utils";

/** 대시보드 통계 조회의 queryKey·queryFn·select를 만든다. `includeAdmin`은 쿼리 키에도 들어간다. */
export const adminStatsQueryOptions = (
	supabaseClient: MemoSupabaseClient,
	{ includeAdmin = false }: IFAdminStatsParams = {},
) =>
	queryOptions({
		queryFn: () =>
			new AdminService(supabaseClient).getAdminStats({ includeAdmin }),
		queryKey: QUERY_KEY.adminStats(includeAdmin),
		select: (response) => response.data as unknown as AdminStats,
	});
