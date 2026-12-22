import type { ConfigService } from "@nestjs/config";
import type { Env } from "../config/env.validation.js";
import {
	SupabaseAdminClient,
	SupabaseAdminError,
} from "./supabase-admin.client.js";

const createClient = (env: Record<string, string | undefined>) =>
	new SupabaseAdminClient({
		get: (name: string) => env[name],
	} as unknown as ConfigService<Env, true>);

const CONFIGURED = {
	SUPABASE_URL: "https://project.supabase.test/",
	SUPABASE_SERVICE_ROLE_KEY: "service-role-key-for-test",
};

const jsonResponse = (body: object, status = 200) =>
	new Response(JSON.stringify(body), { status });

describe("SupabaseAdminClient", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("주소나 키가 없거나 비어 있으면 설정되지 않은 것으로 본다", () => {
		expect(createClient({}).isConfigured).toBe(false);
		expect(
			createClient({ ...CONFIGURED, SUPABASE_SERVICE_ROLE_KEY: "" })
				.isConfigured,
		).toBe(false);
		expect(createClient({ ...CONFIGURED, SUPABASE_URL: "" }).isConfigured).toBe(
			false,
		);
		expect(createClient(CONFIGURED).isConfigured).toBe(true);
	});

	it("generate_link를 service_role 키로 부르고 hashed_token을 돌려준다", async () => {
		const fetchMock = vi.fn(async () =>
			jsonResponse({ action_link: "x", hashed_token: "abc123" }),
		);

		vi.stubGlobal("fetch", fetchMock);

		await expect(
			createClient(CONFIGURED).generateMagicLinkToken("a@example.com"),
		).resolves.toBe("abc123");

		const [url, init] = fetchMock.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];

		expect(url).toBe(
			"https://project.supabase.test/auth/v1/admin/generate_link",
		);
		expect(init.method).toBe("POST");
		expect(init.headers).toMatchObject({
			apikey: CONFIGURED.SUPABASE_SERVICE_ROLE_KEY,
			Authorization: `Bearer ${CONFIGURED.SUPABASE_SERVICE_ROLE_KEY}`,
		});
		expect(JSON.parse(init.body as string)).toEqual({
			type: "magiclink",
			email: "a@example.com",
		});
	});

	it("hashed_token이 응답에 없으면 실패한다", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => jsonResponse({})),
		);

		await expect(
			createClient(CONFIGURED).generateMagicLinkToken("a@example.com"),
		).rejects.toThrow("Failed to generate auth link");
	});

	it("사용자를 이메일 확인 상태와 메타데이터로 만든다", async () => {
		const fetchMock = vi.fn(async () => jsonResponse({ id: "u" }));

		vi.stubGlobal("fetch", fetchMock);

		await createClient(CONFIGURED).createUser({
			email: "a@example.com",
			metadata: { provider: "kakao" },
		});

		const [url, init] = fetchMock.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];

		expect(url).toBe("https://project.supabase.test/auth/v1/admin/users");
		expect(JSON.parse(init.body as string)).toEqual({
			email: "a@example.com",
			email_confirm: true,
			user_metadata: { provider: "kakao" },
		});
	});

	it.each([
		[{ msg: "User already registered" }, "User already registered"],
		[{ message: "m" }, "m"],
		[{ error_description: "d" }, "d"],
		[{}, "Supabase Auth Admin 요청 실패 (status 422)"],
	])("GoTrue 오류 본문 %j에서 문구를 꺼낸다", async (body, expected) => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => jsonResponse(body, 422)),
		);

		const failure = createClient(CONFIGURED).createUser({
			email: "a@example.com",
			metadata: {},
		});

		await expect(failure).rejects.toBeInstanceOf(SupabaseAdminError);
		await expect(failure).rejects.toThrow(expected);
	});

	it("오류 메시지에 키가 섞이지 않는다", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response("not json", { status: 500 })),
		);

		const error = await createClient(CONFIGURED)
			.generateMagicLinkToken("a@example.com")
			.catch((reason: Error) => reason);

		expect((error as Error).message).not.toContain(
			CONFIGURED.SUPABASE_SERVICE_ROLE_KEY,
		);
	});
});
