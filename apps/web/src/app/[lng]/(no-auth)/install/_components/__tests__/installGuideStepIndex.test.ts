import { describe, expect, it } from "vitest";
import { getActiveStepIndex } from "../installGuideStepIndex";

describe("설치 가이드 강조 단계", () => {
	it("패널을 열기 전에는 로그인 여부와 상관없이 1단계를 강조한다", () => {
		expect(getActiveStepIndex({ isPanelOpen: false, isLoggedIn: false })).toBe(
			0,
		);
		expect(getActiveStepIndex({ isPanelOpen: false, isLoggedIn: true })).toBe(
			0,
		);
	});

	it("패널을 열고 로그인 전이면 2단계(로그인)를 강조한다", () => {
		expect(getActiveStepIndex({ isPanelOpen: true, isLoggedIn: false })).toBe(
			1,
		);
	});

	it("패널을 열고 로그인까지 하면 3단계(메모)를 강조한다", () => {
		expect(getActiveStepIndex({ isPanelOpen: true, isLoggedIn: true })).toBe(2);
	});
});
