import type { UserResponse } from "@supabase/supabase-js";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";

import { supabaseClientQueryOptions } from "./supabaseClientQueryOptions";
import useMemoStoreQuery from "./useMemoStoreQuery";
import { fetchUser } from "./userQueryOptions";

/** 비로그인(기기 저장소) 상태의 사용자 조회 결과. 사용자가 없다는 것이 정상 상태다. */
const GUEST_USER_RESPONSE = { data: { user: null }, error: null } as const;

/**
 * 현재 사용자를 조회한다.
 * @description 확장에서 세션이 없어 기기 저장소를 쓰는 동안에는 던지지 않고 사용자 없음(`user.data.user === null`)을
 * 돌려준다. 서버 조회와 캐시가 섞이지 않도록 키를 따로 둔다.
 * 비로그인 분기가 저장소 선택에 기대므로 queryOptions 하나로 옮기지 않고 훅으로 둔다.
 * 비로그인이 없는 웹은 `userQueryOptions`를 직접 쓴다.
 */
export default function useSupabaseUserQuery() {
	const queryClient = useQueryClient();
	const { data: memoStore } = useMemoStoreQuery();
	const isGuest = memoStore.kind === "local";

	const query = useSuspenseQuery({
		queryKey: isGuest ? [...QUERY_KEY.user(), "guest"] : QUERY_KEY.user(),
		queryFn: async (): Promise<UserResponse | typeof GUEST_USER_RESPONSE> => {
			if (isGuest) {
				return GUEST_USER_RESPONSE;
			}

			return fetchUser(
				await queryClient.ensureQueryData(supabaseClientQueryOptions()),
			);
		},
		retry: false,
		// 기기 저장소 상태의 빈 결과는 네트워크가 필요 없다. 기본값이면 오프라인에서 Suspense가 풀리지 않는다.
		networkMode: isGuest ? "always" : "online",
	});

	return {
		...query,
		user: query.data,
	};
}
