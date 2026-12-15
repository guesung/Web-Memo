import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SLACK_APPROVER_USER_ID } from "../config";
import { handleProposalAction, parseProposalDecision } from "../proposal";

const RESPONSE_URL = "https://hooks.slack.com/actions/T/1/x";
const PAGE_ID = "42c89de0-2fde-81e4-8899-d0a3c16eabd9";

interface IFCall {
	url: string;
	method: string;
	body: Record<string, unknown> | null;
}

const installFetch = ({
	proposalState = "제안됨",
	notionPatchStatus = 200,
	dispatchStatus = 204,
	orcaAgent = "Claude Code",
	orcaRows = 1,
}: {
	proposalState?: string;
	notionPatchStatus?: number;
	dispatchStatus?: number;
	orcaAgent?: string;
	orcaRows?: number;
} = {}) => {
	const calls: IFCall[] = [];

	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init: RequestInit = {}) => {
			const method = init.method ?? "GET";
			calls.push({
				url,
				method,
				body: init.body ? JSON.parse(String(init.body)) : null,
			});

			if (url.startsWith("https://api.notion.com") && method === "GET") {
				return Response.json({
					url: "https://www.notion.so/card",
					properties: {
						이름: { title: [{ plain_text: "메모 정렬" }] },
						"제안 상태": {
							select: proposalState ? { name: proposalState } : null,
						},
					},
				});
			}

			if (url.includes("/databases/") && url.endsWith("/query")) {
				return Response.json({
					results: Array.from({ length: orcaRows }, () => ({
						url: "",
						properties: {
							"실행할 Mac": { select: { name: "개인 맥(구)" } },
							"실행 에이전트": {
								select: orcaAgent ? { name: orcaAgent } : null,
							},
						},
					})),
				});
			}

			if (url.startsWith("https://api.notion.com")) {
				return new Response("{}", { status: notionPatchStatus });
			}

			if (url.startsWith("https://api.github.com")) {
				return new Response(null, { status: dispatchStatus });
			}

			return new Response("ok");
		}),
	);

	return {
		calls,
		notionPatches: () =>
			calls.filter(
				(call) =>
					call.url.startsWith("https://api.notion.com") &&
					call.method === "PATCH",
			),
		dispatches: () =>
			calls.filter((call) => call.url.includes("propose-backlog.yml")),
		slack: () => calls.filter((call) => call.url === RESPONSE_URL),
	};
};

const run = (actionId: string, userId = SLACK_APPROVER_USER_ID) =>
	handleProposalAction({
		actionId,
		pageId: PAGE_ID,
		userId,
		responseUrl: RESPONSE_URL,
		messageBlocks: [{ type: "section" }, { type: "actions" }],
	});

describe("parseProposalDecision", () => {
	it("세 버튼만 알아본다", () => {
		expect(parseProposalDecision("propose_build")).toBe("build");
		expect(parseProposalDecision("propose_build_codex")).toBe("buildCodex");
		expect(parseProposalDecision("propose_snooze")).toBe("snooze");
		expect(parseProposalDecision("propose_never")).toBe("never");
		expect(parseProposalDecision("propose_other")).toBeNull();
	});
});

