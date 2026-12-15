import { describe, expect, it } from "vitest";
import { matchQuote } from "./matchQuote";

describe("matchQuote", () => {
	it("정확히 일치하는 문장을 찾는다", () => {
		const match = matchQuote("가나다라마바사", "다라마");

		expect(match).not.toBeNull();
		expect(match?.start).toBe(2);
		expect(match?.end).toBe(5);
	});

	it("같은 문장이 여러 번 나오면 prefix로 구분한다", () => {
		const text = "하나 사과 둘 사과 셋";
		const match = matchQuote(text, "사과", { prefix: "둘 " });

		expect(match?.start).toBe(text.indexOf("사과", 5));
	});

	it("같은 문장이 여러 번 나오면 suffix로 구분한다", () => {
		const text = "사과 알파 사과 베타";
		const match = matchQuote(text, "사과", { suffix: " 베타" });

		expect(match?.start).toBe(text.indexOf("사과", 5));
	});

	it("prefix와 suffix가 같으면 위치 힌트로 더 가까운 쪽을 고른다", () => {
		const text = "x 사과 y x 사과 y";
		const match = matchQuote(text, "사과", { hint: 11 });

		expect(match?.start).toBe(text.indexOf("사과", 5));
	});

	it("원문이 조금 바뀌어도 근사 매칭으로 찾는다", () => {
		const match = matchQuote(
			"리액트는 사용자 인터페이스를 만들기 위한 라이브러리입니다",
			"리액트는 사용자 인터페이스를 만드는 라이브러리입니다",
		);

		expect(match).not.toBeNull();
	});

	it("구조는 비슷하지만 내용이 다른 문장은 찾지 않는다", () => {
		const match = matchQuote(
			"서울에서 부산까지 기차로 세 시간 걸립니다",
			"제주에서 광주까지 배로 다섯 시간 걸립니다",
		);

		expect(match).toBeNull();
	});

	it("원문에서 사라진 문장은 null을 반환한다", () => {
		const match = matchQuote(
			"완전히 다른 내용만 들어 있는 문서",
			"존재하지 않는 문장입니다",
		);

		expect(match).toBeNull();
	});

	it("빈 인용문은 null을 반환한다", () => {
		expect(matchQuote("아무 문서", "")).toBeNull();
	});

	describe("후보 고르기", () => {
		// 문맥(32자)보다 긴 꼬리를 붙여, 문서 앞쪽 후보의 prefix를 자르는 계산이 음수로 넘어가는 경우까지 본다.
		const tail = " 끝".repeat(40);

		it("prefix가 앞쪽 후보를 가리키면 마지막 후보가 아니어도 앞쪽을 고른다", () => {
			const text = `가 사과 나 사과${tail}`;
			const match = matchQuote(text, "사과", { prefix: "가 " });

			expect(match?.start).toBe(text.indexOf("사과"));
		});

		it("suffix가 앞쪽 후보를 가리키면 앞쪽을 고른다", () => {
			const text = `사과 알파 사과 베타${tail}`;
			const match = matchQuote(text, "사과", { suffix: " 알파" });

			expect(match?.start).toBe(0);
		});

		it("prefix 문맥이 멀리 떨어진 위치 힌트보다 우선한다", () => {
			const text = `가 사과${tail}나 사과`;
			const match = matchQuote(text, "사과", {
				prefix: "가 ",
				hint: text.lastIndexOf("사과"),
			});

			expect(match?.start).toBe(text.indexOf("사과"));
		});

		it("suffix 문맥이 위치 힌트보다 우선한다", () => {
			const text = `사과 알파 사과 베타${tail}`;
			const match = matchQuote(text, "사과", {
				suffix: " 알파",
				hint: text.lastIndexOf("사과"),
			});

			expect(match?.start).toBe(0);
		});

		it("문서 맨 앞 후보는 prefix 점수 0으로 다른 후보와 비교한다", () => {
			const text = `사과 가 사과${tail}`;
			const match = matchQuote(text, "사과", { prefix: "가 " });

			expect(match?.start).toBe(text.lastIndexOf("사과"));
		});

		it("문서가 그대로여서 저장한 앞뒤 문맥(32자)이 원문과 완전히 같으면 그 위치를 찾는다", () => {
			const before = "앞".repeat(32);
			const after = "뒤".repeat(32);
			const text = `${"다".repeat(40)}사과${"라".repeat(40)}${before}사과${after}`;
			const start = text.lastIndexOf("사과");

			expect(
				matchQuote(text, "사과", { prefix: before, suffix: after })?.start,
			).toBe(start);
		});

		it("근사 후보가 여럿이면 오류가 적은 쪽을 고른다", () => {
			const text = "abcdeXXhij ---------- abcdefghiX";
			const match = matchQuote(text, "abcdefghij");

			expect(match?.start).toBe(text.indexOf("abcdefghiX"));
		});
	});
});
