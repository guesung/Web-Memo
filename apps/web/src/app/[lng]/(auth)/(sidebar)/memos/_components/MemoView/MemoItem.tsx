import type { LanguageType } from "@src/modules/i18n";
import useTranslation from "@src/modules/i18n/util.client";
import { analytics } from "@web-memo/shared/modules/analytics";
import { useSearchParams } from "@web-memo/shared/modules/search-params";
import type {
	GetMemoResponse,
	HighlightMemoLink,
	HighlightRow,
} from "@web-memo/shared/types";
import { cn } from "@web-memo/shared/utils";
import { Card, CardContent } from "@web-memo/ui";
import { motion } from "framer-motion";
import { ChevronDown, ChevronUp } from "lucide-react";
import type {
	HTMLAttributes,
	KeyboardEvent,
	MouseEvent,
	ReactNode,
} from "react";
import { memo, useState } from "react";
import { useFormContext } from "react-hook-form";
import type { TMemoListSort } from "../../_utils";
import MemoCardFooter from "../MemoCardFooter";
import MemoCardHeader from "../MemoCardHeader";
import type { SearchFormValues } from "../MemoSearchFormProvider";
import useIsContentClamped from "./_hooks/useIsContentClamped";
import { captureMemoCardOpen } from "./_utils/memoCardMotion";
import MemoBodyText from "./MemoBodyText";
import { MemoHighlights } from "./MemoHighlights";
import { MemoSourceQuote } from "./MemoSourceQuote";
import { holdScrollPosition } from "./scrollPositionHold";

/** 메모 카드 표시와 선택 속성. */
interface IFMemoItemProps extends HTMLAttributes<HTMLElement>, LanguageType {
	memo: GetMemoResponse;
	highlights?: HighlightRow[];
	source?: HighlightMemoLink;
	isSelectingMode?: boolean;
	selectMemoItem?: (id: number) => void;
	isMemoSelected?: boolean;
	/** 느낀 점 설정이 켜져 있는지. 꺼져 있으면 내용이 있어도 표시하지 않는다 */
	showImpression: boolean;
	/** 액션 아이템 설정이 켜져 있는지. 꺼져 있으면 내용이 있어도 표시하지 않는다 */
	showActionItem: boolean;
	/** 목록 내용을 정해진 줄 수로 제한한다. 휴지통에는 적용하지 않는다. */
	truncateMemoContent?: boolean;
	/** 목록에서의 순서. 등장 애니메이션을 계단식으로 미루는 데 쓴다 */
	index: number;
	/**
	 * 읽기 전용으로 그린다. 클릭·선택·상세 열기를 전부 끈다.
	 * @description 휴지통이 쓴다. 같은 카드여야 한다는 것이 요구의 핵심이라 전용 카드를
	 * 따로 만들지 않는다.
	 */
	isReadOnly?: boolean;
	/** 카드 맨 위에 덧붙일 표시. 휴지통의 삭제 시점 배지가 여기로 들어온다 */
	badge?: ReactNode;
	/** 카드 푸터에 보일 시각의 필드. 기본은 수정 시각 */
	dateField?: TMemoListSort;
	/** 기본 푸터 대신 그릴 내용 */
	footer?: ReactNode;
}

