import * as Sentry from "@sentry/react";
import type { MemoInput } from "@src/types/Input";
import { useQuery } from "@tanstack/react-query";
import { tabQueryOptions, useCategoryQuery } from "@web-memo/shared/hooks";
import {
	analytics,
	type TCategoryChangeSource,
	type TCategorySuggestionTrigger,
} from "@web-memo/shared/modules/analytics";
import { getTabInfo, I18n } from "@web-memo/shared/utils/extension";
import { normalizeUrl } from "@web-memo/shared/utils/url";
import { toast } from "@web-memo/ui";
import { useEffect, useRef, useState } from "react";
import { useFormContext } from "react-hook-form";
import { getAiLock } from "../../../../../utils/aiLock";
import { applyAiFailure } from "../../../../../utils/applyAiFailure";
import {
	type IFCategorySuggestion,
	requestCategorySuggestion,
} from "./requestCategorySuggestion";

/** 저장된 메모에 대한 카테고리 추천과 수락·거절 상태를 관리합니다. */
export const useCategorySuggestion = ({
	currentCategoryId,
	currentMemoId,
	firstSavedMemoId,
	isEnabled = true,
	isFirstSavedMemoReady,
	siblingCategoryId,
	onCategorySelect,
	onAiCategoryApplied,
}: IFUseCategorySuggestionProps) => {
	const [isLoading, setIsLoading] = useState(false);
	const [suggestion, setSuggestion] = useState<IFCategorySuggestion | null>(
		null,
	);
	const [isAccepting, setIsAccepting] = useState(false);
	const isAcceptingRef = useRef(false);
	const { getValues } = useFormContext<MemoInput>();
	const { categories } = useCategoryQuery();
	const { data: tab } = useQuery(tabQueryOptions());
	const abortControllerRef = useRef<AbortController | null>(null);
	const requestSequenceRef = useRef(0);
	const dismissedUrlsRef = useRef(new Set<string>());
	const failedUrlsRef = useRef(new Set<string>());
	// 한 번 유효한 추천을 받지 못한 메모는 입력이 이어져도 다시 요청하지 않는다.
	const failedMemoIdsRef = useRef(new Set<number>());
	const currentUrlRef = useRef<string | null>(null);
	const suggestionMemoIdRef = useRef<number | null>(null);
	const firstSuggestedMemoIdRef = useRef<number | null>(null);
	const currentMemoIdRef = useRef(currentMemoId);
	currentMemoIdRef.current = currentMemoId;
	const suggestionRef = useRef<IFCategorySuggestion | null>(null);
	const dismissSuggestion = () => {
		const activeSuggestion = suggestionRef.current;
		if (!activeSuggestion) {
			return;
		}
		if (currentUrlRef.current) {
			dismissedUrlsRef.current.add(currentUrlRef.current);
		}
		analytics.trackEvent({
			name: "category_suggestion_dismiss",
			params: { source: activeSuggestion.source, is_new_category: false },
		});
		suggestionRef.current = null;
		setSuggestion(null);
	};
	const previousTabUrlRef = useRef(tab?.url);
	const previousMemoIdRef = useRef(currentMemoId);
	const acceptSuggestion = async (trigger: TCategorySuggestionTrigger) => {
		const activeSuggestion = suggestionRef.current;
		const isAlreadyAssigned = Boolean(getValues("categoryId"));
		if (!activeSuggestion || isAcceptingRef.current || isAlreadyAssigned) {
			return;
		}
		const activeUrl = currentUrlRef.current;
		const activeMemoId = suggestionMemoIdRef.current;
		isAcceptingRef.current = true;
		setIsAccepting(true);
		try {
			const currentTab = await getTabInfo();
			if (
				currentTab.url !== activeUrl ||
				currentMemoIdRef.current !== activeMemoId ||
				getValues("categoryId") ||
				suggestionRef.current !== activeSuggestion
			) {
				suggestionRef.current = null;
				setSuggestion(null);
				return;
			}
			onCategorySelect(activeSuggestion.existingCategoryId, "ai");
			if (activeSuggestion.source === "jev") {
				onAiCategoryApplied?.(
					activeSuggestion.existingCategoryId,
					activeSuggestion.categoryName,
				);
			}
			analytics.trackEvent({
				name: "category_suggestion_apply",
				params: {
					source: activeSuggestion.source,
					is_new_category: false,
					trigger,
				},
			});
			suggestionRef.current = null;
			setSuggestion(null);
		} catch (error) {
			Sentry.captureException(error);
			toast({ title: I18n.get("category_suggestion_apply_failed") });
		} finally {
			isAcceptingRef.current = false;
			setIsAccepting(false);
		}
	};
	const markMemoFailed = (memoId: number | null) => {
		if (memoId !== null) {
			failedMemoIdsRef.current.add(memoId);
		}
	};
	const triggerSuggestion = async (memoText: string) => {
		if (
			!isEnabled ||
			currentCategoryId ||
			suggestionRef.current ||
			isLoading ||
			!categories?.length
		) {
			return;
		}
		const siblingSuggestion = getSiblingSuggestion(
			siblingCategoryId,
			categories,
		);
		const requestedMemoId = currentMemoIdRef.current;
		// 형제 메모 제안은 OpenAI를 부르지 않으므로 이전 추천 실패와 무관하게 보여 준다.
		if (
			!siblingSuggestion &&
			requestedMemoId !== null &&
			failedMemoIdsRef.current.has(requestedMemoId)
		) {
			return;
		}
		// 서버가 거절한 한도는 풀릴 때까지 AI 요청을 보내지 않는다. 메모 저장과는 무관하다.
		if (!siblingSuggestion && getAiLock()) {
			return;
		}
		firstSuggestedMemoIdRef.current = requestedMemoId;
		const requestSequence = ++requestSequenceRef.current;
		let requestedUrl: string | null = null;
		try {
			const tabInfo = await getTabInfo();
			if (
				!tabInfo.url ||
				dismissedUrlsRef.current.has(tabInfo.url) ||
				(!siblingSuggestion && failedUrlsRef.current.has(tabInfo.url))
			) {
				return;
			}
			requestedUrl = tabInfo.url;
			const isRequestOutdated = async () => {
				const latestTab = await getTabInfo();
				return (
					requestSequence !== requestSequenceRef.current ||
					latestTab.url !== tabInfo.url ||
					// getTabInfo는 정규화한 URL을 준다. 탭 쿼리 값도 같은 규칙으로 맞춰야 해시·추적 파라미터가 있는 페이지의 응답을 버리지 않는다.
					!tab?.url ||
					normalizeUrl(tab.url) !== tabInfo.url ||
					currentMemoIdRef.current !== requestedMemoId ||
					Boolean(getValues("categoryId")) ||
					dismissedUrlsRef.current.has(tabInfo.url)
				);
			};
			currentUrlRef.current = tabInfo.url;
			// 같은 페이지 다른 메모에 카테고리가 있으면 OpenAI를 부르지 않고 그 카테고리를 제안한다.
			if (siblingSuggestion) {
				if (await isRequestOutdated()) {
					return;
				}
				analytics.trackEvent({
					name: "category_suggestion_show",
					params: { source: siblingSuggestion.source, is_new_category: false },
				});
				suggestionRef.current = siblingSuggestion;
				suggestionMemoIdRef.current = currentMemoIdRef.current;
				setSuggestion(siblingSuggestion);
				return;
			}
			abortControllerRef.current?.abort();
			const abortController = new AbortController();
			abortControllerRef.current = abortController;
			setIsLoading(true);
			const result = await requestCategorySuggestion({
				pageTitle: tabInfo.title || "",
				pageUrl: tabInfo.url,
				memoText,
				existingCategories: categories,
				abortController,
			});
			if (await isRequestOutdated()) {
				return;
			}
			if (
				!result ||
				result.source !== "jev" ||
				!result.isExisting ||
				!result.existingCategoryId ||
				!categories?.some(
					(category) => category.id === result.existingCategoryId,
				)
			) {
				failedUrlsRef.current.add(tabInfo.url);
				markMemoFailed(requestedMemoId);
				return;
			}
			analytics.trackEvent({
				name: "category_suggestion_show",
				params: { source: "jev", is_new_category: false },
			});
			suggestionRef.current = result;
			suggestionMemoIdRef.current = currentMemoIdRef.current;
			setSuggestion(result);
		} catch (error) {
			if (!(error instanceof Error && error.name === "AbortError")) {
				// 한도·로그인·일시 장애는 예상된 상태라 오류로 보고하지 않고 조용히 건너뛴다.
				const failure = applyAiFailure(error);
				if (!failure) Sentry.captureException(error);
				// 잠금은 메모 탓이 아니므로 실패로 기록하지 않아, 풀린 뒤 같은 메모에서 다시 시도할 수 있다.
				if (
					failure?.kind !== "locked" &&
					requestedUrl &&
					requestSequence === requestSequenceRef.current
				) {
					failedUrlsRef.current.add(requestedUrl);
					markMemoFailed(requestedMemoId);
				}
			}
		} finally {
			if (requestSequence === requestSequenceRef.current) {
				setIsLoading(false);
			}
		}
	};
	const triggerSuggestionRef = useRef(triggerSuggestion);
	triggerSuggestionRef.current = triggerSuggestion;
	useEffect(() => {
		if (previousTabUrlRef.current === tab?.url) {
			return;
		}
		previousTabUrlRef.current = tab?.url;
		requestSequenceRef.current += 1;
		abortControllerRef.current?.abort();
		suggestionRef.current = null;
		currentUrlRef.current = null;
		setSuggestion(null);
		setIsLoading(false);
	}, [tab?.url]);
	useEffect(() => {
		if (previousMemoIdRef.current === currentMemoId) {
			return;
		}
		previousMemoIdRef.current = currentMemoId;
		requestSequenceRef.current += 1;
		abortControllerRef.current?.abort();
		suggestionRef.current = null;
		suggestionMemoIdRef.current = null;
		setSuggestion(null);
		setIsLoading(false);
	}, [currentMemoId]);
	useEffect(() => {
		if (
			!isEnabled ||
			firstSavedMemoId === null ||
			currentMemoId !== firstSavedMemoId ||
			firstSuggestedMemoIdRef.current === firstSavedMemoId ||
			!isFirstSavedMemoReady ||
			currentCategoryId ||
			isLoading ||
			suggestion ||
			!categories?.length
		) {
			return;
		}

		const memoText = getValues("memo");
		if (memoText?.trim()) {
			void triggerSuggestionRef.current(memoText);
		}
	}, [
		firstSavedMemoId,
		currentMemoId,
		isEnabled,
		isFirstSavedMemoReady,
		currentCategoryId,
		isLoading,
		suggestion,
		categories?.length,
		getValues,
	]);
	useEffect(() => {
		return () => {
			requestSequenceRef.current += 1;
			abortControllerRef.current?.abort();
		};
	}, []);
	useEffect(() => {
		if (currentCategoryId) {
			suggestionRef.current = null;
			setSuggestion(null);
		}
	}, [currentCategoryId]);
	return {
		isLoading,
		suggestion,
		isAccepting,
		triggerSuggestion,
		acceptSuggestion,
		dismissSuggestion,
	};
};
/** 형제 메모의 카테고리가 사용자 카테고리 목록에 있으면 로컬 제안으로 바꿉니다. */
const getSiblingSuggestion = (
	siblingCategoryId: number | null | undefined,
	categories: { id: number; name: string }[] | null | undefined,
): IFCategorySuggestion | null => {
	const category = categories?.find(
		(candidate) => candidate.id === siblingCategoryId,
	);
	if (!category) {
		return null;
	}

	return {
		categoryName: category.name,
		isExisting: true,
		existingCategoryId: category.id,
		confidence: 1,
		source: "same_page",
	};
};

/** 카테고리 추천 훅의 입력입니다. */
interface IFUseCategorySuggestionProps {
	currentCategoryId: number | null;
	currentMemoId: number | null;
	firstSavedMemoId: number | null;
	/** 추천을 시작할 수 있는지. 추천은 AI를 부르므로 로그인했을 때만 켠다 */
	isEnabled?: boolean;
	isFirstSavedMemoReady: boolean;
	/** 같은 페이지 다른 메모(최근 수정순 첫 번째 카테고리 보유 메모)의 카테고리 id. 있으면 OpenAI 없이 이것을 제안한다 */
	siblingCategoryId?: number | null;
	onCategorySelect: (
		categoryId: number | null,
		source: TCategoryChangeSource,
	) => void;
	/** AI(Jev)가 정한 카테고리를 적용한 직후. 같은 페이지 메모에서 가져온 제안에는 부르지 않는다 */
	onAiCategoryApplied?: (categoryId: number, categoryName: string) => void;
}
