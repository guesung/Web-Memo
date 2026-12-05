/** 청구·초기화 기준이 한국 달력이라 사용자 시간대와 무관하게 서울 날짜로 말한다. */
const BILLING_TIME_ZONE = "Asia/Seoul";

/**
 * ISO 시각을 "1월 4일"·"Jan 4"처럼 월·일로 바꾼다.
 * @returns 날짜를 읽을 수 없으면 null
 */
export const formatMonthDay = (
	iso: string | null | undefined,
	locale: string,
): string | null => {
	if (!iso) return null;
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return null;
	return new Intl.DateTimeFormat(locale, {
		month: "long",
		day: "numeric",
		timeZone: BILLING_TIME_ZONE,
	}).format(date);
};
