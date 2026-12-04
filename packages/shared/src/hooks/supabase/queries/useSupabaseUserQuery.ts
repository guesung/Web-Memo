import type { UserResponse } from "@supabase/supabase-js";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";
import type { MemoSupabaseClient } from "../../../types";
import { AuthService, isTransientAuthError } from "../../../utils";

import useSupabaseClientQuery from "./useSupabaseClientQuery";

const USER_QUERY_MAX_RETRY = 3;

/**
 * 사용자 쿼리를 구독하는 모든 곳이 같이 써야 하는 재시도·재조회 정책.
 *
 * @description 구독자마다 정책이 다르면 마지막으로 조회를 시작한 구독자의 옵션이 쿼리에 남아 재시도 횟수가
 * 달라진다. `online` 복귀 재조회는 사이드 패널의 `useSyncLoginStatus`가 한 번만 맡으므로, React Query가
 * 구독자마다 재조회하며 재시도 체인을 겹쳐 돌리지 않게 끈다.
 */
export const USER_QUERY_POLICY = {
	refetchOnReconnect: false,
	retry: (failureCount: number, error: Error) =>
		failureCount < USER_QUERY_MAX_RETRY && isTransientAuthError(error),
} as const;

/**
 * 로그인 사용자 조회(서버 검증 getUser)의 queryKey·queryFn을 만든다. prefetch와 훅이 같은 캐시를 쓰게 한다.
 *
 * @description 인자 없는 `auth.getUser()`는 네트워크 왕복 내내 인증 lock을 쥐어, 같은 클라이언트의
 * 다른 조회(토큰을 읽으려고 lock을 기다림)가 그 응답 뒤로 밀린다. 토큰을 먼저 읽어 `getUser(jwt)`로
 * 넘기면 서버 검증은 그대로 하면서 lock을 쥐지 않는다. 세션이 없으면 기존 경로로 떨어진다.
 *
 * 일시 오류(네트워크·5xx·429)는 로그아웃이 아니므로 값이 아니라 던져서 재시도하게 한다. 이전 사용자
 * 데이터가 있으면 React Query가 그대로 유지해 화면이 로그인으로 바뀌지 않는다. 거부(4xx)는 기존처럼
 * `{ error }` 값으로 돌려줘 로그인 화면이 된다.
 */
export const userQueryOptions = (supabaseClient: MemoSupabaseClient) =>
	queryOptions<UserResponse, Error>({
		queryFn: async () => {
			const { data } = await supabaseClient.auth.getSession();
			const accessToken = data.session?.access_token;

			const response = accessToken
				? await supabaseClient.auth.getUser(accessToken)
				: await new AuthService(supabaseClient).getUser();

			if (isTransientAuthError(response.error)) {
				throw response.error;
			}

			return response;
		},
		queryKey: QUERY_KEY.user(),
		...USER_QUERY_POLICY,
	});

export default function useSupabaseUserQuery() {
	const { data: supabaseClient, refetch: refetchSupabaseClient } =
		useSupabaseClientQuery();

	const query = useSuspenseQuery(userQueryOptions(supabaseClient));

	return {
		...query,
		user: query.data,
		refetchSupabaseClient,
	};
}
