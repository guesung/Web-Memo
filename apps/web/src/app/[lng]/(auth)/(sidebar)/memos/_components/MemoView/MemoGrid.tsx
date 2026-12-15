"use client";

import {
	MasonryInfiniteGrid,
	type ReactInfiniteGridEvents,
} from "@egjs/react-infinitegrid";
import { DragBox } from "@src/components";
import type { LanguageType } from "@src/modules/i18n";
import useTranslation from "@src/modules/i18n/util.client";
import {
	reportMemoLoadStage,
	type TMemoLoadOutcome,
	type TMemoRoute,
} from "@src/modules/observability/client";
import { useQueryClient } from "@tanstack/react-query";
import { QUERY_KEY } from "@web-memo/shared/constants";
import {
	useDeleteMemosMutation,
	useKeyboardBind,
	useMemosUpsertMutation,
} from "@web-memo/shared/hooks";
import { analytics } from "@web-memo/shared/modules/analytics";
import { useSearchParams } from "@web-memo/shared/modules/search-params";
import type {
	GetMemoResponse,
	HighlightMemoLink,
	HighlightRow,
} from "@web-memo/shared/types";
import { ToastAction, toast } from "@web-memo/ui";
import { AnimatePresence } from "framer-motion";
import { useRouter } from "next/navigation";
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { useMemoSaveErrorToast } from "../../_hooks";
import type { TMemoListSort } from "../../_utils";
import {
	useDragSelection,
	useMemoSelection,
	useSuppressEscapeWhenMenuOpen,
} from "./_hooks";
import { useMemoSettings } from "./_hooks/useMemoSettings";
import DeleteConfirmDialog from "./DeleteConfirmDialog";
import MemoDomainEmptyState from "./MemoDomainEmptyState";
import MemoEmptyState from "./MemoEmptyState";
import MemoItem from "./MemoItem";
import { MemoItemSkeleton } from "./MemoItemSkeleton";
import MemoOptionHeader from "./MemoOptionHeader";
import MemoSearchEmptyState from "./MemoSearchEmptyState";
import MemoStatusEmptyState, {
	getStatusFilterOfRoute,
} from "./MemoStatusEmptyState";
import {
	armMemoRemoval,
	disarmMemoRemoval,
	settleMemoReflow,
} from "./memoReflow";
import {
	holdScrollPosition,
	restoreHeldScrollPosition,
} from "./scrollPositionHold";

const CONTAINER_ID = "memo-grid";

interface MemoGridProps extends LanguageType {
	memos: GetMemoResponse[];
	filterKey: string;
	/** 카드에 보이는 시각의 필드. 정렬 필드를 따른다. 없으면 수정 시각 */
	dateField?: TMemoListSort;
	highlightsByUrl: Map<string, HighlightRow[]>;
	sourcesByMemo: Map<number, HighlightMemoLink>;
	searchQuery: string;
	domain: string | undefined;
	hasNextPage: boolean;
	isFetchingNextPage: boolean;
	fetchNextPage: () => void;
	loadOutcome: TMemoLoadOutcome;
	route: TMemoRoute;
	navigationId: number | null;
}

