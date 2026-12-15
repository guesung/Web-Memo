import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	runFollowupWithItems,
	runPostWithInput,
	validateApproveInput,
	validatePostInput,
	withMarker,
} from "../cli.ts";
import { parseMarker } from "../markers.ts";
import type { TPersona } from "../markers.ts";

/**
 * 테스트에서만 쓰는 "가짜 persona" 상수.
 * @description LLM이 생성한 JSON에는 실제로 이런 값이 들어올 수 있지만, 타입 시스템은
 * `TPersona`가 "intern"|"senior"만 허용한다고 믿는다. 이 파일의 목적 자체가 "타입은
 * 맞다고 믿지만 런타임 값은 틀린" 입력을 검증하는 것이므로, 여기서만 좁은 범위로 캐스팅해
 * 컴파일을 통과시킨다(다른 프로덕션 코드의 타입 에러를 가리는 것과는 다르다).
 */
const INVALID_PERSONA = "junior" as unknown as TPersona;

const githubMocks = vi.hoisted(() => {
	return {
		getPullRequest: vi.fn(),
		listReviewComments: vi.fn(),
		postIssueComment: vi.fn(),
		postReviewComment: vi.fn(),
		postReviewReply: vi.fn(),
		updatePullRequestBody: vi.fn(),
	};
});

vi.mock("../github.ts", () => githubMocks);

vi.mock("../appToken.ts", () => {
	return {
		loadReviewerConfig: () => {
			return {
				repo: "guesung/web-memo",
				prAuthor: "guesung",
				bots: {
					intern: { displayName: "이도현", role: "인턴 개발자" },
					senior: { displayName: "박성우", role: "시니어 개발자" },
				},
			};
		},
	};
});

afterEach(() => {
	vi.clearAllMocks();
});

describe("withMarker", () => {
	it("본문 끝에 마커를 빈 줄로 구분해 붙이고, parseMarker로 라운드트립된다", () => {
		const result = withMarker({ body: "질문입니다.  \n", persona: "intern", kind: "q1" });

		expect(result).toBe("질문입니다.\n\n<!-- ai-review:intern:q1 -->");
		expect(parseMarker(result)).toEqual({ persona: "intern", kind: "q1" });
	});
});

