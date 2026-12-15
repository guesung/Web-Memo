import { describe, expect, it } from "vitest";
import {
	buildPreviewContext,
	parsePreviewSummaries,
} from "../preview-summary.mjs";

const sha = "a".repeat(40);

describe("buildPreviewContext", () => {
	it("제목·파일 통계만 제한하여 담고 잘못된 SHA로 git을 실행하지 않는다", () => {
		const calls: string[] = [];
		const result = buildPreviewContext({
			target: "web",
			prs: [
				{ number: 1, title: "기능 추가", sha },
				{ number: null, title: "직접 커밋", sha: "HEAD; echo secret" },
			],
			getBody: () => "PR 설명",
			getStat: (input: string) => {
				calls.push(input);
				return "apps/web/page.tsx | 1 +";
			},
		});
		expect(calls).toEqual([sha]);
		expect(result.prs).toHaveLength(2);
		expect(result.prs[0].description).toBe("PR 설명");
		expect(result.prs[1].files).toBe("");
		expect(JSON.stringify(result)).not.toContain("secret");
	});

	it("AI 입력은 12개 PR로 제한하고 빠진 수를 보존한다", () => {
		const result = buildPreviewContext({
			target: "app",
			prs: Array.from({ length: 23 }, (_, index) => ({
				number: index + 1,
				title: "x",
				sha,
			})),
			getStat: () => "",
			getBody: () => "",
		});
		expect(result.prs).toHaveLength(12);
		expect(result.omittedCount).toBe(11);
	});
});

describe("parsePreviewSummaries", () => {
	it("AI 출력 길이와 Slack 멘션을 제한한다", () => {
		const result = parsePreviewSummaries(
			JSON.stringify({
				web: {
					changes: ["새 기능 <!channel>", ...Array(8).fill("x")],
					checks: ["확인".repeat(100)],
				},
			}),
		);
		expect(result.web.changes).toHaveLength(5);
		expect(result.web.changes[0]).toBe("새 기능");
		expect(result.web.checks[0].length).toBe(160);
	});
	it("빈 요약, 잘못된 형식, 자격 증명은 버린다", () => {
		expect(parsePreviewSummaries({ app: { changes: [], checks: [] } })).toEqual(
			{},
		);
		expect(parsePreviewSummaries("")).toEqual({});
		expect(parsePreviewSummaries("{")).toEqual({});
		expect(
			parsePreviewSummaries(
				'{"web":{"changes":["private_key_id"],"checks":[]}}',
			),
		).toEqual({});
	});
});
