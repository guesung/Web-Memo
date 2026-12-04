import { verifyJobsRequest } from "@src/modules/billing/auth";
import { billingError } from "@src/modules/billing/http";
import { runBillingJobs } from "@src/modules/billing/renewal";
import { type NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Supabase Cron이 10분마다 부르는 청구 작업: 불명 청구 재조정 + 만기 구독 갱신.
 * @description 작업 비밀 헤더로만 인증한다. 사용자 토큰으로는 호출할 수 없고, 중복 실행해도 같은 주문 키라 안전하다.
 */
export const POST = async (request: NextRequest) => {
	if (!verifyJobsRequest(request)) {
		return billingError(401, "UNAUTHENTICATED", "Unauthorized");
	}

	try {
		const result = await runBillingJobs();

		return NextResponse.json({
			...result,
			processedCount: result.renewal.processed,
			reconciledCount: result.reconcile.processed,
		});
	} catch (error) {
		console.error("Billing jobs failed", error);

		return billingError(500, "INTERNAL", "Billing jobs failed");
	}
};
