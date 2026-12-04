import LocalizedLink from "@src/components/LocalizedLink";
import type { LanguageType } from "@src/modules/i18n";
import getTranslation from "@src/modules/i18n/util.server";
import { PATHS } from "@web-memo/shared/constants";
import { Check } from "lucide-react";
import { toStringArray } from "../../../_utils";
import SectionHeader from "../SectionHeader";
import SectionShell, { type TSectionBackground } from "../SectionShell";

/**
 * 무료와 구독 요금제 카드.
 * @description
 * 카드는 두 장이고 무채색이다. 비교용 정가·할인율·취소선은 두지 않는다 — 근거 있는
 * 가격 비교가 없기 때문이다. 구독 CTA는 설정 화면으로 보내고, 로그인 전이면 로그인을
 * 거쳐 도착한다. AI 횟수는 "최대"로만 적는다(무제한·보장 표현 금지).
 */

interface PricingSectionProps extends LanguageType {
	background?: TSectionBackground;
}

const PLANS = ["free", "paid"] as const;

export default async function PricingSection({
	lng,
	background,
}: PricingSectionProps) {
	const { t } = await getTranslation(lng);

	return (
		<SectionShell background={background} id="pricing" className="max-w-4xl">
			<SectionHeader
				title={t("introduce.pricing.title")}
				description={t("introduce.pricing.description")}
			/>

			<div className="grid gap-6 md:grid-cols-2">
				{PLANS.map((plan) => {
					const features = toStringArray(
						t(`introduce.pricing.${plan}.features`, { returnObjects: true }),
					);

					return (
						<article
							key={plan}
							className="flex flex-col rounded-3xl border border-border bg-card p-8"
						>
							<h3 className="text-lg font-medium">
								{t(`introduce.pricing.${plan}.name`)}
							</h3>
							<p className="mt-3 text-4xl font-medium tracking-[-0.025em]">
								{t(`introduce.pricing.${plan}.price`)}
							</p>

							<ul className="mt-6 flex-1 space-y-3">
								{features.map((feature) => (
									<li
										key={feature}
										className="flex gap-3 leading-relaxed text-muted-foreground"
									>
										<Check
											aria-hidden="true"
											className="mt-1 h-4 w-4 shrink-0 text-foreground"
										/>
										<span>{feature}</span>
									</li>
								))}
							</ul>

							{plan === "paid" ? (
								<LocalizedLink
									lng={lng}
									href={PATHS.memosSetting}
									className="mt-8 inline-flex items-center justify-center rounded-full bg-primary px-6 py-3 text-base font-medium text-primary-foreground transition-colors duration-[--duration-base] hover:bg-primary/90"
								>
									{t("introduce.pricing.paid.cta")}
								</LocalizedLink>
							) : null}
						</article>
					);
				})}
			</div>
		</SectionShell>
	);
}
