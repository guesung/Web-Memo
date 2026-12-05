import { AI_MAX_OUTPUT_TOKENS } from "@src/modules/billing/aiUsage";
import { type NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import { getOpenAIApiKey } from "../config";
import { CORS_HEADERS, HTTP_STATUS } from "../constant";
import {
	authenticateAiRequest,
	createErrorResponse,
	finishAiReservation,
	handleOpenAIError,
	isOpenAIRejection,
	reserveAiForRequest,
} from "../util";
import {
	OPENAI_MODEL,
	OPENAI_SETTINGS,
	PAGE_CONTENT_MAX_LENGTH,
	QA_SYSTEM_MESSAGE,
	SUMMARIZE_SYSTEM_MESSAGE,
} from "./constant";

/** 로그인한 사용자의 페이지 요약과 질의응답을 제공한다. */
export const POST = async (request: NextRequest) => {
	const openAIApiKey = getOpenAIApiKey();

	if (!openAIApiKey) {
		return createErrorResponse(
			"OpenAI API key not configured",
			HTTP_STATUS.INTERNAL_SERVER_ERROR,
		);
	}

	try {
		const auth = await authenticateAiRequest(request);
		if (!auth.ok) {
			return auth.response;
		}

		const body = await request.json();
		const content = typeof body.content === "string" ? body.content : "";
		const question = typeof body.question === "string" ? body.question : "";

		if (!content.trim()) {
			return createErrorResponse(
				"content가 필요합니다.",
				HTTP_STATUS.BAD_REQUEST,
			);
		}

		const truncatedContent = content.slice(0, PAGE_CONTENT_MAX_LENGTH);
		const isQuestion = !!question.trim();

		const reserved = await reserveAiForRequest(auth.userId, "webpage-qa");
		if (!reserved.ok) {
			return reserved.response;
		}
		const { reservation } = reserved;

		const openai = new OpenAI({ apiKey: openAIApiKey });

		let completion: Awaited<ReturnType<typeof openai.chat.completions.create>>;
		try {
			completion = await openai.chat.completions.create({
				model: OPENAI_MODEL,
				reasoning_effort: "none",
				messages: [
					{
						role: "system",
						content: isQuestion ? QA_SYSTEM_MESSAGE : SUMMARIZE_SYSTEM_MESSAGE,
					},
					{
						role: "user",
						content: isQuestion
							? `기사 본문:\n${truncatedContent}\n\n질문: ${question.trim()}`
							: `다음 기사를 요약해줘:\n${truncatedContent}`,
					},
				],
				temperature: OPENAI_SETTINGS.temperature,
				max_completion_tokens: AI_MAX_OUTPUT_TOKENS,
			});
		} catch (error) {
			await finishAiReservation(
				reservation,
				isOpenAIRejection(error)
					? { kind: "rejected_before_billing" }
					: { kind: "unknown" },
			);
			throw error;
		}

		await finishAiReservation(reservation, {
			kind: "completed",
			usage: completion.usage
				? {
						promptTokens: completion.usage.prompt_tokens,
						completionTokens: completion.usage.completion_tokens,
					}
				: undefined,
		});

		const responseContent = completion.choices[0]?.message?.content;

		if (!responseContent) {
			return NextResponse.json(
				{ [isQuestion ? "answer" : "summary"]: null },
				{ headers: CORS_HEADERS },
			);
		}

		return NextResponse.json(
			{ [isQuestion ? "answer" : "summary"]: responseContent },
			{ headers: CORS_HEADERS },
		);
	} catch (error) {
		console.error("Webpage QA error:", error);

		return handleOpenAIError(error, "webpage-qa");
	}
};

/** 사전 CORS 요청에 공통 허용 헤더로 응답한다. */
export const OPTIONS = async () => {
	return new Response(null, {
		status: 200,
		headers: CORS_HEADERS,
	});
};
