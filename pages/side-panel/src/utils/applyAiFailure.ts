import { isAiLockedReason, setAiLock } from "./aiLock";
import { AiRequestError } from "./aiRequest";

/** AI 요청 실패 중 서버가 사유를 알려 준 경우를 화면이 따라야 할 동작으로 옮긴 것. */
export type TAiFailure =
	| { kind: "signin" }
	/** 한도·구독 때문에 잠겼다. 안내는 잠금 저장소를 읽는 AiLockedState가 그린다 */
	| { kind: "locked" }
	/** 잠깐의 실패. messageKey 문구를 보여 주고 다시 시도하게 한다 */
	| { kind: "retryLater"; messageKey: string };

/**
 * AI 요청 오류를 화면 동작으로 바꾸고, 한도 거절이면 잠금을 건다.
 * @returns 서버가 알려 준 사유가 없는 일반 실패면 null — 호출한 쪽이 기존 오류 처리를 한다
 */
export const applyAiFailure = (error: unknown): TAiFailure | null => {
	if (!(error instanceof AiRequestError) || error.reason === null) return null;

	if (error.reason === "unauthenticated") return { kind: "signin" };
	if (isAiLockedReason(error.reason)) {
		setAiLock(error.reason, error.body.resetAt);
		return { kind: "locked" };
	}
	return {
		kind: "retryLater",
		messageKey:
			error.reason === "busy" ? "ai_error_busy" : "ai_error_unavailable",
	};
};
