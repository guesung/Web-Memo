import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";
import type { MemoSupabaseClient } from "../../../types";
import {
	type ActiveUsersStats,
	AdminService,
	type IFAdminStatsParams,
} from "../../../utils";
import useSupabaseClientQuery from "./useSupabaseClientQuery";

/** 활성 사용자 통계 조회의 queryKey·queryFn·select를 만든다. `includeAdmin`은 쿼리 키에도 들어간다. */
export const activeUsersStatsQueryOptions = (
	supabaseClient: MemoSupabaseClient,
	{ includeAdmin = false }: IFAdminStatsParams = {},
) =>
	queryOptions({
		queryFn: () =>
			new AdminService(supabaseClient).getActiveUsersStats({ includeAdmin }),
		queryKey: QUERY_KEY.activeUsersStats(includeAdmin),
		select: (response) => response.data as unknown as ActiveUsersStats,
	});

/** 대시보드 통계를 읽는다. `includeAdmin`은 쿼리 키에도 들어가 값이 바뀌면 재조회한다. */
export default function useActiveUsersStatsQuery({
	includeAdmin = false,
}: IFAdminStatsParams = {}) {
	const { data: supabaseClient } = useSupabaseClientQuery();

	const query = useSuspenseQuery(
		activeUsersStatsQueryOptions(supabaseClient, { includeAdmin }),
	);

	return {
		...query,
		stats: query.data,
	};
}
