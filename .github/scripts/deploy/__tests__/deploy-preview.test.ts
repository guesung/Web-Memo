import { describe, expect, it } from "vitest";
import {
	artifactLinks,
	buildPreviewPayload,
	buildPreviewList,
} from "../deploy-preview.mjs";

const ref = "a".repeat(40);
const previousSha = "b".repeat(40);
const repository = "owner/repo";
const prs = [
	{ number: 909, sha: ref, title: "오류 알림 수정 <!channel>" },
	{ number: null, sha: previousSha, title: "직접 수정" },
];
const web = { target: "web", kind: "forward", previousSha, prs, warnings: [] };
const payload = (reports: unknown[], options = {}) =>
	buildPreviewPayload({ reports, ref, repository, runId: 123, ...options });

describe("배포 전 검증 리포트", () => {
	it("서비스별 기준과 비교 불가 상태를 변경 없음과 구분한다", () => {
		const message = JSON.stringify(
			payload([
				web,
				{ target: "app", kind: "first", prs: [] },
				{ target: "extension", kind: "same", prs: [] },
			]),
		);
		expect(message).toContain("/compare/" + previousSha + ".." + ref);
		expect(message).toContain("첫 배포 기록");
		expect(message).toContain("변경 없음");
		expect(message).toContain("/pull/909");
		expect(message).toContain("/commit/" + previousSha);
		expect(message).not.toContain("<!channel>");
		expect(message).toContain("변경 전후 동작 확인");
		expect(message).not.toContain("deploy_web");
	});
	it("AI 요약과 확인 항목은 원문 링크를 대체하지 않는다", () => {
		const message = JSON.stringify(
			payload([web], {
				summaries: {
					web: {
						changes: ["중복 보고 제거"],
						checks: ["한 번만 보고되는지 확인"],
					},
				},
				eligible: ["web"],
				requestedBy: "U123",
			}),
		);
		expect(message).toContain("중복 보고 제거");
		expect(message).toContain("☐ 한 번만 보고되는지 확인");
		expect(message).toContain("/pull/909");
		expect(message).toContain("deploy_web");
		expect(message).not.toContain("deploy_extension");
		expect(message).toContain("<@U123>");
	});
	it("긴 목록은 Actions 요약에 전부 남기고 Slack 블록 크기를 제한한다", () => {
		const reports = [
			{
				...web,
				prs: Array.from({ length: 25 }, (_, i) => ({
					number: i + 1,
					sha: ref,
					title: "&".repeat(200),
				})),
				warnings: ["경고"],
			},
		];
		const result = payload(reports);
		expect(JSON.stringify(result)).toContain("영향 판정에 실패");
		expect(JSON.stringify(result)).toContain("/actions/runs/123");
		for (const block of result.blocks)
			expect(block.text?.text.length ?? 0).toBeLessThan(3000);
		expect(buildPreviewList(reports)).toContain("#25");
	});
	it("만료, 스토어용 ZIP, staging, 외부 도메인을 제외한다", () => {
		const links = artifactLinks({
			repository,
			runId: 7,
			artifacts: [
				"extension-production-v1",
				"extension-staging-v2",
				"store-package-extension-production-v3",
				"web-preview-test.vercel.app",
				"web-preview-test.vercel.app.evil.com",
				"android-build-ci",
			].map((name, id) => ({ name, id, expired: id === 5 })),
		});
		expect(links).toEqual({
			extension: "https://github.com/owner/repo/actions/runs/7/artifacts/0",
			web: "https://test.vercel.app",
		});
	});
});
