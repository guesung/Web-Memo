import { readServerEnv } from "@src/utils/serverEnv";
import { createBillingAdminClient } from "./admin";

/** 요청당 입력 상한(토큰)입니다. 글자 수로는 대략 AI_MAX_INPUT_CHARS입니다. */
export const AI_MAX_INPUT_TOKENS = 6000;

/** 요청당 출력 상한(토큰)입니다. 호출 때 max_completion_tokens로도 건넵니다. */
export const AI_MAX_OUTPUT_TOKENS = 1000;

/** 입력 토큰 상한을 글자 수로 근사한 값입니다(토큰당 2글자). 실제 비용은 사용량으로 정산합니다. */
export const AI_MAX_INPUT_CHARS = AI_MAX_INPUT_TOKENS * 2;

/** 유료 구독 기간의 합산 한도 설명용 값입니다. 실제 판정은 DB `ai_entitlement`가 합니다. */
export type TAiPlan = "paid" | "free_trial";

/** DB `billing.ai_entitlement`가 돌려주는 현재 AI 권한과 주기 사용량입니다. */
export interface IFAiEntitlement {
	plan: TAiPlan;
	periodStart: string;
	periodEnd: string;
	usedCount: number;
	usedCostMicros: number;
	countLimit: number;
	costLimitMicros: number;
}

/** 모델 단가 설정입니다. 버전이 없으면 호출하지 않습니다. */
export interface IFAiPricing {
	version: string;
	inputUsdPerMillionTokens: number;
	outputUsdPerMillionTokens: number;
	usdToKrw: number;
}

/** 서버 환경변수에서 단가를 읽습니다. 하나라도 없거나 올바르지 않으면 null입니다. */
export const readAiPricing = (): IFAiPricing | null => {
	const version = readServerEnv("OPENAI_PRICE_VERSION");
	const input = Number(readServerEnv("OPENAI_INPUT_USD_PER_MTOK"));
	const output = Number(readServerEnv("OPENAI_OUTPUT_USD_PER_MTOK"));
	const usdToKrw = Number(readServerEnv("OPENAI_USD_TO_KRW_RATE"));

	if (
		!version ||
		![input, output, usdToKrw].every(
			(value) => Number.isFinite(value) && value > 0,
		)
	) {
		return null;
	}

	return {
		version,
		inputUsdPerMillionTokens: input,
		outputUsdPerMillionTokens: output,
		usdToKrw,
	};
};

/** 토큰 사용량을 원화 마이크로 단위(1원 = 1,000,000) 비용으로 올림 환산합니다. */
export const calculateAiCostMicros = (
	pricing: IFAiPricing,
	usage: { promptTokens: number; completionTokens: number },
): number =>
	Math.ceil(
		(usage.promptTokens * pricing.inputUsdPerMillionTokens +
			usage.completionTokens * pricing.outputUsdPerMillionTokens) *
			pricing.usdToKrw,
	);

/** 요청 하나가 쓸 수 있는 최대 비용(입력·출력 상한 기준)입니다. 호출 전에 예약합니다. */
export const calculateMaxReservationMicros = (pricing: IFAiPricing): number =>
	calculateAiCostMicros(pricing, {
		promptTokens: AI_MAX_INPUT_TOKENS,
		completionTokens: AI_MAX_OUTPUT_TOKENS,
	});

/** AI 요청이 거절될 때의 분류입니다. 라우트가 상태 코드와 code로 옮깁니다. */
export type TAiDenial =
	| { kind: "trial_exhausted"; resetAt: string }
	| { kind: "payment_required" }
	| { kind: "quota"; resetAt: string }
	| { kind: "busy" }
	| { kind: "pricing_unavailable" }
	| { kind: "unavailable" };

/**
 * 현재 권한으로 AI 호출 한 건을 예약할 수 있는지 판정합니다(순수 함수).
 * @description 최종 판정은 `reserve_ai_usage`(DB, 계정 잠금 아래)가 하고, 이 함수는 호출 전에
 * 불필요한 예약 시도를 줄이고 거절 분류를 만드는 데 씁니다.
 */
export const decideAiAccess = (
	entitlement: IFAiEntitlement,
	reservationMicros: number,
): { allowed: true } | { allowed: false; denial: TAiDenial } => {
	if (entitlement.plan === "free_trial") {
		if (reservationMicros > entitlement.costLimitMicros) {
			return { allowed: false, denial: { kind: "payment_required" } };
		}

		if (
			entitlement.usedCount >= entitlement.countLimit ||
			entitlement.usedCostMicros + reservationMicros >
				entitlement.costLimitMicros
		) {
			return {
				allowed: false,
				denial: { kind: "trial_exhausted", resetAt: entitlement.periodEnd },
			};
		}

		return { allowed: true };
	}

	if (
		entitlement.usedCount >= entitlement.countLimit ||
		entitlement.usedCostMicros + reservationMicros > entitlement.costLimitMicros
	) {
		return {
			allowed: false,
			denial: { kind: "quota", resetAt: entitlement.periodEnd },
		};
	}

	return { allowed: true };
};

