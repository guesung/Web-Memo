import type {
	IFSubscriptionSummary,
	TAiLockReason,
} from "@web-memo/shared/hooks/billing";

/** 사용자가 풀기 전까지 같은 서버 호출을 막아야 하는 잠금 사유. busy·unavailable은 잠깐의 실패라 잠그지 않는다. */
export type TAiLockedReason = Extract<
	TAiLockReason,
	"trialExhausted" | "paymentRequired" | "exhausted"
>;

/** 서버가 AI 사용을 거절해 잠근 상태. 요약·채팅·카테고리가 같은 한도를 나눠 쓰므로 계정 단위로 하나만 둔다. */
export interface IFAiLock {
	reason: TAiLockedReason;
	/** 다음 충전·초기화 시각(ISO). 서버가 알려주지 않으면 null */
	resetAt: string | null;
	/** 잠근 시각(ms). 이보다 새로 조회한 구독 상태만 해제 근거로 쓴다 */
	lockedAt: number;
}

const LOCKED_REASONS: readonly TAiLockReason[] = [
	"trialExhausted",
	"paymentRequired",
	"exhausted",
];
/** setTimeout이 받는 최대 지연(약 24.8일). 넘기면 즉시 실행되므로 그때는 타이머를 걸지 않는다. */
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

/** 사유가 잠금 대상인지 좁혀 준다. */
export const isAiLockedReason = (
	reason: TAiLockReason | null,
): reason is TAiLockedReason =>
	reason !== null && LOCKED_REASONS.includes(reason);

/**
 * 구독 상태를 새로 조회한 결과로 잠금을 풀어도 되는지 판단한다.
 * @description 구독이 바뀌었거나(결제) 초기화 시각이 지난 경우에만 푼다. 잠그기 전에 받아 둔
 * 오래된 조회 결과로는 풀지 않는다.
 */
export const shouldReleaseAiLock = ({
	lock,
	now,
	subscription,
	subscriptionUpdatedAt,
}: {
	lock: IFAiLock;
	now: number;
	subscription: Pick<IFSubscriptionSummary, "aiAvailable"> | undefined;
	subscriptionUpdatedAt: number;
}): boolean => {
	if (lock.resetAt && now >= Date.parse(lock.resetAt)) return true;
	return (
		subscription?.aiAvailable === true && subscriptionUpdatedAt > lock.lockedAt
	);
};

let currentLock: IFAiLock | null = null;
let resetTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

const notify = () => {
	for (const listener of listeners) listener();
};

/** useSyncExternalStore의 구독 함수. */
export const subscribeAiLock = (listener: () => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

/** 지금 걸린 잠금. 없으면 null. */
export const getAiLock = () => currentLock;

/** 잠금을 해제한다. */
export const clearAiLock = () => {
	if (resetTimer) clearTimeout(resetTimer);
	resetTimer = undefined;
	if (currentLock === null) return;
	currentLock = null;
	notify();
};

/** 서버 거절 사유로 잠근다. 초기화 시각이 되면 스스로 풀린다. */
export const setAiLock = (
	reason: TAiLockedReason,
	resetAt: string | null | undefined,
	now = Date.now(),
) => {
	if (resetTimer) clearTimeout(resetTimer);
	resetTimer = undefined;
	currentLock = { reason, resetAt: resetAt ?? null, lockedAt: now };

	const untilReset = resetAt ? Date.parse(resetAt) - now : Number.NaN;
	if (untilReset > 0 && untilReset <= MAX_TIMEOUT_MS) {
		resetTimer = setTimeout(clearAiLock, untilReset);
	}
	notify();
};
