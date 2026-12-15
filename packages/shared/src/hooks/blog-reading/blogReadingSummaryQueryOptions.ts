import { queryOptions } from "@tanstack/react-query";
import { QUERY_KEY } from "../../constants/QueryKey";
import type { MemoSupabaseClient } from "../../types/supabaseCustom";
import { getBlogReadingSummary } from "../../utils/supabase/blogReadingService";
import { shouldRetryBlogReadingQuery } from "./blogReadingPageQueryOptions";

/**
 * 구독별 수집 글 수·메모 완료 수·수집 상태 조회의 queryKey·queryFn을 만든다.
 * @description 구독 목록(구독 없음 판단)·진입 카드·소스별 상태 문구에 쓴다. 부분 수집 소스의 `total`은 null이다.
 * 로그인 사용자 id가 없으면 조회하지 않고, 창 focus·앱 foreground 때마다 다시 검증한다
 * (React Native는 `focusManager`에 AppState를 연결해야 한다).
 * 메모 변경 때 `["memos"]` 접두사 무효화로 완료 수가 갱신된다.
 */
export const blogReadingSummaryQueryOptions = (params: {
	supabaseClient: MemoSupabaseClient;
	/** 로그인 사용자 id. 없으면 조회하지 않는다 */
	userId: string | null | undefined;
}) =>
	queryOptions({
		queryKey: QUERY_KEY.blogReadingSummary(params.userId ?? ""),
		queryFn: () =>
			getBlogReadingSummary({ supabaseClient: params.supabaseClient }),
		enabled: Boolean(params.userId),
		refetchOnWindowFocus: "always",
		staleTime: 0,
		retry: shouldRetryBlogReadingQuery,
	});
