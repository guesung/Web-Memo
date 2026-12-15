import type { Language } from "@src/modules/i18n";
import useTranslation from "@src/modules/i18n/util.client";
import {
	useInfiniteQuery,
	useQuery,
	useQueryClient,
	useSuspenseQuery,
} from "@tanstack/react-query";
import { BLOG_READING_PAGE_SIZE, isFeedBlog } from "@web-memo/shared/constants";
import {
	blogReadingPageQueryOptions,
	blogReadingSummaryQueryOptions,
	supabaseClientQueryOptions,
	useBlogSubscriptionMutation,
	useBlogSyncRequestMutation,
	useMemoPostMutation,
	userQueryOptions,
} from "@web-memo/shared/hooks";
import { analytics } from "@web-memo/shared/modules/analytics";
import { useSearchParams } from "@web-memo/shared/modules/search-params";
import type {
	IFBlogArticleItem,
	IFBlogSyncRequestResult,
	TBlogId,
	TBlogReadingSort,
} from "@web-memo/shared/types";
import { BlogReadingError } from "@web-memo/shared/utils";
import { toast } from "@web-memo/ui";
import { useState } from "react";
import { formatBlogDateTime, getBlogScopeTotals } from "../_utils";

/**
 * 블로그 정주행 화면의 서버 상태·필터·쪽 이동·메모 열기를 한곳에서 다룬다.
 * @description 쪽 이동은 무한 조회가 쌓은 페이지 배열을 인덱스로 짚는다. 필터·정렬이 바뀌면 다른 캐시라 첫 쪽으로 돌아간다.
 * 긱뉴스 필터로 바꿀 때는 최신순으로 시작한다. 완료 표시는 서버 응답 그대로이며, 저장하지 않은 초안으로 완료를 앞당기지 않는다.
 */
