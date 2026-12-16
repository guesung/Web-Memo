import { QUERY_KEY } from "@web-memo/shared/constants";
import { describe, expect, it } from "vitest";
import {
	getMemoListQueryParams,
	getMemoListSort,
	getMemoListView,
} from "./memoListQuery";

const toKey = (params: ReturnType<typeof getMemoListQueryParams>) =>
	QUERY_KEY.memosPaginated(
		params.category,
		params.isWish,
		params.searchQuery,
		params.sortBy,
		params.isStar,
		params.isReading,
		params.domain,
	);

describe("getMemoListQueryParams", () => {
	it("첫 진입의 전체 탭은 예전 목록과 같은 queryKey를 만든다", () => {
		expect(
			toKey(
				getMemoListQueryParams({
					filter: "all",
					category: "",
					view: "grid",
					domainParam: null,
					sortParam: null,
					searchQuery: "",
				}),
			),
		).toStrictEqual(
			QUERY_KEY.memosPaginated(
				"",
				false,
				undefined,
				"updated_at",
				undefined,
				undefined,
				undefined,
			),
		);
	});

	it("탭·보기·도메인을 조회 조건으로 옮긴다", () => {
		expect(
			getMemoListQueryParams({
				filter: "star",
				category: "개발",
				view: "list",
				domainParam: "WWW.Velog.io",
				sortParam: null,
				searchQuery: "react",
			}),
		).toStrictEqual({
			category: "개발",
			sortBy: "created_at",
			isWish: undefined,
			isStar: true,
			isReading: undefined,
			searchQuery: "react",
			domain: "velog.io",
		});
	});

	it("위시 탭은 위시만, 메모 탭은 위시 제외, 중요·읽는 중 탭은 위시 조건이 없다", () => {
		const base = {
			category: "",
			view: "grid" as const,
			domainParam: null,
			sortParam: null,
			searchQuery: "",
		};
		expect(getMemoListQueryParams({ ...base, filter: "wish" }).isWish).toBe(
			true,
		);
		expect(getMemoListQueryParams({ ...base, filter: "all" }).isWish).toBe(
			false,
		);
		expect(
			getMemoListQueryParams({ ...base, filter: "reading" }),
		).toMatchObject({ isWish: undefined, isReading: true });
		expect(getMemoListQueryParams({ ...base, filter: "star" })).toMatchObject({
			isWish: undefined,
			isStar: true,
		});
	});
});

describe("getMemoListView", () => {
	it.each([
		["list", "list"],
		["domain", "domain"],
		["grid", "grid"],
		[null, "grid"],
		[undefined, "grid"],
		["unknown", "grid"],
	] as const)("%s → %s", (input, expected) => {
		expect(getMemoListView(input)).toBe(expected);
	});
});

describe("getMemoListSort", () => {
	it.each([
		["grid", "created_at", "created_at"],
		["list", "updated_at", "updated_at"],
		["domain", "created_at", "created_at"],
		["grid", null, "updated_at"],
		["domain", undefined, "updated_at"],
		["list", null, "created_at"],
		["list", "", "created_at"],
		["list", "title", "created_at"],
		["grid", "bogus", "updated_at"],
	] as const)("%s + sort=%s → %s", (view, sortParam, expected) => {
		expect(getMemoListSort(view, sortParam)).toBe(expected);
	});
});

describe("getMemoListQueryParams의 정렬", () => {
	it("?sort가 보기 기본값을 덮어쓴다", () => {
		const base = {
			filter: "all" as const,
			category: "",
			domainParam: null,
			searchQuery: "",
		};
		expect(
			getMemoListQueryParams({
				...base,
				view: "list",
				sortParam: "updated_at",
			}).sortBy,
		).toBe("updated_at");
		expect(
			getMemoListQueryParams({
				...base,
				view: "grid",
				sortParam: "created_at",
			}).sortBy,
		).toBe("created_at");
	});
});
