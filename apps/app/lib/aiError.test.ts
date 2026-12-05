import { describe, expect, it } from "vitest";
import { AI_UNAVAILABLE_NOTICE, getAiErrorMessage } from "./aiError";

describe("getAiErrorMessage", () => {
	it.each([
		[401, {}],
		[403, { code: "PAYMENT_REQUIRED", error: "PAYMENT_REQUIRED" }],
		[429, { code: "AI_QUOTA", error: "AI_QUOTA" }],
		[429, { code: "AI_BUSY" }],
		[503, { code: "AI_UNAVAILABLE" }],
	])(
		"%s 응답은 구독·한도 사유 없이 AI 불가 안내로 통일한다",
		(status, body) => {
			expect(getAiErrorMessage(status, body)).toBe(AI_UNAVAILABLE_NOTICE);
		},
	);

	it("안내 문구에 가격·구독·링크를 넣지 않는다", () => {
		expect(AI_UNAVAILABLE_NOTICE).not.toMatch(/구독|원|http|결제|가격/);
	});

	it("그 밖의 실패는 서버 문구를, 없으면 기본 문구를 쓴다", () => {
		expect(getAiErrorMessage(500, { error: "서버 오류" })).toBe("서버 오류");
		expect(getAiErrorMessage(500, {})).toBe("요청에 실패했어요");
		expect(getAiErrorMessage(503, { error: "upstream" })).toBe("upstream");
	});
});
