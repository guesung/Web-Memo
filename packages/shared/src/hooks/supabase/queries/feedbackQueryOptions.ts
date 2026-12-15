import { queryOptions, skipToken } from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";
import type { MemoSupabaseClient } from "../../../types";
import { AdminService } from "../../../utils";

/**
 * 피드백 한 건 조회의 queryKey·queryFn을 만든다.
 * @description `?id=`로 들어온 행이 현재 목록 페이지에 없을 때 그 행만 따로 가져온다.
 * 클라이언트가 없거나 id가 null이면 queryFn을 skipToken으로 두어 조회하지 않는다.
 */
export const feedbackQueryOptions = (
	supabaseClient: MemoSupabaseClient | undefined,
	id: number | null,
) =>
	queryOptions({
		queryFn:
			supabaseClient && id !== null
				? () => new AdminService(supabaseClient).getFeedback(id)
				: skipToken,
		queryKey: QUERY_KEY.feedback(Number(id)),
	});