/** 메모 카드에는 기록 내용을 우선 표시하고 인용문은 상세에서만 보여준다. */
function MemoItem({
	lng,
	memo,
	highlights,
	source,
	selectMemoItem,
	isSelectingMode,
	isMemoSelected,
	showImpression,
	showActionItem,
	truncateMemoContent = true,
	index,
	isReadOnly = false,
	badge,
	dateField,
	footer,
	...props
}: IFMemoItemProps) {
	const { t } = useTranslation(lng);
	const searchParams = useSearchParams();
	// 휴지통에는 검색 폼이 없다. 그때 useFormContext는 null을 준다.
	const formContext = useFormContext<SearchFormValues>();
	const [isMemoHovering, setIsMemoHovering] = useState(false);
	const [isMemoExpanded, setIsMemoExpanded] = useState(false);
	const canTruncate = truncateMemoContent && !isReadOnly;
	const isContentTruncated = canTruncate && !isMemoExpanded;
	const { containerRef, isContentClamped } =
		useIsContentClamped(isContentTruncated);
	const isExpandButtonVisible =
		canTruncate && (isMemoExpanded || isContentClamped);

	const handleMouseEnter = () => {
		setIsMemoHovering(true);
	};
	const handleMouseLeave = () => {
		setIsMemoHovering(false);
	};

	const handleExpandClick = (event: MouseEvent<HTMLButtonElement>) => {
		// 카드 클릭은 상세를 열거나 선택을 바꾼다. 펼치기는 그 자리에서만 끝나야 한다.
		event.stopPropagation();
		holdScrollPosition();
		setIsMemoExpanded((previousIsMemoExpanded) => !previousIsMemoExpanded);
	};

	const handleMemoItemClick = (event: MouseEvent<HTMLElement>) => {
		const target = event.target as HTMLElement;
		const isMemoItem = target.closest(".memo-item");
		if (!isMemoItem) {
			return;
		}

		const id = event.currentTarget.id;

		if (isSelectingMode) {
			selectMemoItem?.(Number(id));
		} else {
			captureMemoCardOpen(memo.id, event.currentTarget);
			// 메모를 다시 꺼내 보는 동작입니다. 저장(memo_write)만 재면 쌓이기만 하는지
			// 실제로 쓰이는지 구분할 수 없어, 읽기 쪽도 같이 남깁니다.
			analytics.trackEvent({
				name: "memo_open",
				params: {
					has_search_query: Boolean(formContext?.watch("searchQuery")),
				},
			});

			searchParams.set("id", id);
			history.pushState(
				{ openedMemoId: Number(id) },
				"",
				searchParams.getUrl(),
			);
		}
	};

	// 읽기 전용이면 카드가 버튼이 아니다. 마우스 핸들러도 붙이지 않으므로 선택 버튼도
	// 계속 숨은 채로 남는다.
	const interactionProps = isReadOnly
		? {}
		: {
				onMouseEnter: handleMouseEnter,
				onMouseLeave: handleMouseLeave,
				onClick: handleMemoItemClick,
				onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
					if (event.target !== event.currentTarget) {
						return;
					}

					if (event.key === "Enter" || event.key === " ") {
						event.preventDefault();
						handleMemoItemClick(event as unknown as MouseEvent<HTMLElement>);
					}
				},
				"aria-label": `메모 ${memo.id}`,
				tabIndex: 0,
				role: "button",
			};

	return (
		<div
			{...props}
			ref={containerRef}
			id={String(memo.id)}
			data-memo-card-id={isReadOnly ? undefined : memo.id}
			className={cn(
				"memo-item select-none transition-all duration-300 [transform:translateZ(0)]",
				// tabIndex 는 있는데 포커스 표시가 없어, 키보드로 훑으면 지금 어디인지 안 보였다
				"focus-visible:ring-ring focus-visible:ring-offset-background rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
				props.className,
			)}
			{...interactionProps}
		>
			<motion.div
				initial={{ opacity: 0, y: 10 }}
				animate={{ opacity: 1, y: 0 }}
				exit={{ opacity: 0, y: -10 }}
				// 20개 묶음 안에서만 계단을 만든다. 순서를 그대로 곱하면 무한 스크롤로
				// 뒤에 붙는 카드일수록 지연이 끝없이 길어진다.
				transition={{
					duration: 0.24,
					delay: (index % 20) * 0.025,
					ease: [0.22, 1, 0.36, 1],
				}}
				className="group"
			>
				<Card
					className={cn(
						"relative w-[300px]",
						"bg-card",
						"border border-border",
						"rounded-2xl shadow-sm",
						"transition-[box-shadow,transform,border-color] duration-base",
						// 그림자·이동·확대를 한꺼번에 주면 신호가 셋이라 산만하다. 들어올리기만 남긴다.
						{ "hover:shadow-lg hover:-translate-y-1": !isReadOnly },
						{ "opacity-60": isReadOnly },
						{
							"border-primary ring-4 ring-primary/20 shadow-lg": isMemoSelected,
						},
					)}
					style={{
						borderLeftColor: memo.category?.color || undefined,
						borderLeftWidth: memo.category?.color ? "5px" : undefined,
					}}
				>
					{memo.category?.color && (
						<div
							className="absolute inset-0 opacity-[0.03] rounded-2xl pointer-events-none"
							style={{
								background: `linear-gradient(135deg, ${memo.category.color} 0%, transparent 100%)`,
							}}
						/>
					)}
					{badge && <div className="px-4 pt-3">{badge}</div>}
					<MemoCardHeader
						className="px-4 py-3"
						memo={memo}
						isMemoHovering={isMemoHovering}
						isMemoSelected={isMemoSelected}
						selectMemoItem={selectMemoItem}
					/>
					{source && <MemoSourceQuote lng={lng} source={source} isPreview />}
					{memo.memo?.trim() && (
						<CardContent className="px-4 py-2 text-foreground leading-relaxed whitespace-break-spaces [overflow-wrap:anywhere]">
							<p
								data-clamp
								className={cn({ "line-clamp-3": isContentTruncated })}
							>
								<MemoBodyText text={memo.memo} />
							</p>
						</CardContent>
					)}
					{showImpression && memo.impression?.trim() && (
						<CardContent className="px-4 py-2 text-foreground leading-relaxed whitespace-break-spaces [overflow-wrap:anywhere]">
							<p className="mb-1 text-xs font-semibold text-muted-foreground">
								{t("memoSection.impression")}
							</p>
							<p
								data-clamp
								className={cn({ "line-clamp-2": isContentTruncated })}
							>
								<MemoBodyText text={memo.impression} />
							</p>
						</CardContent>
					)}
					{showActionItem && memo.actionItem?.trim() && (
						<CardContent className="px-4 py-2 text-foreground leading-relaxed whitespace-break-spaces [overflow-wrap:anywhere]">
							<p className="mb-1 text-xs font-semibold text-muted-foreground">
								{t("memoSection.actionItem")}
							</p>
							<p
								data-clamp
								className={cn({ "line-clamp-2": isContentTruncated })}
							>
								<MemoBodyText text={memo.actionItem} />
							</p>
						</CardContent>
					)}
					{!isReadOnly && (
						<MemoHighlights
							highlights={highlights}
							label={t("highlight.memo.related")}
							isPreview
							moreLabel={
								(highlights?.length ?? 0) > 1
									? t("memoSection.highlightMore", {
											count: (highlights?.length ?? 0) - 1,
										})
									: undefined
							}
						/>
					)}
					{isExpandButtonVisible && (
						<button
							type="button"
							aria-expanded={isMemoExpanded}
							onClick={handleExpandClick}
							className="mx-4 mt-1 flex items-center gap-1 rounded text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							{isMemoExpanded ? (
								<ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
							) : (
								<ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
							)}
							{t(
								isMemoExpanded ? "memoSection.collapse" : "memoSection.expand",
							)}
						</button>
					)}
					{footer ?? (
						<MemoCardFooter
							className="px-4 py-2"
							memo={memo}
							lng={lng}
							dateField={dateField}
							isShowingOption={isMemoHovering && !isSelectingMode}
							hidesInactiveActions
						/>
					)}
					<div className="absolute -inset-0.5 bg-gradient-to-r from-primary via-primary to-cyan-500 rounded-2xl opacity-0 group-hover:opacity-[0.08] blur transition-opacity duration-300 -z-10" />
				</Card>
			</motion.div>
		</div>
	);
}

/** 하이라이트 조회에서 배열이 새로 만들어져도 미리보기가 같으면 카드를 유지한다. */
const areMemoItemPropsEqual = (
	previous: IFMemoItemProps,
	next: IFMemoItemProps,
) => {
	const previousHighlights = previous.highlights;
	const nextHighlights = next.highlights;
	if (
		previousHighlights?.length !== nextHighlights?.length ||
		previousHighlights?.[0]?.id !== nextHighlights?.[0]?.id ||
		previousHighlights?.[0]?.exact_text !== nextHighlights?.[0]?.exact_text ||
		previousHighlights?.[0]?.color !== nextHighlights?.[0]?.color
	) {
		return false;
	}

	const previousKeys = Object.keys(previous) as (keyof IFMemoItemProps)[];
	return (
		previousKeys.length === Object.keys(next).length &&
		previousKeys.every(
			(key) => key === "highlights" || Object.is(previous[key], next[key]),
		)
	);
};

export default memo(MemoItem, areMemoItemPropsEqual);
