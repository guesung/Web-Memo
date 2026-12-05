import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { QUERY_KEY } from "@web-memo/shared/constants";
import {
	supabaseClientQueryOptions,
	userQueryOptions,
} from "@web-memo/shared/hooks";
import { billingQueryKey } from "@web-memo/shared/hooks/billing";
import {
	analytics,
	type TSummaryRunSource,
} from "@web-memo/shared/modules/analytics";
import { isAbortError } from "@web-memo/shared/utils";
import { I18n } from "@web-memo/shared/utils/extension";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePageContentContext } from "../../components/PageContentProvider";
import { reportPageFeatureError } from "../../utils";
import { getAiLock } from "../../utils/aiLock";
import { AiRequestError, requestAi } from "../../utils/aiRequest";
import { applyAiFailure } from "../../utils/applyAiFailure";
import { getSummaryPrompt, processStreamingResponse } from "./util";

const reportSummaryFailure = (error: unknown, stage: string) => {
	void reportPageFeatureError({
		error,
		feature: "summary",
		operation: "generate",
		stage,
	});
};

interface UseSummaryReturn {
	isSummaryLoading: boolean;
	hasRequestedSummary: boolean;
	isAuthenticated: boolean;
	isAuthPending: boolean;
	/** 요약 요청이 로그인 필요(401)로 거절됐는지. 로그인 안내로 되돌린다 */
	isSigninRequired: boolean;
	summary: string;
	errorMessage: string;
	generateSummary: (source: TSummaryRunSource) => Promise<void>;
}

/** 서버가 알려 준 실패 사유를 요약 오류 문구로 바꾼다. 잠금·로그인은 문구 대신 전용 화면이 맡는다. */
const getFailureMessage = (failure: ReturnType<typeof applyAiFailure>) => {
	if (!failure) return I18n.get("error_get_summary");
	return failure.kind === "retryLater" ? I18n.get(failure.messageKey) : "";
};

export default function useSummary(): UseSummaryReturn {
	const [state, setState] = useState({
		pageKey: "",
		summary: "",
		errorMessage: "",
		isGenerating: false,
		hasRequestedSummary: false,
		isSigninRequired: false,
	});
	const queryClient = useQueryClient();
	const activeRequestRef = useRef<{
		pageKey: string;
		controller: AbortController;
	} | null>(null);
	const {
		pageKey,
		content,
		category,
		isLoading: isPageContentLoading,
		error: pageContentError,
	} = usePageContentContext();
	const currentPageKeyRef = useRef(pageKey);
	currentPageKeyRef.current = pageKey;
	const clientQuery = useQuery(supabaseClientQueryOptions());
	const supabaseClient = clientQuery.data;
	const userQuery = useQuery({
		queryKey: QUERY_KEY.user(),
		queryFn: supabaseClient
			? userQueryOptions(supabaseClient).queryFn
			: skipToken,
		retry: false,
	});
	const userResponse = userQuery.data;

	useEffect(() => {
		const scope = pageKey;
		setState({
			pageKey: scope,
			summary: "",
			errorMessage: "",
			isGenerating: false,
			hasRequestedSummary: false,
			isSigninRequired: false,
		});
		return () => {
			if (activeRequestRef.current?.pageKey === scope) {
				activeRequestRef.current.controller.abort();
				activeRequestRef.current = null;
			}
		};
	}, [pageKey]);

	const generateSummary = useCallback(
		async (source: TSummaryRunSource) => {
			if (
				!userResponse?.data.user ||
				!pageKey ||
				isPageContentLoading ||
				activeRequestRef.current ||
				// 서버가 거절한 한도는 풀릴 때까지 같은 요청을 다시 보내지 않는다.
				getAiLock()
			) {
				return;
			}

			if (pageContentError || !content.trim()) {
				setState({
					pageKey,
					summary: "",
					errorMessage: I18n.get("error_get_page_content"),
					isGenerating: false,
					hasRequestedSummary: false,
					isSigninRequired: false,
				});
				return;
			}

			const controller = new AbortController();
			activeRequestRef.current = { pageKey, controller };
			const isCurrentRequest = () =>
				activeRequestRef.current?.controller === controller &&
				currentPageKeyRef.current === pageKey &&
				!controller.signal.aborted;
			setState({
				pageKey,
				summary: "",
				errorMessage: "",
				isGenerating: true,
				hasRequestedSummary: true,
				isSigninRequired: false,
			});

			analytics.trackEvent({ name: "summary_run", params: { source } });
			const startedAt = Date.now();

			try {
				const messages = await getSummaryPrompt(content, category);
				if (!isCurrentRequest()) return;

				const response = await requestAi({
					path: "",
					body: { messages },
					signal: controller.signal,
					supabaseClient,
				});
				if (!isCurrentRequest()) return;

				let hasStreamError = false;

				await processStreamingResponse(
					response,
					(streamContent) => {
						if (isCurrentRequest()) {
							setState((prev) => ({
								...prev,
								summary: prev.summary + streamContent,
							}));
						}
					},
					(error, stage) => {
						if (!isCurrentRequest()) return;
						hasStreamError = true;
						reportSummaryFailure(new Error(error), stage);
						analytics.trackEvent({
							name: "summary_fail",
							params: { reason: error },
						});
						setState((prev) => ({
							...prev,
							errorMessage: I18n.get("error_get_summary"),
						}));
					},
				);

				// 스트리밍 도중 끊긴 요약은 완료로 세지 않습니다. 실행 대비 완료 비율이 곧 성공률입니다.
				if (!hasStreamError && isCurrentRequest()) {
					analytics.trackEvent({
						name: "summary_complete",
						params: { duration_msec: Date.now() - startedAt },
					});
				}
			} catch (error) {
				if (isCurrentRequest() && !isAbortError(error)) {
					const failure = applyAiFailure(error);
					if (!failure) console.error("Summary error:", error);
					analytics.trackEvent({
						name: "summary_fail",
						params: {
							reason:
								error instanceof AiRequestError
									? `http_${error.status}`
									: error instanceof Error
										? error.message
										: "unknown",
						},
					});
					// 서버가 사유를 알려 준 한도·로그인·일시 장애는 예상된 상태라 오류로 보고하지 않는다.
					if (!failure) reportSummaryFailure(error, "general");
					setState((prev) => ({
						...prev,
						isSigninRequired: failure?.kind === "signin",
						errorMessage: getFailureMessage(failure),
					}));
				}
			} finally {
				if (isCurrentRequest()) {
					activeRequestRef.current = null;
					setState((prev) => ({ ...prev, isGenerating: false }));
					// 무료 체험 남은 횟수가 바로 맞도록 구독 상태를 다시 읽는다.
					void queryClient.invalidateQueries({
						queryKey: billingQueryKey.all(),
					});
				}
			}
		},
		[
			content,
			category,
			isPageContentLoading,
			pageContentError,
			pageKey,
			queryClient,
			supabaseClient,
			userResponse,
		],
	);
	const currentState =
		state.pageKey === pageKey
			? state
			: {
					pageKey,
					summary: "",
					errorMessage: "",
					isGenerating: false,
					hasRequestedSummary: false,
					isSigninRequired: false,
				};

	return {
		isSummaryLoading: currentState.isGenerating,
		hasRequestedSummary: currentState.hasRequestedSummary,
		isAuthenticated: Boolean(userResponse?.data.user),
		isSigninRequired: currentState.isSigninRequired,
		isAuthPending:
			clientQuery.isPending || (Boolean(supabaseClient) && userQuery.isPending),
		summary: currentState.summary,
		generateSummary,
		errorMessage: currentState.errorMessage,
	};
}
