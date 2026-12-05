import type { Language } from "@src/modules/i18n";

/** 시행일(YYYY-MM-DD)을 언어에 맞는 날짜 문구로 바꾼다 */
export function formatEffectiveDate(isoDate: string, lng: Language) {
	return new Intl.DateTimeFormat(lng, {
		year: "numeric",
		month: "long",
		day: "numeric",
		timeZone: "UTC",
	}).format(new Date(isoDate));
}
