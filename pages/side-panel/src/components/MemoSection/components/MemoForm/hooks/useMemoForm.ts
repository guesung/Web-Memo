import type { MemoInput } from "@src/types/Input";
import {
	type QueryClient,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import type { TMemoStatusKey } from "@web-memo/shared/constants";
import {
	memoQueryOptions,
	useDebounce,
	useDidMount,
	useMemoPatchMutation,
	useMemoStoreQuery,
	useMemoUpsertMutation,
	useSupabaseUserQuery,
	useTabQuery,
} from "@web-memo/shared/hooks";
import {
	analytics,
	type TCategoryChangeSource,
} from "@web-memo/shared/modules/analytics";
import { bridge } from "@web-memo/shared/modules/extension-bridge";
import type { Database } from "@web-memo/shared/types";
import { isNetworkError } from "@web-memo/shared/utils";
import { getTabInfo } from "@web-memo/shared/utils/extension";
import { isMemoLimitError } from "@web-memo/shared/utils/memo-limit";
import { useCallback, useEffect, useRef, useState } from "react";
import { useFormContext } from "react-hook-form";
import useOnlineStatus from "../../../../../hooks/useOnlineStatus";
import usePendingOfflineMemo from "../../../../../hooks/usePendingOfflineMemo";
import {
	enqueueOfflineMemo,
	hasPendingOfflineMemo,
} from "../../../../../utils/offlineMemoQueue";
import { useMemoTitleSync } from "./useMemoTitleSync";

/**
 * 사이드 패널 하단 SaveStatus가 그리는 저장 상태.
 * @description empty·saved·slow·failed·retrying은 온라인 저장(upsert)의 상태 머신이다.
 * offline·offlineIdle·syncing·syncFailed는 오프라인 대기열의 상태로, MemoForm/index.tsx가
 * `hasPendingOfflineItem`·오프라인 여부·동기화 상태를 보고 이 값 위에 덮어 그린다.
 * device는 비로그인(기기 저장소)의 상태로, 같은 곳에서 덮어 그린다.
 * memoLimited는 저장 한도로 거절돼 새 메모가 이 기기에만 보관된 상태다.
 */
export type TSaveStatus =
	| "empty"
	| "saved"
	| "slow"
	| "failed"
	| "retrying"
	| "offline"
	| "offlineIdle"
	| "syncing"
	| "syncFailed"
	| "device"
	| "memoLimited";

type MemoRow = Database["memo"]["Tables"]["memo"]["Row"];

interface SaveMemoOptions extends Partial<MemoInput> {
	tabInfo?: { title: string; favIconUrl?: string; url: string };
	memoId?: number;
}

interface UseMemoFormProps {
	onSaveSuccess?: (memoInput: MemoInput) => void;
	/** 서버가 저장을 받아들였을 때만 불린다. 오프라인 대기열에 넣거나 동기화로 회복한 저장은 부르지 않는다 */
	onServerSaveSuccess?: () => void;
	selectedMemo?: Database["memo"]["Tables"]["memo"]["Row"];
	/** 메모 후보 조회가 끝나지 않았거나 데이터 없이 실패했는지. 켜져 있으면 저장·토글·카테고리 변경을 보내지 않는다 */
	isMemoLocked?: boolean;
	/** 오프라인 대기열을 서버로 올리는 중인지. 켜져 있으면 카테고리·상태 토글을 막는다 */
	isSyncing?: boolean;
	/** 같은 페이지에 메모가 있어도 새로 만드는 중인지. 켜져 있으면 유일한 메모를 편집 대상으로 잡지 않고 첫 저장을 항상 insert로 보낸다 */
	isNewMemo?: boolean;
	/** 저장 시점에 이 페이지에 있는 메모 수. 첫 작성 이벤트에 싣는다 */
	pageMemoCount?: number;
	/** 첫 insert가 끝나 새 메모의 id가 정해졌을 때. 선택을 그 id로 옮기는 쪽이 쓴다 */
	onMemoCreate?: (memoId: number) => void;
	/** 서버가 새 메모를 저장 한도로 거절했을 때. 작성문은 로컬 초안(대기열)에 남는다 */
	onMemoLimit?: () => void;
	/** 저장 한도로 새 메모를 보류 중인지. 켜져 있으면 새 메모는 서버로 보내지 않고 로컬 초안에만 둔다 */
	isMemoLimited?: boolean;
}

/** 선택한 메모의 폼 값과 저장 순서를 관리한다. */
export default function useMemoForm({
	onSaveSuccess,
	onServerSaveSuccess,
	selectedMemo,
	isMemoLocked = false,
	isSyncing = false,
	isNewMemo = false,
	pageMemoCount,
	onMemoCreate,
	onMemoLimit,
	isMemoLimited = false,
}: UseMemoFormProps = {}) {
	const { setValue, getValues } = useFormContext<MemoInput>();
	const { debounce, abortDebounce } = useDebounce();
	const { debounce: debounceTitle, abortDebounce: abortTitleDebounce } =
		useDebounce();
	const queryClient = useQueryClient();
	const { data: tab } = useTabQuery();
	const { data: memoStore } = useMemoStoreQuery();
	const isGuest = memoStore.kind === "local";
	// 기기 저장소는 오프라인에서도 저장되므로 비로그인은 오프라인 제한을 받지 않는다.
	const isOffline = !useOnlineStatus() && !isGuest;
	const { user } = useSupabaseUserQuery();
	const userId = user.data.user?.id;
	const isMountedRef = useRef(true);
	useEffect(() => {
		isMountedRef.current = true;
		return () => {
			isMountedRef.current = false;
		};
	}, []);
	const currentUserIdRef = useRef(userId);
	currentUserIdRef.current = userId;
	const authEpochRef = useRef({ userId, epoch: 0 });
	if (authEpochRef.current.userId !== userId) {
		authEpochRef.current = { userId, epoch: authEpochRef.current.epoch + 1 };
	}
	// Suspense로 읽으면 조회를 기다리는 동안 폼 전체가 스켈레톤으로 바뀐다. 잠금 판단은 MemoSection이 맡는다.
	const { data: memoQueryData, refetch: refetchMemo } = useQuery({
		...memoQueryOptions({ memoStore, url: tab?.url ?? "" }),
		// MemoSection이 같은 키를 이미 prefetch했으므로 마운트 때 한 번 더 조회하지 않는다.
		refetchOnMount: false,
	});
	const onlyMemo =
		memoQueryData?.data?.length === 1 ? memoQueryData.data[0] : undefined;
	// 잠긴 동안에는 캐시에 남은 메모도 편집 대상으로 삼지 않는다. 새 메모는 같은 페이지의 기존 메모를 대상으로 잡지 않는다.
	const memoData =
		isMemoLocked || isNewMemo ? undefined : (selectedMemo ?? onlyMemo);
	const pendingOfflineMemo = usePendingOfflineMemo({
		userId,
		memoId: memoData?.id,
		url: tab?.url ?? "",
	});
	const pendingOfflineItem =
		pendingOfflineMemo.status === "present"
			? pendingOfflineMemo.item
			: undefined;
	const hasPendingOfflineItem = pendingOfflineMemo.status === "present";
	const titleSync = useMemoTitleSync({
		onTitleUpdate: (title) => setValue("title", title),
		initialSavedTitle: memoData?.title,
		memoId: memoData?.id,
		isMemoResolved: !isMemoLocked,
		pageUrl: tab?.url,
		pageTitle: tab?.title,
	});
	const [firstSavedMemoId, setFirstSavedMemoId] = useState<number | null>(null);
	// 첫 insert가 끝난 뒤 조회 캐시가 따라오기 전의 저장(대기 중이던 재호출 포함)이 또 insert하지 않도록 id를 ref로도 쥔다.
	const firstSavedMemoIdRef = useRef<number | null>(null);
	const saveFirstSavedMemoId = useCallback((memoId: number | null) => {
		firstSavedMemoIdRef.current = memoId;
		setFirstSavedMemoId(memoId);
	}, []);
	/** 아직 만들어지지 않은 새 메모가 본문(느낀 점·액션 아이템 포함)이 빈 상태인지 */
	const isBlankNewMemo = () => {
		if (!isNewMemo || firstSavedMemoIdRef.current !== null) {
			return false;
		}
		const { memo, impression, actionItem } = getValues();

		return ![memo, impression, actionItem].some((text) => text?.trim());
	};

	const titlePageRef = useRef("");
	useEffect(() => {
		const pageKey = `${tab?.id}:${tab?.url}`;
		if (titlePageRef.current !== pageKey) {
			abortTitleDebounce();
			saveFirstSavedMemoId(null);
			titlePageRef.current = pageKey;
		}
	}, [tab?.id, tab?.url, abortTitleDebounce, saveFirstSavedMemoId]);
	const { mutate: upsertMemo } = useMemoUpsertMutation();
	const { mutate: patchMemo } = useMemoPatchMutation();
	// 동시 upsert를 막는 내부 큐 게이트. ref로 두는 이유는 onSuccess 안에서 대기 저장을
	// 곧바로 재실행할 때 state의 배치 지연 없이 최신 값을 즉시 읽어야 하기 때문이다.
	const isSavingRef = useRef(false);
	// "다른 메모 선택" 버튼을 막는 반응형 상태. 동시 저장을 막는 게이트 자체는 isSavingRef가 맡는다.
	const [isWritePending, setIsWritePending] = useState(false);
	const [saveStatus, setSaveStatus] = useState<TSaveStatus>("empty");
	// 저장이 1초를 넘기면 진행 중(slow) 또는 다시 시도 중(retrying) 표시로 넘어간다.
	const slowSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const initializedMemoIdRef = useRef<number | null>(null);
	const hasInitializedMemoRef = useRef(false);
	const hasEditedMemoRef = useRef(false);
	/** 입력했지만 아직 저장 요청이 나가지 않은 변경이 있는지. 전환 전 저장을 건너뛸지 판단한다. */
	const hasUnsavedChangeRef = useRef(false);
	const pendingDataRef = useRef<SaveMemoOptions | null>(null);
	const waitingForLookupRef = useRef(false);

	useDidMount(() => {
		bridge.handle.REFETCH_THE_MEMO_LIST_FROM_WEB(refetchMemo);
		bridge.handle.REFETCH_THE_MEMO_LIST_FROM_EXTENSION(refetchMemo);
	});

	useEffect(() => {
		return () => {
			if (slowSaveTimerRef.current) {
				clearTimeout(slowSaveTimerRef.current);
			}
		};
	}, []);

	useEffect(
		function initMemoData() {
			const currentMemoId = memoData?.id ?? null;
			const isNewMemo = initializedMemoIdRef.current !== currentMemoId;
			const isFirstSaveOfEditedDraft =
				hasInitializedMemoRef.current &&
				hasEditedMemoRef.current &&
				initializedMemoIdRef.current === null &&
				currentMemoId !== null;

			// 저장이 진행 중이거나 실패해서 재시도를 기다리는 동안에는 이 화면의 memoData 변화만으로
			// 폼 값과 저장 상태를 덮지 않는다. 지금 붙들고 있는 저장의 중간 상태일 뿐이다.
			const isSavingOrRecovering =
				isSavingRef.current ||
				saveStatus === "failed" ||
				saveStatus === "retrying";

			if (isSavingOrRecovering) {
				return;
			}

			if (isNewMemo && !isFirstSaveOfEditedDraft) {
				setValue("memo", memoData?.memo ?? "");
				setValue("impression", memoData?.impression ?? "");
				setValue("actionItem", memoData?.actionItem ?? "");

				if (slowSaveTimerRef.current) {
					clearTimeout(slowSaveTimerRef.current);
					slowSaveTimerRef.current = null;
				}
				setSaveStatus(currentMemoId === null ? "empty" : "saved");
			}
			initializedMemoIdRef.current = currentMemoId;
			hasInitializedMemoRef.current = true;

			if (!isFirstSaveOfEditedDraft) {
				setValue("isWish", memoData?.isWish ?? false);
				setValue("isStar", memoData?.isStar ?? false);
				setValue("isReading", memoData?.isReading ?? false);
				setValue("categoryId", memoData?.category_id ?? null);
				setValue("plannedDate", memoData?.plannedDate ?? null);
			}
		},
		[
			memoData?.id,
			memoData?.memo,
			memoData?.impression,
			memoData?.actionItem,
			memoData?.isWish,
			memoData?.isStar,
			memoData?.isReading,
			memoData?.category_id,
			memoData?.plannedDate,
			saveStatus,
			setValue,
		],
	);

	// 대기열 항목은 비동기로 읽히므로, 어느 대상에 대해 이미 채웠는지 기억해 한 번만 덮는다.
	const restoredPendingTargetKeyRef = useRef<string | null>(null);

	useEffect(
		function restorePendingOfflineDraft() {
			// 오프라인에서 쓴 본문은 서버 캐시에 없으므로, 페이지를 오갔다 돌아오면 initMemoData가
			// 이전 서버 본문으로 채운다. 이 대상의 대기 항목이 있으면 그 본문으로 덮는다.
			if (!pendingOfflineItem || hasEditedMemoRef.current) {
				return;
			}

			const isPendingItemForCurrentTarget =
				memoData?.id !== undefined
					? pendingOfflineItem.memoId === memoData.id
					: pendingOfflineItem.memoId === undefined &&
						pendingOfflineItem.url === tab?.url;

			if (!isPendingItemForCurrentTarget) {
				return;
			}

			const targetKey = `${userId ?? ""}|${memoData?.id ?? ""}|${tab?.url ?? ""}`;

			if (restoredPendingTargetKeyRef.current === targetKey) {
				return;
			}

			restoredPendingTargetKeyRef.current = targetKey;
			setValue("memo", pendingOfflineItem.data.memo);
			setValue("impression", pendingOfflineItem.data.impression);
			setValue("actionItem", pendingOfflineItem.data.actionItem);

			// 제목은 탭 제목 연동이 뒤이어 덮지 않도록 직접 입력한 제목과 같은 경로로 넣는다.
			if (
				pendingOfflineItem.data.title &&
				pendingOfflineItem.data.title !== tab?.title
			) {
				titleSync.handleTitleInputChange(pendingOfflineItem.data.title);
			}
		},
		[
			pendingOfflineItem,
			userId,
			memoData?.id,
			tab?.url,
			tab?.title,
			setValue,
			titleSync,
		],
	);

	const saveMemo = useCallback(
		async (overrides?: SaveMemoOptions) => {
			// 메모 조회가 끝나지 않았으면 무엇을 덮어쓸지 알 수 없다. 저장 요청 자체를 보내지 않는다.
			if (isMemoLocked) {
				return false;
			}
			if (pendingOfflineMemo.status === "loading") {
				waitingForLookupRef.current = true;
				hasUnsavedChangeRef.current = true;
				return false;
			}
			// 비로그인은 사용자 없이 기기 저장소에 저장한다. 로그인했는데 사용자가 없으면 저장하지 않는다.
			if (pendingOfflineMemo.status === "error" || (!userId && !isGuest)) {
				setSaveStatus("failed");
				hasUnsavedChangeRef.current = true;
				return false;
			}

			// 이미 저장 중이면 이 변경은 큐에 실려 다음 저장에 함께 나간다. 그 저장의 성패는
			// 이 호출이 아니라 그때의 onError가 들고 있으므로 여기서는 실패로 보지 않는다.
			if (isSavingRef.current) {
				pendingDataRef.current = overrides ?? null;
				return true;
			}

			const saveUserId = userId;
			const saveEpoch = authEpochRef.current.epoch;
			const isCurrentSave = () =>
				isMountedRef.current &&
				currentUserIdRef.current === saveUserId &&
				authEpochRef.current.epoch === saveEpoch;
			const currentValues = getValues();
			const memoInput: MemoInput = {
				title: overrides?.title ?? currentValues.title,
				memo: overrides?.memo ?? currentValues.memo,
				impression: overrides?.impression ?? currentValues.impression,
				actionItem: overrides?.actionItem ?? currentValues.actionItem,
				isWish: overrides?.isWish ?? currentValues.isWish,
				isStar: overrides?.isStar ?? currentValues.isStar,
				isReading: overrides?.isReading ?? currentValues.isReading,
				categoryId: overrides?.categoryId ?? currentValues.categoryId,
				// null은 "계획 해제"라는 값이므로 ??가 아니라 undefined 여부로 덮어쓴다.
				plannedDate:
					overrides?.plannedDate !== undefined
						? overrides.plannedDate
						: currentValues.plannedDate,
			};

			isSavingRef.current = true;
			setIsWritePending(true);
			pendingDataRef.current = null;
			hasUnsavedChangeRef.current = false;

			const failSave = () => {
				if (slowSaveTimerRef.current) {
					clearTimeout(slowSaveTimerRef.current);
					slowSaveTimerRef.current = null;
				}
				isSavingRef.current = false;
				setIsWritePending(false);
				pendingDataRef.current = null;
				hasUnsavedChangeRef.current = true;
				if (isCurrentSave()) setSaveStatus("failed");
			};
			let tabInfo: NonNullable<SaveMemoOptions["tabInfo"]>;
			try {
				tabInfo = overrides?.tabInfo ?? (await getTabInfo());
			} catch {
				failSave();
				return false;
			}
			if (!isCurrentSave()) {
				failSave();
				return false;
			}
			const memoId =
				overrides?.memoId ??
				memoData?.id ??
				firstSavedMemoIdRef.current ??
				undefined;

			// 데이터는 안전하게 남았으니(로컬 대기열 또는 서버) 저장 큐를 마저 비우고 성공으로 알린다.
			const completeSaveAsSaved = (
				resolveIsSaved: (isSaved: boolean) => void,
			) => {
				if (slowSaveTimerRef.current) {
					clearTimeout(slowSaveTimerRef.current);
					slowSaveTimerRef.current = null;
				}
				isSavingRef.current = false;
				setIsWritePending(false);
				if (isCurrentSave()) setSaveStatus("saved");
				if (isCurrentSave() && pendingDataRef.current !== null) {
					const pendingData = pendingDataRef.current;
					pendingDataRef.current = null;
					void saveMemo(pendingData);
				}
				if (isCurrentSave()) onSaveSuccess?.(memoInput);
				resolveIsSaved(true);
			};

			// 오프라인 대기열에 넣는다. 저장 자체는 안전하게 남으므로 "saved"로 조용히 마무리한다.
			const queueOffline = async (
				resolveIsSaved: (isSaved: boolean) => void,
				// 한도 거절·보류로 넣을 때는 null이다. 오프라인 대기열 지표에 섞지 않는다.
				trigger: "offline" | "network_error" | "already_queued" | null,
			) => {
				// 대기열은 로그인 사용자 전용이다. 기기 저장소는 이 경로로 오지 않는다.
				if (!isCurrentSave() || saveUserId === undefined) {
					failSave();
					resolveIsSaved(false);
					return;
				}

				try {
					await enqueueOfflineMemo({
						userId: saveUserId,
						memoId,
						url: tabInfo.url,
						baseUpdatedAt:
							memoId !== undefined ? memoData?.updated_at : undefined,
						data: {
							title: memoInput.title,
							memo: memoInput.memo,
							impression: memoInput.impression,
							actionItem: memoInput.actionItem,
							tabInfo,
						},
						queuedAt: Date.now(),
					});
					if (trigger !== null) {
						void Promise.resolve()
							.then(() =>
								analytics.trackEvent({
									name: "memo_offline_queued",
									params: { trigger, queue_contract_version: 2 },
								}),
							)
							.catch(() => {});
					}

					completeSaveAsSaved(resolveIsSaved);
				} catch {
					failSave();
					resolveIsSaved(false);
				}
			};

			// 오프라인 대기열은 서버 저장을 미루는 장치라 로그인 사용자만 쓴다. 기기 저장소는 곧바로 저장한다.
			let isAlreadyQueued = false;
			if (saveUserId !== undefined) {
				try {
					isAlreadyQueued = await hasPendingOfflineMemo({
						userId: saveUserId,
						memoId,
						url: tabInfo.url,
					});
				} catch {
					failSave();
					return false;
				}
			}
			if (!isCurrentSave()) {
				failSave();
				return false;
			}
			// 한도로 보류 중이면 새 메모만 서버로 보내지 않는다. 기존 메모 수정은 한도와 무관하다.
			const isHeldByMemoLimit = isMemoLimited && memoId === undefined;
			const shouldQueueOffline =
				saveUserId !== undefined &&
				(isOffline || isAlreadyQueued || isHeldByMemoLimit);

			if (shouldQueueOffline) {
				const trigger = isOffline
					? "offline"
					: isAlreadyQueued
						? "already_queued"
						: null;
				return new Promise<boolean>((resolveIsSaved) => {
					void queueOffline(resolveIsSaved, trigger);
				});
			}

			// 저장이 1초를 넘기면 진행 중 표시로 넘어간다. 그 전에 끝나면 성공은 조용히 지나간다.
			// 이미 실패해서 다시 시도하는 중(failed·retrying)이라면 slow로 덮지 않고 그대로 둔다.
			slowSaveTimerRef.current = setTimeout(() => {
				setSaveStatus((currentSaveStatus) =>
					currentSaveStatus === "failed" || currentSaveStatus === "retrying"
						? "retrying"
						: "slow",
				);
			}, 1000);

			return new Promise<boolean>((resolveIsSaved) => {
				upsertMemo(
					{
						id: memoId,
						url: tabInfo.url,
						forceInsert: isNewMemo,
						pageMemoCount,
						analyticsSource: "side_panel",
						analyticsUserId: saveUserId,
						data: {
							...tabInfo,
							// 사용자가 고친 제목이 탭 제목보다 우선이다. 비어 있을 때만 탭 제목으로 되돌린다.
							title: memoInput.title.trim() || tabInfo.title,
							memo: memoInput.memo,
							impression: memoInput.impression,
							actionItem: memoInput.actionItem,
							isWish: memoInput.isWish,
							isStar: memoInput.isStar,
							isReading: memoInput.isReading,
							category_id: memoInput.categoryId,
							plannedDate: memoInput.plannedDate,
						},
					},
					{
						onSuccess: (result) => {
							if (!isCurrentSave()) {
								failSave();
								resolveIsSaved(false);
								return;
							}
							if (memoId === undefined && result?.data?.[0]?.id) {
								saveFirstSavedMemoId(result.data[0].id);
								onMemoCreate?.(result.data[0].id);
							}
							completeSaveAsSaved(resolveIsSaved);
							onServerSaveSuccess?.();
						},
						onError: (error) => {
							// 네트워크 실패는 오프라인 대기열로 돌린다. 실패 토스트를 띄우지 않는다(QueryProvider).
							if (isNetworkError(error)) {
								void queueOffline(resolveIsSaved, "network_error");
								return;
							}

							// 한도 거절은 실패가 아니다. 작성문을 로컬 초안에 남기고 보류 상태로 알린다.
							if (isMemoLimitError(error)) {
								onMemoLimit?.();
								void queueOffline(resolveIsSaved, null);
								return;
							}

							// 실패 토스트와 Sentry 보고는 QueryProvider의 MutationCache가 이미 맡는다.
							// 여기서는 저장 상태만 되돌리고, 성패는 호출부가 UI 분기에 쓰도록 넘긴다.
							failSave();
							resolveIsSaved(false);
						},
					},
				);
			});
		},
		[
			isMemoLocked,
			getValues,
			memoData?.id,
			memoData?.updated_at,
			upsertMemo,
			onSaveSuccess,
			onServerSaveSuccess,
			isOffline,
			isGuest,
			userId,
			pendingOfflineMemo.status,
			isNewMemo,
			pageMemoCount,
			onMemoCreate,
			onMemoLimit,
			isMemoLimited,
			saveFirstSavedMemoId,
		],
	);

	/**
	 * 실패한 저장을 다시 시도한다.
	 * @description 자동 저장이 1초를 넘겨 실패로 이어지는 것과 달리, 사용자가 직접 누른 시도는
	 * 기다리지 않고 곧바로 다시 시도 중 표시로 넘어간다.
	 */
	useEffect(() => {
		if (
			waitingForLookupRef.current &&
			(pendingOfflineMemo.status === "absent" ||
				pendingOfflineMemo.status === "present")
		) {
			waitingForLookupRef.current = false;
			void saveMemo();
		}
	}, [pendingOfflineMemo.status, saveMemo]);

	/**
	 * 디바운스 콜백이 부를 최신 saveMemo.
	 * @description 콜백이 예약 시점 렌더의 saveMemo를 붙들면, 그 사이 큐 조회 상태가 바뀌어도 옛 상태로
	 * 저장을 판단한다(오류 상태에서 예약한 저장이 재시도 성공 뒤에 failed를 덮어쓴다). 실행 시점에 ref로 읽는다.
	 */
	const latestSaveMemoRef = useRef(saveMemo);
	useEffect(() => {
		latestSaveMemoRef.current = saveMemo;
	}, [saveMemo]);

	const handleSaveRetryClick = () => {
		setSaveStatus("retrying");
		if (pendingOfflineMemo.status === "error") {
			waitingForLookupRef.current = true;
			void pendingOfflineMemo.refresh();
			return;
		}
		void saveMemo();
	};

	const handleTitleChange = (text: string) => {
		hasEditedMemoRef.current = true;
		hasUnsavedChangeRef.current = true;
		titleSync.handleTitleInputChange(text);
		// 새 메모는 제목만 바꾼 채로는 빈 메모를 만들지 않는다. 본문이 채워지면 그 저장에 제목이 함께 나간다.
		debounceTitle(() =>
			isBlankNewMemo() ? undefined : latestSaveMemoRef.current({ title: text }),
		);
	};

	const handleMemoChange = useCallback(
		(text: string) => {
			hasEditedMemoRef.current = true;
			hasUnsavedChangeRef.current = true;
			setValue("memo", text);
			debounce(() => latestSaveMemoRef.current({ memo: text }));
		},
		[setValue, debounce],
	);

	const handleImpressionChange = useCallback(
		(text: string) => {
			hasEditedMemoRef.current = true;
			hasUnsavedChangeRef.current = true;
			setValue("impression", text);
			debounce(() => latestSaveMemoRef.current({ impression: text }));
		},
		[setValue, debounce],
	);

	const handleActionItemChange = useCallback(
		(text: string) => {
			hasEditedMemoRef.current = true;
			hasUnsavedChangeRef.current = true;
			setValue("actionItem", text);
			debounce(() => latestSaveMemoRef.current({ actionItem: text }));
		},
		[setValue, debounce],
	);

	/**
	 * 메모 카테고리를 바꾼다.
	 * @description 저장된 메모는 바로 patch하고, 실패하면 폼 값을 이전 카테고리로 되돌린다.
	 * 실패 알림은 QueryProvider의 MutationCache가 맡는다. 저장 전 메모는 폼 값만 바꾸고
	 * 첫 저장 때 함께 저장되므로 변경 이벤트도 따로 보내지 않는다.
	 */
	const updateCategory = (
		categoryId: number | null,
		source: TCategoryChangeSource,
	) => {
		// UI가 이미 잠금·오프라인·동기화 중에는 막지만, 그 사이 상태가 바뀌었을 수 있어 한 번 더 막는다.
		if (isMemoLocked || isOffline || isSyncing) {
			return;
		}

		hasEditedMemoRef.current = true;
		const previousCategoryId = getValues("categoryId");
		setValue("categoryId", categoryId);

		if (!memoData?.id) {
			return;
		}

		patchMemo(
			{
				id: memoData.id,
				request: { category_id: categoryId },
				categorySource: source,
			},
			{
				onError: () => {
					// 응답을 기다리는 사이 다른 카테고리를 골랐다면 그 선택을 덮지 않는다.
					const isStillRequestedCategory =
						getValues("categoryId") === categoryId;

					if (isStillRequestedCategory) {
						setValue("categoryId", previousCategoryId);
					}
				},
			},
		);
	};

	/**
	 * 메모 상태 하나를 반전시켜 저장한다.
	 * @description 저장 요청 전에 폼 값과 메모 조회 캐시를 먼저 바꿔 아이콘이 바로 반영되게 한다.
	 * 저장에 실패하면 폼 값과 캐시의 해당 필드를 되돌리고 `null`을 준다.
	 * 호출부는 이 `null`로 성공 토스트를 건너뛴다. 실패 알림 자체는 QueryProvider의 MutationCache가 맡는다.
	 */
	const toggleMemoStatus = async (statusKey: TMemoStatusKey) => {
		if (isMemoLocked || isOffline || isSyncing) {
			return null;
		}

		hasEditedMemoRef.current = true;
		const previousStatusValue = getValues(statusKey);
		const nextStatusValue = !previousStatusValue;
		const statusOverride: Partial<MemoInput> = {};
		statusOverride[statusKey] = nextStatusValue;

		setValue(statusKey, nextStatusValue);
		// id가 없는 신규 메모는 패치할 캐시 항목이 없으므로 기존 동작대로 저장 결과를 기다린다.
		const statusMemoId = memoData?.id;

		if (statusMemoId !== undefined) {
			patchMemoStatusCache({
				queryClient,
				memoId: statusMemoId,
				statusKey,
				statusValue: nextStatusValue,
			});
		}

		const isSaved = await saveMemo(statusOverride);

		if (!isSaved) {
			setValue(statusKey, previousStatusValue);

			if (statusMemoId !== undefined) {
				patchMemoStatusCache({
					queryClient,
					memoId: statusMemoId,
					statusKey,
					statusValue: previousStatusValue,
				});
			}
			return null;
		}

		return nextStatusValue;
	};

	/**
	 * 읽을 계획 날짜를 바꿔 저장한다. `null`이면 계획에서 뺀다.
	 * @description toggleMemoStatus와 같은 가드·낙관 반영·롤백을 따른다. 저장에 실패하면
	 * 폼 값과 캐시를 이전 날짜로 되돌리고 `undefined`를 준다(호출부가 성공 토스트를 건너뛴다).
	 * 성공하면 저장된 날짜 키(해제는 `null`)를 준다. 실패 알림은 MutationCache가 맡는다.
	 */
	const setPlannedDate = async (
		plannedDate: string | null,
	): Promise<{ plannedDate: string | null } | undefined> => {
		if (isMemoLocked || isOffline || isSyncing) {
			return undefined;
		}

		hasEditedMemoRef.current = true;
		const previousPlannedDate = getValues("plannedDate");
		const memoId = memoData?.id;

		setValue("plannedDate", plannedDate);
		if (memoId !== undefined) {
			patchPlannedDateCache({ queryClient, memoId, plannedDate });
		}

		const isSaved = await saveMemo({ plannedDate });

		if (!isSaved) {
			setValue("plannedDate", previousPlannedDate);
			if (memoId !== undefined) {
				patchPlannedDateCache({
					queryClient,
					memoId,
					plannedDate: previousPlannedDate,
				});
			}
			return undefined;
		}

		return { plannedDate };
	};

	const saveBeforeSwitch = async () => {
		if (isMemoLocked || isSavingRef.current) {
			return false;
		}
		// 본문이 빈 새 메모는 떠날 때 만들지 않는다. 대기 중인 제목 저장도 함께 취소한다.
		if (isBlankNewMemo()) {
			abortDebounce();
			abortTitleDebounce();
			return true;
		}
		// 바뀐 내용이 없으면 저장 왕복 없이 바로 넘어간다. 아무것도 쓰지 않은 새 메모가 빈 행으로 저장되는 것도 막는다.
		if (!hasUnsavedChangeRef.current) {
			return true;
		}

		abortDebounce();
		abortTitleDebounce();

		return saveMemo();
	};

	return {
		memoData,
		/** 첫 온라인 저장으로 생성된 메모의 ID. 조회 캐시에 반영된 뒤 최초 추천을 시작하는 데 사용한다. */
		firstSavedMemoId,
		/** 저장 중인 편집 대상을 바꾸지 않기 위한 내부 상태. */
		isWritePending,
		saveBeforeSwitch,
		/** 하단 바 SaveStatus가 그릴 저장 상태. offline·offlineIdle·syncing·syncFailed는 MemoForm/index.tsx가 덮어 그린다 */
		saveStatus,
		/** 지금 편집 중인 메모가 오프라인 대기열에 있는지. 저장 표시줄이 이 값으로 상태를 고른다 */
		hasPendingOfflineItem,
		/** 한도로 보류한 새 메모가 이 기기에만 보관돼 있는지. 저장 표시줄과 한도 안내가 쓴다 */
		isMemoLimitDraft:
			isMemoLimited &&
			hasPendingOfflineItem &&
			pendingOfflineItem?.memoId === undefined,
		pendingOfflineStatus: pendingOfflineMemo.status,
		handleSaveRetryClick,
		saveMemo,
		handleTitleChange,
		handleMemoChange,
		handleImpressionChange,
		handleActionItemChange,
		updateCategory,
		toggleMemoStatus,
		setPlannedDate,
	};
}

/**
 * `["memo"]` 접두사 캐시(현재 주소·같은 경로 후보)에서 해당 메모의 상태 필드 하나를 바꾼다.
 * @description 저장 응답과 재조회를 기다리지 않고 아이콘에 반영하기 위한 낙관적 갱신이다.
 * 웹 목록 캐시는 건드리지 않고 저장 뒤 invalidate에 맡긴다.
 */
export function patchMemoStatusCache({
	queryClient,
	memoId,
	statusKey,
	statusValue,
}: {
	queryClient: QueryClient;
	memoId: number;
	statusKey: TMemoStatusKey;
	statusValue: boolean;
}) {
	queryClient.setQueriesData<{ data: MemoRow[] | null }>(
		{ queryKey: ["memo"] },
		(cachedResponse) => {
			if (!Array.isArray(cachedResponse?.data)) {
				return cachedResponse;
			}

			return {
				...cachedResponse,
				data: cachedResponse.data.map((cachedMemo) =>
					cachedMemo.id === memoId
						? { ...cachedMemo, [statusKey]: statusValue }
						: cachedMemo,
				),
			};
		},
	);
}

/**
 * `["memo"]` 접두사 캐시에서 해당 메모의 읽을 계획 날짜를 바꾼다.
 * @description patchMemoStatusCache가 boolean 상태 전용이라 날짜는 따로 둔다. 낙관적 갱신 용도다.
 */
function patchPlannedDateCache({
	queryClient,
	memoId,
	plannedDate,
}: {
	queryClient: QueryClient;
	memoId: number;
	plannedDate: string | null;
}) {
	queryClient.setQueriesData<{ data: MemoRow[] | null }>(
		{ queryKey: ["memo"] },
		(cachedResponse) => {
			if (!Array.isArray(cachedResponse?.data)) {
				return cachedResponse;
			}

			return {
				...cachedResponse,
				data: cachedResponse.data.map((cachedMemo) =>
					cachedMemo.id === memoId
						? { ...cachedMemo, plannedDate }
						: cachedMemo,
				),
			};
		},
	);
}
