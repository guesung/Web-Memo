import AiLockedState from "@src/components/AiLockedState";
import AiUsageNote from "@src/components/AiUsageNote";
import { useAiLock } from "@src/hooks";
import { ErrorBoundary } from "@web-memo/ui";
import { Suspense } from "react";
import { ChatInput, ChatMessages, useChatContext } from "./components";

const renderNothing = () => null;

export default function Chat() {
	const { messages, isLoading, error, sendMessage } = useChatContext();
	const aiLock = useAiLock();

	return (
		<div className="flex h-full flex-col pt-2">
			<div className="flex flex-1 flex-col overflow-hidden">
				<ChatMessages messages={messages} />

				{aiLock && (
					<div className="py-1">
						<ErrorBoundary FallbackComponent={renderNothing}>
							<Suspense fallback={null}>
								<AiLockedState lock={aiLock} />
							</Suspense>
						</ErrorBoundary>
					</div>
				)}
				{!aiLock && error && (
					<p className="text-destructive text-sm py-1">{error}</p>
				)}

				<div className="pt-2 pb-1">
					<ChatInput
						onSend={sendMessage}
						disabled={isLoading}
						isLocked={!!aiLock}
					/>
					{/* 로그아웃 상태 등으로 구독을 못 읽어도 채팅 화면은 그대로 둔다. */}
					<ErrorBoundary FallbackComponent={renderNothing}>
						<Suspense fallback={null}>
							<AiUsageNote className="pt-1 text-xs text-muted-foreground" />
						</Suspense>
					</ErrorBoundary>
				</div>
			</div>
		</div>
	);
}
