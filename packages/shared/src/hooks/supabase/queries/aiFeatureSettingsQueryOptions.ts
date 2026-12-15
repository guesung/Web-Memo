import { queryOptions, skipToken } from "@tanstack/react-query";
import type { MemoSupabaseClient } from "../../../types";
import { SettingService } from "../../../utils";
import { SETTING_QUERY_BASE } from "./settingQueryOptions";

/**
 * 페이지 요약·AI 채팅 표시 여부를 Suspense 없이(useQuery) 조회하는 옵션을 만든다.
 * @description 클라이언트가 아직 없을 수 있어, 없으면 queryFn을 skipToken으로 두어 조회하지 않는다.
 * select는 설정 행이 없으면 요약을 켠다. 로딩 중·조회 실패·로그아웃일 때 요약을 숨기는 판단은
 * 조회 상태(`isSuccess`)가 필요해 사용처가 한다. 저장된 OFF 설정이 잠깐 노출되지 않게 하기 위함이다.
 * `settingQueryOptions`와 같은 queryKey라서 설정 저장 뒤 invalidate가 그대로 반영된다.
 */
export const aiFeatureSettingsQueryOptions = (
	supabaseClient: MemoSupabaseClient | undefined,
) =>
	queryOptions({
		...SETTING_QUERY_BASE,
		queryFn: supabaseClient
			? new SettingService(supabaseClient).getSetting
			: skipToken,
		select: (response) => ({
			showSummary: response.data?.show_summary ?? true,
			showAiChat: response.data?.show_ai_chat ?? false,
		}),
	});
