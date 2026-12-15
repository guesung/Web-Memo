import {
	type InfiniteData,
	infiniteQueryOptions,
	type QueryClient,
} from "@tanstack/react-query";
import { QUERY_KEY } from "../../constants/QueryKey";
import type {
	IFBlogArticleItem,
	IFBlogReadingCursor,
	IFBlogReadingPage,
	IFBlogSourceStatus,
	TBlogId,
	TBlogReadingSort,
} from "../../types/blogReading";
import type { MemoSupabaseClient } from "../../types/supabaseCustom";
import {
	BlogReadingError,
	getBlogReadingPage,
} from "../../utils/supabase/blogReadingService";

/** 목록 페이지 조회 인자. 첫 페이지는 커서·시점이 없고, 다음 페이지는 첫 페이지의 시점을 이어 받는다. */
export interface IFBlogReadingPageParam {
	cursor: IFBlogReadingCursor | null;
	catalogVersion: string | null;
}

/** 목록 select 결과. 불러온 페이지에 첫 페이지 기준의 요약 값을 더한다. */
export interface IFBlogReadingPageData
	extends InfiniteData<IFBlogReadingPage, IFBlogReadingPageParam> {
	/** 지금까지 불러온 모든 페이지의 행 */
	articles: IFBlogArticleItem[];
	/** 목록에 섞지 않은 새 글 수 */
	newArticleCount: number;
	/** 목록 범위 소스의 수집 상태 */
	sources: IFBlogSourceStatus[];
	/** 이 목록이 고정한 카탈로그 시점 */
	catalogVersion: string | null;
}

/**
 * 블로그 정주행 조회 재시도 여부.
 * @description 로그인 필요·잘못된 요청·구독 필요는 기다려도 바뀌지 않으므로 재시도하지 않는다.
 * 네트워크·서버 오류만 2번까지 다시 시도한다. 요약 조회도 같은 규칙을 쓴다.
 */
export const shouldRetryBlogReadingQuery = (
	failureCount: number,
	error: Error,
): boolean => {
	if (
		error instanceof BlogReadingError &&
		error.code !== "network" &&
		error.code !== "unknown"
	) {
		return false;
	}

	return failureCount < 2;
};

/**
 * 블로그 정주행 체크리스트(30개씩 무한 조회)의 queryKey·queryFn·select를 만든다.
 * @description 출처·정렬이 바뀌면 다른 캐시라 첫 페이지부터 새 스냅샷으로 시작한다. 로그인 사용자 id가 없으면
 * 조회하지 않고, 창 focus·앱 foreground 때마다 다시 검증한다(React Native는 `focusManager`에 AppState를 연결해야 한다).
 * 재조회(메모 변경 무효화·포커스·재진입) 때 첫 페이지도 캐시에 있던 `catalogVersion`을 넘겨
 * 수집으로 새 글이 들어와도 읽던 순서를 바꾸지 않는다. 새 글은 `newArticleCount`로만 알린다.
 * 새 시점으로 바꾸려면('목록 갱신') 이 옵션의 queryKey로 `resetQueries`를 불러 캐시를 비운다.
 * @example
 * const options = blogReadingPageQueryOptions({ queryClient, supabaseClient, userId, blogId: null, sort: "oldest" });
 * const pageQuery = useInfiniteQuery(options);
 * pageQuery.data?.newArticleCount;
 * await queryClient.resetQueries({ queryKey: options.queryKey, exact: true });
 */
export const blogReadingPageQueryOptions = (params: {
	queryClient: QueryClient;
	/** 앱·웹이 각자 만든 Supabase client */
	supabaseClient: MemoSupabaseClient;
	/** 로그인 사용자 id. 없으면 조회하지 않는다 */
	userId: string | null | undefined;
	/** 출처 필터. null이면 구독 전체 */
	blogId: TBlogId | null;
	sort: TBlogReadingSort;
}) =>
	infiniteQueryOptions<
		IFBlogReadingPage,
		Error,
		IFBlogReadingPageData,
		readonly unknown[],
		IFBlogReadingPageParam
	>({
		queryKey: QUERY_KEY.blogReadingPage(params.userId ?? "", {
			blogId: params.blogId,
			sort: params.sort,
		}),
		queryFn: async ({ pageParam, queryKey }) => {
			const cachedData =
				params.queryClient.getQueryData<InfiniteData<IFBlogReadingPage>>(
					queryKey,
				);
			const catalogVersion =
				pageParam.catalogVersion ??
				cachedData?.pages[0]?.catalogVersion ??
				null;

			return getBlogReadingPage({
				supabaseClient: params.supabaseClient,
				blogId: params.blogId,
				sort: params.sort,
				cursor: pageParam.cursor,
				catalogVersion,
			});
		},
		initialPageParam: { cursor: null, catalogVersion: null },
		getNextPageParam: (lastPage, allPages) => {
			if (!lastPage.nextCursor) {
				return undefined;
			}

			return {
				cursor: lastPage.nextCursor,
				catalogVersion: allPages[0]?.catalogVersion ?? lastPage.catalogVersion,
			};
		},
		select: (data) => {
			const firstPage = data.pages[0];

			return {
				...data,
				articles: data.pages.flatMap((page) => page.items),
				newArticleCount: firstPage?.newArticleCount ?? 0,
				sources: firstPage?.sources ?? [],
				catalogVersion: firstPage?.catalogVersion ?? null,
			};
		},
		enabled: Boolean(params.userId),
		refetchOnWindowFocus: "always",
		staleTime: 0,
		retry: shouldRetryBlogReadingQuery,
	});
