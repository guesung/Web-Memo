import { authenticateRequest } from "@src/modules/billing/auth";
import {
	billingError,
	unauthenticatedResponse,
} from "@src/modules/billing/http";
import { getBillingHistory } from "@src/modules/billing/subscription";
import { type NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

/** 세션 사용자의 최근 결제·환불·실패 내역(최대 24건, 최신순)을 반환한다. */
export const GET = async (request: NextRequest) => {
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
		return NextResponse.json(await getBillingHistory(auth.userId), {
			headers: { "Cache-Control": "no-store" },
		});
	} catch (error) {
		console.error("Billing history failed", error);

		return billingError(
			503,
			"UPSTREAM_UNAVAILABLE",
			"결제 내역을 불러오지 못했어요.",
		);
	}
};