describe("validatePostInput", () => {
	it("questions/replies/scan이 모두 유효하면 통과한다", () => {
		expect(() => {
			validatePostInput({
				questions: [
					{ persona: "intern", path: "a.ts", line: 1, body: "q", kind: "q1" },
					{ persona: "senior", path: "b.ts", line: 2, body: "q", kind: "q-2" },
				],
				replies: [{ persona: "intern", rootId: 1, body: "답글" }],
				scan: { persona: "senior", body: "요약" },
			});
		}).not.toThrow();
	});

	it("유효하지 않은 kind가 있으면 해당 항목을 모두 나열하며 throw한다", () => {
		let thrown: Error | undefined;

		try {
			validatePostInput({
				questions: [
					{ persona: "intern", path: "a.ts", line: 1, body: "q", kind: "q1" },
					{ persona: "senior", path: "b.ts", line: 2, body: "q", kind: "Q2!" },
					{ persona: "intern", path: "c.ts", line: 3, body: "q", kind: "질문" },
				],
				replies: [],
				scan: null,
			});
		} catch (error) {
			thrown = error as Error;
		}

		expect(thrown).toBeDefined();
		expect(thrown?.message).toContain("questions[1]");
		expect(thrown?.message).toContain("Q2!");
		expect(thrown?.message).toContain("questions[2]");
		expect(thrown?.message).toContain("질문");
	});

	it("questions에 유효하지 않은 persona가 있으면 인덱스를 명시하며 throw한다", () => {
		expect(() => {
			validatePostInput({
				questions: [
					// @ts-expect-error LLM이 생성한 JSON에는 persona가 틀린 값으로 올 수 있다
					{ persona: "junior", path: "a.ts", line: 1, body: "q", kind: "q1" },
				],
				replies: [],
				scan: null,
			});
		}).toThrow(/questions\[0\]\.persona/);
	});

	it("replies에 유효하지 않은 persona가 있으면 인덱스를 명시하며 throw한다", () => {
		expect(() => {
			validatePostInput({
				questions: [],
				// @ts-expect-error LLM이 생성한 JSON에는 persona가 틀린 값으로 올 수 있다
				replies: [{ persona: "junior", rootId: 1, body: "답글" }],
				scan: null,
			});
		}).toThrow(/replies\[0\]\.persona/);
	});

	it("scan.persona가 유효하지 않으면 throw한다", () => {
		expect(() => {
			validatePostInput({
				questions: [],
				replies: [],
				// @ts-expect-error LLM이 생성한 JSON에는 persona가 틀린 값으로 올 수 있다
				scan: { persona: "junior", body: "요약" },
			});
		}).toThrow(/scan\.persona/);
	});

	it("persona가 빈 문자열이면 거부한다", () => {
		expect(() => {
			validatePostInput({
				// @ts-expect-error LLM이 생성한 JSON에는 persona가 틀린 값으로 올 수 있다
				questions: [{ persona: "", path: "a.ts", line: 1, body: "q", kind: "q1" }],
				replies: [],
				scan: null,
			});
		}).toThrow(/questions\[0\]\.persona/);
	});

	it("kind와 persona가 동시에 잘못되면 하나의 에러 메시지에 둘 다 나열한다", () => {
		let thrown: Error | undefined;

		try {
			validatePostInput({
				questions: [
					// @ts-expect-error LLM이 생성한 JSON에는 persona가 틀린 값으로 올 수 있다
					{ persona: "junior", path: "a.ts", line: 1, body: "q", kind: "bad kind!" },
				],
				replies: [],
				scan: null,
			});
		} catch (error) {
			thrown = error as Error;
		}

		expect(thrown).toBeDefined();
		expect(thrown?.message).toContain("questions[0].persona");
		expect(thrown?.message).toContain("questions[0].kind");
	});

	it("questions[].line이 문자열이면(예: LLM이 '34'로 씀) 인덱스를 명시하며 거부한다", () => {
		expect(() => {
			validatePostInput({
				questions: [
					// @ts-expect-error line이 문자열로 올 수 있는 런타임 상황을 재현한다
					{ persona: "intern", path: "a.ts", line: "34", body: "q", kind: "q1" },
				],
				replies: [],
				scan: null,
			});
		}).toThrow(/questions\[0\]\.line/);
	});

	it("questions[].line이 0 이하이거나 정수가 아니면 거부한다", () => {
		expect(() => {
			validatePostInput({
				questions: [{ persona: "intern", path: "a.ts", line: 0, body: "q", kind: "q1" }],
				replies: [],
				scan: null,
			});
		}).toThrow(/questions\[0\]\.line/);

		expect(() => {
			validatePostInput({
				questions: [{ persona: "intern", path: "a.ts", line: 1.5, body: "q", kind: "q1" }],
				replies: [],
				scan: null,
			});
		}).toThrow(/questions\[0\]\.line/);
	});

	it("replies[].rootId가 정수가 아니면 인덱스를 명시하며 거부한다", () => {
		expect(() => {
			validatePostInput({
				questions: [],
				// @ts-expect-error rootId가 문자열로 올 수 있는 런타임 상황을 재현한다
				replies: [{ persona: "intern", rootId: "123", body: "답글" }],
				scan: null,
			});
		}).toThrow(/replies\[0\]\.rootId/);
	});

	it("line과 persona가 동시에 잘못되면 하나의 에러 메시지에 둘 다 나열한다", () => {
		let thrown: Error | undefined;

		try {
			validatePostInput({
				questions: [
					// @ts-expect-error 두 필드가 동시에 틀린 런타임 상황을 재현한다
					{ persona: "junior", path: "a.ts", line: -1, body: "q", kind: "q1" },
				],
				replies: [],
				scan: null,
			});
		} catch (error) {
			thrown = error as Error;
		}

		expect(thrown).toBeDefined();
		expect(thrown?.message).toContain("questions[0].persona");
		expect(thrown?.message).toContain("questions[0].line");
	});
});

