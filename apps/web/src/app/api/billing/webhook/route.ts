import { billingError } from "@src/modules/billing/http";
import {
	applyPaymentState,
	findChargeByOrderId,
} from "@src/modules/billing/subscription";
import { getTossPaymentByOrderId } from "@src/modules/billing/toss";
import { type NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const PAYMENT_EVENTS = new Set([
	"PAYMENT_STATUS_CHANGED",
	"CANCEL_STATUS_CHANGED",
]);

/** 우리가 만드는 주문 ID 접두사입니다. 이 밖의 주문은 조회하지 않고 무시한다. */
const ORDER_ID_PREFIX = "webmemo-";

/**
 * 토스 웹훅을 받는다. 본문은 신뢰하지 않고, 주문 ID로 결제 API를 다시 조회한 결과만 원장에 반영한다.
 * @description 자동결제 승인 완료 웹훅은 없으므로 이 라우트는 결제 확정의 근거가 아니라 변경(환불 등) 감지용이다.
 * BILLING_DELETED로 권한을 박탈하지 않는다. 반영(DB 저장) 실패는 5xx로 응답해 토스가 재전송하게 한다.
 */
export const POST = async (request: NextRequest) => {
	let event: { eventType?: unknown; data?: { orderId?: unknown } };

	try {
		event = await request.json();
	} catch {
		return billingError(400, "BAD_REQUEST", "요청 본문이 올바르지 않습니다.");
	}

	const orderId = event.data?.orderId;

	if (
		typeof event.eventType !== "string" ||
		!PAYMENT_EVENTS.has(event.eventType) ||
		typeof orderId !== "string" ||
		!orderId.startsWith(ORDER_ID_PREFIX)
	) {
		return NextResponse.json({ received: true, handled: false });
	}

	try {
		const charge = await findChargeByOrderId(orderId);

		if (!charge) {
			return NextResponse.json({ received: true, handled: false });
		}

		const payment = await getTossPaymentByOrderId(orderId);
		const result = await applyPaymentState(charge, payment);

		return NextResponse.json({ received: true, handled: true, result });
	} catch (error) {
		console.error("Billing webhook persistence failed", error);

		return billingError(
			500,
			"WEBHOOK_PERSIST_FAILED",
			"Webhook could not be persisted",
		);
	}
};
