import AiLockedState from "@src/components/AiLockedState";
import { useAiLock } from "@src/hooks";
import { Suspense } from "react";
import { ChatInput, ChatMessages, useChatContext } from "./components";

export default function Chat() {
	const { messages, isLoading, error, sendMessage } = useChatContext();
	const aiLock = useAiLock();

	return (
		<div className="flex h-full flex-col pt-2">
			<div className="flex flex-1 flex-col overflow-hidden">
				<ChatMessages messages={messages} />

				{aiLock && (
					<div className="py-1">
						<Suspense fallback={null}>
							<AiLockedState lock={aiLock} />
						</Suspense>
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
				</div>
			</div>
		</div>
	);
}
