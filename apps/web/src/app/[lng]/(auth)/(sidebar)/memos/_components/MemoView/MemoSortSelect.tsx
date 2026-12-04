"use client";

import type { LanguageType } from "@src/modules/i18n";
import useTranslation from "@src/modules/i18n/util.client";
import { analytics } from "@web-memo/shared/modules/analytics";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@web-memo/ui";
import { ArrowDownWideNarrow } from "lucide-react";
import { useSearchParams } from "next/navigation";
import {
	getMemoListSort,
	getMemoListView,
	type TMemoListSort,
} from "../../_utils";

const SORT_OPTIONS: TMemoListSort[] = ["created_at", "updated_at"];

/**
 * 메모 목록의 정렬 기준(생성순·수정순)을 고른다.
 *
 * @description 선택은 `?sort=`에 쓰고 view·domain·category 등 다른 쿼리는 그대로 둔다.
 * 기본값과 같은 값을 골라도 URL에 남긴다. 값이 없거나 잘못된 URL은 보기의 기본 정렬을 보여준다.
 */
const MemoSortSelect = ({ lng }: LanguageType) => {
	const { t } = useTranslation(lng);
	const searchParams = useSearchParams();
	const view = getMemoListView(searchParams.get("view"));
	const sort = getMemoListSort(view, searchParams.get("sort"));

	const handleSortChange = (nextSort: string) => {
		const nextUrl = new URL(window.location.href);
		nextUrl.searchParams.set("sort", nextSort);
		window.history.pushState(null, "", nextUrl);

		const trackedSort = SORT_OPTIONS.find((option) => option === nextSort);
		if (!trackedSort) {
			return;
		}

		analytics.trackEvent({
			name: "memo_sort_change",
			params: { sort: trackedSort, view },
		});
	};

	return (
		<Select value={sort} onValueChange={handleSortChange}>
			<SelectTrigger
				aria-label={t("memos.sortBy.label")}
				className="h-10 w-auto shrink-0 gap-2"
			>
				<div className="flex items-center gap-2">
					<ArrowDownWideNarrow
						className="h-4 w-4 text-muted-foreground"
						aria-hidden="true"
					/>
					<SelectValue />
				</div>
			</SelectTrigger>
			<SelectContent align="end">
				{SORT_OPTIONS.map((option) => (
					<SelectItem key={option} value={option}>
						{t(`memos.sortBy.${option}`)}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
};

export default MemoSortSelect;
