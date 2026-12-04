import { authenticateRequest } from "@src/modules/billing/auth";
import {
	billingError,
	unauthenticatedResponse,
} from "@src/modules/billing/http";
import { cancelSubscription } from "@src/modules/billing/subscription";
import { type NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

/**
 * 구독을 기간말에 해지한다(즉시 환불·즉시 종료 없음).
 * @description 청구 승인이 진행 중이면 해지 표시만 먼저 걸고 202로 응답한다. 결과가 확정돼도 같은 계정 잠금
 * 아래에서 해지가 반영되어 다음 갱신이 일어나지 않는다.
 */
export const POST = async (request: NextRequest) => {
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

	try {
		const result = await cancelSubscription(auth.userId);

		if (result === "no_subscription") {
			return billingError(
				409,
				"NO_ACTIVE_SUBSCRIPTION",
				"해지할 구독이 없어요.",
			);
		}

		if (result === "charge_in_progress") {
			return billingError(
				202,
				"CHARGE_IN_PROGRESS",
				"결제 결과를 확인하고 있어요. 확인된 뒤 다시 해지해 주세요.",
			);
		}

		return NextResponse.json(
			{
				cancelAtPeriodEnd: result.cancelAtPeriodEnd,
				paidThrough: result.paidThrough
					? new Date(result.paidThrough).toISOString()
					: null,
				...(result.isProcessing ? { code: "PAYMENT_PROCESSING" } : {}),
			},
			{ status: result.isProcessing ? 202 : 200 },
		);
	} catch (error) {
		console.error("Subscription cancel failed", error);

		return billingError(
			503,
			"UPSTREAM_UNAVAILABLE",
			"해지를 처리하지 못했어요. 잠시 후 다시 시도해 주세요.",
		);
	}
};
