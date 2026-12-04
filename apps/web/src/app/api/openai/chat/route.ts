import { CHROME_EXTENSION_ID } from "@web-memo/shared/constants";
import type { NextRequest } from "next/server";
import type { ChatCompletionMessageParam } from "openai/resources.mjs";
import { ERROR_MESSAGES, HTTP_STATUS } from "../constant";
import {
	authenticateAiRequest,
	createErrorResponse,
	createStreamingResponse,
	handleOpenAIError,
	limitMessagesToInputBudget,
	reserveAiForRequest,
	validateMessages,
} from "../util";
import { CHAT_SYSTEM_PROMPT } from "./constant";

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

		const body = await request.json();
		const { messages, context } = body;

		const validation = validateMessages(messages);
		if (!validation.isValid) {
			return createErrorResponse(
				validation.error || ERROR_MESSAGES.GENERAL_SERVER_ERROR,
				HTTP_STATUS.BAD_REQUEST,
			);
		}

		const systemPrompt = buildSystemPrompt(context);
		const fullMessages: ChatCompletionMessageParam[] = [
			{ role: "system", content: systemPrompt },
			...(messages as ChatCompletionMessageParam[]),
		];

		const reserved = await reserveAiForRequest(auth.userId, "chat");

		if (!reserved.ok) {
			return reserved.response;
		}

		return createStreamingResponse(
			limitMessagesToInputBudget(fullMessages),
			"chat",
			reserved.reservation,
		);
	} catch (error) {
		console.error("Chat route handler error:", error);

		return handleOpenAIError(error, "chat");
	}
}

function buildSystemPrompt(context?: ChatContext): string {
	if (!context?.pageContent) {
		return CHAT_SYSTEM_PROMPT.DEFAULT;
	}

	return `${CHAT_SYSTEM_PROMPT.DEFAULT}${context.pageContent}`;
}

interface ChatContext {
	pageContent?: string;
}
