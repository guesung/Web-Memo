import { I18n, Tab } from "@web-memo/shared/utils/extension";
import { Alert, AlertDescription, AlertTitle, Button } from "@web-memo/ui";
import { SparklesIcon } from "lucide-react";
import { useSidePanelSubscription } from "../hooks";
import type { IFAiLock } from "../utils/aiLock";
import { formatMonthDay } from "../utils/formatMonthDay";
import { getSettingUrl } from "../utils/Url";

/**
 * 서버가 AI 사용을 거절했을 때 결과 영역 자리에 보여주는 안내
 * @description 무료 체험 소진·구독 필요는 구독 알아보기(웹 설정 새 탭)를, 구독자의 이용량 소진은 초기화일만 알린다.
 * 잠긴 동안 같은 기능의 서버 호출은 하지 않는다. 사용처: TabSection의 요약·채팅
 */
export default function AiLockedState({ lock }: { lock: IFAiLock }) {
	const { data: subscription } = useSidePanelSubscription();
	const resetDate = formatMonthDay(
		lock.resetAt ?? subscription?.aiResetAt,
		I18n.getMessageLocale(),
	);
	const canSubscribe = lock.reason !== "exhausted";

	return (
		<Alert data-testid="ai-locked-state" data-reason={lock.reason}>
			<SparklesIcon className="size-4" aria-hidden="true" />
			<AlertTitle>{I18n.get(TITLE_KEYS[lock.reason])}</AlertTitle>
			<AlertDescription className="space-y-2 text-muted-foreground">
				{resetDate && lock.reason !== "paymentRequired" && (
					<p>
						{I18n.get(
							lock.reason === "exhausted"
								? "ai_lock_exhausted_reset"
								: "ai_lock_trial_reset",
							resetDate,
						)}
					</p>
				)}
				{canSubscribe && <p>{I18n.get("ai_lock_subscribe_pitch")}</p>}
				{canSubscribe && (
					<Button
						variant="outline"
						size="sm"
						onClick={() => void Tab.create({ url: getSettingUrl() })}
					>
						{I18n.get("billing_subscribe")}
					</Button>
				)}
			</AlertDescription>
		</Alert>
	);
}

const TITLE_KEYS = {
	trialExhausted: "ai_lock_trial_title",
	paymentRequired: "ai_lock_payment_title",
	exhausted: "ai_lock_exhausted_title",
} as const;
