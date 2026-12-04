"use client";

import type { LanguageType } from "@src/modules/i18n";
import useTranslation from "@src/modules/i18n/util.client";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	toast,
} from "@web-memo/ui";

import { useCancelSubscription } from "../../_hooks";
import { formatMonthDay } from "../../_utils";

interface IFCancelSubscriptionDialogProps extends LanguageType {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** 해지해도 쓸 수 있는 마지막 시점. 안내 문구에 날짜로 쓴다 */
	endsAt: string | null;
}

/** 기간말 해지를 확인받는다. 해지 취소 버튼은 없으므로 종료일을 먼저 알려 준다 */
export default function CancelSubscriptionDialog({
	lng,
	open,
	onOpenChange,
	endsAt,
}: IFCancelSubscriptionDialogProps) {
	const { t } = useTranslation(lng);
	const { mutate: cancel, isPending } = useCancelSubscription();
	const endDate = formatMonthDay(endsAt, lng);

	const handleCancel = () => {
		cancel(undefined, {
			onSuccess: (result) =>
				result === "processing"
					? toast({
							title: t("billing.cancel.processing"),
							description: t("billing.cancel.processingDescription"),
						})
					: toast({ title: t("billing.cancel.done") }),
			onError: () =>
				toast({ title: t("billing.cancel.failed"), variant: "destructive" }),
			onSettled: () => onOpenChange(false),
		});
	};

	return (
		<AlertDialog open={open} onOpenChange={onOpenChange}>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>{t("billing.cancel.title")}</AlertDialogTitle>
					<AlertDialogDescription>
						{endDate
							? t("billing.cancel.description", { date: endDate })
							: t("billing.cancel.descriptionNoDate")}
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel disabled={isPending}>
						{t("billing.cancel.keep")}
					</AlertDialogCancel>
					<AlertDialogAction
						disabled={isPending}
						onClick={(event) => {
							// 요청이 끝나기 전에 닫히지 않게 한다
							event.preventDefault();
							handleCancel();
						}}
						className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
					>
						{t("billing.cancel.confirm")}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
