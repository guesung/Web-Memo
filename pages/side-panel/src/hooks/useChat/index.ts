import { useQueryClient } from "@tanstack/react-query";
import { billingQueryKey } from "@web-memo/shared/hooks/billing";
import { analytics } from "@web-memo/shared/modules/analytics";
import { STORAGE_KEYS } from "@web-memo/shared/modules/chrome-storage";
import { isAbortError } from "@web-memo/shared/utils";
import { I18n } from "@web-memo/shared/utils/extension";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePageContentContext } from "../../components/PageContentProvider";
import { reportPageFeatureError } from "../../utils";
import { getAiLock } from "../../utils/aiLock";
import { requestAi } from "../../utils/aiRequest";
import { applyAiFailure } from "../../utils/applyAiFailure";
import { processStreamingResponse } from "../useSummary/util";

const reportChatFailure = (error: unknown, stage: string) => {
	void reportPageFeatureError({
		error,
		feature: "chat",
		operation: "send",
		stage,
	});
};

export interface ChatMessage {
	id: string;
	role: "user" | "assistant";
	content: string;
	timestamp: number;
}

interface UseChatReturn {
	messages: ChatMessage[];
	isLoading: boolean;
	error: string;
	sendMessage: (content: string) => Promise<void>;
	clearMessages: () => void;
}

/** 서버가 알려 준 실패 사유를 채팅 오류 문구로 바꾼다. 잠금은 문구 대신 잠금 안내가 맡는다. */
const getFailureMessage = (
	failure: ReturnType<typeof applyAiFailure>,
	error: unknown,
) => {
	if (failure?.kind === "locked") return "";
	if (failure?.kind === "signin") return I18n.get("ai_error_signin");
	if (failure?.kind === "retryLater") return I18n.get(failure.messageKey);
	return error instanceof Error ? error.message : "채팅 중 오류가 발생했습니다";
};

function generateId(): string {
	return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export default function useChat(): UseChatReturn {
	const [messages, setMessages] = useState<ChatMessage[]>([]);
	const [isLoading, setIsLoading] = useState(false);
	const [error, setError] = useState("");
	const isInitialized = useRef(false);
	const queryClient = useQueryClient();

	const { content: pageContent } = usePageContentContext();

	useEffect(() => {
		if (isInitialized.current) return;

		const loadMessages = async () => {
			try {
				const stored = await chrome.storage.local.get(
					STORAGE_KEYS.chatMessages,
				);
				if (stored[STORAGE_KEYS.chatMessages]) {
					setMessages(stored[STORAGE_KEYS.chatMessages]);
				}
			} catch (error) {
				console.error("Failed to load chat messages:", error);
			} finally {
				isInitialized.current = true;
			}
		};

		loadMessages();
	}, []);

	useEffect(() => {
		if (!isInitialized.current) return;

		const saveMessages = async () => {
			try {
				await chrome.storage.local.set({
					[STORAGE_KEYS.chatMessages]: messages,
				});
			} catch (error) {
				console.error("Failed to save chat messages:", error);
			}
		};

		saveMessages();
	}, [messages]);

	const sendMessage = useCallback(
		async (content: string) => {
			// 서버가 거절한 한도는 풀릴 때까지 같은 요청을 다시 보내지 않는다.
			if (!content.trim() || isLoading || getAiLock()) return;

			setError("");

			const userMessage: ChatMessage = {
				id: generateId(),
				role: "user",
				content: content.trim(),
				timestamp: Date.now(),
			};

			setMessages((prev) => [...prev, userMessage]);
			setIsLoading(true);

			const assistantMessage: ChatMessage = {
				id: generateId(),
				role: "assistant",
				content: "",
				timestamp: Date.now(),
			};

			setMessages((prev) => [...prev, assistantMessage]);

			analytics.trackEvent({ name: "chat_message_send" });

			try {
				const chatMessages = [...messages, userMessage].map((msg) => ({
					role: msg.role,
					content: msg.content,
				}));

				const response = await requestAi({
					path: "/chat",
					body: {
						messages: chatMessages,
						context: {
							pageContent,
						},
					},
				});

				await processStreamingResponse(
					response,
					(streamContent) => {
						setMessages((prev) => {
							const updated = [...prev];
							const lastIndex = updated.length - 1;
							if (updated[lastIndex]?.role === "assistant") {
								updated[lastIndex] = {
									...updated[lastIndex],
									content: updated[lastIndex].content + streamContent,
								};
							}
							return updated;
						});
					},
					(errorMessage, streamFailureStage) => {
						reportChatFailure(new Error(errorMessage), streamFailureStage);
						setError(errorMessage);
						setMessages((prev) => prev.slice(0, -1));
					},
				);
			} catch (err) {
				if (!isAbortError(err)) {
					const failure = applyAiFailure(err);
					if (!failure) console.error("Chat error:", err);
					analytics.trackEvent({
						name: "chat_fail",
						params: { reason: err instanceof Error ? err.message : "unknown" },
					});
					// 서버가 사유를 알려 준 한도·로그인·일시 장애는 예상된 상태라 오류로 보고하지 않는다.
					if (!failure) reportChatFailure(err, "general");
					setError(getFailureMessage(failure, err));
					setMessages((prev) => prev.slice(0, -1));
				}
			} finally {
				setIsLoading(false);
				// 구독자 이용량 표시가 바로 맞도록 구독 상태를 다시 읽는다.
				void queryClient.invalidateQueries({ queryKey: billingQueryKey.all() });
			}
		},
		[messages, isLoading, pageContent, queryClient],
	);

	const clearMessages = useCallback(async () => {
		setMessages([]);
		setError("");
		try {
			await chrome.storage.local.remove(STORAGE_KEYS.chatMessages);
		} catch (error) {
			console.error("Failed to clear chat messages from storage:", error);
		}
	}, []);

	return {
		messages,
		isLoading,
		error,
		sendMessage,
		clearMessages,
	};
}
