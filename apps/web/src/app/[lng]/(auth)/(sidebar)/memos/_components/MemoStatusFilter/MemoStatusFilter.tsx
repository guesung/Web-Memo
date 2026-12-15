"use client";

import LocalizedLink from "@src/components/LocalizedLink";
import type { LanguageType } from "@src/modules/i18n";
import useTranslation from "@src/modules/i18n/util.client";
import { PATHS } from "@web-memo/shared/constants";
import { cn } from "@web-memo/shared/utils";
import { BookOpen, Heart, Star, StickyNote } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

import { findMemoStatusPath } from "../../../_utils/memoStatusPaths";

/** 칩을 바꿔도 이어 가는 쿼리. 도메인·메모 id는 필터가 달라지면 뜻이 없어 버린다. */
const KEPT_QUERY_KEYS = ["category", "view", "sort"] as const;

const STATUS_CHIPS = [
	{
		path: PATHS.memos,
		labelKey: "memos.statusFilter.memo",
		Icon: StickyNote,
		iconClassName: "text-primary",
		selectedClassName: "border-primary/40 bg-primary/10 text-primary",
	},
	{
		path: PATHS.memosWish,
		labelKey: "memos.statusFilter.wish",
		Icon: Heart,
		iconClassName: "text-pink-600 dark:text-pink-400",
		selectedClassName:
			"border-pink-300 bg-pink-100 text-pink-700 dark:border-pink-700 dark:bg-pink-900/30 dark:text-pink-300",
	},
	{
		path: PATHS.memosReading,
		labelKey: "memos.statusFilter.reading",
		Icon: BookOpen,
		iconClassName: "text-emerald-600 dark:text-emerald-400",
		selectedClassName:
			"border-emerald-300 bg-emerald-100 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300",
	},
	{
		path: PATHS.memosStar,
		labelKey: "memos.statusFilter.star",
		Icon: Star,
		iconClassName: "text-amber-600 dark:text-amber-400",
		selectedClassName:
			"border-amber-300 bg-amber-100 text-amber-700 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-300",
	},
] as const;

/**
 * 메모 목록의 상태 필터 칩. 메모·위시리스트·읽는 중·중요 중 하나를 고른다.
 *
 * @description 칩은 라우트(`/memos`, `/memos/wish` …)를 옮기는 링크다. 카테고리·보기·정렬은
 * 이어 가고 도메인·메모 id는 버린다. 좁은 화면에서는 한 줄로 가로 스크롤하며, 선택한 칩이
 * 가려져 있으면 진입할 때 보이는 자리로 가져온다.
 */
export default function MemoStatusFilter({ lng }: LanguageType) {
	const { t } = useTranslation(lng);
	const pathname = usePathname();
	const searchParams = useSearchParams();
	const selectedChipRef = useRef<HTMLAnchorElement>(null);
	const selectedPath = findMemoStatusPath(lng, pathname);

	const query: Record<string, string> = {};
	for (const key of KEPT_QUERY_KEYS) {
		const value = searchParams.get(key);
		if (value) query[key] = value;
	}

	useEffect(function revealSelectedChipOnEntry() {
		selectedChipRef.current?.scrollIntoView({
			inline: "nearest",
			block: "nearest",
		});
	}, []);

	return (
		<nav
			aria-label={t("memos.statusFilter.ariaLabel")}
			className="mb-4 -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:overflow-visible sm:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
		>
			{STATUS_CHIPS.map(
				({ path, labelKey, Icon, iconClassName, selectedClassName }) => {
					const isSelected = path === selectedPath;

					return (
						<LocalizedLink
							key={path}
							ref={isSelected ? selectedChipRef : undefined}
							lng={lng}
							href={{ pathname: path, query }}
							aria-current={isSelected ? "page" : undefined}
							className={cn(
								"inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3 text-sm font-medium transition-colors",
								"focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
								isSelected
									? selectedClassName
									: "border-border text-foreground hover:bg-accent",
							)}
						>
							<Icon size={16} className={iconClassName} aria-hidden="true" />
							{t(labelKey)}
						</LocalizedLink>
					);
				},
			)}
		</nav>
	);
}