describe("runPostWithInput", () => {
	it("질문 중 하나라도 kind가 잘못되면 어떤 게시 함수도 호출하지 않고 throw한다", async () => {
		const input = {
			questions: [
				{ persona: "intern", path: "a.ts", line: 1, body: "q1", kind: "q1" },
				{ persona: "senior", path: "b.ts", line: 2, body: "q2", kind: "bad kind!" },
			],
		} satisfies Parameters<typeof runPostWithInput>[0]["input"];

		await expect(runPostWithInput({ pullNumber: 1, input })).rejects.toThrow();

		expect(githubMocks.getPullRequest).not.toHaveBeenCalled();
		expect(githubMocks.postReviewComment).not.toHaveBeenCalled();
	});

	it("questions 중 하나라도 persona가 잘못되면 어떤 게시 함수도 호출하지 않고 throw한다", async () => {
		const input = {
			questions: [{ persona: INVALID_PERSONA, path: "a.ts", line: 1, body: "q1", kind: "q1" }],
		} satisfies Parameters<typeof runPostWithInput>[0]["input"];

		await expect(runPostWithInput({ pullNumber: 1, input })).rejects.toThrow(
			/questions\[0\]\.persona/,
		);

		expect(githubMocks.getPullRequest).not.toHaveBeenCalled();
		expect(githubMocks.postReviewComment).not.toHaveBeenCalled();
	});

	it("replies 중 하나라도 persona가 잘못되면 어떤 게시 함수도 호출하지 않고 throw한다", async () => {
		const input = {
			replies: [{ persona: INVALID_PERSONA, rootId: 1, body: "답글" }],
		} satisfies Parameters<typeof runPostWithInput>[0]["input"];

		await expect(runPostWithInput({ pullNumber: 1, input })).rejects.toThrow(
			/replies\[0\]\.persona/,
		);

		expect(githubMocks.postReviewReply).not.toHaveBeenCalled();
	});

	it("scan.persona가 잘못되면 어떤 게시 함수도 호출하지 않고 throw한다", async () => {
		const input = {
			scan: { persona: INVALID_PERSONA, body: "요약" },
		} satisfies Parameters<typeof runPostWithInput>[0]["input"];

		await expect(runPostWithInput({ pullNumber: 1, input })).rejects.toThrow(/scan\.persona/);

		expect(githubMocks.postIssueComment).not.toHaveBeenCalled();
	});

	it("게시 도중 실패하면 지점을 명시한 진단 메시지를 stderr에 남기고 원본 에러를 그대로 던진다", async () => {
		const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		githubMocks.getPullRequest.mockResolvedValue({ headSha: "sha1", body: "" });
		githubMocks.postReviewComment
			.mockResolvedValueOnce(undefined)
			.mockRejectedValueOnce(new Error("GitHub API 500"));

		const input = {
			questions: [
				{ persona: "intern", path: "a.ts", line: 1, body: "q1", kind: "q1" },
				{ persona: "senior", path: "b.ts", line: 2, body: "q2", kind: "q2" },
			],
		} satisfies Parameters<typeof runPostWithInput>[0]["input"];

		await expect(runPostWithInput({ pullNumber: 1, input })).rejects.toThrow("GitHub API 500");

		const loggedLines = consoleErrorSpy.mock.calls.map((call) => call[0]);
		expect(
			loggedLines.some((line) => typeof line === "string" && line.includes("questions[1]")),
		).toBe(true);
		expect(loggedLines.some((line) => typeof line === "string" && line.includes("1/2"))).toBe(true);

		consoleErrorSpy.mockRestore();
	});

	it("유효한 배치는 questions → replies → scan 순서로 순차 게시한다", async () => {
		githubMocks.getPullRequest.mockResolvedValue({ headSha: "sha1", body: "" });

		const input = {
			questions: [{ persona: "intern", path: "a.ts", line: 1, body: "질문", kind: "q1" }],
			replies: [{ persona: "senior", rootId: 10, body: "답글" }],
			scan: { persona: "senior", body: "요약" },
		} satisfies Parameters<typeof runPostWithInput>[0]["input"];

		await runPostWithInput({ pullNumber: 412, input });

		expect(githubMocks.postReviewComment).toHaveBeenCalledTimes(1);
		expect(githubMocks.postReviewReply).toHaveBeenCalledTimes(1);
		expect(githubMocks.postIssueComment).toHaveBeenCalledTimes(1);
	});

	it("questions/replies/scan이 모두 없는 입력은 아무것도 하지 않고 throw하지 않는다", async () => {
		await expect(runPostWithInput({ pullNumber: 412, input: {} })).resolves.toBeUndefined();

		expect(githubMocks.getPullRequest).not.toHaveBeenCalled();
		expect(githubMocks.postReviewComment).not.toHaveBeenCalled();
		expect(githubMocks.postReviewReply).not.toHaveBeenCalled();
		expect(githubMocks.postIssueComment).not.toHaveBeenCalled();
	});

	it("질문마다 몇 번째/전체 건수인지 stderr 진행 로그에 명시한다", async () => {
		const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		githubMocks.getPullRequest.mockResolvedValue({ headSha: "sha1", body: "" });

		const input = {
			questions: [
				{ persona: "intern", path: "a.ts", line: 1, body: "q1", kind: "q1" },
				{ persona: "senior", path: "b.ts", line: 2, body: "q2", kind: "q2" },
			],
		} satisfies Parameters<typeof runPostWithInput>[0]["input"];

		await runPostWithInput({ pullNumber: 412, input });

		const loggedLines = consoleErrorSpy.mock.calls.map((call) => call[0]);
		expect(loggedLines.some((line) => typeof line === "string" && line.includes("1/2"))).toBe(true);
		expect(loggedLines.some((line) => typeof line === "string" && line.includes("2/2"))).toBe(true);

		consoleErrorSpy.mockRestore();
	});
});