/** `reserve_ai_usage` 예외 메시지를 거절 분류로 옮깁니다. */
export const mapReserveError = (
	message: string | undefined,
	resetAt: string,
): TAiDenial => {
	switch (message) {
		case "AI_TRIAL_EXHAUSTED":
			return { kind: "trial_exhausted", resetAt };
		case "AI_TRIAL_UNAVAILABLE":
		case "ACTIVE_SUBSCRIPTION_REQUIRED":
			return { kind: "payment_required" };
		case "AI_USAGE_LIMIT_EXCEEDED":
		case "AI_COST_LIMIT_EXCEEDED":
			return { kind: "quota", resetAt };
		case "AI_REQUEST_IN_FLIGHT":
			return { kind: "busy" };
		default:
			return { kind: "unavailable" };
	}
};

/** 지금 계정에 적용되는 AI 권한과 주기 사용량을 읽습니다. 실패하면 던집니다. */
export const getAiEntitlement = async (
	userId: string,
): Promise<IFAiEntitlement> => {
	const { data, error } = await createBillingAdminClient()
		.schema("billing")
		.rpc("ai_entitlement", { target_user_id: userId });
	const row = Array.isArray(data) ? data[0] : data;

	if (error || !row) {
		throw error ?? new Error("AI entitlement is unavailable");
	}

	return {
		plan: row.plan,
		periodStart: row.period_start,
		periodEnd: row.period_end,
		usedCount: Number(row.used_count),
		usedCostMicros: Number(row.used_cost_micros),
		countLimit: Number(row.count_limit),
		costLimitMicros: Number(row.cost_limit_micros),
	};
};

/** 예약 결과입니다. */
export type TAiReservation =
	| {
			allowed: true;
			reservationId: string;
			entitlement: IFAiEntitlement;
			pricing: IFAiPricing;
			reservedMicros: number;
	  }
	| { allowed: false; denial: TAiDenial };

/**
 * entitlement 판정 → 최대 비용 예약. 호출 전에 한 번 부릅니다.
 * @description 단가 버전이 없으면 호출하지 않습니다. 조회·예약 실패도 호출하지 않는 쪽(unavailable)입니다.
 */
export const reserveAiUsage = async (
	userId: string,
	feature: string,
): Promise<TAiReservation> => {
	const pricing = readAiPricing();

	if (!pricing) {
		return { allowed: false, denial: { kind: "pricing_unavailable" } };
	}

	const reservedMicros = calculateMaxReservationMicros(pricing);

	try {
		const entitlement = await getAiEntitlement(userId);
		const decision = decideAiAccess(entitlement, reservedMicros);

		if (!decision.allowed) {
			return decision;
		}

		const { data, error } = await createBillingAdminClient()
			.schema("billing")
			.rpc("reserve_ai_usage", {
				target_user_id: userId,
				target_feature: feature,
				target_estimated_cost_micros: reservedMicros,
			});

		if (error || typeof data !== "string") {
			return {
				allowed: false,
				denial: mapReserveError(error?.message, entitlement.periodEnd),
			};
		}

		return {
			allowed: true,
			reservationId: data,
			entitlement,
			pricing,
			reservedMicros,
		};
	} catch (error) {
		console.error("AI usage reservation failed", error);

		return { allowed: false, denial: { kind: "unavailable" } };
	}
};

/** 정상 완료한 호출을 실제 비용으로 정산합니다. 정산 실패는 예약(상한)이 남으므로 로그만 남깁니다. */
export const settleAiUsage = async (
	reservationId: string,
	actualCostMicros: number,
): Promise<void> => {
	const { error } = await createBillingAdminClient()
		.schema("billing")
		.rpc("settle_ai_usage", {
			target_reservation_id: reservationId,
			target_actual_cost_micros: Math.max(0, Math.round(actualCostMicros)),
		});

	if (error) {
		console.error("AI usage settlement failed", error);
	}
};

/** 호출 전에 실패해 비용이 나가지 않은 예약만 돌려줍니다(횟수·예상 비용 반환). */
export const releaseAiUsage = async (reservationId: string): Promise<void> => {
	const { error } = await createBillingAdminClient()
		.schema("billing")
		.rpc("release_ai_usage", { target_reservation_id: reservationId });

	if (error) {
		console.error("AI usage release failed", error);
	}
};
