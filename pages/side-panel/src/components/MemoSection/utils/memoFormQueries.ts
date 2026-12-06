import type { QueryClient } from "@tanstack/react-query";
import {
	categoryQueryOptions,
	settingQueryOptions,
	supabaseClientQueryOptions,
	userQueryOptions,
} from "@web-memo/shared/hooks";
import type { MemoSupabaseClient } from "@web-memo/shared/types";

/**
 * 메모 폼이 Suspense로 기다리는 조회(user·setting·category)를 한 묶음으로 만든다.
 * @description 미리 조회(prefetch)와 준비 판정(`hasMemoFormQueries`)이 같은 배열을 보게 해,
 * 폼이 읽는 조회가 늘거나 줄어도 두 곳이 어긋나지 않게 한다.
 */
export const memoFormQueryOptions = (supabaseClient: MemoSupabaseClient) =>
	[
		userQueryOptions(supabaseClient),
		settingQueryOptions(supabaseClient),
		categoryQueryOptions(supabaseClient),
	] as const;

/**
 * 폼이 읽는 조회를 미리 받아 캐시에 채운다.
 * @description 옵션마다 데이터·키 타입이 달라 배열을 `map`으로 넘기면 `prefetchQuery`의 타입 추론이 깨진다.
 * 그래서 튜플을 구조 분해해 하나씩 넘긴다. 조회를 늘리면 여기도 함께 늘려야 한다.
 */
export const prefetchMemoFormQueries = (
	queryClient: QueryClient,
	supabaseClient: MemoSupabaseClient,
) => {
	const [user, setting, category] = memoFormQueryOptions(supabaseClient);

	return Promise.all([
		queryClient.prefetchQuery(user),
		queryClient.prefetchQuery(setting),
		queryClient.prefetchQuery(category),
	]);
};

/** 폼이 읽는 조회가 모두 캐시에 있어 Suspense 대체 화면 없이 열 수 있는지 본다. */
export const hasMemoFormQueries = (queryClient: QueryClient) => {
	const supabaseClient = queryClient.getQueryData(
		supabaseClientQueryOptions().queryKey,
	);
	if (!supabaseClient) {
		return false;
	}

	return memoFormQueryOptions(supabaseClient).every(
		({ queryKey }) => queryClient.getQueryData(queryKey) !== undefined,
	);
};
