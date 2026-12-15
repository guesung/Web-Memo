import { describe, expect, it, vi } from "vitest";
import { QUERY_KEY } from "../../../constants";
import type { MemoSupabaseClient } from "../../../types";
import { categoryQueryOptions } from "./categoryQueryOptions";
import { deletedMemosQueryOptions } from "./deletedMemosQueryOptions";
import { memoDomainsQueryOptions } from "./memoDomainsQueryOptions";
import { noticeQueryOptions } from "./noticeQueryOptions";
import { plannedMemosQueryOptions } from "./plannedMemosQueryOptions";

vi.mock("../../../utils", () => ({
	MemoService: class {},
	CategoryService: class {
		getCategories = vi.fn();
	},
}));
vi.mock("../../../utils/extension", () => ({
	getPublicMemoSupabaseClient: vi.fn(),
}));
vi.mock("../../../utils/supabase/noticeService", () => ({
	NoticeService: class {},
}));

const supabaseClient = {} as MemoSupabaseClient;

describe("메모 조회 queryOptions", () => {
	it("queryKey가 기존 QUERY_KEY와 같다", () => {
		expect(deletedMemosQueryOptions(supabaseClient).queryKey).toEqual(
			QUERY_KEY.deletedMemos(),
		);
		expect(
			memoDomainsQueryOptions(supabaseClient, {
				category: "c",
				isWish: true,
				isStar: false,
				isReading: true,
			}).queryKey,
		).toEqual(QUERY_KEY.memoDomains("c", true, false, true));
		expect(
			plannedMemosQueryOptions(supabaseClient, {
				category: "c",
				searchQuery: "q",
			}).queryKey,
		).toEqual(QUERY_KEY.memosPlanned("c", "q"));
		expect(noticeQueryOptions().queryKey).toEqual(QUERY_KEY.notice());
	});

	it("도메인 목록은 5분 캐시와 재시도 1회 옵션을 유지한다", () => {
		const options = memoDomainsQueryOptions(supabaseClient);

		expect(options.staleTime).toBe(5 * 60 * 1000);
		expect(options.retry).toBe(1);
	});
});

describe("메모 조회 select", () => {
	it("계획 메모는 목록과 오류를 꺼낸다", () => {
		const memos = [{ id: 1 }] as never[];
		const error = { message: "x" } as never;

		expect(
			plannedMemosQueryOptions(supabaseClient).select?.({
				data: memos,
				error,
			}),
		).toEqual({ memos, error });
	});

	it("카테고리는 응답에서 목록만 꺼낸다", () => {
		const select = categoryQueryOptions(supabaseClient).select;
		const categories = [{ id: 1, name: "개발" }];
		const response = { data: categories, error: null } as unknown as Parameters<
			NonNullable<typeof select>
		>[0];

		expect(select?.(response)).toBe(categories);
	});
});
