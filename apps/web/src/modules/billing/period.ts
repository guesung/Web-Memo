/**
 * 구독 청구 기간 계산(순수 함수).
 * @description 시각은 UTC로 저장하고, 청구일은 KST(UTC+9, 서머타임 없음) 월간 달력으로 계산합니다.
 * 첫 성공 청구일의 일(day)을 anchor로 삼고, 29~31일은 짧은 달에서 말일로 보정한 뒤
 * 다음 달에는 원래 anchor를 되살립니다(1/31 → 2/28 → 3/31).
 */

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 청구 멱등 키 접두사입니다. 첫 청구는 결제 세션, 갱신은 직전 기간 종료 시각을 키에 담습니다. */
const INITIAL_KEY_PREFIX = "initial:";
const RENEWAL_KEY_PREFIX = "renew:";

/** 첫 청구(카드 등록 직후) 멱등 키입니다. */
export const buildInitialChargeKey = (sessionNonce: string): string =>
	`${INITIAL_KEY_PREFIX}${sessionNonce}`;

/** 갱신 청구 멱등 키입니다. 같은 기간은 항상 같은 키 → 같은 주문입니다. */
export const buildRenewalChargeKey = (
	userId: string,
	previousPeriodEnd: string | Date,
): string =>
	`${RENEWAL_KEY_PREFIX}${userId}:${new Date(previousPeriodEnd).toISOString()}`;

/** 멱등 키가 갱신 청구이면 직전 기간 종료 시각을 돌려줍니다. */
export const parseRenewalChargeKey = (idempotencyKey: string): Date | null => {
	if (!idempotencyKey.startsWith(RENEWAL_KEY_PREFIX)) {
		return null;
	}

	const periodEnd = new Date(
		idempotencyKey.slice(
			idempotencyKey.indexOf(":", RENEWAL_KEY_PREFIX.length) + 1,
		),
	);

	return Number.isNaN(periodEnd.getTime()) ? null : periodEnd;
};

/** 멱등 키가 첫 청구인지 확인합니다. */
export const isInitialChargeKey = (idempotencyKey: string): boolean =>
	idempotencyKey.startsWith(INITIAL_KEY_PREFIX);

/** 시각의 KST 달력상 일(1~31)입니다. */
export const getKstDayOfMonth = (instant: Date): number =>
	new Date(instant.getTime() + KST_OFFSET_MS).getUTCDate();

/**
 * 시작 시각에서 한 달 뒤 시각을 KST 달력으로 계산합니다.
 * @description 시·분·초는 유지하고, 일은 anchor를 따르되 그 달 말일을 넘지 않게 보정합니다.
 */
export const addOneMonthKst = (start: Date, anchorDay: number): Date => {
	const kst = new Date(start.getTime() + KST_OFFSET_MS);
	const year = kst.getUTCFullYear();
	const month = kst.getUTCMonth();
	const lastDayOfNextMonth = new Date(
		Date.UTC(year, month + 2, 0),
	).getUTCDate();
	const day = Math.min(anchorDay, lastDayOfNextMonth);

	return new Date(
		Date.UTC(
			year,
			month + 1,
			day,
			kst.getUTCHours(),
			kst.getUTCMinutes(),
			kst.getUTCSeconds(),
			kst.getUTCMilliseconds(),
		) - KST_OFFSET_MS,
	);
};

/** 청구 한 건이 확정될 때 부여하는 이용 기간입니다. */
export interface IFChargePeriod {
	start: Date;
	end: Date;
}

/**
 * 청구가 확정될 때 부여할 이용 기간을 계산합니다.
 * - 첫 청구: 승인 시각부터 한 달. anchor는 승인일(KST)의 일입니다.
 * - 갱신 청구: 직전 기간 종료 시각(원장 기준)부터 한 달. 승인이 늦어도 기간은 밀리지 않습니다.
 * @param anchorDay 갱신에서 쓰는 anchor(첫 성공 청구일의 KST 일). 첫 청구는 무시됩니다.
 */
export const computeChargePeriod = (input: {
	idempotencyKey: string;
	approvedAt: Date;
	anchorDay: number;
}): IFChargePeriod => {
	const previousEnd = parseRenewalChargeKey(input.idempotencyKey);

	if (previousEnd) {
		return {
			start: previousEnd,
			end: addOneMonthKst(previousEnd, input.anchorDay),
		};
	}

	return {
		start: input.approvedAt,
		end: addOneMonthKst(input.approvedAt, getKstDayOfMonth(input.approvedAt)),
	};
};

/** 무료 AI 체험의 다음 초기화 시각(KST 달력 월 시작)입니다. DB `ai_entitlement`와 같은 규칙입니다. */
export const getNextKstMonthStart = (now: Date): Date => {
	const kst = new Date(now.getTime() + KST_OFFSET_MS);

	return new Date(
		Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth() + 1, 1) - KST_OFFSET_MS,
	);
};
