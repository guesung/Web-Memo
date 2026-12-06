import {
	queryOptions,
	skipToken,
	useSuspenseQuery,
} from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";
import type { MemoSupabaseClient } from "../../../types";
import { SettingService } from "../../../utils";

import useSupabaseClientQuery from "./useSupabaseClientQuery";

/** 설정 조회 캐시를 정의하는 곳. 같은 queryKey를 쓰는 옵션이 이 값을 공유해 정의가 하나만 있게 한다. */
const SETTING_QUERY_BASE = {
	queryKey: QUERY_KEY.setting(),
	staleTime: 1000 * 60 * 5, // 5분간 캐시 유지
};

/** 메모 입력 설정 조회의 queryKey·queryFn을 만든다. prefetch와 훅이 같은 캐시를 쓰게 한다. */
export const settingQueryOptions = (supabaseClient: MemoSupabaseClient) =>
	queryOptions({
		...SETTING_QUERY_BASE,
		queryFn: new SettingService(supabaseClient).getSetting,
	});

/**
 * 클라이언트가 아직 없을 수 있는 곳(Suspense 없는 useQuery)용 설정 조회 옵션.
 * 클라이언트가 없으면 queryFn을 skipToken으로 두어 조회하지 않는다.
 */
export const optionalClientSettingQueryOptions = (
	supabaseClient: MemoSupabaseClient | undefined,
) =>
	queryOptions({
		...SETTING_QUERY_BASE,
		queryFn: supabaseClient
			? new SettingService(supabaseClient).getSetting
			: skipToken,
	});

/** 로그인한 사용자의 메모 입력 설정을 조회한다. */
const useSettingQuery = () => {
	const { data: supabaseClient } = useSupabaseClientQuery();

	const query = useSuspenseQuery(settingQueryOptions(supabaseClient));

	return {
		...query,
		truncateMemoContent: query.data?.data?.truncate_memo_content ?? true,
		showImpression: query.data?.data?.show_impression ?? false,
		showActionItem: query.data?.data?.show_action_item ?? false,
		showSummary: query.data?.data?.show_summary ?? true,
		showAiChat: query.data?.data?.show_ai_chat ?? false,
		weeklyReportEnabled: query.data?.data?.weekly_report_enabled ?? true,
		weeklyReportEmail: query.data?.data?.weekly_report_email ?? null,
	};
};

export default useSettingQuery;
