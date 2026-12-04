import type { LanguageType } from "@src/modules/i18n";
import useTranslation from "@src/modules/i18n/util.client";
import { Button } from "@web-memo/ui";

interface GuideChoiceProps extends LanguageType {
	onStart: () => void;
	onSkip: () => void;
}

export default function GuideChoice({
	lng,
	onStart,
	onSkip,
}: GuideChoiceProps) {
	const { t } = useTranslation(lng);

	return (
		<section className="rounded-lg border border-border p-4">
			<h2 className="font-medium">{t("guide.choice.title")}</h2>
			<p className="mt-2 text-sm text-muted-foreground">
				{t("guide.choice.description")}
			</p>
			<div className="mt-4 flex flex-wrap gap-2">
				<Button type="button" onClick={onStart}>
					{t("guide.choice.start")}
				</Button>
				<Button type="button" variant="outline" onClick={onSkip}>
					{t("guide.choice.skip")}
				</Button>
			</div>
		</section>
	);
}
