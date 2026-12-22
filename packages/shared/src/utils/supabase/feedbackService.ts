import { API_SERVER } from "../../constants";
import type { FeedbackSupabaseClient, FeedbackTable } from "../../types";
import { requestApiResultWithToken } from "../apiServer";

/**
 * 사용자 피드백을 저장한다.
 * @description `API_SERVER.dataApi.feedback`이 켜져 있으면 API 서버(`POST /feedbacks`)로, 꺼져 있으면 Supabase로 처리한다.
 * 로그인은 선택이라 세션이 있을 때만 Bearer를 보낸다. 두 경로 모두 `{ error }`로 돌려주고 던지지 않는다.
 */
export class FeedbackService {
	constructor(
		private readonly feedbackSupabaseClient: FeedbackSupabaseClient,
	) {}

	insertFeedback = async (feedback: FeedbackTable["Insert"]) =>
		API_SERVER.dataApi.feedback
			? this.insertFeedbackFromApi(feedback)
			: this.feedbackSupabaseClient.from("feedbacks").insert(feedback);

	/** 세션이 없으면 Authorization 헤더를 빼고 보낸다(anon key를 Bearer로 보내면 401). `user_id`는 서버가 토큰에서 정한다. */
	private insertFeedbackFromApi = async ({
		content,
		email,
		source_path,
	}: FeedbackTable["Insert"]) => {
		const { data } = await this.feedbackSupabaseClient.auth.getSession();

		return requestApiResultWithToken<null>(
			data.session?.access_token ?? null,
			"/feedbacks",
			{ method: "POST", body: { content, email, source_path } },
		);
	};
}