export const useBlogReading = (lng: Language) => {
	const { t } = useTranslation(lng);
	const queryClient = useQueryClient();
	const { data: supabaseClient } = useSuspenseQuery(
		supabaseClientQueryOptions(),
	);
	const { data: user } = useSuspenseQuery(userQueryOptions(supabaseClient));
	const userId = user.data.user?.id ?? null;

	const [blogFilter, setBlogFilter] = useState<TBlogId | null>(null);
	const [sort, setSort] = useState<TBlogReadingSort>("oldest");
	const [pageIndex, setPageIndex] = useState(0);
	const [isDialogOpen, setIsDialogOpen] = useState(false);

	const summaryQuery = useQuery(
		blogReadingSummaryQueryOptions({ supabaseClient, userId }),
	);
	const summarySources = summaryQuery.data?.sources ?? [];
	const subscribedBlogIds = summarySources.map((source) => source.blogId);
	// 구독을 해제한 블로그가 필터로 남아 있으면 전체로 되돌린다.
	const activeBlogFilter =
		blogFilter !== null && subscribedBlogIds.includes(blogFilter)
			? blogFilter
			: null;

	const pageQueryOptions = blogReadingPageQueryOptions({
		queryClient,
		supabaseClient,
		userId,
		blogId: activeBlogFilter,
		sort,
	});
	const pageQuery = useInfiniteQuery(pageQueryOptions);
	const pageSources = pageQuery.data?.sources ?? [];
	const subscriptionMutation = useBlogSubscriptionMutation({
		supabaseClient,
		userId,
	});
	const syncRequestMutation = useBlogSyncRequestMutation({
		supabaseClient,
		userId,
	});
	const memoPostMutation = useMemoPostMutation();
	const searchParams = useSearchParams();

	const loadedPages = pageQuery.data?.pages ?? [];
	const safePageIndex = Math.min(
		pageIndex,
		Math.max(loadedPages.length - 1, 0),
	);
	const currentItems = loadedPages[safePageIndex]?.items ?? [];
	const rangeFrom = safePageIndex * BLOG_READING_PAGE_SIZE + 1;
	const totals = getBlogScopeTotals({
		pageSources,
		summarySources,
		blogId: activeBlogFilter,
	});
	const pageError = pageQuery.error;
	const isOffline =
		pageError instanceof BlogReadingError && pageError.code === "network";
	const isUnauthenticated =
		!userId ||
		(summaryQuery.error instanceof BlogReadingError &&
			summaryQuery.error.code === "unauthenticated");

	const openMemoDialog = (memoId: number) => {
		searchParams.set("id", String(memoId));
		history.pushState({ openedMemoId: memoId }, "", searchParams.getUrl());
	};

	const getSyncToastTitle = (result: IFBlogSyncRequestResult): string => {
		if (result.status === "running") {
			return t("blogs.sync.running");
		}

		if (result.status === "throttled") {
			return result.nextRequestAt
				? t("blogs.sync.throttledAt", {
						time: formatBlogDateTime({ isoString: result.nextRequestAt, lng }),
						interpolation: { escapeValue: false },
					})
				: t("blogs.sync.throttled");
		}

		return t("blogs.sync.queued");
	};

	const handleSortChange = (nextSort: TBlogReadingSort) => {
		setSort(nextSort);
		setPageIndex(0);
		analytics.trackEvent({
			name: "blog_reading_sort_change",
			params: { sort: nextSort },
		});
	};

	const handleBlogFilterClick = (nextBlogFilter: TBlogId | null) => {
		setBlogFilter(nextBlogFilter);
		setPageIndex(0);

		// 피드는 최근 글이 중요해 최신순으로 시작한다. 다른 필터는 정렬을 그대로 둔다.
		if (nextBlogFilter !== null && isFeedBlog(nextBlogFilter)) {
			setSort("newest");
		}
		analytics.trackEvent({
			name: "blog_source_filter_change",
			params: { is_all: nextBlogFilter === null },
		});
	};

	const handlePrevClick = () => {
		if (safePageIndex === 0) {
			return;
		}

		setPageIndex(safePageIndex - 1);
		analytics.trackEvent({
			name: "blog_reading_page_move",
			params: { direction: "prev", page_number: safePageIndex, sort },
		});
	};

	const trackNextPageMove = () => {
		analytics.trackEvent({
			name: "blog_reading_page_move",
			params: { direction: "next", page_number: safePageIndex + 2, sort },
		});
	};

	const handleNextClick = async () => {
		if (safePageIndex < loadedPages.length - 1) {
			setPageIndex(safePageIndex + 1);
			trackNextPageMove();

			return;
		}

		const result = await pageQuery.fetchNextPage();

		if (!result.isError) {
			setPageIndex(safePageIndex + 1);
			trackNextPageMove();
		}
	};

	/** 지금 스냅샷을 버리고 새 카탈로그 시점으로 첫 페이지부터 다시 읽는다('목록 갱신'). */
	const handleCatalogRefreshClick = async () => {
		await queryClient.resetQueries({
			queryKey: pageQueryOptions.queryKey,
			exact: true,
		});
		setPageIndex(0);
	};

	const handleReloadClick = () => {
		void pageQuery.refetch();
		void summaryQuery.refetch();
	};

	const handleResumeClick = (blogId: TBlogId) => {
		syncRequestMutation.mutate(
			{ blogId },
			{
				onSuccess: (result) => {
					analytics.trackEvent({
						name: "blog_sync_resume_request",
						params: { blog_id: blogId, result: result.status },
					});
					toast({ title: getSyncToastTitle(result) });
				},
				onError: () => toast({ title: t("blogs.sync.failed") }),
			},
		);
	};

	const handleSubscriptionClick = (params: {
		blogId: TBlogId;
		active: boolean;
	}) => {
		subscriptionMutation.mutate(params, {
			onSuccess: () =>
				analytics.trackEvent({
					name: "blog_subscription_change",
					params: { blog_id: params.blogId, active: params.active },
				}),
			onError: () => toast({ title: t("blogs.dialog.failed") }),
		});
	};

	const handleArticleOpenClick = (article: IFBlogArticleItem) => {
		analytics.trackEvent({
			name: "blog_article_open",
			params: { blog_id: article.blogId, sort },
		});
	};

	const handleMemoClick = (article: IFBlogArticleItem) => {
		if (article.memoId !== null) {
			analytics.trackEvent({
				name: "blog_article_memo_click",
				params: { blog_id: article.blogId, action: "view" },
			});
			openMemoDialog(article.memoId);

			return;
		}

		// 웹에는 메모 작성 화면이 따로 없어 빈 메모를 만든 뒤 기존 MemoDialog로 채운다.
		// 내용이 비어 있는 동안은 완료가 아니다.
		memoPostMutation.mutate(
			{ url: article.url, title: article.title, memo: "" },
			{
				onSuccess: (result) => {
					const createdMemoId = result.data?.[0]?.id;

					if (createdMemoId !== undefined) {
						analytics.trackEvent({
							name: "blog_article_memo_click",
							params: { blog_id: article.blogId, action: "create" },
						});
						openMemoDialog(createdMemoId);
					}
				},
				onError: () => toast({ title: t("blogs.list.memoCreateFailed") }),
			},
		);
	};

	return {
		summaryQuery,
		pageQuery,
		summarySources,
		subscribedBlogIds,
		activeBlogFilter,
		sort,
		isDialogOpen,
		setIsDialogOpen,
		currentItems,
		pageNumber: safePageIndex + 1,
		rangeFrom,
		rangeTo: rangeFrom + currentItems.length - 1,
		hasNextPage:
			safePageIndex < loadedPages.length - 1 || Boolean(pageQuery.hasNextPage),
		totals,
		isOffline,
		isUnauthenticated,
		isRefreshFailed:
			pageSources.some((source) => source.phase === "refresh_failed") ||
			(pageQuery.isRefetchError && !isOffline),
		isSubscriptionChanging: subscriptionMutation.isPending,
		pendingSyncBlogId: syncRequestMutation.isPending
			? (syncRequestMutation.variables?.blogId ?? null)
			: null,
		pendingMemoUrl: memoPostMutation.isPending
			? (memoPostMutation.variables?.url ?? null)
			: null,
		handleSortChange,
		handleBlogFilterClick,
		handlePrevClick,
		handleNextClick,
		handleCatalogRefreshClick,
		handleReloadClick,
		handleResumeClick,
		handleSubscriptionClick,
		handleMemoClick,
		handleArticleOpenClick,
	};
};
