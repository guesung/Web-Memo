import type { LanguageType } from "@src/modules/i18n";
import getTranslation from "@src/modules/i18n/util.server";
import { ShieldCheck } from "lucide-react";
import { toStringArray } from "../../_utils";
import type { TPolicyNamespace } from "../policyNamespace";

/**
 * 약관·방침 페이지 상단의 제목·시행일·핵심 요약 영역.
 * @description 문구는 `namespace` 아래의 번역 키에서 읽는다. `effectiveDate`를 주면 시행일 문구의 `{{date}}`에 들어간다.
 */
export default async function PolicyHero({
	lng,
	namespace,
	effectiveDate,
	isUpdatedShown = true,
}: PolicyHeroProps) {
	const { t } = await getTranslation(lng);

	const summaryItems = toStringArray(
		t(`${namespace}.summary.items`, { returnObjects: true }),
	);

	return (
		<header className="mb-12">
			<h1 className="mb-3 font-bold text-3xl text-foreground sm:text-4xl">
				{t(`${namespace}.title`)}
			</h1>
			<p className="mb-4 text-muted-foreground">{t(`${namespace}.subtitle`)}</p>

			<dl className="mb-8 flex flex-wrap gap-x-6 gap-y-1 text-muted-foreground text-sm">
				<div className="flex gap-2">
					<dt>{t(`${namespace}.effective_label`)}</dt>
					<dd className="text-foreground">
						{t(`${namespace}.effective_date`, { date: effectiveDate })}
					</dd>
				</div>
				{isUpdatedShown && (
					<div className="flex gap-2">
						<dt>{t(`${namespace}.updated_label`)}</dt>
						<dd className="text-foreground">
							{t(`${namespace}.updated_date`)}
						</dd>
					</div>
				)}
			</dl>

			<section className="rounded-lg border border-border bg-muted/40 p-6">
				<h2 className="mb-4 flex items-center gap-2 font-semibold text-foreground text-lg">
					<ShieldCheck className="h-5 w-5 text-emerald-600" />
					{t(`${namespace}.summary.title`)}
				</h2>
				<ul className="space-y-2">
					{summaryItems.map((summaryItem) => (
						<li
							key={summaryItem}
							className="flex gap-2 text-muted-foreground text-sm leading-relaxed"
						>
							<span aria-hidden="true">·</span>
							<span>{summaryItem}</span>
						</li>
					))}
				</ul>
			</section>
		</header>
	);
}

interface PolicyHeroProps extends LanguageType {
	/** 문구를 읽을 번역 키 접두사 */
	namespace: TPolicyNamespace;
	/** 시행일 문구의 `{{date}}`에 넣을 표시용 날짜 */
	effectiveDate?: string;
	/** 최종 수정일 줄을 보일지. 약관처럼 수정일이 따로 없으면 끈다 */
	isUpdatedShown?: boolean;
}
