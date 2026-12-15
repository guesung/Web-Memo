import { skipToken } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { QUERY_KEY } from "../../../constants";
import type { MemoSupabaseClient } from "../../../types";
import { feedbackQueryOptions } from "./feedbackQueryOptions";
import { feedbacksQueryOptions } from "./feedbacksQueryOptions";
import { supabaseFeedbackClientQueryOptions } from "./supabaseFeedbackClientQueryOptions";

vi.mock("../../../utils", () => ({ AdminService: class {} }));
vi.mock("../../../utils/extension", () => ({
	getFeedbackSupabaseClient: vi.fn(),
}));
vi.mock("../../../utils/web", () => ({ getFeedbackSupabaseClient: vi.fn() }));
vi.mock("../../../utils/Environment", () => ({ isExtension: () => false }));

const supabaseClient = {} as MemoSupabaseClient;

describe("feedbackQueryOptions", () => {
	it("queryKey가 기존 QUERY_KEY.feedback과 같다", () => {
		expect(feedbackQueryOptions(supabaseClient, 3).queryKey).toEqual(
			QUERY_KEY.feedback(3),
		);
	});

	it("클라이언트가 없으면 queryFn이 skipToken이다", () => {
		expect(feedbackQueryOptions(undefined, 3).queryFn).toBe(skipToken);
	});

	it("id가 null이면 queryFn이 skipToken이다", () => {
		expect(feedbackQueryOptions(supabaseClient, null).queryFn).toBe(skipToken);
	});

	it("클라이언트와 id가 있으면 조회 함수를 쓴다", () => {
		expect(feedbackQueryOptions(supabaseClient, 3).queryFn).toBeTypeOf(
			"function",
		);
	});
});

describe("feedbacksQueryOptions", () => {
	it("queryKey가 기존 QUERY_KEY.feedbacks와 같다", () => {
		expect(
			feedbacksQueryOptions(supabaseClient, {
				searchQuery: "a",
				page: 2,
				pageSize: 10,
			}).queryKey,
		).toEqual(QUERY_KEY.feedbacks("a", 2, 10));
	});

	it("클라이언트가 없으면 queryFn이 skipToken이다", () => {
		expect(feedbacksQueryOptions(undefined).queryFn).toBe(skipToken);
	});

	it("select가 목록과 전체 수를 나눠 돌려준다", () => {
		const feedbacks = [
			{ id: 1, content: "a", user_id: null, email: null, created_at: "" },
		];

		expect(
			feedbacksQueryOptions(supabaseClient).select?.({
				data: feedbacks,
				count: 7,
			}),
		).toEqual({ feedbacks, totalCount: 7 });
	});
});

describe("supabaseFeedbackClientQueryOptions", () => {
	it("queryKey가 기존 QUERY_KEY.supabaseFeedbackClient()와 같다", () => {
		expect(supabaseFeedbackClientQueryOptions().queryKey).toEqual(
			QUERY_KEY.supabaseFeedbackClient(),
		);
	});
});
