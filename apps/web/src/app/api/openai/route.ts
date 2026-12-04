import {
	checkOpenAIRateLimit,
	formatRemainingTime,
} from "@src/modules/ratelimit";
import { CHROME_EXTENSION_ID } from "@web-memo/shared/constants";
import type { NextRequest } from "next/server";
import type { ChatCompletionMessageParam } from "openai/resources.mjs";
import { ERROR_MESSAGES, HTTP_STATUS } from "./constant";
import {
	authenticateAiRequest,
	createErrorResponse,
	createStreamingResponse,
	finishAiReservation,
	handleOpenAIError,
	isOpenAIRejection,
	limitMessagesToInputBudget,
	reserveAiForRequest,
	validateMessages,
} from "./util";

export const runtime = "edge";

function getClientIp(request: NextRequest): string {
	const forwardedFor = request.headers.get("x-forwarded-for");
	if (forwardedFor) {
		return forwardedFor.split(",")[0].trim();
	}

	const realIp = request.headers.get("x-real-ip");
	if (realIp) {
		return realIp;
	}

	return "unknown";
}

export async function POST(request: NextRequest) {
	try {
		const origin = request.headers.get("origin");
		const validOrigin = `chrome-extension://${CHROME_EXTENSION_ID}`;

		if (origin !== validOrigin) {
			return createErrorResponse(
				ERROR_MESSAGES.UNAUTHORIZED,
				HTTP_STATUS.FORBIDDEN,
			);
		}

		const auth = await authenticateAiRequest(request);

		if (!auth.ok) {
			return auth.response;
		}

		const clientIp = getClientIp(request);
		const rateLimitResult = await checkOpenAIRateLimit(clientIp);

		if (!rateLimitResult.success) {
			const remainingTime = formatRemainingTime(rateLimitResult.resetInSeconds);
			const errorMessage = ERROR_MESSAGES.RATE_LIMIT_EXCEEDED.replace(
				"{time}",
				remainingTime,
			);
			return createErrorResponse(errorMessage, HTTP_STATUS.TOO_MANY_REQUESTS);
		}

		const body = await request.json();
		const { messages } = body;

		const validation = validateMessages(messages);
		if (!validation.isValid) {
			return createErrorResponse(
				validation.error || ERROR_MESSAGES.GENERAL_SERVER_ERROR,
				HTTP_STATUS.BAD_REQUEST,
			);
		}

		const reserved = await reserveAiForRequest(auth.userId, "summary");

		if (!reserved.ok) {
			return reserved.response;
		}

		try {
			return createStreamingResponse(
				limitMessagesToInputBudget(messages as ChatCompletionMessageParam[]),
				"summary",
				reserved.reservation,
			);
		} catch (error) {
			// 호출을 시작하기 전의 실패라 비용이 나가지 않았다.
			await finishAiReservation(
				reserved.reservation,
				isOpenAIRejection(error)
					? { kind: "rejected_before_billing" }
					: { kind: "unknown" },
			);
			throw error;
		}
	} catch (error) {
		console.error("Route handler error:", error);

		return handleOpenAIError(error, "summary");
	}
}
