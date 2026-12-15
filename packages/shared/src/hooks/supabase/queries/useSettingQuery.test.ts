import { skipToken } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QUERY_KEY } from "../../../constants";
import type { MemoSupabaseClient } from "../../../types";
import useAiFeatureSettingsQuery from "./useAiFeatureSettingsQuery";
import useSettingQuery, {
	optionalClientSettingQueryOptions,
	settingQueryOptions,
} from "./useSettingQuery";

const { useQuery, useSuspenseQuery } = vi.hoisted(() => ({
	useQuery: vi.fn(),
	useSuspenseQuery: vi.fn(),
}));

vi.mock("@tanstack/react-query", async (importOriginal) => ({
	...(await importOriginal<typeof import("@tanstack/react-query")>()),
	useQuery,
	useSuspenseQuery,
}));
vi.mock("./useSupabaseClientQuery", () => ({
	default: () => ({ data: {} }),
	supabaseClientQueryOptions: () => ({ queryKey: ["supabaseClient"] }),
}));
vi.mock("../../../utils", () => ({
	SettingService: class {
		getSetting = vi.fn();
	},
}));

describe("요약 설정 기본값", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it.each([
		[null, true],
		[{ show_summary: true }, true],
		[{ show_summary: false }, false],
	])("설정 조회에서 저장값 %j은 요약 표시 %j", (setting, expected) => {
		useSuspenseQuery.mockReturnValue({ data: { data: setting } });

		expect(useSettingQuery().showSummary).toBe(expected);
	});

	it.each([
		[null, true],
		[{ show_summary: true }, true],
		[{ show_summary: false }, false],
	])("사이드 패널에서 저장값 %j은 요약 표시 %j", (setting, expected) => {
		useQuery
			.mockReturnValueOnce({ data: {} })
			.mockReturnValueOnce({ data: { data: setting }, isSuccess: true });

		expect(useAiFeatureSettingsQuery().showSummary).toBe(expected);
	});

	it.each(["pending", "error"])(
		"설정 조회 상태가 %s이면 요약을 숨긴다",
		(status) => {
			useQuery.mockReturnValueOnce({ data: {} }).mockReturnValueOnce({
				data: { data: { show_summary: true } },
				isSuccess: false,
				status,
			});

			expect(useAiFeatureSettingsQuery().showSummary).toBe(false);
		},
	);

	it("Supabase 클라이언트가 없으면 요약을 숨긴다", () => {
		useQuery
			.mockReturnValueOnce({ data: undefined })
			.mockReturnValueOnce({ data: undefined, isSuccess: false });

		expect(useAiFeatureSettingsQuery().showSummary).toBe(false);
	});
});

describe("설정 queryOptions", () => {
	const supabaseClient = {} as MemoSupabaseClient;

	it("queryKey가 기존 QUERY_KEY.setting()과 같다", () => {
		expect(settingQueryOptions(supabaseClient).queryKey).toEqual(
			QUERY_KEY.setting(),
		);
		expect(optionalClientSettingQueryOptions(supabaseClient).queryKey).toEqual(
			QUERY_KEY.setting(),
		);
	});

	it("두 옵션이 같은 5분 캐시를 쓴다", () => {
		expect(settingQueryOptions(supabaseClient).staleTime).toBe(5 * 60 * 1000);
		expect(optionalClientSettingQueryOptions(undefined).staleTime).toBe(
			5 * 60 * 1000,
		);
	});

	it("클라이언트가 없으면 queryFn이 skipToken이다", () => {
		expect(optionalClientSettingQueryOptions(undefined).queryFn).toBe(
			skipToken,
		);
		expect(
			optionalClientSettingQueryOptions(supabaseClient).queryFn,
		).toBeTypeOf("function");
	});
});
