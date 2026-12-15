import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";
import type { MemoSupabaseClient } from "../../../types";
import {
	AdminService,
	type AdminUsersResponse,
	type GetAdminUsersParams,
} from "../../../utils";
import useSupabaseClientQuery from "./useSupabaseClientQuery";

/** 관리자 사용자 목록 조회의 queryKey·queryFn·select를 만든다. 검색어마다 별도 캐시다. */
export const adminUsersQueryOptions = (
	supabaseClient: MemoSupabaseClient,
	params: GetAdminUsersParams = {},
) =>
	queryOptions({
		queryFn: () => new AdminService(supabaseClient).getUsers(params),
		queryKey: QUERY_KEY.adminUsers(params.searchQuery),
		select: (response) => response.data as unknown as AdminUsersResponse,
	});

export default function useAdminUsersQuery(params: GetAdminUsersParams = {}) {
	const { data: supabaseClient } = useSupabaseClientQuery();

	const query = useSuspenseQuery(
		adminUsersQueryOptions(supabaseClient, params),
	);

	return {
		...query,
		users: query.data?.users ?? [],
		totalCount: query.data?.totalCount ?? 0,
	};
}
