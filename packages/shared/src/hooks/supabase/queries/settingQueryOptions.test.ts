import { skipToken } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { QUERY_KEY } from "../../../constants";
import type { MemoSupabaseClient } from "../../../types";
import { aiFeatureSettingsQueryOptions } from "./aiFeatureSettingsQueryOptions";
import { settingQueryOptions } from "./settingQueryOptions";

vi.mock("../../../utils", () => ({
	SettingService: class {
		getSetting = vi.fn();
	},
}));

const supabaseClient = {} as MemoSupabaseClient;

type TSettingResponse = Parameters<
	NonNullable<ReturnType<typeof settingQueryOptions>["select"]>
>[0];

const createResponse = (setting: Record<string, unknown> | null) =>
	({ data: setting, error: null }) as unknown as TSettingResponse;

describe("설정 select 기본값", () => {
	it("저장값이 없으면 기본값을 채우고 원본 응답을 유지한다", () => {
		const response = createResponse(null);

		expect(settingQueryOptions(supabaseClient).select?.(response)).toEqual({
			...response,
			truncateMemoContent: true,
			showImpression: false,
			showActionItem: false,
			showSummary: true,
			showAiChat: false,
			weeklyReportEnabled: true,
			weeklyReportEmail: null,
		});
	});

	it("저장값이 있으면 그 값을 쓴다", () => {
		const response = createResponse({
			truncate_memo_content: false,
			show_impression: true,
			show_action_item: true,
			show_summary: false,
			show_ai_chat: true,
			weekly_report_enabled: false,
			weekly_report_email: "a@b.c",
		});

		expect(settingQueryOptions(supabaseClient).select?.(response)).toEqual(
			expect.objectContaining({
				truncateMemoContent: false,
				showImpression: true,
				showActionItem: true,
				showSummary: false,
				showAiChat: true,
				weeklyReportEnabled: false,
				weeklyReportEmail: "a@b.c",
			}),
		);
	});

	it.each([
		[null, true],
		[{ show_summary: true }, true],
		[{ show_summary: false }, false],
	])("사이드 패널에서 저장값 %j은 요약 표시 %j", (setting, expected) => {
		expect(
			aiFeatureSettingsQueryOptions(supabaseClient).select?.(
				createResponse(setting),
			).showSummary,
		).toBe(expected);
	});

	it("사이드 패널의 AI 채팅은 저장값이 없으면 숨긴다", () => {
		expect(
			aiFeatureSettingsQueryOptions(supabaseClient).select?.(
				createResponse(null),
			).showAiChat,
		).toBe(false);
	});
});

describe("설정 queryOptions", () => {
	it("queryKey가 기존 QUERY_KEY.setting()과 같다", () => {
		expect(settingQueryOptions(supabaseClient).queryKey).toEqual(
			QUERY_KEY.setting(),
		);
		expect(aiFeatureSettingsQueryOptions(supabaseClient).queryKey).toEqual(
			QUERY_KEY.setting(),
		);
	});

	it("두 옵션이 같은 5분 캐시를 쓴다", () => {
		expect(settingQueryOptions(supabaseClient).staleTime).toBe(5 * 60 * 1000);
		expect(aiFeatureSettingsQueryOptions(undefined).staleTime).toBe(
			5 * 60 * 1000,
		);
	});

	it("클라이언트가 없으면 queryFn이 skipToken이다", () => {
		expect(aiFeatureSettingsQueryOptions(undefined).queryFn).toBe(skipToken);
		expect(aiFeatureSettingsQueryOptions(supabaseClient).queryFn).toBeTypeOf(
			"function",
		);
	});
});