describe("runFollowupWithItems", () => {
	it("items가 빈 배열이면 API를 호출하지 않는다", async () => {
		await runFollowupWithItems({ pullNumber: 412, items: [] });

		expect(githubMocks.getPullRequest).not.toHaveBeenCalled();
		expect(githubMocks.updatePullRequestBody).not.toHaveBeenCalled();
	});

	it("신규 항목이 있으면 PR 본문을 갱신한다", async () => {
		githubMocks.getPullRequest.mockResolvedValue({ headSha: "sha1", body: "## 작업 내용" });

		await runFollowupWithItems({ pullNumber: 412, items: ["후속 작업 A"] });

		expect(githubMocks.updatePullRequestBody).toHaveBeenCalledTimes(1);
		const [{ body }] = githubMocks.updatePullRequestBody.mock.calls[0];
		expect(body).toContain("후속 작업 A");
	});
});

describe("CLI 인자 검증 (실제 서브프로세스 실행)", () => {
	const cliPath = fileURLToPath(new URL("../cli.ts", import.meta.url));

	it("알 수 없는 서브커맨드는 에러 메시지와 함께 exit code 1을 반환한다", () => {
		const result = spawnSync("node", [cliPath, "bogus", "--pr", "1"], { encoding: "utf8" });

		expect(result.status).toBe(1);
		expect(result.stderr).toContain("알 수 없는 서브커맨드: bogus (pending | post | followup | approve)");
	});

	it("--pr 이 없으면 에러 메시지와 함께 exit code 1을 반환한다", () => {
		const result = spawnSync("node", [cliPath, "pending"], { encoding: "utf8" });

		expect(result.status).toBe(1);
		expect(result.stderr).toContain("--pr <번호> 가 필요합니다.");
	});

	it("--pr 값이 숫자가 아니면 에러 메시지와 함께 exit code 1을 반환한다", () => {
		const result = spawnSync("node", [cliPath, "pending", "--pr", "abc"], { encoding: "utf8" });

		expect(result.status).toBe(1);
		expect(result.stderr).toContain("--pr 값이 숫자가 아닙니다: abc");
	});

	it("--pr 이 빈 문자열이면 Number('')가 0으로 NaN 검사를 통과하는 함정을 막고 exit code 1을 반환한다", () => {
		const result = spawnSync("node", [cliPath, "pending", "--pr", ""], { encoding: "utf8" });

		expect(result.status).toBe(1);
		expect(result.stderr).toContain("--pr 값은 양의 정수여야 합니다");
	});

	it("--pr 이 0이거나 음수면 exit code 1을 반환한다", () => {
		const zeroResult = spawnSync("node", [cliPath, "pending", "--pr", "0"], { encoding: "utf8" });
		expect(zeroResult.status).toBe(1);
		expect(zeroResult.stderr).toContain("--pr 값은 양의 정수여야 합니다");

		// "-1"을 "--pr" 다음 토큰으로 그냥 넘기면 node:util의 parseArgs가 옵션처럼
		// 보인다며 자체적으로 거부하므로(ERR_PARSE_ARGS_INVALID_OPTION_VALUE), 음수를
		// 명시적으로 넘기려면 `--pr=-1` 형태를 써야 한다.
		const negativeResult = spawnSync("node", [cliPath, "pending", "--pr=-1"], {
			encoding: "utf8",
		});
		expect(negativeResult.status).toBe(1);
		expect(negativeResult.stderr).toContain("--pr 값은 양의 정수여야 합니다");
	});
});