export default function MemoGrid({
	lng,
	memos,
	filterKey,
	dateField,
	highlightsByUrl,
	sourcesByMemo,
	searchQuery,
	domain,
	hasNextPage,
	isFetchingNextPage,
	fetchNextPage,
	loadOutcome,
	route,
	navigationId,
}: MemoGridProps) {
	const { t } = useTranslation(lng);
	const router = useRouter();
	const searchParams = useSearchParams();
	const dragBoxRef = useRef<HTMLDivElement>(null);
	const gridRef = useRef<HTMLDivElement>(null);
	const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);

	const queryClient = useQueryClient();
	const notifyMemoSaveError = useMemoSaveErrorToast(lng);
	const { mutate: mutateDeleteMemo } = useDeleteMemosMutation();
	const { mutateAsync: upsertMemos } = useMemosUpsertMutation();
	const { showImpression, showActionItem, truncateMemoContent } =
		useMemoSettings();

	const {
		selectedMemoIds,
		isSelectingMode,
		checkMemoSelected,
		handleSelectMemoItem,
		setSelectedMemoIds,
		clearSelection,
	} = useMemoSelection();

	const { rafRef } = useDragSelection({
		containerId: CONTAINER_ID,
		dragBoxRef,
		onSelectionChange: setSelectedMemoIds,
	});

	const closeMemoOption = useCallback(() => {
		clearSelection();
		searchParams.removeAll("id");
		router.replace(searchParams.getUrl(), { scroll: false });
	}, [clearSelection, searchParams, router]);

	const selectedMemos = memos.filter((memo) =>
		selectedMemoIds.includes(memo.id),
	);

	const handleDeleteSelectedMemos = useCallback(() => {
		if (selectedMemos.length === 0) return;

		armMemoRemoval();
		mutateDeleteMemo(selectedMemos.map((memo) => memo.id));

		const handleToastActionClick = () => {
			// 되살리기도 보유 수에 들어가므로 한도에 걸려 거절될 수 있다
			upsertMemos(selectedMemos).catch(notifyMemoSaveError);
			queryClient.invalidateQueries({ queryKey: QUERY_KEY.memos() });
		};

		toast({
			title: t("toastTitle.memoDeleted"),
			action: (
				<ToastAction
					altText={t("toastActionMessage.undo")}
					onClick={handleToastActionClick}
				>
					{t("toastActionMessage.undo")}
				</ToastAction>
			),
			duration: 3000,
		});

		setIsDeleteDialogOpen(false);
		closeMemoOption();
	}, [
		selectedMemos,
		mutateDeleteMemo,
		upsertMemos,
		notifyMemoSaveError,
		queryClient,
		t,
		closeMemoOption,
	]);

	const handleDeleteKeyPress = useCallback(() => {
		if (!isSelectingMode || selectedMemoIds.length === 0) return;

		if (selectedMemoIds.length > 1) {
			setIsDeleteDialogOpen(true);
		} else {
			handleDeleteSelectedMemos();
		}
	}, [isSelectingMode, selectedMemoIds.length, handleDeleteSelectedMemos]);

	const handleRequestAppend = ({
		wait,
		currentTarget,
		groupKey,
		ready,
	}: Parameters<
		NonNullable<ReactInfiniteGridEvents["onRequestAppend"]>
	>[0]) => {
		if (hasNextPage && !isFetchingNextPage) {
			wait();

			currentTarget.appendPlaceholders(20, Number(groupKey) + 1);

			fetchNextPage();

			ready();
		}
	};

	// egjs는 첫 배치에서 카드 실제 높이를 잰 뒤 그룹 중심을 맞추려고 window를 scrollBy로
	// 내린다. 첫 진입에는 지켜야 할 "보던 영역"이 없으므로 마운트 시점 위치를 붙잡아 둔다.
	useLayoutEffect(function holdScrollOnFirstLayout() {
		holdScrollPosition();
	}, []);

	useEffect(
		function closeRAFOnUnmount() {
			return () => {
				if (rafRef.current) {
					cancelAnimationFrame(rafRef.current);
				}
			};
		},
		[rafRef],
	);

	const { wasMenuOpenOnEscapeRef } = useSuppressEscapeWhenMenuOpen();

	useKeyboardBind({
		key: "Escape",
		callback: () => {
			if (wasMenuOpenOnEscapeRef.current) return;

			closeMemoOption();
		},
	});
	useKeyboardBind({ key: "Delete", callback: handleDeleteKeyPress });
	useKeyboardBind({ key: "Backspace", callback: handleDeleteKeyPress });

	// biome-ignore lint/correctness/useExhaustiveDependencies: searchQuery가 바뀔 때만 재판정한다. memos까지 의존성에 넣으면 같은 검색어에서 목록이 갱신될 때마다 중복 집계된다.
	useEffect(() => {
		if (memos.length === 0 && searchQuery) {
			analytics.trackEvent({
				name: "search_no_result",
				params: { has_domain_filter: domain !== undefined },
			});
		}
	}, [searchQuery]);
	useEffect(() => {
		if (memos.length === 0) {
			disarmMemoRemoval();
			reportMemoLoadStage({
				route,
				navigationId,
				stage: "content_ready",
				outcome: loadOutcome,
			});
		}
	}, [memos.length, loadOutcome, route, navigationId]);

	// 필터·검색 결과가 없는 것과 메모가 하나도 없는 것은 다른 상황이다. 같은 화면을 보여주면
	// 필터 중인 사용자에게 "첫 메모를 만들어보세요"가 뜬다. 도메인이 더 좁은 조건이라 먼저 보고, 상태 필터(위시·읽는 중·중요)는 검색보다 넓은 조건이라 그 뒤에 본다.
	if (memos.length === 0 && domain) {
		return <MemoDomainEmptyState lng={lng} domain={domain} />;
	}

	if (memos.length === 0 && searchQuery) {
		return <MemoSearchEmptyState lng={lng} searchQuery={searchQuery} />;
	}

	const statusFilter = getStatusFilterOfRoute(route);
	if (memos.length === 0 && statusFilter) {
		return <MemoStatusEmptyState lng={lng} filter={statusFilter} />;
	}

	if (memos.length === 0) {
		return <MemoEmptyState lng={lng} />;
	}

	return (
		<div ref={gridRef} className="relative w-full">
			<DragBox ref={dragBoxRef} />
			<AnimatePresence>
				{isSelectingMode && (
					<MemoOptionHeader
						lng={lng}
						selectedMemos={selectedMemos}
						onXButtonClick={closeMemoOption}
						closeMemoOption={closeMemoOption}
					/>
				)}
			</AnimatePresence>

			<MasonryInfiniteGrid
				useTransform
				useResizeObserver
				observeChildren
				autoResize
				className="container max-w-full pb-48 will-change-transform pt-4"
				useRecycle={false}
				id={CONTAINER_ID}
				gap={16}
				align="center"
				placeholder={<MemoItemSkeleton />}
				onRequestAppend={handleRequestAppend}
				onRenderComplete={() => {
					restoreHeldScrollPosition();
					requestAnimationFrame(() => {
						if (gridRef.current) {
							settleMemoReflow(gridRef.current, filterKey, searchQuery);
						}
					});
					reportMemoLoadStage({
						route,
						navigationId,
						stage: "content_ready",
						outcome: loadOutcome,
					});
				}}
			>
				{memos.map((memo, index) => (
					<MemoItem
						key={memo.id}
						lng={lng}
						data-grid-groupkey={Math.floor(index / 20)}
						index={index}
						memo={memo}
						dateField={dateField}
						highlights={highlightsByUrl.get(memo.url)}
						source={sourcesByMemo.get(memo.id)}
						isMemoSelected={checkMemoSelected(memo.id)}
						selectMemoItem={handleSelectMemoItem}
						isSelectingMode={isSelectingMode}
						showImpression={showImpression}
						showActionItem={showActionItem}
						truncateMemoContent={truncateMemoContent}
					/>
				))}
			</MasonryInfiniteGrid>

			<DeleteConfirmDialog
				lng={lng}
				open={isDeleteDialogOpen}
				onOpenChange={setIsDeleteDialogOpen}
				selectedCount={selectedMemoIds.length}
				onConfirm={handleDeleteSelectedMemos}
			/>
		</div>
	);
}

/** 그리드 최초 로딩에서 짧은 메모 카드들을 표시한다. */
export const MemoGridSkeleton = () => {
	return (
		<div className="container max-w-full pt-4">
			<div className="flex flex-wrap justify-center gap-4">
				{Array.from({ length: 12 }).map((_, index) => (
					<MemoItemSkeleton key={index.toString()} />
				))}
			</div>
		</div>
	);
};
