"use client";

import LocalizedLink from "@src/components/LocalizedLink";
import type { LanguageType } from "@src/modules/i18n";
import useTranslation from "@src/modules/i18n/util.client";
import { PATHS } from "@web-memo/shared/constants";
import {
	Button,
	Checkbox,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Label,
} from "@web-memo/ui";
import { ExternalLink, Loader2 } from "lucide-react";
import { useState } from "react";

import { useSubscribeCheckout } from "../../_hooks";

const BENEFIT_KEYS = ["memos", "ai", "cancel"] as const;

interface IFSubscribeConfirmDialogProps extends LanguageType {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

/** 월 500원 구독의 조건을 보여 주고, 약관에 동의해야만 토스 카드 등록으로 넘어간다 */
export default function SubscribeConfirmDialog({
	lng,
	open,
	onOpenChange,
}: IFSubscribeConfirmDialogProps) {
	const { t } = useTranslation(lng);
	const { start, reset, isPending, errorKind } = useSubscribeCheckout(lng);
	const [isConsented, setIsConsented] = useState(false);

	const handleOpenChange = (nextOpen: boolean) => {
		if (!nextOpen) {
			setIsConsented(false);
			reset();
		}
		onOpenChange(nextOpen);
	};

	return (
		<Dialog open={open} onOpenChange={handleOpenChange}>
			<DialogContent className="max-w-md">
				<DialogHeader>
					<DialogTitle>{t("billing.subscribe.title")}</DialogTitle>
					<DialogDescription>{t("billing.subscribe.price")}</DialogDescription>
				</DialogHeader>

				<ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
					{BENEFIT_KEYS.map((key) => (
						<li key={key}>{t(`billing.subscribe.benefit.${key}`)}</li>
					))}
				</ul>

				<div className="flex items-center gap-2">
					<Checkbox
						id="subscribe-consent"
						checked={isConsented}
						disabled={isPending}
						onCheckedChange={(checked) => setIsConsented(checked === true)}
					/>
					<Label htmlFor="subscribe-consent" className="font-normal">
						{t("billing.subscribe.consent")}
					</Label>
					<LocalizedLink
						lng={lng}
						href={PATHS.terms}
						target="_blank"
						rel="noopener noreferrer"
						className="inline-flex items-center gap-0.5 text-xs text-muted-foreground underline underline-offset-2"
					>
						{t("billing.subscribe.consentLink")}
						<ExternalLink className="size-3" aria-hidden />
					</LocalizedLink>
				</div>

				{errorKind && (
					<p role="alert" className="text-sm text-destructive">
						{t(`billing.subscribe.error.${errorKind}`)}
					</p>
				)}

				<DialogFooter className="gap-2 sm:gap-0">
					<Button
						variant="ghost"
						disabled={isPending}
						onClick={() => handleOpenChange(false)}
					>
						{t("billing.subscribe.cancel")}
					</Button>
					<Button disabled={!isConsented || isPending} onClick={start}>
						{isPending && <Loader2 className="mr-2 size-4 animate-spin" />}
						{isPending
							? t("billing.subscribe.starting")
							: t("billing.subscribe.confirm")}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