describe("validateApproveInput", () => {
	it("정상 입력을 그대로 돌려준다", () => {
		const approvals = [
			{ persona: "intern" as TPersona, body: "설명 납득했습니다" },
			{ persona: "senior" as TPersona, body: "케이스 확인했습니다" },
		];

		expect(validateApproveInput({ approvals })).toEqual(approvals);
	});

	it("approvals 가 비어 있으면 거부한다", () => {
		expect(() => validateApproveInput({ approvals: [] })).toThrow("approvals 가 비어 있습니다");
		expect(() => validateApproveInput({})).toThrow("approvals 가 비어 있습니다");
	});

	it("알 수 없는 persona 를 거부한다", () => {
		expect(() =>
			validateApproveInput({ approvals: [{ persona: "pm" as TPersona, body: "승인" }] }),
		).toThrow("approvals[0].persona");
	});

	it("같은 persona 가 두 번 승인하는 입력을 거부한다", () => {
		expect(() =>
			validateApproveInput({
				approvals: [
					{ persona: "intern" as TPersona, body: "승인" },
					{ persona: "intern" as TPersona, body: "또 승인" },
				],
			}),
		).toThrow("approvals[1].persona 가 중복입니다");
	});

	it("빈 body 를 거부한다", () => {
		expect(() =>
			validateApproveInput({ approvals: [{ persona: "intern" as TPersona, body: "   " }] }),
		).toThrow("approvals[0].body 가 비어 있습니다");
	});

	it("문제를 하나로 모아서 던진다", () => {
		try {
			validateApproveInput({
				approvals: [
					{ persona: "intern" as TPersona, body: "" },
					{ persona: "pm" as TPersona, body: "승인" },
				],
			});
			expect.unreachable("검증을 통과하면 안 된다");
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);

			expect(message).toContain("approvals[0].body");
			expect(message).toContain("approvals[1].persona");
		}
	});
});
