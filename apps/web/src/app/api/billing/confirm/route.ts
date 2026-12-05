import { authenticateRequest } from "@src/modules/billing/auth";
import {
	encryptBillingKey,
	verifyBillingSession,
} from "@src/modules/billing/crypto";
import {
	billingDisabledResponse,
	billingError,
	unauthenticatedResponse,
} from "@src/modules/billing/http";
import { buildInitialChargeKey } from "@src/modules/billing/period";
import {
	ActiveSubscriptionError,
	BillingKeyMissingError,
	chargeSubscription,
	findChargeByIdempotencyKey,
	findUnresolvedCharge,
	getStoredCustomerKey,
	getSubscriptionSummary,
	hasActivePeriod,
	type IFChargeResult,
	saveBillingKey,
} from "@src/modules/billing/subscription";
import { issueTossBillingKey, TossApiError } from "@src/modules/billing/toss";
import { readServerEnv } from "@src/utils/serverEnv";
import { type NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const MAX_FIELD_LENGTH = 4096;

const isShortString = (value: unknown): value is string =>
	typeof value === "string" &&
	value.length > 0 &&
	value.length <= MAX_FIELD_LENGTH;

/** 청구 결과를 응답으로 옮긴다. 같은 세션의 재시도는 항상 같은 결과다. */
const respondToCharge = async (userId: string, charge: IFChargeResult) => {
	if (charge.status === "succeeded") {
		try {
			return NextResponse.json(await getSubscriptionSummary(userId));
		} catch (error) {
			console.error("Subscription summary failed after charge", error);

			return NextResponse.json(
				{ status: "active", code: "PAYMENT_PROCESSING" },
				{ status: 200 },
			);
		}
	}

	if (charge.status === "failed") {
		return billingError(
			402,
			"PAYMENT_FAILED",
			"결제가 승인되지 않았어요. 카드를 확인하고 다시 등록해 주세요.",
			{ failureCode: charge.failureCode ?? null },
		);
	}

	return billingError(
		202,
		"PAYMENT_PROCESSING",
		"결제 결과를 확인하고 있어요. 잠시 후 다시 확인해 주세요.",
	);
};

/**
 * 토스 인증키를 빌링키로 교환·저장하고, 저장이 끝난 뒤에만 최초 500원을 청구한다.
 * @description 빌링키 발급만으로는 paid가 되지 않는다. 승인 응답이 주문·금액·상태와 일치하고 DB 확정이 끝나야 한다.
 * 같은 세션을 다시 보내면 새 주문을 만들지 않고 기존 청구의 결과를 돌려준다.
 */
export const POST = async (request: NextRequest) => {
	if (readServerEnv("BILLING_ENABLED") !== "true") {
		return billingDisabledResponse();
	}

	const auth = await authenticateRequest(request);

	if (auth.status === "unauthenticated") {
		return unauthenticatedResponse();
	}

	if (auth.status === "unavailable") {
		return billingError(
			503,
			"UPSTREAM_UNAVAILABLE",
			"잠시 후 다시 시도해 주세요.",
		);
	}

	let body: Record<string, unknown>;

	try {
		body = await request.json();
	} catch {
		return billingError(400, "BAD_REQUEST", "요청 본문이 올바르지 않습니다.");
	}

	const { sessionId, state, authKey, customerKey } = body;

	if (
		!isShortString(sessionId) ||
		!isShortString(state) ||
		!isShortString(authKey) ||
		!isShortString(customerKey)
	) {
		return billingError(
			400,
			"BAD_REQUEST",
			"sessionId, state, authKey, customerKey가 필요합니다.",
		);
	}

	const verified = verifyBillingSession({
		sessionId,
		state,
		userId: auth.userId,
	});

	if (!verified.ok || verified.payload.customerKey !== customerKey) {
		return billingError(
			400,
			"SESSION_INVALID",
			"결제 세션이 올바르지 않습니다. 처음부터 다시 시도해 주세요.",
		);
	}

	const { payload } = verified;
	const idempotencyKey = buildInitialChargeKey(payload.nonce);

	try {
		// 이미 이 세션으로 청구를 만들었으면 만료·재시도와 무관하게 같은 결과를 돌려준다.
		const existing = await findChargeByIdempotencyKey(
			auth.userId,
			idempotencyKey,
		);

		if (existing) {
			return respondToCharge(auth.userId, {
				orderId: existing.order_id,
				status: existing.status,
				failureCode: existing.failure_code,
			});
		}

		if (verified.isExpired) {
			return billingError(
				400,
				"SESSION_EXPIRED",
				"결제 세션이 만료됐어요. 처음부터 다시 시도해 주세요.",
			);
		}

		if (await findUnresolvedCharge(auth.userId)) {
			return billingError(
				409,
				"CHARGE_IN_PROGRESS",
				"결제 결과를 확인하고 있어요. 잠시 후 다시 확인해 주세요.",
			);
		}

		// 인증키는 한 번만 쓸 수 있으므로, 빌링키를 발급하기 전에 막을 것을 먼저 막는다.
		if (await hasActivePeriod(auth.userId)) {
			return billingError(
				409,
				"ACTIVE_SUBSCRIPTION_EXISTS",
				"이미 구독 중이에요.",
			);
		}

		const storedCustomerKey = await getStoredCustomerKey(auth.userId);

		if (storedCustomerKey && storedCustomerKey !== payload.customerKey) {
			return billingError(
				400,
				"SESSION_INVALID",
				"결제 세션이 올바르지 않습니다. 처음부터 다시 시도해 주세요.",
			);
		}

		let billingKey: string;

		try {
			const authorization = await issueTossBillingKey({ authKey, customerKey });

			if (authorization.customerKey !== payload.customerKey) {
				throw new Error("CUSTOMER_KEY_MISMATCH");
			}

			billingKey = authorization.billingKey;
		} catch (issueError) {
			// 동시에 들어온 같은 세션이 먼저 끝냈다면 그 결과를 돌려준다.
			const concurrent = await findChargeByIdempotencyKey(
				auth.userId,
				idempotencyKey,
			);

			if (concurrent) {
				return respondToCharge(auth.userId, {
					orderId: concurrent.order_id,
					status: concurrent.status,
					failureCode: concurrent.failure_code,
				});
			}

			console.error("Billing key issue failed", issueError);

			if (
				issueError instanceof TossApiError &&
				issueError.httpStatus !== null &&
				issueError.httpStatus >= 400 &&
				issueError.httpStatus < 500
			) {
				return billingError(
					400,
					"CARD_REGISTRATION_FAILED",
					"카드 등록에 실패했어요. 카드를 확인하고 다시 등록해 주세요.",
				);
			}

			return billingError(
				503,
				"UPSTREAM_UNAVAILABLE",
				"카드 등록을 확인하지 못했어요. 청구되지 않았어요. 다시 시도해 주세요.",
			);
		}

		try {
			await saveBillingKey({
				userId: auth.userId,
				customerKey: payload.customerKey,
				billingKeyCiphertext: encryptBillingKey(billingKey),
			});
		} catch (saveError) {
			// 키 저장 전에는 청구를 시작하지 않는다. 인증키는 이미 소진돼 카드 재등록이 필요하다.
			console.error("Billing key save failed", saveError);

			return billingError(
				503,
				"BILLING_KEY_SAVE_FAILED",
				"카드 정보를 저장하지 못했어요. 청구되지 않았어요. 카드를 다시 등록해 주세요.",
			);
		}

		const charge = await chargeSubscription({
			userId: auth.userId,
			idempotencyKey,
			meta: {
				kind: "initial",
				priceVersion: payload.priceVersion,
				consentVersion: payload.consentVersion,
				consentedAt: new Date(payload.expiresAt).toISOString(),
			},
		});

		return respondToCharge(auth.userId, charge);
	} catch (error) {
		if (error instanceof ActiveSubscriptionError) {
			return billingError(
				409,
				"ACTIVE_SUBSCRIPTION_EXISTS",
				"이미 구독 중이에요.",
			);
		}

		if (error instanceof BillingKeyMissingError) {
			return billingError(
				503,
				"BILLING_KEY_SAVE_FAILED",
				"카드 정보를 확인하지 못했어요. 카드를 다시 등록해 주세요.",
			);
		}

		// 청구 도중 예외는 결과 불명이다. 새 주문으로 재청구하지 않고 재조정이 결론 낸다.
		console.error("Billing confirm failed", error);

		return billingError(
			202,
			"PAYMENT_PROCESSING",
			"결제 결과를 확인하고 있어요. 잠시 후 다시 확인해 주세요.",
		);
	}
};
