"use client";

import type { LanguageType } from "@src/modules/i18n";
import useTranslation from "@src/modules/i18n/util.client";
import type { IFSubscriptionSummary } from "@web-memo/shared/hooks/billing";
import { FREE_MEMO_LIMIT } from "@web-memo/shared/utils/memo-limit";
import { Button, Progress } from "@web-memo/ui";
import { Info, Loader2 } from "lucide-react";

import {
	formatMonthDay,
	getMemoUsagePercent,
	type TSubscriptionKind,
} from "../../_utils";
import SettingRow from "./SettingRow";

export type TSubscriptionAction =
	| "subscribe"
	| "cancel"
	| "history"
	| "recheck";

interface IFSubscriptionRowsProps extends LanguageType {
	kind: TSubscriptionKind;
	summary: IFSubscriptionSummary;
	onAction: (action: TSubscriptionAction) => void;
	isRechecking: boolean;
}

/** 구독 상태별로 카드 안에 들어갈 행을 그린다. 결제 버튼은 결제가 안전한 상태에만 둔다 */
export default function SubscriptionRows({
	lng,
	kind,
	summary,
	onAction,
	isRechecking,
}: IFSubscriptionRowsProps) {
	const { t } = useTranslation(lng);
	const date = (iso: string | null) => formatMonthDay(iso, lng);
	const resetDate = date(summary.aiResetAt);
	const endDate = date(summary.paidThrough ?? summary.nextBillingAt);

	if (kind === "processing") {
		return (
			<SettingRow
				label={t("billing.processing.title")}
				description={t("billing.processing.description")}
			>
				<Button
					variant="outline"
					className="max-sm:w-full"
					disabled={isRechecking}
					onClick={() => onAction("recheck")}
				>
					{isRechecking && <Loader2 className="mr-2 size-4 animate-spin" />}
					{t("billing.processing.recheck")}
				</Button>
			</SettingRow>
		);
	}

	const graceDate = date(summary.memoLimitGraceUntil);
	const isBlocked =
		summary.memoLimit !== null && summary.memoCount >= summary.memoLimit;

	return (
		<>
			{graceDate && (
				<div className="flex items-start gap-2 rounded-md bg-muted p-3 text-sm">
					<Info className="mt-0.5 size-4 shrink-0" aria-hidden />
					<p>
						{t("billing.grace", { date: graceDate, limit: FREE_MEMO_LIMIT })}
					</p>
				</div>
			)}

			{kind === "free" && (
				<SettingRow
					label={t("billing.free.title", { limit: FREE_MEMO_LIMIT })}
					description={t("billing.free.description")}
				>
					<Button
						className="max-sm:w-full"
						onClick={() => onAction("subscribe")}
					>
						{t("billing.free.subscribe")}
					</Button>
				</SettingRow>
			)}

			{kind === "active" && (
				<SettingRow
					label={t("billing.active.title")}
					description={[
						date(summary.nextBillingAt) &&
							t("billing.active.nextBilling", {
								date: date(summary.nextBillingAt),
							}),
						summary.cardMasked,
					]
						.filter(Boolean)
						.join(" · ")}
				>
					<Button
						variant="ghost"
						className="max-sm:w-full"
						onClick={() => onAction("cancel")}
					>
						{t("billing.active.cancel")}
					</Button>
				</SettingRow>
			)}

			{kind === "cancelScheduled" && (
				<SettingRow
					label={
						endDate
							? t("billing.cancelScheduled.title", { date: endDate })
							: t("billing.cancelScheduled.titleNoDate")
					}
					description={t("billing.cancelScheduled.description")}
				/>
			)}

			{kind === "pastDue" && (
				<SettingRow
					label={
						endDate
							? t("billing.pastDue.title", { date: endDate })
							: t("billing.pastDue.titleNoDate")
					}
					description={t("billing.pastDue.description")}
				>
					<Button
						className="max-sm:w-full"
						onClick={() => onAction("subscribe")}
					>
						{t("billing.pastDue.reRegister")}
					</Button>
				</SettingRow>
			)}

			<SettingRow
				label={t("billing.memoCount.label")}
				description={t("billing.memoCount.description")}
			>
				<MemoCountValue lng={lng} summary={summary} isBlocked={isBlocked} />
			</SettingRow>

			{kind === "free" && (
				<SettingRow
					label={t("billing.freeAi.label")}
					description={t("billing.aiDescription")}
				>
					<span className="text-sm">
						{t("billing.freeAi.value", {
							used: summary.aiFreeUsed,
							total: summary.aiFreeLimit,
						})}
						{resetDate && ` · ${t("billing.resetOn", { date: resetDate })}`}
					</span>
				</SettingRow>
			)}

			{(kind === "active" || kind === "cancelScheduled") && (
				<SettingRow
					label={t("billing.paidAi.label")}
					description={t("billing.aiDescription")}
				>
					<span className="text-sm">
						{t("billing.paidAi.value", { used: summary.aiUsed })}
						{resetDate && ` · ${t("billing.resetOn", { date: resetDate })}`}
					</span>
				</SettingRow>
			)}

			{(kind === "active" || kind === "cancelScheduled") && (
				<SettingRow label={t("billing.history.label")}>
					<Button
						variant="outline"
						className="max-sm:w-full"
						onClick={() => onAction("history")}
					>
						{t("billing.history.open")}
					</Button>
				</SettingRow>
			)}
		</>
	);
}

interface IFMemoCountValueProps extends LanguageType {
	summary: IFSubscriptionSummary;
	isBlocked: boolean;
}

function MemoCountValue({ lng, summary, isBlocked }: IFMemoCountValueProps) {
	const { t } = useTranslation(lng);
	const { memoCount, memoLimit } = summary;
	const percent = getMemoUsagePercent(memoCount, memoLimit);

	if (memoLimit === null || percent === null) {
		return (
			<span className="text-sm">
				{t("billing.memoCount.unlimited", { count: memoCount })}
			</span>
		);
	}

	return (
		<div className="space-y-1.5 sm:w-44">
			<p className="text-sm sm:text-right">
				{t("billing.memoCount.withLimit", {
					count: memoCount,
					limit: memoLimit,
				})}
			</p>
			<Progress
				value={percent}
				aria-label={t("billing.memoCount.label")}
				className="h-1.5"
			/>
			{isBlocked && (
				<p className="text-xs text-muted-foreground sm:text-right">
					{t("billing.memoCount.blocked")}
				</p>
			)}
		</div>
	);
}
