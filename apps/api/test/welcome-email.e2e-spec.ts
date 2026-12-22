import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module.js";
import { WEBHOOK_SECRET_HEADER } from "../src/webhook/webhook-secret.guard.js";
import { TEST_ENV } from "./testEnv.js";

const PATH = "/webhooks/welcome-email";
const RECORD = {
	id: "11111111-2222-4333-8444-555555555555",
	email: "new-user@example.com",
	name: "규성",
	created_at: "2026-12-22T00:00:00.000Z",
};

const createApp = async () => {
	const moduleRef = await Test.createTestingModule({
		imports: [AppModule],
	}).compile();
	const app = moduleRef.createNestApplication();

	await app.init();

	return app;
};

describe("POST /webhooks/welcome-email", () => {
	let app: INestApplication;

	const post = (body: object, secret: string | null = TEST_ENV.WEBHOOK_SECRET) => {
		const req = request(app.getHttpServer()).post(PATH);

		return secret === null ? req.send(body) : req.set(WEBHOOK_SECRET_HEADER, secret).send(body);
	};

	afterEach(async () => {
		await app.close();
		vi.unstubAllGlobals();
		delete process.env.RESEND_API_KEY;
	});

	describe("RESEND_API_KEY가 없을 때", () => {
		beforeEach(async () => {
			delete process.env.RESEND_API_KEY;
			app = await createApp();
		});

		it("비밀 헤더가 없거나 틀리면 401이고 메일을 보내지 않는다", async () => {
			const fetchMock = vi.fn();

			vi.stubGlobal("fetch", fetchMock);

			expect((await post({ record: RECORD }, null)).status).toBe(401);
			expect((await post({ record: RECORD }, "wrong")).status).toBe(401);
			expect(fetchMock).not.toHaveBeenCalled();
		});

		it("보낼 이메일이 있는데 키가 없으면 503이다", async () => {
			const response = await post({ record: RECORD });

			expect(response.status).toBe(503);
			expect(response.body).toMatchObject({ error: "mail_not_configured" });
		});

		it("이메일이 없는 가입은 키가 없어도 건너뜀(200)이다", async () => {
			const response = await post({ record: { ...RECORD, email: null } });

			expect(response.status).toBe(200);
			expect(response.body).toEqual({ status: "skipped" });
		});
	});

	describe("RESEND_API_KEY가 있을 때", () => {
		beforeEach(async () => {
			process.env.RESEND_API_KEY = "re_test_key";
			app = await createApp();
		});

		it("Resend로 한 통 보내고 sent를 돌려준다", async () => {
			const fetchMock = vi
				.fn<(url: string, init: { body: string }) => Promise<Response>>()
				.mockResolvedValue(new Response("{}", { status: 200 }));

			vi.stubGlobal("fetch", fetchMock);

			const response = await post({ record: RECORD });

			expect(response.status).toBe(200);
			expect(response.body).toEqual({ status: "sent" });
			expect(fetchMock).toHaveBeenCalledTimes(1);
			expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
				from: "웹 메모 <hello@webmemo.xyz>",
				to: ["new-user@example.com"],
				subject: "규성님, 웹 메모에 오신 걸 환영해요",
			});
		});

		it("트리거가 보내는 id·created_at 같은 나머지 필드는 무시한다", async () => {
			vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}")));

			expect((await post({ record: RECORD, type: "INSERT" })).status).toBe(200);
		});

		it("record가 없어도 건너뜀(200)이다", async () => {
			const fetchMock = vi.fn();

			vi.stubGlobal("fetch", fetchMock);

			const response = await post({});

			expect(response.body).toEqual({ status: "skipped" });
			expect(fetchMock).not.toHaveBeenCalled();
		});

		it("Resend가 거절하면 내부 정보 없이 500이다", async () => {
			vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("bad api key abc", { status: 401 })));

			const response = await post({ record: RECORD });

			expect(response.status).toBe(500);
			expect(response.body).toEqual({ status: "error", message: "internal_error" });
		});
	});
});
