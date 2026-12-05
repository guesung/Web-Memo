import {
	useMemoLimitGate,
	useOfflineMemoSync,
	useOnlineStatus,
	useSyncLoginStatus,
} from "@src/hooks";
import type { MemoInput } from "@src/types/Input";
import { getOfflineControlDisabledReason } from "@src/utils";
import type { IFOfflineMemoConflict } from "@src/utils/offlineMemoQueue";
import { useQueryClient } from "@tanstack/react-query";
import { QUERY_KEY } from "@web-memo/shared/constants";
import {
	categoryQueryOptions,
	memoQueryOptions,
	memoStoreQueryOptions,
	samePathMemoQueryOptions,
	settingQueryOptions,
	supabaseClientQueryOptions,
	useDeleteMemosMutation,
	useHighlightStoreQuery,
	useMemoStoreQuery,
	useRestoreMemosMutation,
	userQueryOptions,
	useSupabaseUserQuery,
	useTabQuery,
} from "@web-memo/shared/hooks";
import { billingQueryKey } from "@web-memo/shared/hooks/billing";
import type { Database, IFPastMemoDuplicate } from "@web-memo/shared/types";
import { getPageKey } from "@web-memo/shared/utils";
import { I18n } from "@web-memo/shared/utils/extension";
import {
	cn,
	ErrorBoundary,
	ErrorFallback,
	ToastAction,
	toast,
} from "@web-memo/ui";
import {
	type ComponentProps,
	Suspense,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import GuestLoginBanner from "../GuestLoginBanner";
import useGuestLoginBanner from "../GuestLoginBanner/useGuestLoginBanner";
import MigrationStatus from "../MigrationStatus";
import useGuestMigration from "../MigrationStatus/useGuestMigration";
import NoticeBanner from "../NoticeBanner";
import ReviewPromptBanner from "../ReviewPromptBanner";
import useReviewPrompt from "../ReviewPromptBanner/useReviewPrompt";
import MemoCandidateList from "./components/MemoCandidateList";
import MemoForm, { type IFMemoFormSwitchHandle } from "./components/MemoForm";
import { MemoFormSkeleton } from "./components/MemoForm/components";
import { useMemoFieldRatios } from "./components/MemoForm/hooks/useMemoFieldResize";
import MemoHeader from "./components/MemoHeader";
import MemoUnavailable from "./components/MemoUnavailable";
import PageHighlights from "./components/PageHighlights";
import PastMemoView from "./components/PastMemoView";
import useMemoCandidatesQuery from "./hooks/useMemoCandidatesQuery";
import { isNewMemoScreen } from "./utils/isNewMemoScreen";
import {
	type PastMemoAttempt,
	PastMemoTracking,
} from "./utils/pastMemoTracking";

/** 사이드 패널의 현재 페이지 메모와 후보 선택을 표시한다. */
export default function MemoSection({
	memoHeight,
	animateHeight,
	isAiTabOpen,
}: MemoSectionProps) {
	const loginBoundaryRef = useRef<ErrorBoundary>(null);
	const tracking = useRef(new PastMemoTracking()).current;
	const MemoErrorFallback = useCallback(
		(props: ComponentProps<typeof ErrorFallback>) => {
			tracking.updateContext(undefined, "");
			return <ErrorFallback {...props} />;
		},
		[tracking],
	);
	const queryClient = useQueryClient();
	const { data: tab } = useTabQuery();
	// React는 Suspense 대체 화면을 한 번 보이면 300ms가 지나야 내용으로 바꾼다(FALLBACK_THROTTLE_MS).
	// 데이터가 ~170ms에 와도 ~360ms에 열리므로, 폼이 Suspense로 기다리는 조회가 끝날 때까지는
	// 스켈레톤을 Suspense 밖에서 그려 대체 화면을 아예 커밋하지 않는다.
	const [isFormQueryReady, setIsFormQueryReady] = useState(
		() => queryClient.getQueryData(QUERY_KEY.user()) !== undefined,
	);

	useSyncLoginStatus(loginBoundaryRef);

	// user·setting·category는 로그인 상태에서만 한 번 준비하면 되므로 tab.url과 무관하게 둔다.
	// 세션이 없는 비로그인은 서버에서 읽을 것이 없다.
	useEffect(
		function prefetchUserSettingCategory() {
			const prefetch = async () => {
				try {
					const supabaseClient = await queryClient.ensureQueryData(
						supabaseClientQueryOptions(),
					);

					await Promise.all([
						queryClient.prefetchQuery(userQueryOptions(supabaseClient)),
						queryClient.prefetchQuery(settingQueryOptions(supabaseClient)),
						queryClient.prefetchQuery(categoryQueryOptions(supabaseClient)),
					]);
				} catch {
					// 세션이 없어 클라이언트를 준비하지 못하면 기기 저장소로 동작하므로 미리 받을 것이 없다.
				} finally {
					setIsFormQueryReady(true);
				}
			};

			void prefetch();
		},
		[queryClient],
	);

	// 탭 url이 바뀌면 메모 후보와 같은 경로 후보만 다시 prefetch한다. user·setting·category는 그대로 재사용한다.
	useEffect(
		function prefetchMemo() {
			const prefetch = async () => {
				try {
					const memoStore = await queryClient.ensureQueryData(
						memoStoreQueryOptions(queryClient),
					);

					const url = tab?.url ?? "";

					await Promise.all([
						queryClient.prefetchQuery(memoQueryOptions({ memoStore, url })),
						queryClient.prefetchQuery(
							samePathMemoQueryOptions({ memoStore, url }),
						),
					]);
				} catch {
					// 저장소를 고르지 못하면 Suspense 경계 안의 MemoSectionContent가 같은 오류를 던져 재시도 폴백이 받는다.
				}
			};

			void prefetch();
		},
		[queryClient, tab?.url],
	);

	return (
		<section
			data-testid="memo-panel"
			// 입력창이 이 경계에 딱 붙어 포커스 링(1px)이 좌우로 잘린다.
			// 세로는 form 의 py-1 덕에 살아남아 좌우만 안 보였다.
			className={cn(
				"flex flex-col overflow-hidden px-0.5",
				animateHeight &&
					"transition-[height] duration-[180ms] ease-out motion-reduce:transition-none",
			)}
			style={{ height: `${memoHeight}%` }}
		>
			<ErrorBoundary
				ref={loginBoundaryRef}
				FallbackComponent={MemoErrorFallback}
			>
				{isFormQueryReady ? (
					<Suspense fallback={<MemoFormSkeleton />}>
						<MemoSectionContent tracking={tracking} isAiTabOpen={isAiTabOpen} />
					</Suspense>
				) : (
					<MemoFormSkeleton />
				)}
			</ErrorBoundary>
		</section>
	);
}

const MemoSectionContent = ({
	tracking,
	isAiTabOpen,
}: {
	tracking: PastMemoTracking;
	isAiTabOpen: boolean;
}) => {
	const { data: memoStore } = useMemoStoreQuery();
	const { data: highlightStore } = useHighlightStoreQuery();
	const { user } = useSupabaseUserQuery();
	const { data: tab } = useTabQuery();
	const userId = user?.data.user?.id;
	const isGuest = memoStore.kind === "local";
	const scope = `${tab?.id}:${tab?.url ? getPageKey(tab.url) : ""}`;
	tracking.updateContext(userId, scope);
	useEffect(() => tracking.cancelOutsideScope(scope), [tracking, scope]);

	// 세션은 있는데 사용자를 확인하지 못한 경우. 비로그인은 사용자가 없는 것이 정상이다.
	if (!isGuest && !userId) {
		return <MemoUnavailable />;
	}

	return (
		<>
			{/* 공지는 로그인한 사용자에게만 띄운다. */}
			{userId && <NoticeBanner />}
			<PageHighlights
				key={`${userId ?? "guest"}:${tab?.id}:${tab?.url ? getPageKey(tab.url) : ""}`}
				userId={userId}
				highlightStore={highlightStore}
				tabId={tab?.id}
				url={tab?.url ?? ""}
			/>
			<MemoSectionBody
				key={userId ?? "guest"}
				userId={userId}
				isGuest={isGuest}
				tracking={tracking}
				isAiTabOpen={isAiTabOpen}
			/>
		</>
	);
};

const MemoSectionBody = ({
	userId,
	isGuest,
	tracking,
	isAiTabOpen,
}: {
	/** 로그인한 사용자 id. 비로그인이면 없다 */
	userId: string | undefined;
	isGuest: boolean;
	tracking: PastMemoTracking;
	isAiTabOpen: boolean;
}) => {
	const fieldResizeState = useMemoFieldRatios();
	const { data: tab } = useTabQuery();
	const reviewPrompt = useReviewPrompt({ userId, isAiTabOpen });
	const guestBanner = useGuestLoginBanner({ isGuest });
	const migration = useGuestMigration({ userId });
	const { notifySaved: notifyReviewPromptSaved } = reviewPrompt;
	const { notifySaved: notifyGuestBannerSaved } = guestBanner;
	const handleServerSaveSuccess = useCallback(() => {
		void notifyReviewPromptSaved();
		void notifyGuestBannerSaved();
	}, [notifyReviewPromptSaved, notifyGuestBannerSaved]);
	// 후보 조회를 기다리는 동안 폼 전체를 스켈레톤으로 바꾸지 않도록 Suspense 없이 읽는다.
	const {
		memos,
		samePathMemos,
		isMemoLocked,
		isMemoLoadFailed,
		refetchMemoCandidates,
	} = useMemoCandidatesQuery({ url: tab?.url ?? "" });
	const queryClient = useQueryClient();
	const { mutate: deleteMemos } = useDeleteMemosMutation();
	const { mutate: restoreMemos } = useRestoreMemosMutation();
	// 기기 저장소는 오프라인에서도 쓸 수 있으므로 비로그인은 오프라인 제한을 받지 않는다.
	const isOffline = !useOnlineStatus() && !isGuest;
	// handleUndoClick은 삭제 시점에 한 번 만들어져 토스트에 붙는다. 그 사이 오프라인으로
	// 바뀌어도 최신 상태를 보도록 값이 아니라 ref로 읽는다.
	const isOfflineRef = useRef(isOffline);
	isOfflineRef.current = isOffline;
	// 쿼리만 다른 주소에 남긴 메모. 현재 주소에 메모가 없을 때도 고를 수 있게 후보로 보여 준다.
	const otherUrlMemos = samePathMemos.filter(
		(samePathMemo) => !memos.some((memo) => memo.id === samePathMemo.id),
	);
	const hasOnlyOtherUrlMemos = memos.length === 0 && otherUrlMemos.length > 0;
	const pageKey = tab?.url ? getPageKey(tab.url) : "";
	const editorScope = `${tab?.id}:${pageKey}`;
	const [selection, setSelection] = useState<{
		scope: string;
		memoId: number | null;
		memo: Database["memo"]["Tables"]["memo"]["Row"] | null;
		/** 같은 페이지에 메모가 있어도 새로 만드는 중. 첫 저장이 끝나 목록에 나타나면 그 메모 선택으로 바뀐다 */
		isNew?: boolean;
	} | null>(null);
	// 새 메모의 첫 insert로 정해진 id. 조회 캐시가 따라오면 선택을 이 id로 옮긴다.
	const [createdMemo, setCreatedMemo] = useState<{
		scope: string;
		memoId: number;
	} | null>(null);
	// 새 메모를 시작할 때마다 올려 폼을 새로 만든다. 직전 메모의 입력·저장 상태가 새 메모에 남지 않게 한다.
	const [newMemoSequence, setNewMemoSequence] = useState<{
		scope: string;
		count: number;
	} | null>(null);
	const switchHandleRef = useRef<IFMemoFormSwitchHandle | null>(null);
	// 직전에 편집한 메모. 목록의 '편집 중' 표시와 목록 버튼을 다시 눌렀을 때 돌아갈 곳에 쓴다.
	const [lastEditedMemo, setLastEditedMemo] = useState<{
		scope: string;
		memoId: number;
	} | null>(null);
	// 열려 있는 폼이 전환 전 저장 중인지. 폼 밖 헤더 버튼을 막는다.
	const [isFormBusy, setIsFormBusy] = useState(false);
	const [preservedDraft, setPreservedDraft] = useState<{
		scope: string;
		value: MemoInput;
	} | null>(null);
	// 사용자가 "다른 메모 선택"으로 목록을 직접 요청한 페이지. 이 페이지에서는 메모를 자동으로 고르지 않는다.
	const [candidateListScope, setCandidateListScope] = useState<string | null>(
		null,
	);
	const isCandidateListRequested = candidateListScope === editorScope;
	// 같은 글 알림에서 연 과거 메모. 탭·페이지가 바뀌면 scope가 달라져 자동으로 닫힌다.
	const [openedPastMemo, setOpenedPastMemo] = useState<{
		scope: string;
		memoId: number;
		url: string;
		title: string;
		attempt: PastMemoAttempt;
	} | null>(null);
	const currentOpenedPastMemo =
		openedPastMemo?.scope === editorScope &&
		tracking.isCurrent(openedPastMemo.attempt)
			? openedPastMemo
			: null;
	const currentSelection = selection?.scope === editorScope ? selection : null;
	const currentDraft =
		preservedDraft?.scope === editorScope ? preservedDraft.value : null;
	const createdMemoId =
		createdMemo?.scope === editorScope ? createdMemo.memoId : null;
	const createdMemoRow = memos.find((memo) => memo.id === createdMemoId);
	const formKey =
		newMemoSequence?.scope === editorScope
			? `${editorScope}:new-${newMemoSequence.count}`
			: editorScope;

	useEffect(() => {
		if (selection && selection.scope !== editorScope) {
			setSelection(null);
			setPreservedDraft(null);
			return;
		}
		// 후보가 아직 없으면(대기·실패) 빈 목록을 "메모 없음"으로 오판해 새 메모를 고르지 않도록 기다린다.
		if (isMemoLocked) {
			return;
		}
		// 현재 주소에 메모가 있으면 가장 최근 수정한 메모를 연다. 메모가 없으면 새 메모로 시작한다.
		// 현재 주소에 메모가 없고 다른 주소의 메모만 있으면 자동으로 고르지 않고 후보 화면을 띄운다.
		if (
			!selection &&
			!currentDraft &&
			!isCandidateListRequested &&
			!hasOnlyOtherUrlMemos
		) {
			setSelection({
				scope: editorScope,
				memoId: memos[0]?.id ?? null,
				memo: memos[0] ?? null,
			});
			return;
		}
		// 새 메모의 첫 저장이 조회 캐시에 반영되면 그 메모를 선택한다.
		if (currentSelection?.isNew && createdMemoRow) {
			setSelection({
				scope: editorScope,
				memoId: createdMemoRow.id,
				memo: createdMemoRow,
			});
			return;
		}
		if (
			currentSelection?.memoId === null &&
			!currentSelection.isNew &&
			memos.length === 1 &&
			!isCandidateListRequested
		) {
			setSelection({
				...currentSelection,
				memoId: memos[0].id,
				memo: memos[0],
			});
		}
	}, [
		selection,
		currentSelection,
		currentDraft,
		editorScope,
		memos,
		hasOnlyOtherUrlMemos,
		isCandidateListRequested,
		isMemoLocked,
		createdMemoRow,
	]);

	const candidateMemos = [...memos, ...otherUrlMemos];
	const selectedMemo = candidateMemos.find(
		(candidate) => candidate.id === currentSelection?.memoId,
	);
	const activeMemo = currentSelection
		? (selectedMemo ?? currentSelection.memo ?? undefined)
		: !currentDraft && memos.length >= 1
			? memos[0]
			: undefined;
	const isSelectedMemoMissing =
		currentSelection?.memoId !== null &&
		currentSelection?.memoId !== undefined &&
		!selectedMemo;
	const hasUnselectedCollision =
		currentSelection?.memoId === null &&
		!currentSelection.isNew &&
		memos.length > 1;
	// 지금 편집하는 메모(새 메모는 첫 저장으로 만들어진 메모)를 뺀 최근 수정 메모 중 카테고리가 있는 첫 메모의 카테고리
	const editingMemoId = activeMemo?.id ?? createdMemoId;
	const siblingCategoryId =
		memos.find((memo) => memo.id !== editingMemoId && memo.category_id !== null)
			?.category_id ?? null;

	const isCandidateListVisible =
		(hasOnlyOtherUrlMemos || isCandidateListRequested || !!currentDraft) &&
		!currentSelection;
	const lastEditedMemoId =
		lastEditedMemo?.scope === editorScope ? lastEditedMemo.memoId : null;

	const rememberEditingMemo = () => {
		const editingMemoIdToRemember = currentSelection?.memoId ?? createdMemoId;
		if (editingMemoIdToRemember !== null) {
			setLastEditedMemo({
				scope: editorScope,
				memoId: editingMemoIdToRemember,
			});
		}
	};

	const openCandidateList = () => {
		rememberEditingMemo();
		setCandidateListScope(editorScope);
		setSelection(null);
	};

	/**
	 * 대기열 flush 도중 다른 메모로 새로 저장된(충돌) 항목을 처리한다.
	 * @description 지금 편집 중인 메모가 충돌한 경우에만 편집기를 새 메모로 전환하고 토스트를 띄운다.
	 * 편집 중이 아닌 메모의 충돌은 화면에 알리지 않고 캐시 무효화로만 반영한다.
	 */
	const handleOfflineMemoConflict = (conflict: IFOfflineMemoConflict) => {
		const isEditingConflictedMemo =
			currentSelection !== null &&
			currentSelection.memoId === (conflict.oldMemoId ?? null);

		if (!isEditingConflictedMemo) {
			return;
		}

		setSelection({
			scope: editorScope,
			memoId: conflict.newMemoId,
			memo: null,
		});

		toast({
			title: I18n.get("memo_offline_conflict"),
			action: (
				<ToastAction
					altText={I18n.get("memo_choose_other")}
					onClick={openCandidateList}
				>
					{I18n.get("memo_choose_other")}
				</ToastAction>
			),
		});
	};

	// 서버가 새 메모를 저장 한도로 거절하면 보류하고, 여유가 생기면 보류해 둔 초안을 다시 저장한다.
	const { isMemoLimited, markLimited } = useMemoLimitGate();
	const { syncStatus, lastFlushHadNetworkError, retrySync } =
		useOfflineMemoSync({
			userId,
			onConflict: handleOfflineMemoConflict,
			onMemoLimit: markLimited,
			isMemoLimited,
		});
	const isSyncing = syncStatus === "syncing";
	const isSyncFailed = syncStatus === "syncFailed";
	// 같은 URL의 id 없는 오프라인 항목은 대기열에서 한 칸으로 합쳐지므로, 메모가 있는 페이지에서는 새 메모를 막는다.
	const newMemoDisabledReason =
		memos.length > 0
			? getOfflineControlDisabledReason({
					isOffline,
					isSyncing,
					kind: "create",
				})
			: undefined;

	const handleMemoSelect = (memoId: number) => {
		setCandidateListScope(null);
		setSelection({
			scope: editorScope,
			memoId,
			memo: candidateMemos.find((candidate) => candidate.id === memoId) ?? null,
		});
	};

	// 사이드 패널의 메모 조회 키(["memo", ...])는 memos() 무효화에 걸리지 않아 따로 무효화한다.
	// 다른 주소의 메모도 지울 수 있으므로 같은 경로의 후보 목록도 함께 무효화한다.
	const invalidateCurrentPageMemos = async () => {
		await queryClient.invalidateQueries({
			queryKey: QUERY_KEY.memo({ url: pageKey }),
		});
		await queryClient.invalidateQueries({
			queryKey: QUERY_KEY.samePathMemosPrefix(),
		});
	};

	const handleMemoDelete = (memoId: number) => {
		if (isOffline || isSyncing) {
			return;
		}

		deleteMemos([memoId], { onSettled: invalidateCurrentPageMemos });

		const handleUndoClick = () => {
			// 토스트가 떠 있는 사이 오프라인으로 바뀌었을 수 있어 클릭 시점의 값을 ref로 읽는다.
			if (isOfflineRef.current) {
				return;
			}

			restoreMemos([memoId], { onSettled: invalidateCurrentPageMemos });
		};

		toast({
			title: I18n.get("memo_candidates_deleted"),
			action: (
				<ToastAction altText={I18n.get("undo")} onClick={handleUndoClick}>
					{I18n.get("undo")}
				</ToastAction>
			),
		});
	};

	const handlePastMemoOpen = (duplicate: IFPastMemoDuplicate) => {
		const attempt = tracking.start(duplicate.source);
		if (!attempt) return;
		setOpenedPastMemo({
			attempt,
			scope: editorScope,
			memoId: duplicate.id,
			url: duplicate.url,
			title: duplicate.title,
		});
	};

	/**
	 * 새 메모를 시작한다.
	 * @description 열려 있는 폼이 있으면 그 메모를 먼저 저장하고, 저장에 실패하면 시작하지 않는다.
	 * 이미 새 메모 화면이면 아무것도 바꾸지 않고 본문에 초점만 둔다.
	 */
	const handleNewMemoClick = async () => {
		if (newMemoDisabledReason) {
			return;
		}

		const switchHandle = switchHandleRef.current;
		if (switchHandle) {
			if (
				isNewMemoScreen({
					selection: currentSelection,
					pageMemoCount: memos.length,
					createdMemoId,
				})
			) {
				switchHandle.focusBody();
				return;
			}
			const leaveResult = await switchHandle.leave();
			if (!leaveResult.isLeavable) {
				return;
			}
		}

		rememberEditingMemo();
		setCandidateListScope(null);
		setCreatedMemo(null);
		setNewMemoSequence((previous) => ({
			scope: editorScope,
			count: previous?.scope === editorScope ? previous.count + 1 : 1,
		}));
		setSelection({
			scope: editorScope,
			memoId: null,
			memo: null,
			isNew: true,
		});
	};

	/**
	 * 헤더 목록 버튼. 편집 중이면 저장을 마치고 목록으로, 목록이면 직전에 편집한 메모로 돌아간다.
	 * @description 직전 메모가 지워졌으면 가장 최근에 수정한 메모를 연다.
	 */
	const handleListClick = async () => {
		if (isCandidateListVisible) {
			const returnMemoId =
				candidateMemos.find((candidate) => candidate.id === lastEditedMemoId)
					?.id ?? memos[0]?.id;
			if (returnMemoId !== undefined) {
				handleMemoSelect(returnMemoId);
			}
			return;
		}

		const leaveResult = (await switchHandleRef.current?.leave()) ?? {
			isLeavable: true,
		};
		if (leaveResult.isLeavable) {
			handleOtherMemoClick(leaveResult.draft);
		}
	};

	const handleMemoCreate = useCallback(
		(memoId: number) => {
			setCreatedMemo({ scope: editorScope, memoId });
			// 새 메모가 늘었으니 남은 저장 개수 안내가 바로 맞도록 보유 수를 다시 읽는다.
			void queryClient.invalidateQueries({ queryKey: billingQueryKey.all() });
		},
		[editorScope, queryClient],
	);

	const handleOtherMemoClick = (draft?: MemoInput) => {
		if (draft) {
			setPreservedDraft({ scope: editorScope, value: draft });
		}
		openCandidateList();
	};

	const reviewPromptBanner = reviewPrompt.isVisible && (
		<ReviewPromptBanner
			onClose={reviewPrompt.handleClose}
			onOpenReview={reviewPrompt.handleOpenReview}
			onNeverShow={reviewPrompt.handleNeverShow}
		/>
	);

	const migrationStatus = (
		<MigrationStatus
			status={migration.status}
			onRetry={() => void migration.retry()}
			onClose={migration.dismiss}
		/>
	);

	const guestLoginBanner = guestBanner.variant && (
		<GuestLoginBanner
			variant={guestBanner.variant}
			memoCount={guestBanner.memoCount}
			onClose={(variant) => void guestBanner.dismiss(variant)}
		/>
	);

	// 후보를 받기 전에는 목록·선택 로직을 돌리지 않고 잠긴 폼을 그린다. key가 같아 도착 뒤에도 같은 폼을 이어 쓴다.
	if (isMemoLocked) {
		return (
			<>
				<MemoHeader />
				{migrationStatus}
				<MemoForm
					key={editorScope}
					fieldResizeState={fieldResizeState}
					isMemoLocked
					isMemoLoadFailed={isMemoLoadFailed}
					onMemoRetryClick={refetchMemoCandidates}
				/>
				{reviewPromptBanner}
				{guestLoginBanner}
			</>
		);
	}

	return (
		<>
			<MemoHeader
				memoData={activeMemo}
				actions={
					memos.length > 0
						? {
								memoCount: memos.length,
								isListOpen: isCandidateListVisible,
								isBusy: isFormBusy,
								newMemoDisabledReason,
								onListClick: () => void handleListClick(),
								onNewMemoClick: () => void handleNewMemoClick(),
							}
						: undefined
				}
			/>
			{migrationStatus}
			{currentOpenedPastMemo && (
				<PastMemoView
					memoId={currentOpenedPastMemo.memoId}
					title={currentOpenedPastMemo.title}
					url={currentOpenedPastMemo.url}
					attempt={currentOpenedPastMemo.attempt}
					tracking={tracking}
					onBackClick={() => {
						tracking.finish(currentOpenedPastMemo.attempt, "cancelled");
						setOpenedPastMemo(null);
					}}
				/>
			)}
			{/* 작성 중 내용과 자동 저장 상태를 지키려고 폼을 언마운트하지 않고 숨긴다. */}
			<div className={cn(currentOpenedPastMemo ? "hidden" : "contents")}>
				{currentDraft && <PreservedDraft draft={currentDraft} />}
				{isCandidateListVisible ? (
					<MemoCandidateList
						memos={memos}
						otherUrlMemos={otherUrlMemos}
						onMemoSelect={handleMemoSelect}
						onNewMemoClick={() => void handleNewMemoClick()}
						newMemoDisabledReason={newMemoDisabledReason}
						editingMemoId={lastEditedMemoId}
						onMemoDelete={handleMemoDelete}
						isOffline={isOffline}
						isSyncing={isSyncing}
					/>
				) : (
					<MemoForm
						key={formKey}
						fieldResizeState={fieldResizeState}
						isNewMemo={currentSelection?.isNew}
						onMemoCreate={handleMemoCreate}
						isMemoLimited={isMemoLimited}
						onMemoLimit={markLimited}
						switchHandleRef={switchHandleRef}
						onBusyChange={setIsFormBusy}
						selectedMemo={activeMemo}
						isSelectedMemoMissing={
							isSelectedMemoMissing || hasUnselectedCollision
						}
						isSyncing={isSyncing}
						isSyncFailed={isSyncFailed}
						hasSyncNetworkError={lastFlushHadNetworkError}
						onRetrySync={retrySync}
						onPastMemoOpen={handlePastMemoOpen}
						onServerSaveSuccess={handleServerSaveSuccess}
						isStorageBlocked={guestBanner.isStorageBlocked}
						pageMemoCount={memos.length}
						siblingCategoryId={siblingCategoryId}
					/>
				)}
			</div>
			{reviewPromptBanner}
			{guestLoginBanner}
		</>
	);
};

const PreservedDraft = ({ draft }: { draft: MemoInput }) => (
	<details className="rounded-md border p-2 text-xs">
		<summary>{I18n.get("memo_candidates_preserved_draft")}</summary>
		<pre className="max-h-28 overflow-auto whitespace-pre-wrap break-words">
			{[draft.title, draft.memo, draft.impression, draft.actionItem]
				.filter(Boolean)
				.join("\n\n")}
		</pre>
	</details>
);

interface MemoSectionProps {
	memoHeight: number;
	animateHeight: boolean;
	/** AI 탭이 열려 있는지. 열려 있으면 리뷰 요청 배너를 새로 띄우지 않는다 */
	isAiTabOpen: boolean;
}
