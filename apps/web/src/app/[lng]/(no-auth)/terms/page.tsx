import { HeaderMargin } from "@src/components/Header";
import type { LanguageParams } from "@src/modules/i18n";

import { PolicyHero, PolicySection } from "../_components";
import { TERMS_EFFECTIVE_DATE, TERMS_SECTIONS } from "./_constants";
import { formatEffectiveDate, metadataEnglish, metadataKorean } from "./_utils";

export async function generateMetadata({ params }: LanguageParams) {
	const { lng } = await params;

	return lng === "ko" ? metadataKorean : metadataEnglish;
}

export default async function TermsPage({ params }: TermsPageProps) {
	const { lng } = await params;

	return (
		<div className="min-h-screen">
			<HeaderMargin />
			<main className="mx-auto max-w-4xl px-4 pb-24">
				<PolicyHero
					lng={lng}
					namespace="terms"
					effectiveDate={formatEffectiveDate(TERMS_EFFECTIVE_DATE, lng)}
					isUpdatedShown={false}
				/>

				<div className="space-y-12">
					{TERMS_SECTIONS.map((sectionKey, sectionIndex) => (
						<PolicySection
							key={sectionKey}
							lng={lng}
							namespace="terms"
							sectionKey={sectionKey}
							index={sectionIndex + 1}
						/>
					))}
				</div>
			</main>
		</div>
	);
}

interface TermsPageProps extends LanguageParams {}
