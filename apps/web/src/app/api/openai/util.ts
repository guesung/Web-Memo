import { captureException, flush } from "@sentry/nextjs";
import {
	AI_MAX_INPUT_CHARS,
	AI_MAX_OUTPUT_TOKENS,
	calculateAiCostMicros,
	type IFAiPricing,
	releaseAiUsage,
	reserveAiUsage,
	settleAiUsage,
	type TAiDenial,
} from "@src/modules/billing/aiUsage";
import { authenticateRequest } from "@src/modules/billing/auth";
import { runAfterResponse } from "@src/modules/slack/afterResponse";
import {
	STREAM_DATA_PREFIX,
	STREAM_DONE_MARKER,
} from "@web-memo/shared/constants";
import { createErrorReporter } from "@web-memo/shared/utils";
import { type NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import type { ChatCompletionMessageParam } from "openai/resources.mjs";
import { getOpenAIApiKey } from "./config";
import { CORS_HEADERS, ERROR_MESSAGES, HTTP_STATUS } from "./constant";
import type { ValidationResult } from "./type";

/** 호출 전에 예약해 둔 AI 사용량입니다. 호출이 끝나면 정산하거나 돌려줍니다. */
export interface IFAiReservationContext {
	reservationId: string;
	pricing: IFAiPricing;
	/** 예약한 최대 비용입니다. 실제 비용을 알 수 없으면 이 값을 상한으로 유지합니다. */
	reservedMicros: number;
}

/** 사용자 검증 결과입니다. 실패하면 그대로 반환할 응답을 담습니다. */
export type TAiAuthResult =
	| { ok: true; userId: string }
	| { ok: false; response: Response };

/** 요청의 Bearer(또는 웹 쿠키) 사용자를 검증한다. 미인증은 401, 인증 서버 장애는 503. */
export const authenticateAiRequest = async (
	request: NextRequest,
): Promise<TAiAuthResult> => {
	const auth = await authenticateRequest(request);

	if (auth.status === "ok") {
		return { ok: true, userId: auth.userId };
	}

	if (auth.status === "unavailable") {
		return {
			ok: false,
			response: createAiErrorResponse(
				ERROR_MESSAGES.AI_UNAVAILABLE,
				HTTP_STATUS.SERVICE_UNAVAILABLE,
				{ code: "AI_UNAVAILABLE" },
			),
		};
	}

	return {
		ok: false,
		response: createAiErrorResponse(
			ERROR_MESSAGES.LOGIN_REQUIRED,
			HTTP_STATUS.UNAUTHENTICATED,
			{ code: "UNAUTHENTICATED" },
		),
	};
};

/** 기존 `{ error }` 계약을 유지하면서 `message`·`code` 등을 덧붙인 오류 응답을 만든다. */
export const createAiErrorResponse = (
	message: string,
	status: number,
	extra: Record<string, unknown>,
) =>
	NextResponse.json(
		{ error: message, message, ...extra },
		{ status, headers: CORS_HEADERS },
	);

/**
 * 예약 거절을 응답으로 옮긴다.
 * - 무료 체험 소진: 403 PAYMENT_REQUIRED(reason=trial_exhausted, resetAt)
 * - 비구독·체험 불가: 403 PAYMENT_REQUIRED
 * - 유료 한도: 429 AI_QUOTA(resetAt)
 */
export const createAiDenialResponse = (denial: TAiDenial) => {
	switch (denial.kind) {
		case "trial_exhausted":
			return createAiErrorResponse(
				ERROR_MESSAGES.TRIAL_EXHAUSTED,
				HTTP_STATUS.FORBIDDEN,
				{
					code: "PAYMENT_REQUIRED",
					reason: "trial_exhausted",
					resetAt: denial.resetAt,
				},
			);
		case "payment_required":
			return createAiErrorResponse(
				ERROR_MESSAGES.PAYMENT_REQUIRED,
				HTTP_STATUS.FORBIDDEN,
				{ code: "PAYMENT_REQUIRED" },
			);
		case "quota":
			return createAiErrorResponse(
				ERROR_MESSAGES.AI_QUOTA_EXCEEDED,
				HTTP_STATUS.TOO_MANY_REQUESTS,
				{ code: "AI_QUOTA", resetAt: denial.resetAt },
			);
		case "busy":
			return createAiErrorResponse(
				ERROR_MESSAGES.AI_BUSY,
				HTTP_STATUS.TOO_MANY_REQUESTS,
				{ code: "AI_BUSY" },
			);
		default:
			return createAiErrorResponse(
				ERROR_MESSAGES.AI_UNAVAILABLE,
				HTTP_STATUS.SERVICE_UNAVAILABLE,
				{ code: "AI_UNAVAILABLE" },
			);
	}
};

/** entitlement 판정 후 호출 전에 비용을 예약한다. 거절이면 그대로 반환할 응답을 돌려준다. */
export const reserveAiForRequest = async (
	userId: string,
	feature: string,
): Promise<
	| { ok: true; reservation: IFAiReservationContext }
	| { ok: false; response: Response }
> => {
	const result = await reserveAiUsage(userId, feature);

	if (!result.allowed) {
		return { ok: false, response: createAiDenialResponse(result.denial) };
	}

	return {
		ok: true,
		reservation: {
			reservationId: result.reservationId,
			pricing: result.pricing,
			reservedMicros: result.reservedMicros,
		},
	};
};

/**
 * 호출이 끝난 예약을 정리한다.
 * @description OpenAI가 요청을 받아 거절한 응답(HTTP 상태가 있는 API 오류)은 과금되지 않으므로 예약을 돌려준다.
 * 타임아웃·네트워크·스트림 중단처럼 비용을 알 수 없으면 상한(예약 금액)으로 정산해 둔다.
 */
export const finishAiReservation = async (
	reservation: IFAiReservationContext,
	outcome:
		| {
				kind: "completed";
				usage?: { promptTokens: number; completionTokens: number };
		  }
		| { kind: "rejected_before_billing" }
		| { kind: "unknown" },
): Promise<void> => {
	if (outcome.kind === "rejected_before_billing") {
		await releaseAiUsage(reservation.reservationId);

		return;
	}

	const actualMicros =
		outcome.kind === "completed" && outcome.usage
			? calculateAiCostMicros(reservation.pricing, outcome.usage)
			: reservation.reservedMicros;

	await settleAiUsage(reservation.reservationId, actualMicros);
};

/** OpenAI가 HTTP 응답으로 요청을 거절한 오류인지(과금 전 실패) 확인한다. */
export const isOpenAIRejection = (error: unknown): boolean =>
	typeof OpenAI.APIError === "function" &&
	error instanceof OpenAI.APIError &&
	typeof error.status === "number" &&
	error.status >= 400;

/**
 * 입력이 토큰 상한(글자 수 근사)을 넘으면 가장 긴 메시지의 뒤를 잘라 맞춘다.
 * @description 대부분 가장 긴 메시지가 페이지 본문이므로 본문 끝이 잘린다.
 */
export const limitMessagesToInputBudget = <T extends { content?: unknown }>(
	messages: T[],
	maxChars = AI_MAX_INPUT_CHARS,
): T[] => {
	const lengthOf = (message: T) =>
		typeof message.content === "string" ? message.content.length : 0;
	const total = messages.reduce((sum, message) => sum + lengthOf(message), 0);

	if (total <= maxChars) {
		return messages;
	}

	const longestIndex = messages.reduce(
		(best, message, index) =>
			lengthOf(message) > lengthOf(messages[best]) ? index : best,
		0,
	);
	const overflow = total - maxChars;
	const longest = messages[longestIndex];
	const keep = Math.max(0, lengthOf(longest) - overflow);

	return messages.map((message, index) =>
		index === longestIndex
			? { ...message, content: (message.content as string).slice(0, keep) }
			: message,
	);
};

/** OpenAI 요청 메시지의 필수 필드를 검증한다. */
export const validateMessages = (messages: unknown): ValidationResult => {
	if (!messages || !Array.isArray(messages) || messages.length === 0) {
		return { isValid: false, error: ERROR_MESSAGES.MISSING_MESSAGES };
	}

	const isValidMessage = messages.every((msg: unknown) => {
		if (!msg || typeof msg !== "object") {
			return false;
		}
		const message = msg as Record<string, unknown>;
		return (
			typeof message.role === "string" && typeof message.content === "string"
		);
	});

	if (!isValidMessage) {
		return { isValid: false, error: ERROR_MESSAGES.INVALID_MESSAGE_FORMAT };
	}

	return { isValid: true };
};

/** 공통 CORS 헤더를 포함한 오류 응답을 생성한다. */
export const createErrorResponse = (error: string, status: number) => {
	return NextResponse.json({ error }, { status, headers: CORS_HEADERS });
};

/** OpenAI 호출 실패의 분류. 응답 문구와 Sentry 보고 기준이 같은 분류를 쓴다. */
type TOpenAIErrorKind = "api_key" | "quota" | "context_length" | "general";

const getOpenAIErrorKind = (error: unknown): TOpenAIErrorKind => {
	const errorMessage = error instanceof Error ? error.message : "";

	if (errorMessage.includes("API key")) {
		return "api_key";
	}

	if (errorMessage.includes("quota") || errorMessage.includes("rate_limit")) {
		return "quota";
	}

	if (errorMessage.includes("context_length_exceeded")) {
		return "context_length";
	}

	return "general";
};

const reportOpenAIServerError = createErrorReporter({
	capture: (error, context) => {
		captureException(error, context);
		// 응답을 보낸 뒤 함수가 멈춰도 이벤트가 사라지지 않도록 flush를 응답 뒤로 미룬다.
		void runAfterResponse(async () => {
			await flush(2000);
		});
	},
});

/**
 * OpenAI 호출 실패를 Sentry에 보고한다.
 *
 * @description `quota`는 비용과 직결돼 알아야 하지만 장애는 아니므로 `warning`으로 보낸다.
 * `context_length`는 사용자 페이지가 길어서 생기는 정상 흐름이라 보내지 않는다.
 * 요약은 스트리밍 안쪽에서 실패하므로 `createStreamingResponse`의 `catch`도 여기를 쓴다.
 */
export const reportOpenAIFailure = (error: unknown, feature: string): void => {
	const kind = getOpenAIErrorKind(error);

	if (kind === "context_length") {
		return;
	}

	reportOpenAIServerError({
		error,
		feature,
		operation: "openai-api",
		stage: kind,
		level: kind === "quota" ? "warning" : "error",
	});
};

/** OpenAI 오류를 보고하고 오류 종류에 맞는 HTTP 응답을 반환한다. */
export const handleOpenAIError = (error: unknown, feature: string) => {
	reportOpenAIFailure(error, feature);

	const kind = getOpenAIErrorKind(error);

	if (kind === "api_key") {
		return createErrorResponse(
			ERROR_MESSAGES.API_KEY_NOT_SET,
			HTTP_STATUS.INTERNAL_SERVER_ERROR,
		);
	}

	if (kind === "quota") {
		return createErrorResponse(
			ERROR_MESSAGES.QUOTA_EXCEEDED,
			HTTP_STATUS.TOO_MANY_REQUESTS,
		);
	}

	if (kind === "context_length") {
		return createErrorResponse(
			ERROR_MESSAGES.CONTEXT_TOO_LONG,
			HTTP_STATUS.BAD_REQUEST,
		);
	}

	return createErrorResponse(
		ERROR_MESSAGES.GENERAL_SERVER_ERROR,
		HTTP_STATUS.INTERNAL_SERVER_ERROR,
	);
};

/** 요약과 채팅 결과를 공통 SSE 형식으로 전달한다. */
export const createStreamingResponse = (
	messages: ChatCompletionMessageParam[],
	feature: string,
	reservation?: IFAiReservationContext,
) => {
	const openai = new OpenAI({
		apiKey: getOpenAIApiKey(),
	});

	const encoder = new TextEncoder();

	const customReadable = new ReadableStream({
		async start(controller) {
			let usage: { promptTokens: number; completionTokens: number } | undefined;
			let hasStarted = false;

			try {
				const stream = await openai.chat.completions.create({
					model: "gpt-6-luna",
					reasoning_effort: "none",
					messages,
					stream: true,
					temperature: 0.3,
					// 예약한 사용량 안에서만 쓰도록 출력 상한과 사용량 보고를 요청한다.
					...(reservation
						? {
								max_completion_tokens: AI_MAX_OUTPUT_TOKENS,
								stream_options: { include_usage: true },
							}
						: {}),
				});

				hasStarted = true;

				for await (const chunk of stream) {
					if (chunk.usage) {
						usage = {
							promptTokens: chunk.usage.prompt_tokens,
							completionTokens: chunk.usage.completion_tokens,
						};
					}

					const content = chunk.choices[0]?.delta?.content;
					if (content) {
						controller.enqueue(
							encoder.encode(
								`${STREAM_DATA_PREFIX}${JSON.stringify({ content })}\n\n`,
							),
						);
					}
				}

				if (reservation) {
					await finishAiReservation(reservation, { kind: "completed", usage });
				}

				controller.enqueue(
					encoder.encode(`${STREAM_DATA_PREFIX}${STREAM_DONE_MARKER}\n\n`),
				);
				controller.close();
			} catch (error) {
				if (reservation) {
					await finishAiReservation(
						reservation,
						!hasStarted && isOpenAIRejection(error)
							? { kind: "rejected_before_billing" }
							: { kind: "unknown" },
					);
				}

				console.error("OpenAI API Error:", error);
				reportOpenAIFailure(error, feature);
				let errorMessage = ERROR_MESSAGES.STREAMING_ERROR as string;
				if (error instanceof Error) {
					errorMessage = error.message;
				}
				controller.enqueue(
					encoder.encode(
						`${STREAM_DATA_PREFIX}${JSON.stringify({ error: errorMessage })}\n\n`,
					),
				);
				controller.close();
			}
		},
	});

	return new Response(customReadable, {
		headers: {
			...CORS_HEADERS,
			"Content-Type": "text/plain; charset=utf-8",
			"Cache-Control": "no-cache",
			Connection: "keep-alive",
		},
	});
};