describe("handleProposalAction", () => {
	beforeEach(() => {
		vi.stubEnv("NOTION_TOKEN", "ntn_test");
		vi.stubEnv("GITHUB_DISPATCH_TOKEN", "gh-test");
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.unstubAllEnvs();
	});

	it("만들자는 Orca 기본값의 에이전트·Mac을 함께 적어 진행 중·기획·요청됨으로 바꾸고 워크플로를 부르지 않는다", async () => {
		const fake = installFetch();

		await run("propose_build");

		expect(fake.notionPatches()).toHaveLength(1);
		expect(fake.notionPatches()[0].body).toEqual({
			properties: {
				"제안 상태": { select: { name: "진행 중" } },
				"시작 단계": { select: { name: "기획" } },
				"실행 에이전트": { select: { name: "Claude Code" } },
				"실행할 Mac": { select: { name: "개인 맥(구)" } },
				"실행 상태": { select: { name: "요청됨" } },
			},
		});
		expect(fake.dispatches()).toHaveLength(0);

		const replaced = fake.slack().at(-1)?.body as {
			replace_original: boolean;
			blocks: Array<{ type: string }>;
		};
		expect(replaced.replace_original).toBe(true);
		expect(replaced.blocks.map((block) => block.type)).toEqual([
			"section",
			"context",
		]);
	});

	it("Codex로 만들자는 에이전트만 Codex 로 적고 Mac 은 기본값을 따른다. 기본값이 자동이어도 된다", async () => {
		const fake = installFetch({ orcaAgent: "자동" });

		await run("propose_build_codex");

		expect(fake.notionPatches()).toHaveLength(1);
		expect(fake.notionPatches()[0].body).toEqual({
			properties: {
				"제안 상태": { select: { name: "진행 중" } },
				"시작 단계": { select: { name: "기획" } },
				"실행 에이전트": { select: { name: "Codex" } },
				"실행할 Mac": { select: { name: "개인 맥(구)" } },
				"실행 상태": { select: { name: "요청됨" } },
			},
		});
	});

	// 러너는 빈 에이전트를 INVALID_AGENT 로 거절한다. 서버가 「자동」을 대신 고르지도 않는다
	it("Orca 기본값의 에이전트가 자동이거나 행이 하나가 아니면 요청하지 않고 사유를 알린다", async () => {
		for (const options of [
			{ orcaAgent: "자동" },
			{ orcaAgent: "" },
			{ orcaRows: 0 },
			{ orcaRows: 2 },
		]) {
			const fake = installFetch(options);

			await run("propose_build");

			expect(fake.notionPatches()).toHaveLength(0);
			expect(fake.slack().at(-1)?.body?.response_type).toBe("ephemeral");
			vi.unstubAllGlobals();
		}
	});

	it("보류는 제안일을 남기고 자리를 채우러 워크플로를 실행한다", async () => {
		const fake = installFetch();

		await run("propose_snooze");

		const properties = fake.notionPatches()[0].body?.properties as Record<
			string,
			unknown
		>;
		expect(properties["제안 상태"]).toEqual({ select: { name: "보류" } });
		expect(properties.제안일).toEqual({
			date: { start: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) },
		});
		expect(fake.dispatches()).toHaveLength(1);
		expect(fake.dispatches()[0].body).toEqual({ ref: "master" });
	});

	it("다신 제안 X 는 다신 X 로 바꾸고 워크플로를 실행한다", async () => {
		const fake = installFetch();

		await run("propose_never");

		expect(fake.notionPatches()[0].body).toEqual({
			properties: { "제안 상태": { select: { name: "다신 X" } } },
		});
		expect(fake.dispatches()).toHaveLength(1);
	});

	it("승인자가 아니면 본인에게만 알리고 카드를 읽지도 바꾸지도 않는다", async () => {
		const fake = installFetch();

		await run("propose_build", "U_SOMEONE");

		expect(
			fake.calls.filter((call) =>
				call.url.startsWith("https://api.notion.com"),
			),
		).toHaveLength(0);
		expect(fake.slack().at(-1)?.body?.response_type).toBe("ephemeral");
	});

	it("이미 처리된 제안은 다시 바꾸지 않는다", async () => {
		const fake = installFetch({ proposalState: "진행 중" });

		await run("propose_snooze");

		expect(fake.notionPatches()).toHaveLength(0);
		expect(fake.dispatches()).toHaveLength(0);
		expect(String(fake.slack().at(-1)?.body?.text)).toContain("이미 처리된");
	});

	it("노션 갱신이 실패하면 버튼을 남기고 사유만 본인에게 알린다", async () => {
		const fake = installFetch({ notionPatchStatus: 500 });

		await run("propose_build");

		const last = fake.slack().at(-1)?.body;
		expect(last?.response_type).toBe("ephemeral");
		expect(last?.replace_original).toBe(false);
		expect(
			fake.slack().some((call) => call.body?.replace_original === true),
		).toBe(false);
	});

	it("워크플로 실행이 실패해도 카드 변경은 유지하고 메시지에 안내를 붙인다", async () => {
		const fake = installFetch({ dispatchStatus: 404 });

		await run("propose_never");

		expect(fake.notionPatches()).toHaveLength(1);
		expect(String(fake.slack().at(-1)?.body?.text)).toContain("정기 점검");
	});
});
