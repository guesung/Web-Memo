import { analytics } from "@web-memo/shared/modules/analytics";
import { I18n, Tab } from "@web-memo/shared/utils/extension";
import { Alert, AlertDescription, Button } from "@web-memo/ui";
import { ExternalLinkIcon, InfoIcon } from "lucide-react";
import { useEffect } from "react";
import { getSettingUrl, getTrashUrl } from "../../../../../utils/Url";

/**
 * 저장 한도로 새 메모가 거절됐을 때 메모 위에 보여주는 안내
 * @description 입력은 막지 않고, 쓰던 내용을 이 기기에 남겨 둔다고 알린다. 실패가 아니므로 destructive가 아닌
 * muted Alert이다. 구독 알아보기는 웹 설정, 휴지통 비우기는 웹 휴지통을 새 탭으로 연다.
 * 사용처: MemoForm/index.tsx
 */
export default function MemoLimitNotice({ limit }: { limit: number }) {
	useEffect(() => {
		analytics.trackEvent({
			name: "paywall_shown",
			params: { gate: "memo_limit" },
		});
	}, []);

	const openSubscribe = () => {
		analytics.trackEvent({
			name: "subscribe_cta_clicked",
			params: { gate: "memo_limit" },
		});
		void Tab.create({ url: getSettingUrl() });
	};

	return (
		<Alert
			data-testid="memo-limit-notice"
			className="mb-1 shrink-0 bg-muted/40 py-2 text-xs"
		>
			<InfoIcon className="size-4 text-muted-foreground" aria-hidden="true" />
			<AlertDescription className="space-y-2 text-muted-foreground">
				<p>{I18n.get("memo_limit_notice", String(limit))}</p>
				<div className="flex flex-wrap items-center gap-2">
					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={openSubscribe}
					>
						{I18n.get("billing_subscribe")}
						<ExternalLinkIcon className="size-3" aria-hidden="true" />
					</Button>
					<Button
						type="button"
						variant="link"
						size="sm"
						className="h-auto p-0 text-xs"
						onClick={() => void Tab.create({ url: getTrashUrl() })}
					>
						{I18n.get("memo_limit_empty_trash")}
						<ExternalLinkIcon className="size-3" aria-hidden="true" />
					</Button>
				</div>
			</AlertDescription>
		</Alert>
	);
}
