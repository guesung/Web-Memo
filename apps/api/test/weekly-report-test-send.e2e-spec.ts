import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

const USER = { id: "11111111-2222-4333-8444-555555555555", email: "me@example.com" };
const PATH = "/weekly-report/test-send";

const createPrisma = () => ({
	$queryRaw: vi.fn(async () => []),
	setting: { findMany: vi.fn(async () => []) },
	memo: { findMany: vi.fn(async () => []) },
	weeklyReportLog: {
		findFirst: vi.fn(async () => null as { id: bigint } | null),
		createMany: vi.fn(async (_args: { data: object[] }) => ({ count: 1 })),
		findMany: vi.fn(async () => []),
	},
});

const createApp = async (prisma: ReturnType<typeof createPrisma>) => {
	const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
		.overrideProvider(PrismaService)
		.useValue(prisma)
		.compile();
	const app = moduleRef.createNestApplication();

	await app.init();

	return app;
};

describe("POST /weekly-report/test-send", () => {
	let app: INestApplication;
	const prisma = createPrisma();
	// GoTrue(토큰 확인)와 Resend(메일)를 같은 fetch 가짜가 URL로 갈라 답한다
	const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
		if (url.endsWith("/auth/v1/user")) {
			const token = String((init.headers as Record<string, string>).Authorization);

			return token === "Bearer user-token"
				? new Response(JSON.stringify(USER))
				: new Response("{}", { status: 401 });
		}

		return new Response("{}", { status: 200 });
	});

	beforeAll(async () => {
		process.env.SUPABASE_URL = "https://project.supabase.test";
		process.env.SUPABASE_ANON_KEY = "anon-key";
		process.env.RESEND_API_KEY = "re_test";
		vi.stubGlobal("fetch", fetchMock);
		app = await createApp(prisma);
	});

	afterAll(async () => {
		await app.close();
		vi.unstubAllGlobals();
		delete process.env.SUPABASE_URL;
		delete process.env.SUPABASE_ANON_KEY;
		delete process.env.RESEND_API_KEY;
	});

	beforeEach(() => {
		fetchMock.mockClear();
		prisma.weeklyReportLog.findFirst.mockReset();
		prisma.weeklyReportLog.findFirst.mockResolvedValue(null);
		prisma.weeklyReportLog.createMany.mockClear();
	});

	const post = (body: object = {}, token: string | null = "user-token") => {
		const req = request(app.getHttpServer()).post(PATH);

		return (token ? req.set("Authorization", `Bearer ${token}`) : req).send(body);
	};

	const resendCalls = () =>
		fetchMock.mock.calls.filter(([url]) => String(url).includes("api.resend.com"));

	it("토큰이 없거나 거절되면 401이고 메일을 보내지 않는다", async () => {
		const missing = await post({}, null);
		const forged = await post({}, "forged");

		expect(missing.status).toBe(401);
		expect(missing.body).toEqual({ error: "unauthorized" });
		expect(forged.status).toBe(401);
		expect(resendCalls()).toHaveLength(0);
	});

	it("본인 로그인 이메일로 [테스트] 메일을 보내고 { status, email }로 답한다", async () => {
		const response = await post({});

		expect(response.status).toBe(200);
		expect(response.body).toEqual({ status: "ok", email: USER.email });

		const [, init] = resendCalls()[0] as [string, RequestInit];
		const mail = JSON.parse(String(init.body)) as { to: string[]; subject: string };

		expect(mail.to).toEqual([USER.email]);
		expect(mail.subject).toMatch(/^\[테스트\]/);
		expect(prisma.weeklyReportLog.createMany).toHaveBeenCalledWith(
			expect.objectContaining({
				data: [expect.objectContaining({ userId: USER.id, isTest: true, status: "sent" })],
			}),
		);
	});

	it("60초 안의 두 번째 요청은 429 rate_limited, 메일은 나가지 않는다", async () => {
		prisma.weeklyReportLog.findFirst.mockResolvedValue({ id: 1n });

		const response = await post({});

		expect(response.status).toBe(429);
		expect(response.body).toEqual({ error: "rate_limited" });
		expect(resendCalls()).toHaveLength(0);
		expect(prisma.weeklyReportLog.findFirst).toHaveBeenCalledWith(
			expect.objectContaining({
				where: expect.objectContaining({ userId: USER.id, isTest: true }),
			}),
		);
	});

	it("알 수 없는 kind는 400 invalid_kind", async () => {
		const response = await post({ kind: "daily" });

		expect(response.status).toBe(400);
		expect(response.body).toEqual({ error: "invalid_kind" });
		expect(resendCalls()).toHaveLength(0);
	});

	it("resurface인데 보낼 예전 메모가 없으면 404 no_resurface_memos", async () => {
		const response = await post({ kind: "resurface" });

		expect(response.status).toBe(404);
		expect(response.body).toEqual({ error: "no_resurface_memos" });
	});

	it("Resend가 실패하면 502 send_failed, 실패 테스트 기록을 남긴다", async () => {
		const normal = fetchMock.getMockImplementation();

		// 토큰 확인은 평소대로, Resend만 실패시킨다
		fetchMock.mockImplementation(async (url, init) =>
			url.includes("api.resend.com")
				? new Response("quota", { status: 429 })
				: (normal?.(url, init) as Promise<Response>),
		);

		const response = await post({});

		fetchMock.mockImplementation(normal as typeof fetchMock);

		expect(response.status).toBe(502);
		expect(response.body).toEqual({ error: "send_failed" });
		expect(prisma.weeklyReportLog.createMany).toHaveBeenCalledWith(
			expect.objectContaining({
				data: [expect.objectContaining({ isTest: true, status: "failed" })],
			}),
		);
	});
});

describe("POST /weekly-report/test-send — RESEND_API_KEY가 없을 때", () => {
	it("503 mail_not_configured", async () => {
		process.env.SUPABASE_URL = "https://project.supabase.test";
		process.env.SUPABASE_ANON_KEY = "anon-key";
		delete process.env.RESEND_API_KEY;
		vi.stubGlobal("fetch", async () => new Response(JSON.stringify(USER)));

		const app = await createApp(createPrisma());
		const response = await request(app.getHttpServer())
			.post(PATH)
			.set("Authorization", "Bearer some-token")
			.send({});

		expect(response.status).toBe(503);
		expect(response.body).toMatchObject({ error: "mail_not_configured" });

		await app.close();
		vi.unstubAllGlobals();
		delete process.env.SUPABASE_URL;
		delete process.env.SUPABASE_ANON_KEY;
	});
});
