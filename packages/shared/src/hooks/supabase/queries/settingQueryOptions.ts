import { queryOptions } from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";
import type { MemoSupabaseClient } from "../../../types";
import { SettingService } from "../../../utils";

/** 설정 조회 캐시를 정의하는 곳. 같은 queryKey를 쓰는 옵션이 이 값을 공유해 정의가 하나만 있게 한다. */
export const SETTING_QUERY_BASE = {
	queryKey: QUERY_KEY.setting(),
	staleTime: 1000 * 60 * 5, // 5분간 캐시 유지
};

/**
 * 로그인한 사용자의 메모 입력 설정 조회의 queryKey·queryFn·select를 만든다. prefetch와 useSuspenseQuery가 같은 캐시를 쓰게 한다.
 * @description select는 원본 응답에 저장값이 없을 때의 기본값을 채운 필드를 더해 돌려준다.
 */
export const settingQueryOptions = (supabaseClient: MemoSupabaseClient) =>
	queryOptions({
		...SETTING_QUERY_BASE,
		queryFn: new SettingService(supabaseClient).getSetting,
		select: (response) => ({
			...response,
			truncateMemoContent: response.data?.truncate_memo_content ?? true,
			showImpression: response.data?.show_impression ?? false,
			showActionItem: response.data?.show_action_item ?? false,
			showSummary: response.data?.show_summary ?? true,
			showAiChat: response.data?.show_ai_chat ?? false,
			weeklyReportEnabled: response.data?.weekly_report_enabled ?? true,
			weeklyReportEmail: response.data?.weekly_report_email ?? null,
		}),
	});
