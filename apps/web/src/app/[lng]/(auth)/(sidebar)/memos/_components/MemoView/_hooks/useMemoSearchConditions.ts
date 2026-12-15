import { useSearchParams } from "next/navigation";
import { useFormContext } from "react-hook-form";
import { getMemoListView } from "../../../_utils";
import type { SearchFormValues } from "../../MemoSearchFormProvider";

/** 목록을 거르는 카테고리·도메인·검색어와 보기·정렬 방식. 카테고리·도메인·보기·정렬은 쿼리, 검색어는 검색 폼이 출처다. */
export default function useMemoSearchConditions() {
	const { watch } = useFormContext<SearchFormValues>();
	const searchParams = useSearchParams();
	const view = getMemoListView(searchParams.get("view"));

	return {
		// 카테고리는 사이드바 하단에서 고르는 가로지르는 조건이라 필터와 달리 쿼리로 남는다.
		category: searchParams.get("category") ?? "",
		view,
		isListView: view !== "grid",
		/** 정규화 전 `?domain` 원문 */
		domainParam: searchParams.get("domain"),
		/** 정규화 전 `?sort` 원문 */
		sortParam: searchParams.get("sort"),
		searchQuery: watch("searchQuery"),
	};
}
