import type { IFMemosInfiniteQueryParams } from "@web-memo/shared/utils/services";
import { parseDomainFilter } from "@web-memo/shared/utils/url";
import type { TMemoFilter } from "../_types";

/** 메모 목록의 보기 방식. */
export type TMemoListView = "grid" | "list" | "domain";

/** 쿼리의 보기 값. 작성일별(list)·도메인별(domain) 외에는 카드 보기(grid)로 본다. */
export function getMemoListView(
	view: string | null | undefined,
): TMemoListView {
	return view === "list" || view === "domain" ? view : "grid";
}

/** 목록을 정렬하는 시각 필드. */
export type TMemoListSort = "created_at" | "updated_at";

/**
 * 쿼리의 정렬 값. 지원하는 값이 아니면 보기의 기본 정렬을 쓴다.
 *
 * @description 작성일별(list)은 작성일 묶음이 자연스러워 생성순, 나머지는 수정순이 기본이다.
 */
export function getMemoListSort(
	view: TMemoListView,
	sortParam: string | null | undefined,
): TMemoListSort {
	if (sortParam === "created_at" || sortParam === "updated_at") {
		return sortParam;
	}
	return view === "list" ? "created_at" : "updated_at";
}

/**
 * 라우트 필터와 URL 조건을 메모 목록 조회 조건으로 바꾼다.
 *
 * @description 서버 prefetch와 클라이언트 목록이 이 함수 하나로 조건을 만든다. 둘이 조금이라도
 * 다르면 queryKey가 갈라져 서버에서 시작한 조회를 버리고 브라우저가 다시 요청한다.
 * 위시 탭은 위시 메모만, 메모 탭(all)은 위시 메모를 뺀 나머지를 보여주고, 중요·읽는 중 탭은
 * 위시 여부를 거르지 않아 위시 메모도 함께 보여준다(`undefined`는 조건을 걸지 않는다).
 */
export function getMemoListQueryParams({
	filter,
	category,
	view,
	domainParam,
	sortParam,
	searchQuery,
}: {
	filter: TMemoFilter;
	category: string;
	view: TMemoListView;
	domainParam: string | null | undefined;
	/** 정규화 전 `?sort` 원문 */
	sortParam: string | null | undefined;
	searchQuery: string;
}): IFMemosInfiniteQueryParams {
	return {
		category,
		sortBy: getMemoListSort(view, sortParam),
		isWish: getIsWishCondition(filter),
		isStar: filter === "star" ? true : undefined,
		isReading: filter === "reading" ? true : undefined,
		searchQuery: searchQuery || undefined,
		domain: parseDomainFilter(domainParam),
	};
}

/** 라우트 필터가 위시 여부에 거는 조건. 위시는 true, 메모는 false, 중요·읽는 중은 조건 없음. */
function getIsWishCondition(filter: TMemoFilter) {
	if (filter === "wish") return true;
	if (filter === "all") return false;
	return undefined;
}
