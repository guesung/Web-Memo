import type { ConfigService } from "@nestjs/config";
import type { Env } from "../config/env.validation.js";
import { MailDeliveryError, ResendService } from "./resend.service.js";

const EMAIL = {
	from: "웹 메모 <hello@webmemo.test>",
	to: "user@example.com",
	replyTo: "reply@example.com",
	subject: "제목",
	html: "<p>본문</p>",
	headers: { "List-Unsubscribe": "<https://api.test/unsubscribe>" },
};

const createService = (apiKey: string | undefined) =>
	new ResendService({
		get: () => apiKey,
	} as unknown as ConfigService<Env, true>);

describe("ResendService", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("키가 없거나 비어 있으면 설정되지 않은 것으로 본다", () => {
		expect(createService(undefined).isConfigured).toBe(false);
		expect(createService("").isConfigured).toBe(false);
		expect(createService("re_key").isConfigured).toBe(true);
	});

	it("키가 없으면 요청 없이 실패한다", async () => {
		const fetchMock = vi.fn();

		vi.stubGlobal("fetch", fetchMock);

		await expect(createService(undefined).send(EMAIL)).rejects.toThrow(
			MailDeliveryError,
		);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("Resend 형식(to 배열·reply_to)으로 Bearer 키와 함께 보낸다", async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValue(new Response("{}", { status: 200 }));

		vi.stubGlobal("fetch", fetchMock);
		await createService("re_key").send(EMAIL);

		const [url, init] = fetchMock.mock.calls[0];

		expect(url).toBe("https://api.resend.com/emails");
		expect(init.headers.Authorization).toBe("Bearer re_key");
		expect(JSON.parse(init.body)).toEqual({
			from: EMAIL.from,
			to: [EMAIL.to],
			reply_to: EMAIL.replyTo,
			subject: EMAIL.subject,
			html: EMAIL.html,
			headers: EMAIL.headers,
		});
	});

	it("2xx가 아니면 상태와 본문을 담아 실패한다", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue(new Response("quota", { status: 429 })),
		);

		await expect(createService("re_key").send(EMAIL)).rejects.toThrow(
			/status 429, body quota/,
		);
	});

	it("네트워크 오류도 MailDeliveryError로 바꾼다", async () => {
		vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("timeout")));

		await expect(createService("re_key").send(EMAIL)).rejects.toThrow(
			MailDeliveryError,
		);
	});
});
