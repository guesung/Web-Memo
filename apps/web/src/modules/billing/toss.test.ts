import { describe, expect, it } from "vitest";
import {
	isDefinitiveTossRejection,
	isFullyRefunded,
	isPartiallyRefunded,
	isPaymentConfirmed,
	isTossOrderNotFound,
	TossApiError,
} from "./toss";

const payment = {
	paymentKey: "pk",
	orderId: "webmemo-1",
	status: "DONE",
	totalAmount: 500,
	currency: "KRW",
};

describe("토스 승인 응답 대조", () => {
	it("주문·금액·상태·통화가 모두 맞아야 확정", () => {
		expect(
			isPaymentConfirmed(payment, { orderId: "webmemo-1", amountKrw: 500 }),
		).toBe(true);
		expect(
			isPaymentConfirmed(
				{ ...payment, orderId: "other" },
				{ orderId: "webmemo-1", amountKrw: 500 },
			),
		).toBe(false);
		expect(
			isPaymentConfirmed(
				{ ...payment, totalAmount: 100 },
				{ orderId: "webmemo-1", amountKrw: 500 },
			),
		).toBe(false);
		expect(
			isPaymentConfirmed(
				{ ...payment, status: "IN_PROGRESS" },
				{ orderId: "webmemo-1", amountKrw: 500 },
			),
		).toBe(false);
		expect(
			isPaymentConfirmed(
				{ ...payment, currency: "USD" },
				{ orderId: "webmemo-1", amountKrw: 500 },
			),
		).toBe(false);
	});
});

describe("청구 실패 분류", () => {
	it("명확한 카드 거절(4xx)만 확정 실패다", () => {
		expect(
			isDefinitiveTossRejection(
				new TossApiError("x", 400, "REJECT_CARD_COMPANY", true),
			),
		).toBe(true);
		expect(
			isDefinitiveTossRejection(new TossApiError("x", 403, "X", true)),
		).toBe(true);
	});

	it("타임아웃·네트워크·5xx·409·429·408은 결과 불명이다", () => {
		expect(
			isDefinitiveTossRejection(new TossApiError("x", null, null, true)),
		).toBe(false);
		expect(
			isDefinitiveTossRejection(new TossApiError("x", 500, null, true)),
		).toBe(false);
		for (const status of [408, 409, 429]) {
			expect(
				isDefinitiveTossRejection(new TossApiError("x", status, null, true)),
			).toBe(false);
		}
	});

	it("청구가 아닌 요청(조회·키 발급)의 4xx는 청구 실패로 단정하지 않는다", () => {
		expect(
			isDefinitiveTossRejection(new TossApiError("x", 400, "X", false)),
		).toBe(false);
	});

	it("주문 없음은 NOT_FOUND_PAYMENT 404만 인정한다", () => {
		expect(
			isTossOrderNotFound(
				new TossApiError("x", 404, "NOT_FOUND_PAYMENT", false),
			),
		).toBe(true);
		expect(
			isTossOrderNotFound(new TossApiError("x", 404, "OTHER", false)),
		).toBe(false);
		expect(isTossOrderNotFound(new Error("x"))).toBe(false);
	});
});

describe("환불 판별", () => {
	it("CANCELED는 전액, cancels만 있고 잔액이 남으면 부분", () => {
		expect(isFullyRefunded({ ...payment, status: "CANCELED" })).toBe(true);
		expect(
			isFullyRefunded({
				...payment,
				balanceAmount: 0,
				cancels: [{ cancelAmount: 500 }],
			}),
		).toBe(true);
		expect(
			isPartiallyRefunded({
				...payment,
				status: "PARTIAL_CANCELED",
				balanceAmount: 200,
				cancels: [{ cancelAmount: 300 }],
			}),
		).toBe(true);
		expect(
			isFullyRefunded({
				...payment,
				status: "PARTIAL_CANCELED",
				balanceAmount: 200,
				cancels: [{ cancelAmount: 300 }],
			}),
		).toBe(false);
		expect(isPartiallyRefunded(payment)).toBe(false);
	});
});
