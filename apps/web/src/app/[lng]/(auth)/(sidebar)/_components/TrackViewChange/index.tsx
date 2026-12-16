"use client";

import { PATHS } from "@web-memo/shared/constants";
import { analytics } from "@web-memo/shared/modules/analytics";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";

/**
 * 지금 보고 있는 뷰의 이름을 정합니다.
 * @description 위시·중요·읽는 중은 경로(`/memos/wish` 등)가 정하므로 경로로만 가릅니다.
 * 쿼리는 「내 메모」(`/memos`)에서 카테고리를 가를 때만 봅니다.
 */
function resolveViewName(pathname: string, searchParams: URLSearchParams) {
	if (pathname.endsWith(PATHS.highlights)) return "highlights";
	if (pathname.endsWith(PATHS.favorites)) return "favorites";
	if (pathname.endsWith(PATHS.memosTrash)) return "trash";
	if (pathname.endsWith(PATHS.memosSetting)) return "setting";
	if (pathname.endsWith(PATHS.memosWish)) return "wish";
	if (pathname.endsWith(PATHS.memosStar)) return "star";
	if (pathname.endsWith(PATHS.memosReading)) return "reading";

	if (pathname.endsWith(PATHS.memos) && searchParams.get("category")) {
		return "category";
	}

	return "all";
}

const MEMO_LIST_PATHS = [
	PATHS.memos,
	PATHS.memosWish,
	PATHS.memosStar,
	PATHS.memosReading,
];

export function resolveViewChangeParams(
	pathname: string,
	searchParams: URLSearchParams,
) {
	const view = resolveViewName(pathname, searchParams);
	if (!MEMO_LIST_PATHS.some((path) => pathname.endsWith(path))) {
		return { view };
	}

	const requestedLayout = searchParams.get("view");
	const layout: "grid" | "list" | "domain" =
		requestedLayout === "list" || requestedLayout === "domain"
			? requestedLayout
			: "grid";
	return { view, layout };
}

/**
 * 뷰 전환을 기록합니다.
 * @description 사이드바를 눌러 들어온 것뿐 아니라 주소로 바로 들어온 것도 잡힙니다.
 * MemoSidebar가 서버 컴포넌트라 링크에 핸들러를 달 수 없기도 하고, 도착 쪽에서 재는
 * 편이 실제로 그 화면을 본 횟수에 더 가깝습니다.
 */
export default function TrackViewChange() {
	const pathname = usePathname();
	const searchParams = useSearchParams();

	useEffect(() => {
		analytics.trackEvent({
			name: "view_change",
			params: resolveViewChangeParams(pathname, searchParams),
		});
	}, [pathname, searchParams]);

	return null;
}
