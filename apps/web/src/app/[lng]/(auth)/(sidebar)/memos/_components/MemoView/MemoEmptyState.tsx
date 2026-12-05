"use client";

import LocalizedLink from "@src/components/LocalizedLink";
import { useGetExtensionManifest } from "@src/hooks";
import type { LanguageType } from "@src/modules/i18n";
import useTranslation from "@src/modules/i18n/util.client";
import { EXTERNAL_LINK } from "@web-memo/shared/constants";
import { isMac } from "@web-memo/shared/utils";
import { Button, Skeleton } from "@web-memo/ui";
import Link from "next/link";

interface MemoEmptyStateProps extends LanguageType {}

export default function MemoEmptyState({ lng }: MemoEmptyStateProps) {
	const { t } = useTranslation(lng);
	const manifest = useGetExtensionManifest();
	const shortcut = isMac() ? "Option" : "Alt";
	const steps = [
		{
			title: t("memos.emptyState.step1.title"),
			description: t("memos.emptyState.step1.description"),
		},
		{
			title: t("memos.emptyState.step2.title", { key: shortcut }),
			description: t("memos.emptyState.step2.description"),
		},
		{
			title: t("memos.emptyState.step3.title"),
			description: t("memos.emptyState.step3.description"),
		},
	];

	return (
		<section className="mx-auto flex min-h-[60vh] w-full max-w-lg flex-col justify-center px-4 py-12">
			<h3 className="text-xl font-semibold text-foreground">
				{t("memos.emptyState.title")}
			</h3>
			<p className="mt-2 text-sm text-muted-foreground">
				{t("memos.emptyState.message")}
			</p>
			<ol className="mt-6 space-y-4">
				{steps.map(({ title, description }, index) => (
					<li key={title} className="flex gap-3">
						<span
							aria-hidden="true"
							className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-muted text-sm text-primary"
						>
							{index + 1}
						</span>
						<div>
							<p className="font-medium">{title}</p>
							<p className="mt-1 text-sm text-muted-foreground">
								{description}
							</p>
						</div>
					</li>
				))}
			</ol>
			<div className="mt-6">
				{manifest === null ? (
					<Skeleton className="h-10 w-40" />
				) : manifest === "NOT_INSTALLED" ? (
					<Button asChild>
						<Link
							href={EXTERNAL_LINK.chromeWebStoreListing}
							target="_blank"
							rel="noopener noreferrer"
						>
							{t("memos.emptyState.installExtension")}
						</Link>
					</Button>
				) : (
					<Button asChild>
						<LocalizedLink lng={lng} href="/introduce">
							{t("memos.emptyState.learnHow")}
						</LocalizedLink>
					</Button>
				)}
			</div>
		</section>
	);
}
