"use client";

import type { LanguageType } from "@src/modules/i18n";
import useTranslation from "@src/modules/i18n/util.client";
import { useBillingHistoryQuery } from "@web-memo/shared/hooks/billing";
import {
	Badge,
	Button,
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	Skeleton,
} from "@web-memo/ui";

interface IFBillingHistoryDialogProps extends LanguageType {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

/** 최근 결제·환불·실패 내역. 열릴 때만 조회한다 */
export default function BillingHistoryDialog({
	lng,
	open,
	onOpenChange,
}: IFBillingHistoryDialogProps) {
	const { t } = useTranslation(lng);
	const { data, isPending, isError, refetch } = useBillingHistoryQuery(open);

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-md">
				<DialogHeader>
					<DialogTitle>{t("billing.history.title")}</DialogTitle>
				</DialogHeader>

				{isPending && !isError && (
					<div className="space-y-2" aria-busy="true">
						<Skeleton className="h-6 w-full" />
						<Skeleton className="h-6 w-full" />
						<Skeleton className="h-6 w-2/3" />
					</div>
				)}

				{isError && (
					<div role="alert" className="space-y-2 text-sm">
						<p className="text-muted-foreground">
							{t("billing.history.loadFailed")}
						</p>
						<Button variant="outline" size="sm" onClick={() => refetch()}>
							{t("billing.retry")}
						</Button>
					</div>
				)}

				{data && data.length === 0 && (
					<p className="py-4 text-center text-sm text-muted-foreground">
						{t("billing.history.empty")}
					</p>
				)}

				{data && data.length > 0 && (
					<ul className="max-h-80 divide-y overflow-y-auto">
						{data.map((item) => (
							<li
								key={`${item.date}-${item.kind}`}
								className="flex items-center justify-between gap-3 py-2 text-sm"
							>
								<div className="min-w-0">
									<p>{t(`billing.history.kind.${item.kind}`)}</p>
									<p className="text-xs text-muted-foreground">
										{new Intl.DateTimeFormat(lng, {
											dateStyle: "medium",
											timeZone: "Asia/Seoul",
										}).format(new Date(item.date))}
									</p>
								</div>
								<div className="flex shrink-0 items-center gap-2">
									<span>
										{t("billing.history.amount", {
											amount: item.amountKrw.toLocaleString(lng),
										})}
									</span>
									<Badge
										variant={
											item.status === "failed" ? "destructive" : "outline"
										}
									>
										{t(`billing.history.status.${item.status}`)}
									</Badge>
								</div>
							</li>
						))}
					</ul>
				)}
			</DialogContent>
		</Dialog>
	);
}
