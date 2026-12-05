import { I18n } from "@web-memo/shared/utils/extension";
import { useSidePanelSubscription } from "../hooks";
import { getAiUsageNote, type TAiUsageNote } from "../utils/aiUsageNote";
import { formatMonthDay } from "../utils/formatMonthDay";

/**
 * AI 사용량 한 줄 안내
 * @description 무료 체험은 "이번 달 무료 AI n회 남았어요", 구독은 분모 없이 "n회 사용 · M월 D일 초기화"다.
 * 구독 조회에 실패하면 한 줄을 그리지 않는다. `kind`로 보여 줄 종류를 한정할 수 있다.
 * 사용처: TabSection의 요약(무료 체험)·채팅
 */
export default function AiUsageNote({
	kind,
	className,
}: {
	kind?: TAiUsageNote["kind"];
	className?: string;
}) {
	const { data: subscription } = useSidePanelSubscription();
	const note = getAiUsageNote(subscription);

	if (!note || (kind && note.kind !== kind)) return null;

	return (
		<p
			data-testid="ai-usage-note"
			className={className ?? "text-xs text-muted-foreground"}
		>
			{getNoteText(note)}
		</p>
	);
}

const getNoteText = (note: TAiUsageNote) => {
	if (note.kind === "freeRemaining") {
		return I18n.get("ai_usage_free_remaining", String(note.remaining));
	}
	const resetDate = formatMonthDay(note.resetAt, I18n.getMessageLocale());

	return resetDate
		? I18n.get("ai_usage_paid", [String(note.used), resetDate])
		: I18n.get("ai_usage_paid_no_reset", String(note.used));
};
