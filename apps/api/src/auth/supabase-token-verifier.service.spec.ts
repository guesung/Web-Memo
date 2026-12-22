import type { ConfigService } from "@nestjs/config";
import type { Env } from "../config/env.validation.js";
import { AuthUnavailableError, TokenRejectedError } from "./auth-user.js";
import {
	SupabaseTokenVerifier,
	TOKEN_CACHE_MAX_ENTRIES,
	TOKEN_CACHE_TTL_MS,
} from "./supabase-token-verifier.service.js";

const CONFIG = {
	SUPABASE_URL: "https://project.supabase.test/",
	SUPABASE_ANON_KEY: "anon-key",
};
const USER = { id: "11111111-2222-4333-8444-555555555555", email: "a@b.co" };

const createVerifier = (env: Record<string, string | undefined> = CONFIG) =>
	new SupabaseTokenVerifier({
		get: (key: string) => env[key],
	} as unknown as ConfigService<Env, true>);

/** exp(초)만 담은 가짜 JWT. 서명은 검증하지 않으므로 형식만 맞춘다 */
const jwtExpiringAt = (expMs: number) =>
	`h.${Buffer.from(JSON.stringify({ exp: Math.floor(expMs / 1000) })).toString("base64url")}.s`;

const jsonResponse = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), { status });

describe("SupabaseTokenVerifier", () => {
	const fetchMock = vi.fn();

	beforeEach(() => {
		fetchMock.mockReset();
		vi.stubGlobal("fetch", fetchMock);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("GoTrue /auth/v1/user에 anon 키와 사용자 토큰을 실어 묻고 { id, email }을 돌려준다", async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({ ...USER, role: "authenticated" }),
		);

		await expect(createVerifier().verify("token-1")).resolves.toEqual(USER);

		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

		expect(url).toBe("https://project.supabase.test/auth/v1/user");
		expect(init.headers).toEqual({
			apikey: "anon-key",
			Authorization: "Bearer token-1",
		});
	});

	it("성공한 토큰은 기억해 두 번째 요청에서 GoTrue를 다시 부르지 않는다", async () => {
		fetchMock.mockResolvedValue(jsonResponse(USER));
		const verifier = createVerifier();
		const now = Date.now();

		await verifier.verify("token-1", now);
		await verifier.verify("token-1", now + TOKEN_CACHE_TTL_MS - 1);

		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("60초가 지나면 다시 묻는다", async () => {
		fetchMock.mockImplementation(async () => jsonResponse(USER));
		const verifier = createVerifier();
		const now = Date.now();

		await verifier.verify("token-1", now);
		await verifier.verify("token-1", now + TOKEN_CACHE_TTL_MS + 1);

		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it("토큰 exp가 60초보다 빠르면 exp까지만 기억한다", async () => {
		fetchMock.mockImplementation(async () => jsonResponse(USER));
		const verifier = createVerifier();
		const now = Date.now();
		const token = jwtExpiringAt(now + 10_000);

		await verifier.verify(token, now);
		await verifier.verify(token, now + 5000);
		expect(fetchMock).toHaveBeenCalledTimes(1);

		await verifier.verify(token, now + 11_000);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it("이미 만료된 exp의 토큰은 기억하지 않는다", async () => {
		fetchMock.mockImplementation(async () => jsonResponse(USER));
		const verifier = createVerifier();
		const now = Date.now();
		const token = jwtExpiringAt(now - 1000);

		await verifier.verify(token, now);
		await verifier.verify(token, now);

		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it("같은 토큰의 동시 요청은 GoTrue 호출 하나를 나눠 쓴다", async () => {
		fetchMock.mockResolvedValue(jsonResponse(USER));
		const verifier = createVerifier();

		await Promise.all([verifier.verify("token-1"), verifier.verify("token-1")]);

		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("거절 응답(401·403)은 TokenRejectedError이고 기억하지 않는다", async () => {
		const verifier = createVerifier();

		for (const status of [401, 403]) {
			fetchMock.mockResolvedValueOnce(jsonResponse({ msg: "invalid" }, status));
			await expect(verifier.verify("bad")).rejects.toBeInstanceOf(
				TokenRejectedError,
			);
		}

		fetchMock.mockResolvedValueOnce(jsonResponse(USER));
		await expect(verifier.verify("bad")).resolves.toEqual(USER);
	});

	it("네트워크 실패·5xx·429·id 없는 응답은 AuthUnavailableError(거절이 아님)", async () => {
		const verifier = createVerifier();

		fetchMock.mockRejectedValueOnce(new Error("socket hang up"));
		await expect(verifier.verify("t")).rejects.toBeInstanceOf(
			AuthUnavailableError,
		);

		for (const status of [500, 502, 503, 429]) {
			fetchMock.mockResolvedValueOnce(jsonResponse({}, status));
			await expect(verifier.verify("t")).rejects.toBeInstanceOf(
				AuthUnavailableError,
			);
		}

		fetchMock.mockResolvedValueOnce(jsonResponse({ email: "a@b.co" }));
		await expect(verifier.verify("t")).rejects.toBeInstanceOf(
			AuthUnavailableError,
		);
	});

	it("장애 중에도 기억해 둔 토큰은 그대로 통과한다", async () => {
		const verifier = createVerifier();
		const now = Date.now();

		fetchMock.mockResolvedValueOnce(jsonResponse(USER));
		await verifier.verify("token-1", now);

		fetchMock.mockRejectedValue(new Error("down"));
		await expect(verifier.verify("token-1", now + 1000)).resolves.toEqual(USER);
	});

	it("주소나 anon 키가 없으면 GoTrue를 부르지 않고 AuthUnavailableError", async () => {
		for (const env of [
			{ SUPABASE_URL: CONFIG.SUPABASE_URL },
			{ SUPABASE_ANON_KEY: CONFIG.SUPABASE_ANON_KEY },
			{ SUPABASE_URL: "", SUPABASE_ANON_KEY: "" },
		]) {
			await expect(createVerifier(env).verify("t")).rejects.toBeInstanceOf(
				AuthUnavailableError,
			);
		}

		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("이메일이 없으면 null로 돌려준다", async () => {
		fetchMock.mockResolvedValue(jsonResponse({ id: USER.id, email: "" }));

		await expect(createVerifier().verify("t")).resolves.toEqual({
			id: USER.id,
			email: null,
		});
	});

	it("캐시가 상한에 닿으면 가장 오래된 토큰부터 버린다", async () => {
		fetchMock.mockImplementation(async () => jsonResponse(USER));
		const verifier = createVerifier();
		const now = Date.now();

		for (let index = 0; index <= TOKEN_CACHE_MAX_ENTRIES; index++) {
			await verifier.verify(`token-${index}`, now);
		}

		const callsBefore = fetchMock.mock.calls.length;

		await verifier.verify(`token-${TOKEN_CACHE_MAX_ENTRIES}`, now);
		expect(fetchMock).toHaveBeenCalledTimes(callsBefore);

		await verifier.verify("token-0", now);
		expect(fetchMock).toHaveBeenCalledTimes(callsBefore + 1);
	});
});
