"use client";

import LocalizedLink from "@src/components/LocalizedLink";
import type { LanguageType } from "@src/modules/i18n";
import useTranslation from "@src/modules/i18n/util.client";
import type { TMemoRoute } from "@src/modules/observability/client";
import { PATHS } from "@web-memo/shared/constants";
import { Button } from "@web-memo/ui";
import { motion } from "framer-motion";
import { BookOpen, Heart, Star } from "lucide-react";
import { useSearchParams } from "next/navigation";

/** 상태 필터 중 빈 상태를 따로 보여주는 것. 「메모」 필터는 첫 메모 안내(MemoEmptyState)를 쓴다. */
type TStatusFilter = "wish" | "reading" | "star";

const STATUS_EMPTY_STATES = {
	wish: {
		Icon: Heart,
		circleClassName: "bg-pink-100 dark:bg-pink-900/30",
		iconClassName: "text-pink-600 dark:text-pink-400",
	},
	reading: {
		Icon: BookOpen,
		circleClassName: "bg-emerald-100 dark:bg-emerald-900/30",
		iconClassName: "text-emerald-600 dark:text-emerald-400",
	},
	star: {
		Icon: Star,
		circleClassName: "bg-amber-100 dark:bg-amber-900/30",
		iconClassName: "text-amber-600 dark:text-amber-400",
	},
} as const;

const STATUS_FILTER_BY_ROUTE: Partial<Record<TMemoRoute, TStatusFilter>> = {
	"/memos/wish": "wish",
	"/memos/reading": "reading",
	"/memos/star": "star",
};

/** 라우트가 상태 필터(위시·읽는 중·중요)면 그 필터를, 「메모」면 undefined를 돌려준다. */
export function getStatusFilterOfRoute(route: TMemoRoute) {
	return STATUS_FILTER_BY_ROUTE[route];
}

/**
 * 위시·읽는 중·중요 필터에 걸린 메모가 없을 때 보여주는 빈 상태.
 * @description 메모가 하나도 없을 때(MemoEmptyState)와 구분한다. 확장 설치 유도 대신
 * 카드의 어떤 버튼을 누르면 이곳에 모이는지 알려주고, 「메모」 필터로 돌아가는 길을 둔다.
 */
export default function MemoStatusEmptyState({
	lng,
	filter,
}: IFMemoStatusEmptyStateProps) {
	const { t } = useTranslation(lng);
	const category = useSearchParams().get("category");
	const { Icon, circleClassName, iconClassName } = STATUS_EMPTY_STATES[filter];

	return (
		<motion.div
			initial={{ opacity: 0, y: 20 }}
			animate={{ opacity: 1, y: 0 }}
			className="flex flex-col items-center justify-center min-h-[60vh] px-4"
		>
			<div
				className={`w-20 h-20 mb-6 rounded-full flex items-center justify-center ${circleClassName}`}
			>
				<Icon className={`h-10 w-10 ${iconClassName}`} />
			</div>

			<h3 className="text-xl lg:text-2xl font-bold text-foreground mb-3 text-center">
				{t(`memos.statusEmptyState.${filter}.title`)}
			</h3>

			<p className="text-muted-foreground text-center max-w-md">
				{t(`memos.statusEmptyState.${filter}.message`)}
			</p>

			<Button asChild type="button" variant="outline" className="mt-6">
				<LocalizedLink
					lng={lng}
					href={{
						pathname: PATHS.memos,
						query: category ? { category } : {},
					}}
				>
					{t("memos.statusEmptyState.action")}
				</LocalizedLink>
			</Button>
		</motion.div>
	);
}

/** 상태 빈 상태의 언어와 현재 필터. */
interface IFMemoStatusEmptyStateProps extends LanguageType {
	filter: TStatusFilter;
}
