import type { LanguageParams } from "@src/modules/i18n";
import type { Metadata } from "next";
import { Suspense } from "react";

import { BillingCallback } from "./_components";

export const metadata: Metadata = {
	robots: { index: false, follow: false },
};

export default async function BillingCallbackPage({ params }: LanguageParams) {
	const { lng } = await params;

	return (
		<Suspense fallback={<main aria-busy="true" className="min-h-screen" />}>
			<BillingCallback lng={lng} />
		</Suspense>
	);
}
