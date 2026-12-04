/** AI를 쓸 수 없을 때 앱이 보여주는 문구. 사유(구독·한도)는 앱에서 설명하지 않는다. */
export const AI_UNAVAILABLE_NOTICE = "지금은 AI를 쓸 수 없어요";

const DEFAULT_AI_ERROR = "요청에 실패했어요";

/**
 * AI 라우트 실패 응답을 사용자에게 보여줄 문구로 바꾼다.
 * @description 로그인 필요(401)·구독 필요(403)·한도·동시 요청(429)·일시 장애(503 AI_UNAVAILABLE)는
 * 서버 문구 대신 한 가지 안내로 통일한다. 그 밖의 실패는 서버가 준 문구를 그대로 쓴다.
 */
export const getAiErrorMessage = (
	status: number,
	body: { error?: unknown; code?: unknown },
): string => {
	if (
		status === 401 ||
		status === 403 ||
		status === 429 ||
		(status === 503 && body.code === "AI_UNAVAILABLE")
	) {
		return AI_UNAVAILABLE_NOTICE;
	}

	return typeof body.error === "string" ? body.error : DEFAULT_AI_ERROR;
};
