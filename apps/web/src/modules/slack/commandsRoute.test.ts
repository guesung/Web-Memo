import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@src/modules/slack/request", () => ({
	readVerifiedSlackForm: async (request: { form: URLSearchParams | null }) =>
		request.form,
}));

import { POST } from "@src/app/api/slack/commands/route";

const post = (command: string, userId = "U123", text = "") =>
	POST({
		form: new URLSearchParams({ command, user_id: userId, text }),
	} as never);

describe("/api/slack/commands", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.unstubAllEnvs();
	});

	it("/배포예정은 master의 deploy-preview.yml을 요청자와 함께 실행한다", async () => {
		vi.stubEnv("GITHUB_DISPATCH_TOKEN", "test-token");
		const fetchMock = vi.fn().mockResolvedValue({ ok: true });
		vi.stubGlobal("fetch", fetchMock);

		const response = await post("/배포예정");
		const [url, options] = fetchMock.mock.calls[0];

		expect(url).toContain("/actions/workflows/deploy-preview.yml/dispatches");
		expect(JSON.parse(options.body)).toEqual({
			ref: "master",
			inputs: { requested_by: "U123" },
		});
		expect((await response.json()).text).toContain("배포 예정 변경사항");
	});

	it("기존 /버전은 versions.yml을 그대로 실행한다", async () => {
		vi.stubEnv("GITHUB_DISPATCH_TOKEN", "test-token");
		const fetchMock = vi.fn().mockResolvedValue({ ok: true });
		vi.stubGlobal("fetch", fetchMock);

		const response = await post("/버전");

		expect(fetchMock.mock.calls[0][0]).toContain(
			"/actions/workflows/versions.yml/dispatches",
		);
		expect((await response.json()).text).toContain("배포 현황");
	});

	it("/버전 배포예정도 새 Slack 명령어 등록 없이 미리보기를 실행한다", async () => {
		vi.stubEnv("GITHUB_DISPATCH_TOKEN", "test-token");
		const fetchMock = vi.fn().mockResolvedValue({ ok: true });
		vi.stubGlobal("fetch", fetchMock);

		const response = await post("/버전", "U456", "  배포예정  ");

		expect(fetchMock.mock.calls[0][0]).toContain(
			"/actions/workflows/deploy-preview.yml/dispatches",
		);
		expect(JSON.parse(fetchMock.mock.calls[0][1].body).inputs).toEqual({
			requested_by: "U456",
		});
		expect((await response.json()).text).toContain("배포 예정 변경사항");
	});

	it("서명이 유효하지 않으면 워크플로를 실행하지 않는다", async () => {
		const fetchMock = vi.fn();
		vi.stubGlobal("fetch", fetchMock);

		const response = await POST({ form: null } as never);

		expect(response.status).toBe(401);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("워크플로 실행 실패를 임시 응답으로 알린다", async () => {
		vi.stubEnv("GITHUB_DISPATCH_TOKEN", "test-token");
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue({
				ok: false,
				status: 404,
				text: async () => "Not Found",
			}),
		);
		const consoleError = vi
			.spyOn(console, "error")
			.mockImplementation(() => {});

		const response = await post("/배포예정");

		expect((await response.json()).text).toContain(
			"deploy-preview.yml 실행 실패: 404",
		);
		consoleError.mockRestore();
	});
});
