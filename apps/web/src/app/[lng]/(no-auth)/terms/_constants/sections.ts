/** 이용약관 본문에 순서대로 노출되는 섹션 키 목록 */
export const TERMS_SECTIONS = [
	"service",
	"free",
	"subscription",
	"ai_limit",
	"cancel",
	"failure",
	"refund",
	"data",
	"changes",
	"contact",
] as const;

/**
 * 이용약관 시행일(UTC 기준 날짜).
 * @description 약관 문구가 바뀌어 시행일을 옮길 때는 이 값 하나만 고친다.
 */
export const TERMS_EFFECTIVE_DATE = "2026-12-04";
