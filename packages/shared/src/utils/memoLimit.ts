/** DB 메모 한도 트리거가 던지는 SQLSTATE. PostgREST는 HTTP 402로 돌려준다. */
export const MEMO_LIMIT_SQLSTATE = "PT402";

/** 클라이언트가 한도 거절을 구분하는 오류 코드. */
export const MEMO_LIMIT_CODE = "MEMO_LIMIT";

/** 무료 계정의 클라우드 메모 보유 한도(휴지통 포함). 표시용이며 강제는 DB가 한다. */
export const FREE_MEMO_LIMIT = 50;

/** 남은 개수 안내를 시작하는 보유 수. */
export const MEMO_LIMIT_WARNING_COUNT = 45;

/** 무료 메모 한도에 걸려 저장이 거절됐음을 나타낸다. 작성문은 호출한 쪽이 보존해야 한다. */
export class MemoLimitError extends Error {
	readonly code = MEMO_LIMIT_CODE;

	constructor(cause?: unknown) {
		super(MEMO_LIMIT_CODE, { cause });
		this.name = "MemoLimitError";
	}
}

/** Supabase 오류나 변환된 오류가 메모 한도 거절인지 판별한다. */
export const isMemoLimitError = (error: unknown): boolean => {
	if (error instanceof MemoLimitError) return true;
	if (typeof error !== "object" || error === null) return false;
	const { code, message } = error as { code?: unknown; message?: unknown };
	return (
		code === MEMO_LIMIT_SQLSTATE ||
		code === MEMO_LIMIT_CODE ||
		message === MEMO_LIMIT_CODE
	);
};

/** 한도 거절이면 {@link MemoLimitError}로 바꾸고, 아니면 원래 오류를 그대로 돌려준다. */
export const toMemoSaveError = (error: unknown): unknown =>
	isMemoLimitError(error) && !(error instanceof MemoLimitError)
		? new MemoLimitError(error)
		: error;
