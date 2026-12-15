import { describe, expect, it, vi } from "vitest";
import { QUERY_KEY } from "../../../constants";
import type { MemoSupabaseClient } from "../../../types";
import { deletedMemosQueryOptions } from "./useDeletedMemosQuery";
import { memoDomainsQueryOptions } from "./useMemoDomainsQuery";
import { noticeQueryOptions } from "./useNoticeQuery";
import { plannedMemosQueryOptions } from "./usePlannedMemosQuery";

vi.mock("./useSupabaseClientQuery", () => ({ default: vi.fn() }));
vi.mock("../../../utils", () => ({ MemoService: class {} }));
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
