import ResizeHandle from "@src/components/ResizeHandle";
import {
	useIsGuest,
	useOnlineStatus,
	useSidePanelSubscription,
} from "@src/hooks";
import type { MemoInput } from "@src/types/Input";
import {
	getMemoUrl,
	getOfflineControlDisabledReason,
	type IFMemoUrlParams,
} from "@src/utils";
import { getRemainingMemoCount } from "@src/utils/memoLimitState";
import { useQueryClient } from "@tanstack/react-query";
import { QUERY_KEY, type TMemoStatusKey } from "@web-memo/shared/constants";
import {
	useSettingQuery,
	useSupabaseUserQuery,
	useTabQuery,
} from "@web-memo/shared/hooks";
import {
	analytics,
	type TCategoryChangeSource,
} from "@web-memo/shared/modules/analytics";
import { bridge } from "@web-memo/shared/modules/extension-bridge";
import type { Database, IFPastMemoDuplicate } from "@web-memo/shared/types";
import { parsePlanDateKey } from "@web-memo/shared/utils";
import { I18n, Tab } from "@web-memo/shared/utils/extension";
import { FREE_MEMO_LIMIT } from "@web-memo/shared/utils/memo-limit";
import {
	badgeVariants,
	cn,
	IconTooltip,
	Input,
	Textarea,
	ToastAction,
	toast,
} from "@web-memo/ui";
import {
	BookOpenIcon,
	HeartIcon,
	Loader2Icon,
	PlusIcon,
	StarIcon,
} from "lucide-react";
import {
	type MutableRefObject,
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { FormProvider, useForm, useFormContext } from "react-hook-form";
import {
	CategoryAddChip,
	CategoryBadge,
	CategoryCommandPopup,
	CategorySuggestion,
	getSaveStatus,
	MemoLimitNotice,
	PastMemoNotice,
	PlanDateButton,
	SaveStatus,
} from "./components";
import {
	type TMemoFieldKey,
	useCategorySuggestion,
	useMemoCategory,
	useMemoFieldResize,
	useMemoForm,
} from "./hooks";
import useMemoEditorReady from "./hooks/useMemoEditorReady";

const MemoFormContent = ({
	fieldResizeState,
	selectedMemo,
	isSelectedMemoMissing,
	isMemoLocked = false,
	isMemoLoadFailed = false,
	onMemoRetryClick,
	isSyncing = false,
	isSyncFailed = false,
	hasSyncNetworkError = false,
	onRetrySync,
	onPastMemoOpen,
	onServerSaveSuccess,
	isStorageBlocked = false,
	pageMemoCount = 0,
	siblingCategoryId,
	isNewMemo = false,
	onMemoCreate,
	isMemoLimited = false,
	onMemoLimit,
	switchHandleRef,
	onBusyChange,
}: IFMemoFormProps) => {
	const textareaRef = useRef<HTMLTextAreaElement | null>(null);
	const impressionRef = useRef<HTMLTextAreaElement | null>(null);
	const actionItemRef = useRef<HTMLTextAreaElement | null>(null);
	const [isSwitching, setIsSwitching] = useState(false);
	const [animateCategory, setAnimateCategory] = useState(false);
	const [categoryMotionSequence, setCategoryMotionSequence] = useState(0);
	const [categoryWidth, setCategoryWidth] = useState<number | undefined>();
	const categoryResizeObserverRef = useRef<ResizeObserver | null>(null);
	const setCategoryVisual = useCallback((visual: HTMLDivElement | null) => {
		categoryResizeObserverRef.current?.disconnect();
		if (!visual) return;
		const updateWidth = () => setCategoryWidth(visual.offsetWidth);
		const observer = new ResizeObserver(updateWidth);
		observer.observe(visual);
		categoryResizeObserverRef.current = observer;
		updateWidth();
	}, []);
	const isGuest = useIsGuest();
	// 기기 저장소는 오프라인에서도 쓸 수 있으므로 비로그인은 오프라인 제한을 받지 않는다.
	const isOffline = !useOnlineStatus() && !isGuest;
	const queryClient = useQueryClient();
	const { register, watch, getValues } = useFormContext<MemoInput>();
	const { ref, ...rest } = register("memo");

	const currentCategoryId = watch("categoryId");
	// 상태 아이콘은 조회 캐시(memoData)가 아니라 폼 값을 읽는다. 저장 전 새 메모도 누르는 즉시 바뀌고,
	// 저장 실패 시 toggleMemoStatus가 폼 값을 되돌려 아이콘도 함께 돌아온다.
	const [isWish, isStar, isReading, plannedDate] = watch([
		"isWish",
		"isStar",
		"isReading",
		"plannedDate",
	]);
	const { user } = useSupabaseUserQuery();
	const setting = useSettingQuery();
	const { showImpression, showActionItem } = setting;
	const userId = user.data.user?.id;
	const { data: tab } = useTabQuery();
	useMemoEditorReady({
		userId,
		tab,
		textareaRef,
		isMemoLocked,
		isMemoLoadFailed,
	});

	useEffect(() => {
		const unsubscribeInternal = bridge.handle.SETTING_UPDATED((payload) => {
			if (payload.userId !== userId) {
				return;
			}

			void queryClient.invalidateQueries({ queryKey: QUERY_KEY.setting() });
		});
		const unsubscribeWeb = bridge.handle.SETTING_UPDATED_FROM_WEB(() => {
			void queryClient.invalidateQueries({ queryKey: QUERY_KEY.setting() });
		});

		return () => {
			unsubscribeInternal();
			unsubscribeWeb();
		};
	}, [queryClient, userId]);

	const { isImpressionVisible, isActionItemVisible, openField } =
		useCollapsedSubFields({
			showImpression,
			showActionItem,
			impressionRef,
			actionItemRef,
		});
	const visibleFieldKeys: TMemoFieldKey[] = ["memo"];
	if (isImpressionVisible) {
		visibleFieldKeys.push("impression");
	}
	if (isActionItemVisible) {
		visibleFieldKeys.push("actionItem");
	}
	const collapsedFieldKeys = SUB_FIELD_KEYS.filter(
		(fieldKey) =>
			(fieldKey === "impression" ? showImpression : showActionItem) &&
			!visibleFieldKeys.includes(fieldKey),
	);

	const { fieldRatios, resizingFieldKey, handleResizeStart } =
		useMemoFieldResize({ visibleFieldKeys, fieldResizeState });

	const {
		memoData,
		firstSavedMemoId,
		saveStatus,
		hasPendingOfflineItem,
		isMemoLimitDraft,
		pendingOfflineStatus,
		handleSaveRetryClick,
		isWritePending,
		saveBeforeSwitch,
		handleTitleChange,
		handleMemoChange,
		handleImpressionChange,
		handleActionItemChange,
		updateCategory,
		toggleMemoStatus,
		setPlannedDate,
	} = useMemoForm({
		selectedMemo,
		isMemoLocked,
		isSyncing,
		onServerSaveSuccess,
		isNewMemo,
		pageMemoCount,
		onMemoCreate,
		onMemoLimit,
		isMemoLimited,
	});
	useAutoFocusMemo({ textareaRef, isMemoLocked });
	const impressionField = register("impression", {
		onChange: (event) => handleImpressionChange(event.target.value),
	});
	const actionItemField = register("actionItem", {
		onChange: (event) => handleActionItemChange(event.target.value),
	});
	// 겉모습(로딩 문구·버튼 흐림)만 200ms 지연시킨다. 편집·저장 차단은 isMemoLocked로 즉시 적용된다.
	const isMemoLoadingVisible = useDelayedFlag(
		isMemoLocked && !isMemoLoadFailed,
		200,
	);
	const isMemoUiDimmed = isMemoLoadFailed || isMemoLoadingVisible;
	// 오프라인·동기화 중에는 잠금과 같은 자리에서 카테고리·토글·# 팝업·AI 추천을 막는다.
	// 잠금(isMemoLocked)과 겹치면 잠금이 우선이라 사유 문구는 잠금이 아닐 때만 보여준다.
	// 한도로 보류한 새 메모의 초안에는 본문만 담기므로 상태·카테고리·계획 날짜 변경도 같은 자리에서 막는다.
	const isControlsDisabled = isOffline || isSyncing || isMemoLimitDraft;
	const changeDisabledReason = isMemoLocked
		? undefined
		: (getOfflineControlDisabledReason({
				isOffline,
				isSyncing,
				kind: "change",
			}) ??
			(isMemoLimitDraft ? I18n.get("control_disabled_memo_limit") : undefined));
	const displaySaveStatus = getSaveStatus({
		saveStatus,
		isOffline,
		hasPendingOfflineItem,
		pendingOfflineStatus,
		hasSyncNetworkError,
		isSyncFailed,
		isGuest,
		// 기존 메모 수정은 막히지 않으므로 새 메모(아직 id가 없는 메모)의 실패만 가린다.
		isStorageBlocked: isStorageBlocked && memoData === undefined,
		isMemoLimitDraft,
	});
	const { data: subscription } = useSidePanelSubscription();
	const remainingMemoCount = isMemoLimitDraft
		? null
		: getRemainingMemoCount(subscription);

	/**
	 * 지금 메모를 떠나도 되도록 저장을 마친다.
	 * @description 저장에 실패하면 떠나지 않는다. 선택한 메모가 사라졌으면 저장 없이 입력 중인 값을 초안으로 넘긴다.
	 */
	const leaveMemo = async (): Promise<IFMemoLeaveResult> => {
		if (isMemoLocked || isWritePending || isSwitching) {
			return { isLeavable: false };
		}
		if (isSelectedMemoMissing) {
			return { isLeavable: true, draft: getValues() };
		}

		setIsSwitching(true);
		const isSaved = await saveBeforeSwitch();
		if (!isSaved) {
			setIsSwitching(false);
		}

		return { isLeavable: isSaved };
	};

	const isBusy = isWritePending || isSwitching;
	useEffect(() => {
		onBusyChange?.(isBusy);
	}, [isBusy, onBusyChange]);
	useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

	// 같은 페이지 안 전환은 폼을 다시 만들지 않으므로, 전환하는 쪽(헤더)이 이 폼을 거쳐 저장하게 한다.
	useEffect(() => {
		if (!switchHandleRef) {
			return;
		}

		switchHandleRef.current = {
			leave: leaveMemo,
			focusBody: () => textareaRef.current?.focus(),
		};

		return () => {
			switchHandleRef.current = null;
		};
	});

	const {
		categories,
		showCategoryList,
		categoryInputPosition,
		commandInputRef,
		categoryPopupRef,
		categoryBadgeButtonRef,
		categoryAddChipRef,
		handleKeyDown,
		handleCategoryButtonClick,
		handleCategorySelect,
		handleCategoryRemove,
		handleCategoryListClose,
		handleCategoryCreate,
		isCategoryCreating,
	} = useMemoCategory({
		textareaRef,
		onCategoryChange: (
			categoryId: number | null,
			source: TCategoryChangeSource,
		) => {
			setAnimateCategory(true);
			setCategoryMotionSequence((sequence) => sequence + 1);
			updateCategory(categoryId, source);
		},
		isMemoLocked,
	});

	useEffect(() => {
		if (categoryMotionSequence === 0) return;
		const timeout = setTimeout(() => setAnimateCategory(false), 180);
		return () => clearTimeout(timeout);
	}, [categoryMotionSequence]);

	// AI가 정한 카테고리 id. 사용자가 다른 카테고리로 바꾸거나 해제하면 표식도 함께 사라진다.
	const [aiCategoryId, setAiCategoryId] = useState<number | null>(null);
	useEffect(() => {
		if (aiCategoryId !== null && currentCategoryId !== aiCategoryId) {
			setAiCategoryId(null);
		}
	}, [aiCategoryId, currentCategoryId]);
	const handleAiCategoryApplied = (
		categoryId: number,
		categoryName: string,
	) => {
		setAiCategoryId(categoryId);
		toast({
			title: I18n.get("category_ai_applied", categoryName),
			action: (
				<ToastAction
					altText={I18n.get("category_ai_undo")}
					onClick={() => {
						// 그 사이 사용자가 다른 카테고리를 골랐다면 그 선택을 덮지 않는다.
						if (getValues("categoryId") === categoryId) {
							updateCategory(null, "button");
						}
					}}
				>
					{I18n.get("category_ai_undo")}
				</ToastAction>
			),
		});
	};

	const {
		isLoading: isSuggestingCategory,
		suggestion,
		isAccepting,
		triggerSuggestion,
		acceptSuggestion,
		dismissSuggestion,
	} = useCategorySuggestion({
		currentCategoryId,
		currentMemoId: memoData?.id ?? null,
		firstSavedMemoId,
		isEnabled: !isGuest,
		isFirstSavedMemoReady:
			!isMemoLocked &&
			!isControlsDisabled &&
			!isWritePending &&
			saveStatus === "saved",
		siblingCategoryId,
		onCategorySelect: updateCategory,
		onAiCategoryApplied: handleAiCategoryApplied,
	});

	const handleMemoStatusClick = async (statusKey: TMemoStatusKey) => {
		const nextStatusValue = await toggleMemoStatus(statusKey);
		const isSaveFailed = nextStatusValue === null;

		// 실패는 MutationCache가 이미 토스트로 알렸다. 여기서 할 일은 그 위에 성공 토스트를 덮지 않는 것뿐이다.
		if (isSaveFailed) {
			return;
		}

		const toastMessageKey = {
			isWish: nextStatusValue ? "wish_list_added" : "wish_list_deleted",
			isStar: nextStatusValue ? "star_added" : "star_deleted",
			isReading: nextStatusValue ? "reading_added" : "reading_deleted",
		}[statusKey];

		const navigateToMemoList = () => {
			const memoUrlParams: IFMemoUrlParams = { id: memoData?.id };
			memoUrlParams[statusKey] = nextStatusValue;

			analytics.trackEvent({
				name: "open_web_from_extension",
				params: { from: "side_panel_toast" },
			});
			Tab.create({ url: getMemoUrl(memoUrlParams) });
		};

		toast({
			title: I18n.get(toastMessageKey),
			// 기기 메모는 웹에 없으므로 웹 목록으로 가는 버튼을 두지 않는다.
			action: isGuest ? undefined : (
				<ToastAction altText={I18n.get("go_to")} onClick={navigateToMemoList}>
					{I18n.get("go_to")}
				</ToastAction>
			),
		});
	};

	const handlePlanDateSelect = async (nextPlannedDate: string | null) => {
		const result = await setPlannedDate(nextPlannedDate);

		// 실패는 MutationCache가 이미 토스트로 알렸다. 성공 토스트를 그 위에 덮지 않는다.
		if (!result) {
			return;
		}

		const navigateToPlanTab = () => {
			analytics.trackEvent({
				name: "open_web_from_extension",
				params: { from: "side_panel_toast" },
			});
			Tab.create({ url: getMemoUrl({ id: memoData?.id, isPlan: true }) });
		};

		toast({
			title: result.plannedDate
				? I18n.get(
						"plan_added",
						new Intl.DateTimeFormat(I18n.getMessageLocale(), {
							month: "long",
							day: "numeric",
						}).format(parsePlanDateKey(result.plannedDate)),
					)
				: I18n.get("plan_removed"),
			action: isGuest ? undefined : (
				<ToastAction altText={I18n.get("go_to")} onClick={navigateToPlanTab}>
					{I18n.get("go_to")}
				</ToastAction>
			),
		});
	};

	const currentCategory = categories?.find(
		(category) => category.id === currentCategoryId,
	);

	return (
		<>
			{isSelectedMemoMissing && (
				<p role="alert" className="text-xs text-destructive">
					{I18n.get("memo_candidates_selection_lost")}
				</p>
			)}
			{/* 같은 글·관련 메모 판정은 AI를 부르므로 로그인했을 때만 한다. */}
			{!isMemoLocked && !isGuest && (
				<PastMemoNotice
					hasMemoData={!!memoData?.created_at}
					pageMemoCount={pageMemoCount}
					onDuplicateOpen={onPastMemoOpen}
				/>
			)}
			{isMemoLimitDraft && (
				<MemoLimitNotice limit={subscription?.memoLimit ?? FREE_MEMO_LIMIT} />
			)}
			<form className="relative flex min-h-0 flex-1 flex-col py-1">
				<div className="mb-1 flex shrink-0 items-center gap-1">
					{setting.isRefetchError && (
						<button
							type="button"
							className="text-xs text-destructive underline"
							onClick={() => void setting.refetch()}
						>
							{I18n.get("retry")}
						</button>
					)}
					<Input
						id="memo-title-input"
						className="h-8 min-w-0 border-none px-0 text-sm font-bold shadow-none focus-visible:ring-0"
						placeholder={I18n.get("titlePlaceholder")}
						readOnly={isMemoLocked}
						{...register("title", {
							onChange: (event) => handleTitleChange(event.target.value),
						})}
					/>
				</div>
				<div
					className="relative flex min-h-0 flex-col"
					style={{ flexGrow: fieldRatios.memo, flexBasis: 0 }}
				>
					<Textarea
						id="memo-textarea"
						// 드래그 중에는 framer-motion 레이아웃 애니메이션이 매 프레임 다시 시작돼 핸들을 따라오지 못한다.
						layout={resizingFieldKey === null}
						onKeyDown={(event) => {
							// 오프라인·동기화 중에는 #을 눌러도 팝업 없이 문자만 입력되게 둔다.
							// 비로그인은 카테고리가 없으므로 항상 문자만 입력된다.
							if (isControlsDisabled || isGuest) {
								return;
							}
							handleKeyDown(event);
						}}
						className="min-h-0 flex-1 resize-none text-sm outline-none"
						placeholder={isMemoLocked ? "" : I18n.get("memo")}
						readOnly={isMemoLocked}
						aria-busy={isMemoLocked || undefined}
						{...register("memo", {
							onChange: (event) => {
								handleMemoChange(event.target.value);

								const hasMemoData = !!memoData?.created_at;
								const hasMemoText = !!event.target.value?.trim();
								const hasCategory = !!currentCategoryId;

								if (
									!isMemoLocked &&
									!isControlsDisabled &&
									!isGuest &&
									hasMemoData &&
									hasMemoText &&
									!hasCategory &&
									!isSuggestingCategory
								) {
									triggerSuggestion(event.target.value);
								}
							},
						})}
						{...rest}
						ref={(e) => {
							ref(e);
							textareaRef.current = e;
						}}
					/>
					{isMemoLoadFailed ? (
						<div
							// biome-ignore lint/a11y/useSemanticElements: output은 phrasing content만 담을 수 있어 버튼을 담지 못한다
							role="status"
							className="pointer-events-none absolute left-3 top-2 flex items-center gap-2 text-xs text-destructive"
						>
							{I18n.get("memo_load_error")}
							<button
								type="button"
								className="pointer-events-auto underline"
								onClick={() => void onMemoRetryClick?.()}
							>
								{I18n.get("retry")}
							</button>
						</div>
					) : (
						isMemoLoadingVisible && (
							<output className="pointer-events-none absolute left-3 top-2 flex items-center gap-1 text-xs text-muted-foreground">
								<Loader2Icon size={12} className="animate-spin" />
								{I18n.get("memo_loading")}
							</output>
						)
					)}
				</div>
				{isImpressionVisible && (
					<>
						<ResizeHandle
							upperSectionRatio={fieldRatios.memo}
							isResizing={resizingFieldKey === "impression"}
							onMouseDown={(event) => handleResizeStart(event, "impression")}
						/>
						<div
							className="flex min-h-0 flex-col gap-1"
							style={{ flexGrow: fieldRatios.impression, flexBasis: 0 }}
						>
							<label
								htmlFor="impression-textarea"
								className="text-muted-foreground shrink-0 text-xs font-semibold"
							>
								{I18n.get("impression")}
							</label>
							<Textarea
								id="impression-textarea"
								// 드래그 중에는 framer-motion 레이아웃 애니메이션이 매 프레임 다시 시작돼 핸들을 따라오지 못한다.
								layout={resizingFieldKey === null}
								className="min-h-0 flex-1 resize-none text-sm outline-none"
								placeholder={
									isMemoLocked ? "" : I18n.get("impressionPlaceholder")
								}
								readOnly={isMemoLocked}
								aria-busy={isMemoLocked || undefined}
								{...impressionField}
								ref={(element) => {
									impressionField.ref(element);
									impressionRef.current = element;
								}}
							/>
						</div>
					</>
				)}
				{isActionItemVisible && (
					<>
						<ResizeHandle
							upperSectionRatio={
								isImpressionVisible ? fieldRatios.impression : fieldRatios.memo
							}
							isResizing={resizingFieldKey === "actionItem"}
							onMouseDown={(event) => handleResizeStart(event, "actionItem")}
						/>
						<div
							className="flex min-h-0 flex-col gap-1"
							style={{ flexGrow: fieldRatios.actionItem, flexBasis: 0 }}
						>
							<label
								htmlFor="action-item-textarea"
								className="text-muted-foreground shrink-0 text-xs font-semibold"
							>
								{I18n.get("actionItem")}
							</label>
							<Textarea
								id="action-item-textarea"
								// 드래그 중에는 framer-motion 레이아웃 애니메이션이 매 프레임 다시 시작돼 핸들을 따라오지 못한다.
								layout={resizingFieldKey === null}
								className="min-h-0 flex-1 resize-none text-sm outline-none"
								placeholder={
									isMemoLocked ? "" : I18n.get("actionItemPlaceholder")
								}
								readOnly={isMemoLocked}
								aria-busy={isMemoLocked || undefined}
								{...actionItemField}
								ref={(element) => {
									actionItemField.ref(element);
									actionItemRef.current = element;
								}}
							/>
						</div>
					</>
				)}
				{collapsedFieldKeys.length > 0 && !isMemoLocked && (
					<div className="flex shrink-0 flex-wrap gap-2 pt-2">
						{collapsedFieldKeys.map((fieldKey) => (
							<button
								key={fieldKey}
								type="button"
								aria-label={I18n.get(SUB_FIELD_MESSAGE_KEYS[fieldKey].add)}
								onClick={() => openField(fieldKey)}
								className="text-muted-foreground hover:text-foreground hover:bg-accent hover:border-input focus-visible:ring-ring inline-flex items-center gap-1 rounded-full border border-dashed px-2.5 py-0.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-1"
								data-testid={`add-${fieldKey}-button`}
							>
								<PlusIcon size={12} aria-hidden="true" />
								{I18n.get(SUB_FIELD_MESSAGE_KEYS[fieldKey].label)}
							</button>
						))}
					</div>
				)}
				{suggestion && !currentCategoryId && (
					<div className="flex shrink-0 justify-end pt-2">
						<CategorySuggestion
							suggestion={suggestion}
							label={
								suggestion.source === "same_page"
									? I18n.get("category_suggestion_same_page")
									: undefined
							}
							isAccepting={isAccepting}
							isShortcutDisabled={showCategoryList}
							onAccept={(trigger) => void acceptSuggestion(trigger)}
							onDismiss={dismissSuggestion}
						/>
					</div>
				)}
				<div className="flex shrink-0 items-center justify-between gap-2 pt-2">
					<div className="flex min-w-0 items-center gap-2">
						<MemoStatusToggle
							label={I18n.get("wish_list")}
							isOn={!!isWish}
							isDisabled={isMemoLocked || isControlsDisabled}
							isDimmed={isMemoUiDimmed || isControlsDisabled}
							disabledReason={changeDisabledReason}
							actionLabel={I18n.get(
								isWish ? "tooltip_wish_remove" : "tooltip_wish_add",
							)}
							onClick={() => handleMemoStatusClick("isWish")}
						>
							<HeartIcon
								size={16}
								fill={isWish ? "currentColor" : ""}
								fillOpacity={isWish ? 100 : 0}
								className={cn({
									"animate-heart-pop text-pink-500": isWish,
								})}
							/>
						</MemoStatusToggle>
						<MemoStatusToggle
							label={I18n.get("important_memo")}
							isOn={!!isStar}
							isDisabled={isMemoLocked || isControlsDisabled}
							isDimmed={isMemoUiDimmed || isControlsDisabled}
							disabledReason={changeDisabledReason}
							actionLabel={I18n.get(
								isStar ? "tooltip_star_remove" : "tooltip_star_add",
							)}
							onClick={() => handleMemoStatusClick("isStar")}
						>
							<StarIcon
								size={16}
								fill={isStar ? "currentColor" : ""}
								fillOpacity={isStar ? 100 : 0}
								className={cn({ "text-amber-500": isStar })}
							/>
						</MemoStatusToggle>
						<MemoStatusToggle
							label={I18n.get("reading_memo")}
							isOn={!!isReading}
							isDisabled={isMemoLocked || isControlsDisabled}
							isDimmed={isMemoUiDimmed || isControlsDisabled}
							disabledReason={changeDisabledReason}
							actionLabel={I18n.get(
								isReading ? "tooltip_reading_remove" : "tooltip_reading_add",
							)}
							onClick={() => handleMemoStatusClick("isReading")}
						>
							<BookOpenIcon
								size={16}
								className={cn({ "text-emerald-500": isReading })}
							/>
						</MemoStatusToggle>
						<PlanDateButton
							plannedDate={plannedDate}
							isDisabled={isMemoLocked || isControlsDisabled}
							isDimmed={isMemoUiDimmed || isControlsDisabled}
							disabledReason={changeDisabledReason}
							onSelect={handlePlanDateSelect}
						/>
						{!isMemoLocked && (
							<SaveStatus
								saveStatus={displaySaveStatus}
								onRetryClick={handleSaveRetryClick}
								onSyncRetryClick={onRetrySync}
							/>
						)}
					</div>
					{/* 카테고리는 계정에 묶이므로 비로그인에서는 칩 자리를 두지 않는다. */}
					{!isGuest && (
						<div
							data-testid="category-slot"
							className={cn(
								"flex shrink-0 items-center justify-end",
								animateCategory &&
									"transition-[width] duration-[180ms] ease-out motion-reduce:transition-none",
							)}
							style={{ width: categoryWidth }}
						>
							{currentCategory ? (
								<div
									ref={setCategoryVisual}
									key={currentCategory.id}
									className={cn(
										"w-max",
										animateCategory && "category-chip-enter",
									)}
								>
									<CategoryBadge
										category={currentCategory}
										badgeButtonRef={categoryBadgeButtonRef}
										onBadgeButtonClick={handleCategoryButtonClick}
										onRemoveButtonClick={handleCategoryRemove}
										isAiApplied={aiCategoryId === currentCategory.id}
										isDisabled={isMemoLocked}
										isDimmed={isMemoUiDimmed}
										disabledReason={changeDisabledReason}
									/>
								</div>
							) : isSuggestingCategory ? (
								// 추천 중에는 칩 자리를 대신해, 곧 카테고리가 붙는다는 걸 같은 자리에서 보여 준다.
								<div
									ref={setCategoryVisual}
									data-testid="category-suggesting"
									className={cn(
										badgeVariants({ variant: "outline" }),
										"text-muted-foreground shrink-0 gap-1 whitespace-nowrap border-dashed px-2 py-0.5",
									)}
								>
									<Loader2Icon size={12} className="animate-spin" />
									{I18n.get("category_suggesting")}
								</div>
							) : (
								<div
									ref={setCategoryVisual}
									key="add"
									className={cn(
										"w-max",
										animateCategory && "category-chip-enter",
									)}
								>
									<CategoryAddChip
										chipRef={categoryAddChipRef}
										onChipClick={handleCategoryButtonClick}
										isDisabled={isMemoLocked}
										isDimmed={isMemoUiDimmed}
										disabledReason={changeDisabledReason}
									/>
								</div>
							)}
						</div>
					)}
				</div>
				{remainingMemoCount !== null && (
					<p
						data-testid="memo-remaining-count"
						className="shrink-0 pt-1 text-xs text-muted-foreground"
					>
						{I18n.get("memo_limit_remaining", String(remainingMemoCount))}
					</p>
				)}
			</form>

			{showCategoryList && (
				<CategoryCommandPopup
					popupRef={categoryPopupRef}
					commandInputRef={commandInputRef}
					position={categoryInputPosition}
					categories={categories}
					currentCategoryId={currentCategoryId}
					onCategorySelect={handleCategorySelect}
					onEscapeKeyDown={handleCategoryListClose}
					onWebLinkSelect={handleCategoryListClose}
					onCategoryCreate={handleCategoryCreate}
					isCategoryCreating={isCategoryCreating}
				/>
			)}
		</>
	);
};

const SUB_FIELD_KEYS = ["impression", "actionItem"] as const;
type TSubFieldKey = (typeof SUB_FIELD_KEYS)[number];
const SUB_FIELD_MESSAGE_KEYS: Record<
	TSubFieldKey,
	{ label: string; add: string }
> = {
	impression: { label: "impression", add: "addImpression" },
	actionItem: { label: "actionItem", add: "addActionItem" },
};

/**
 * 설정에서 켠 느낀 점·액션 아이템 중 비어 있는 칸은 접어 두고, + 버튼으로 연다.
 * @description 메모 칸이 패널 높이를 비어 있는 칸과 나눠 갖지 않게 하려는 것이다.
 * 한 번 보인 칸은 내용을 지워도 닫지 않는다. 쓰다가 칸이 사라지면 안 되기 때문이다.
 * 폼은 페이지마다 다시 마운트되므로 다른 페이지에서는 다시 접힌다.
 */
function useCollapsedSubFields({
	showImpression,
	showActionItem,
	impressionRef,
	actionItemRef,
}: {
	showImpression: boolean;
	showActionItem: boolean;
	impressionRef: React.RefObject<HTMLTextAreaElement | null>;
	actionItemRef: React.RefObject<HTMLTextAreaElement | null>;
}) {
	const { watch } = useFormContext<MemoInput>();
	const [impression, actionItem] = watch(["impression", "actionItem"]);
	const [openedFieldKeys, setOpenedFieldKeys] = useState<
		ReadonlySet<TSubFieldKey>
	>(new Set());
	const [focusFieldKey, setFocusFieldKey] = useState<TSubFieldKey | null>(null);

	useEffect(
		function keepFilledFieldsOpen() {
			const filledFieldKeys = SUB_FIELD_KEYS.filter(
				(fieldKey) =>
					(fieldKey === "impression" ? impression : actionItem) &&
					!openedFieldKeys.has(fieldKey),
			);
			if (filledFieldKeys.length === 0) return;

			setOpenedFieldKeys((prev) => new Set([...prev, ...filledFieldKeys]));
		},
		[impression, actionItem, openedFieldKeys],
	);

	useLayoutEffect(
		function focusOpenedField() {
			if (!focusFieldKey) return;

			const refs = { impression: impressionRef, actionItem: actionItemRef };
			refs[focusFieldKey].current?.focus();
			setFocusFieldKey(null);
		},
		[focusFieldKey, impressionRef, actionItemRef],
	);

	const openField = (fieldKey: TSubFieldKey) => {
		setOpenedFieldKeys((prev) => new Set(prev).add(fieldKey));
		setFocusFieldKey(fieldKey);
	};

	return {
		isImpressionVisible:
			showImpression && (openedFieldKeys.has("impression") || !!impression),
		isActionItemVisible:
			showActionItem && (openedFieldKeys.has("actionItem") || !!actionItem),
		openField,
	};
}

/**
 * 메모를 불러오면 메모 칸에 한 번 커서를 넣는다.
 * @description 패널을 열고도 메모 칸을 한 번 더 눌러야 쓸 수 있었다. 잠금이 풀린 첫 순간에만 넣고,
 * 그 전에 사용자가 다른 곳에 포커스를 뒀다면 빼앗지 않는다. 커서는 기존 내용 끝에 둔다.
 */
function useAutoFocusMemo({
	textareaRef,
	isMemoLocked,
}: {
	textareaRef: React.RefObject<HTMLTextAreaElement | null>;
	isMemoLocked: boolean;
}) {
	const hasAutoFocusedRef = useRef(false);

	useEffect(
		function focusMemoOnceUnlocked() {
			if (hasAutoFocusedRef.current || isMemoLocked) return;
			hasAutoFocusedRef.current = true;

			const textarea = textareaRef.current;
			const activeElement = document.activeElement;
			if (!textarea) return;
			if (activeElement && activeElement !== document.body) return;

			textarea.focus();
			textarea.setSelectionRange(textarea.value.length, textarea.value.length);
		},
		[isMemoLocked, textareaRef],
	);
}

/** 페이지별 폼 상태를 만들고 지속되는 입력 영역 비율을 편집기에 전달한다. */
const MemoForm = ({
	fieldResizeState,
	selectedMemo,
	isSelectedMemoMissing,
	isMemoLocked,
	isMemoLoadFailed,
	onMemoRetryClick,
	isSyncing,
	isSyncFailed,
	hasSyncNetworkError,
	onRetrySync,
	onPastMemoOpen,
	onServerSaveSuccess,
	isStorageBlocked,
	pageMemoCount,
	siblingCategoryId,
	isNewMemo,
	onMemoCreate,
	isMemoLimited,
	onMemoLimit,
	switchHandleRef,
	onBusyChange,
}: IFMemoFormProps) => {
	const form = useForm<MemoInput>({
		shouldUnregister: false,
		defaultValues: {
			title: "",
			memo: "",
			impression: "",
			actionItem: "",
			isWish: false,
			isStar: false,
			isReading: false,
			categoryId: null,
			plannedDate: null,
		},
	});

	return (
		<FormProvider {...form}>
			<MemoFormContent
				fieldResizeState={fieldResizeState}
				selectedMemo={selectedMemo}
				isSelectedMemoMissing={isSelectedMemoMissing}
				isMemoLocked={isMemoLocked}
				isMemoLoadFailed={isMemoLoadFailed}
				onMemoRetryClick={onMemoRetryClick}
				isSyncing={isSyncing}
				isSyncFailed={isSyncFailed}
				hasSyncNetworkError={hasSyncNetworkError}
				onRetrySync={onRetrySync}
				onPastMemoOpen={onPastMemoOpen}
				onServerSaveSuccess={onServerSaveSuccess}
				isStorageBlocked={isStorageBlocked}
				pageMemoCount={pageMemoCount}
				siblingCategoryId={siblingCategoryId}
				isNewMemo={isNewMemo}
				onMemoCreate={onMemoCreate}
				isMemoLimited={isMemoLimited}
				onMemoLimit={onMemoLimit}
				switchHandleRef={switchHandleRef}
				onBusyChange={onBusyChange}
			/>
		</FormProvider>
	);
};

export default MemoForm;

/** 선택된 메모를 편집기와 연결한다. */
interface IFMemoFormProps {
	/** 페이지 이동에도 유지되는 상위 컴포넌트의 입력 영역 비율. */
	fieldResizeState: Parameters<
		typeof useMemoFieldResize
	>[0]["fieldResizeState"];
	selectedMemo?: Database["memo"]["Tables"]["memo"]["Row"];
	isSelectedMemoMissing?: boolean;
	/** 메모 후보 조회가 대기 중이거나 데이터 없이 실패해 편집·저장을 막아야 하는지 */
	isMemoLocked?: boolean;
	/** 재조회 중이 아니면서 메모 후보 조회가 데이터 없이 실패했는지. 실패 문구와 다시 시도 버튼을 보여 준다 */
	isMemoLoadFailed?: boolean;
	/** 실패 문구 옆 다시 시도 버튼을 눌렀을 때 메모 후보를 다시 조회한다 */
	onMemoRetryClick?: () => void | Promise<void>;
	/** 오프라인 대기열을 서버로 올리는 중인지. 카테고리·상태 토글을 막는다 */
	isSyncing?: boolean;
	/** 마지막 flush가 네트워크 오류가 아닌 이유로 실패했는지. 다시 시도 버튼을 보여준다 */
	isSyncFailed?: boolean;
	/** 마지막 flush 시도가 네트워크 오류로 중단됐는지. 저장 표시줄이 오프라인 표시와 함께 쓴다 */
	hasSyncNetworkError?: boolean;
	/** 대기열 동기화 실패(syncFailed) 다시 시도 버튼 클릭 핸들러 */
	onRetrySync?: () => void;
	/** 과거 메모 알림에서 같은 글의 열기를 눌렀을 때. 사이드 패널 안에서 읽기 전용으로 보여 주는 쪽이 처리한다 */
	onPastMemoOpen?: (duplicate: IFPastMemoDuplicate) => void;
	/** 서버가 메모 저장을 받아들였을 때. 오프라인 대기열 저장은 해당하지 않는다 */
	onServerSaveSuccess?: () => void;
	/** 비로그인 기기 저장 공간이 가득 차 새 메모를 저장할 수 없는지. 새 메모 저장 실패를 실패 표시 대신 차단 배너에 맡긴다 */
	isStorageBlocked?: boolean;
	/** 현재 주소에 저장된 메모 수. 1개 이상이면 과거 메모 판정을 부르지 않는다 */
	pageMemoCount?: number;
	/** 같은 페이지 다른 메모의 카테고리 id. 있으면 첫 저장 후 AI 대신 이 카테고리를 제안한다 */
	siblingCategoryId?: number | null;
	/** 같은 페이지에 메모가 있어도 새로 만드는 중인지. 기존 메모를 편집 대상으로 잡지 않고 첫 저장을 insert로 보낸다 */
	isNewMemo?: boolean;
	/** 새 메모의 첫 insert가 끝나 id가 정해졌을 때 */
	onMemoCreate?: (memoId: number) => void;
	/** 저장 한도로 새 메모를 보류 중인지. 켜져 있으면 새 메모는 서버로 보내지 않고 이 기기에만 보관한다 */
	isMemoLimited?: boolean;
	/** 서버가 새 메모를 저장 한도로 거절했을 때 */
	onMemoLimit?: () => void;
	/** 전환하는 쪽이 이 폼의 저장·초점 기능을 호출하도록 폼이 채워 두는 ref */
	switchHandleRef?: MutableRefObject<IFMemoFormSwitchHandle | null>;
	/** 전환 전 저장 중(저장 요청이 나가 있거나 떠나는 중)인지가 바뀔 때. 폼 밖 헤더 버튼을 막는 데 쓴다 */
	onBusyChange?: (isBusy: boolean) => void;
}

/** 메모를 떠나기 전 저장 결과 */
export interface IFMemoLeaveResult {
	/** 저장을 마쳐 다른 화면으로 넘어가도 되는지 */
	isLeavable: boolean;
	/** 선택한 메모가 사라진 채 떠날 때 보존할 입력 중인 값 */
	draft?: MemoInput;
}

/** 폼 바깥(헤더)이 전환 전에 부르는 폼 기능 */
export interface IFMemoFormSwitchHandle {
	/** 저장을 마치고 떠나도 되는지 알려 준다. 저장에 실패하면 isLeavable이 false다 */
	leave: () => Promise<IFMemoLeaveResult>;
	/** 본문 입력에 초점을 둔다 */
	focusBody: () => void;
}

interface IFMemoStatusToggleProps {
	/** 스크린 리더가 읽을 이름 */
	label: string;
	/** 켜져 있는지. aria-pressed 로 전달해 토글임을 알린다 */
	isOn: boolean;
	/** 메모 조회가 끝나지 않아 눌러도 반응하지 않아야 하는지 */
	isDisabled?: boolean;
	/** 잠금이 눈에 띄게 오래 지속돼 흐리게 보여줄지 */
	isDimmed?: boolean;
	/** 막힌 사유(오프라인·동기화 중). 있으면 말풍선에 동작 문구 대신 보여 준다. 잠금(isDisabled)이 함께 걸리면 비워 둔다 */
	disabledReason?: string;
	/** 누르면 일어날 일. 켜져 있으면 "빼기", 꺼져 있으면 "추가"를 말풍선으로 알린다 */
	actionLabel: string;
	onClick: () => void;
	children: React.ReactNode;
}

/**
 * 메모 상태(위시·중요·읽는 중)를 켜고 끄는 토글
 *
 * @description
 * 아이콘에 role="button" 만 얹혀 있어 키보드로는 닿지도 눌리지도 않았다.
 * 진짜 button 을 쓰면 포커스·Enter/Space·포커스 링이 전부 딸려 온다.
 */
function MemoStatusToggle({
	label,
	isOn,
	isDisabled,
	isDimmed,
	disabledReason,
	actionLabel,
	onClick,
	children,
}: IFMemoStatusToggleProps) {
	return (
		<IconTooltip label={disabledReason ?? actionLabel}>
			<button
				type="button"
				aria-label={label}
				aria-pressed={isOn}
				disabled={isDisabled}
				onClick={onClick}
				className={cn(
					"focus-visible:ring-ring rounded-sm transition-transform focus-visible:outline-none focus-visible:ring-1",
					// 사유가 있는 비활성은 오프라인·동기화 중이라 누를 수 없음을 커서로도 알린다
					isDisabled &&
						(disabledReason ? "cursor-not-allowed" : "cursor-default"),
					!isDisabled && "hover:scale-110 active:scale-95",
					isDimmed && "opacity-50",
				)}
			>
				{children}
			</button>
		</IconTooltip>
	);
}

/**
 * 값이 켜진 채 일정 시간 이상 지속될 때만 true로 바뀌는 지연 플래그.
 * @description 로딩·잠금 표시가 아주 짧게 스쳐 지나가며 깜빡이는 것을 막는다.
 * 값이 꺼지면 지연 없이 즉시 false로 돌아간다.
 */
function useDelayedFlag(flag: boolean, delayMs: number) {
	const [isDelayedFlagOn, setIsDelayedFlagOn] = useState(false);

	useEffect(() => {
		if (!flag) {
			setIsDelayedFlagOn(false);
			return;
		}

		const timerId = setTimeout(() => setIsDelayedFlagOn(true), delayMs);

		return () => clearTimeout(timerId);
	}, [flag, delayMs]);

	return isDelayedFlagOn;
}
