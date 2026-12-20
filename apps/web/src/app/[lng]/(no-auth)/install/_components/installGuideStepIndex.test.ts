import { describe, expect, it } from "vitest";
import {
	getActiveStepIndex,
	getCompletedStepCount,
} from "./installGuideStepIndex";

describe("설치 가이드 강조 단계", () => {
	it("패널을 열기 전에는 1단계를 강조한다", () => {
		expect(getActiveStepIndex({ isPanelOpen: false })).toBe(0);
	});

	it("패널을 열면 로그인 여부와 상관없이 2단계를 강조한다", () => {
		expect(getActiveStepIndex({ isPanelOpen: true })).toBe(1);
	});
});

describe("설치 가이드 완료 단계 수", () => {
	it("패널을 열기 전에는 완료한 단계가 없다", () => {
		expect(
			getCompletedStepCount({ isPanelOpen: false, hasSavedMemo: false }),
		).toBe(0);
	});

	it("패널을 열면 1단계가 완료다", () => {
		expect(
			getCompletedStepCount({ isPanelOpen: true, hasSavedMemo: false }),
		).toBe(1);
	});

	it("첫 메모가 저장되면 2단계도 완료다", () => {
		expect(
			getCompletedStepCount({ isPanelOpen: true, hasSavedMemo: true }),
		).toBe(2);
	});
});
