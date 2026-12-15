import { queryOptions } from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";
import type { MemoSupabaseClient } from "../../../types";
import {
	AdminService,
	type AdminUsersResponse,
	type GetAdminUsersParams,
} from "../../../utils";

/**
 * 관리자 사용자 목록 조회의 queryKey·queryFn·select를 만든다. 검색어마다 별도 캐시다.
 * @description select는 응답이 비어도 빈 목록과 0을 돌려준다.
 */
export const adminUsersQueryOptions = (
	supabaseClient: MemoSupabaseClient,
	params: GetAdminUsersParams = {},
) =>
	queryOptions({
		queryFn: () => new AdminService(supabaseClient).getUsers(params),
		queryKey: QUERY_KEY.adminUsers(params.searchQuery),
		select: (response) => {
			const data = response.data as unknown as AdminUsersResponse | null;

			return {
				users: data?.users ?? [],
				totalCount: data?.totalCount ?? 0,
			};
		},
	});
