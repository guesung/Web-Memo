import { authenticateRequest } from "@src/modules/billing/auth";
import {
	billingError,
	unauthenticatedResponse,
} from "@src/modules/billing/http";
import { getSubscriptionSummary } from "@src/modules/billing/subscription";
import { type NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

/**
 * 현재 사용자의 구독·메모 보유·AI 사용량 요약을 반환한다(비밀정보 제외).
 * @description 조회 실패는 503이다. 클라이언트는 신규 유료 동작만 막고 기존 기록 접근은 막지 않는다.
 */
export const GET = async (request: NextRequest) => {
	const auth = await authenticateRequest(request);

	if (auth.status === "unauthenticated") {
		return unauthenticatedResponse();
	}

	if (auth.status === "unavailable") {
		return billingError(
			503,
			"SUBSCRIPTION_UNAVAILABLE",
			"구독 상태를 잠시 확인할 수 없어요.",
		);
	}

	try {
		return NextResponse.json(await getSubscriptionSummary(auth.userId), {
			headers: { "Cache-Control": "no-store" },
		});
	} catch (error) {
		console.error("Subscription summary failed", error);

		return billingError(
			503,
			"SUBSCRIPTION_UNAVAILABLE",
			"구독 상태를 잠시 확인할 수 없어요.",
		);
	}
};
