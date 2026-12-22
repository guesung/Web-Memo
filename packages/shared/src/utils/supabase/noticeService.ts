import { API_SERVER, SUPABASE } from "../../constants";
import type { MemoSupabaseClient, NoticeTable } from "../../types";
import { requestApiResultWithToken } from "../apiServer";

/**
 * 확장 공지 조회를 담당한다. 공지는 anon에게 SELECT만 열려 있어 세션 없이 읽는다.
 * @description `API_SERVER.dataApi.notice`가 켜져 있으면 API 서버(`/notices/latest`, 로그인 불필요)로, 꺼져 있으면 Supabase로 처리한다.
 */
export class NoticeService {
	supabaseClient: MemoSupabaseClient;

	constructor(supabaseClient: MemoSupabaseClient) {
		this.supabaseClient = supabaseClient;
	}

	/**
	 * 지금 노출 기간 안에 있는 공지 중 가장 최근 것 하나를 가져온다.
	 * @description 기간 필터는 Supabase 경로에서는 쿼리로 걸고, API 경로에서는 서버가 건다. 없으면 data가 null이다.
	 */
	getLatestActiveNotice = async () =>
		API_SERVER.dataApi.notice
			? requestApiResultWithToken<NoticeTable["Row"] | null>(
					null,
					"/notices/latest",
				)
			: this.getLatestActiveNoticeFromSupabase();

	private getLatestActiveNoticeFromSupabase = () => {
		const now = new Date().toISOString();

		return this.supabaseClient
			.schema(SUPABASE.schema.memo)
			.from(SUPABASE.table.notice)
			.select("*")
			.or(`starts_at.is.null,starts_at.lte.${now}`)
			.or(`ends_at.is.null,ends_at.gt.${now}`)
			.order("created_at", { ascending: false })
			.limit(1)
			.maybeSingle();
	};
}
