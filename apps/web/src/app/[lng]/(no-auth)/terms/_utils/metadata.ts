import { createPublicPageMetadata } from "../../_utils";

/** 공개 페이지의 한국어 검색 및 공유 메타데이터입니다. */
export const metadataKorean = createPublicPageMetadata({
	language: "ko",
	path: "/terms",
	title: "이용약관 | 웹 메모",
	description:
		"웹 메모의 서비스 내용, 월 500원 정기결제와 해지·환불, 무료 이용 범위와 AI 사용 한도, 구독이 끝난 뒤 데이터 보존 방식을 안내합니다.",
	robots: {
		index: true,
		follow: true,
	},
});
/** 공개 페이지의 영어 검색 및 공유 메타데이터입니다. */
export const metadataEnglish = createPublicPageMetadata({
	language: "en",
	path: "/terms",
	title: "Terms of Service | Web Memo",
	description:
		"Web Memo's service, the 500 KRW monthly subscription with cancellation and refunds, free usage and AI limits, and how your data is kept after a subscription ends.",
	robots: {
		index: true,
		follow: true,
	},
});
