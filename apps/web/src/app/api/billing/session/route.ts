import { randomUUID } from "node:crypto";
import { authenticateRequest } from "@src/modules/billing/auth";
import {
	CONSENT_VERSION,
	PRICE_VERSION,
	SUBSCRIPTION_PRICE_KRW,
} from "@src/modules/billing/config";
import { createBillingSession } from "@src/modules/billing/crypto";
import {
	billingDisabledResponse,
	billingError,
	unauthenticatedResponse,
} from "@src/modules/billing/http";
import {
	findUnresolvedCharge,
	getStoredCustomerKey,
	hasActivePeriod,
} from "@src/modules/billing/subscription";
import { getTossClientKey } from "@src/modules/billing/toss";
import { readServerEnv } from "@src/utils/serverEnv";
import { CONFIG } from "@web-memo/env";
import { type NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const SUPPORTED_LANGUAGES = ["ko", "en"] as const;

/**
 * 카드 등록(토스 결제창)을 시작하는 일회성 세션을 만든다.
 * @description 사용자 ID·금액은 요청에서 받지 않는다. 미해결 청구가 있거나 이미 유료 기간이면 409.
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

	let body: { priceVersion?: unknown; consentVersion?: unknown; lng?: unknown };

	try {
		body = await request.json();
	} catch {
		return billingError(400, "BAD_REQUEST", "요청 본문이 올바르지 않습니다.");
	}

	if (
		typeof body.priceVersion !== "string" ||
		typeof body.consentVersion !== "string"
	) {
		return billingError(
			400,
			"BAD_REQUEST",
			"priceVersion, consentVersion이 필요합니다.",
		);
	}

	if (
		body.priceVersion !== PRICE_VERSION ||
		body.consentVersion !== CONSENT_VERSION
	) {
		return billingError(
			409,
			"PRICE_VERSION_MISMATCH",
			"가격 또는 약관이 바뀌었어요. 화면을 새로 고쳐 주세요.",
		);
	}

	const clientKey = getTossClientKey();

	if (!clientKey) {
		console.error("TOSS_PAYMENTS_CLIENT_KEY is not configured");

		return billingDisabledResponse();
	}

	try {
		if (await findUnresolvedCharge(auth.userId)) {
			return billingError(
				409,
				"CHARGE_IN_PROGRESS",
				"결제 결과를 확인하고 있어요. 잠시 후 다시 확인해 주세요.",
			);
		}

		if (await hasActivePeriod(auth.userId)) {
			return billingError(
				409,
				"ACTIVE_SUBSCRIPTION_EXISTS",
				"이미 구독 중이에요.",
			);
		}

		const customerKey =
			(await getStoredCustomerKey(auth.userId)) ?? `webmemo_${randomUUID()}`;
		const session = createBillingSession({
			userId: auth.userId,
			customerKey,
			priceVersion: PRICE_VERSION,
			consentVersion: CONSENT_VERSION,
		});
		const lng =
			SUPPORTED_LANGUAGES.find((language) => language === body.lng) ?? "ko";
		const callbackUrl = new URL(`/${lng}/billing/callback`, CONFIG.webUrl);

		callbackUrl.searchParams.set("sessionId", session.sessionId);
		callbackUrl.searchParams.set("state", session.state);

		const failUrl = new URL(callbackUrl);

		callbackUrl.searchParams.set("result", "success");
		failUrl.searchParams.set("result", "fail");

		return NextResponse.json({
			sessionId: session.sessionId,
			customerKey,
			expiresAt: new Date(session.expiresAt).toISOString(),
			clientKey,
			priceKrw: SUBSCRIPTION_PRICE_KRW,
			successUrl: callbackUrl.toString(),
			failUrl: failUrl.toString(),
		});
	} catch (error) {
		console.error("Billing session failed", error);

		return billingError(
			503,
			"UPSTREAM_UNAVAILABLE",
			"잠시 후 다시 시도해 주세요.",
		);
	}
};
