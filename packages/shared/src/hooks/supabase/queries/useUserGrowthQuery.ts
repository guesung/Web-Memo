import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";
import type { MemoSupabaseClient } from "../../../types";
import { AdminService, type UserGrowthData } from "../../../utils";
import useSupabaseClientQuery from "./useSupabaseClientQuery";

/** 사용자 증가 추이 훅 인자 */
interface IFUserGrowthQueryParams {
	days?: number;
	includeAdmin?: boolean;
}

/** 사용자 증가 추이 조회의 queryKey·queryFn·select를 만든다. `includeAdmin`은 쿼리 키에도 들어간다. */
export const userGrowthQueryOptions = (
	supabaseClient: MemoSupabaseClient,
	{ days = 30, includeAdmin = false }: IFUserGrowthQueryParams = {},
) =>
	queryOptions({
		queryFn: () =>
			new AdminService(supabaseClient).getUserGrowth({
				daysAgo: days,
				includeAdmin,
			}),
		queryKey: QUERY_KEY.userGrowth(days, includeAdmin),
		select: (response) => (response.data as unknown as UserGrowthData[]) ?? [],
	});

/** 사용자 증가 추이를 읽는다. `includeAdmin`은 쿼리 키에도 들어가 값이 바뀌면 재조회한다. */
export default function useUserGrowthQuery({
	days = 30,
	includeAdmin = false,
}: IFUserGrowthQueryParams = {}) {
	const { data: supabaseClient } = useSupabaseClientQuery();

	const query = useSuspenseQuery(
		userGrowthQueryOptions(supabaseClient, { days, includeAdmin }),
	);

	return {
		...query,
		growthData: query.data,
	};
}
