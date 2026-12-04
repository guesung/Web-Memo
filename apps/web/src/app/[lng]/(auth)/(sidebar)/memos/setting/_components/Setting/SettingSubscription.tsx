"use client";

import type { LanguageType } from "@src/modules/i18n";
import useTranslation from "@src/modules/i18n/util.client";
import { useSubscriptionQuery } from "@web-memo/shared/hooks/billing";
import { Badge, Button, Skeleton } from "@web-memo/ui";
import { AlertCircle, Loader2 } from "lucide-react";
import { useState } from "react";

import { getSubscriptionKind, SUBSCRIPTION_BADGE_VARIANT } from "../../_utils";
import BillingHistoryDialog from "./BillingHistoryDialog";
import CancelSubscriptionDialog from "./CancelSubscriptionDialog";
import SettingSection from "./SettingSection";
import SubscribeConfirmDialog from "./SubscribeConfirmDialog";
import SubscriptionRows, { type TSubscriptionAction } from "./SubscriptionRows";

type TDialog = "subscribe" | "cancel" | "history";

interface IFSettingSubscriptionProps extends LanguageType {}

/**
 * 구독 상태와 결제·해지 진입점을 보여 주는 설정 카드.
 *
 * @description 조회가 실패하면 무료로 단정하지 않고 오류 카드를 보인다. 결제 버튼은 서버가 확인한
 * 상태에서만 나타나므로 조회 실패·확인 중에는 새 결제를 시작할 수 없다.
 */
export default function SettingSubscription({
	lng,
}: IFSettingSubscriptionProps) {
	const { t } = useTranslation(lng);
	const {
		data: summary,
		isPending,
		isError,
		isFetching,
		refetch,
	} = useSubscriptionQuery();
	const [openedDialog, setOpenedDialog] = useState<TDialog | null>(null);

	const title = t("billing.title");

	if (!summary && isError) {
		return (
			<SettingSection title={title}>
				<div role="alert" className="flex flex-col gap-2 text-sm">
					<p className="flex items-center gap-2 font-medium">
						<AlertCircle className="size-4 text-destructive" aria-hidden />
						{t("billing.loadFailed")}
					</p>
					<p className="text-muted-foreground">
						{t("billing.loadFailedDescription")}
					</p>
					<Button
						variant="outline"
						size="sm"
						className="self-start"
						disabled={isFetching}
						onClick={() => refetch()}
					>
						{isFetching && <Loader2 className="mr-2 size-4 animate-spin" />}
						{t("billing.retry")}
					</Button>
				</div>
			</SettingSection>
		);
	}

	if (!summary || isPending) {
		return <SubscriptionSkeleton title={title} />;
	}

	const kind = getSubscriptionKind(summary);

	const handleAction = (action: TSubscriptionAction) => {
		if (action === "recheck") {
			void refetch();
			return;
		}
		setOpenedDialog(action);
	};
	const handleOpenChange = (dialog: TDialog) => (open: boolean) =>
		setOpenedDialog(open ? dialog : null);

	return (
		<>
			<SettingSection
				title={title}
				badge={
					<Badge variant={SUBSCRIPTION_BADGE_VARIANT[kind]}>
						{t(`billing.badge.${kind}`)}
					</Badge>
				}
			>
				<SubscriptionRows
					lng={lng}
					kind={kind}
					summary={summary}
					onAction={handleAction}
					isRechecking={isFetching}
				/>
			</SettingSection>

			<SubscribeConfirmDialog
				lng={lng}
				open={openedDialog === "subscribe"}
				onOpenChange={handleOpenChange("subscribe")}
			/>
			<CancelSubscriptionDialog
				lng={lng}
				open={openedDialog === "cancel"}
				onOpenChange={handleOpenChange("cancel")}
				endsAt={summary.paidThrough ?? summary.nextBillingAt}
			/>
			<BillingHistoryDialog
				lng={lng}
				open={openedDialog === "history"}
				onOpenChange={handleOpenChange("history")}
			/>
		</>
	);
}

/** 카드 골격은 두고 값이 들어올 자리만 비운다 */
export function SubscriptionSkeleton({ title }: { title: string }) {
	return (
		<SettingSection title={title}>
			<div className="space-y-2" aria-busy="true">
				<Skeleton className="h-6 w-full" />
				<Skeleton className="h-6 w-2/3" />
			</div>
		</SettingSection>
	);
}
