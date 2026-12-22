import {
	type ExecutionContext,
	HttpException,
	HttpStatus,
} from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { AuthUnavailableError, TokenRejectedError } from "../auth/auth-user.js";
import type { SupabaseTokenVerifier } from "../auth/supabase-token-verifier.service.js";
import type { Env } from "../config/env.validation.js";
import {
	DEFAULT_IP_LIMIT_PER_MINUTE,
	DEFAULT_USER_LIMIT_PER_MINUTE,
	GlobalRateLimitGuard,
} from "./global-rate-limit.guard.js";

const createContext = (path: string, headers: Record<string, string> = {}) => {
	const response = { setHeader: vi.fn() };
	const request = {
		path,
		header: (name: string) => headers[name.toLowerCase()],
		socket: { remoteAddress: "10.0.0.9" },
	};
	const context = {
		switchToHttp: () => ({
			getRequest: () => request,
			getResponse: () => response,
		}),
	} as unknown as ExecutionContext;

	return { context, response };
};

const createGuard = (
	env: Partial<Record<keyof Env, number>> = {},
	verify: (
		token: string,
	) => Promise<{ id: string; email: string | null }> = async (token) => ({
		id: `user-of-${token}`,
		email: null,
	}),
) => {
	const config = {
		get: (name: string) => (env as Record<string, number>)[name],
	} as unknown as ConfigService<Env, true>;
	const verifier = {
		verify: vi.fn(verify),
	} as unknown as SupabaseTokenVerifier;

	return { guard: new GlobalRateLimitGuard(config, verifier), verifier };
};

const catchError = async (run: () => Promise<unknown>) => {
	try {
		await run();
	} catch (error) {
		return error as HttpException;
	}
};

describe("GlobalRateLimitGuard", () => {
	it("로그인하지 않은 호출자는 IP당 분당 60회까지 통과하고 넘으면 429와 Retry-After를 준다", async () => {
		const { guard } = createGuard();
		const headers = { "x-real-ip": "1.1.1.1" };

		for (let index = 0; index < DEFAULT_IP_LIMIT_PER_MINUTE; index += 1) {
			expect(
				await guard.canActivate(
					createContext("/notices/latest", headers).context,
				),
			).toBe(true);
		}

		const { context, response } = createContext("/notices/latest", headers);
		const error = await catchError(() => guard.canActivate(context));

		expect(error).toBeInstanceOf(HttpException);
		expect(error?.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
		expect(error?.getResponse()).toEqual({ error: "rate_limited" });
		expect(response.setHeader).toHaveBeenCalledWith(
			"Retry-After",
			expect.stringMatching(/^[1-9]\d*$/),
		);
	});

	it("확인된 로그인 사용자는 사용자 id로 분당 120회, IP가 같아도 다른 사용자는 따로 센다", async () => {
		const { guard } = createGuard();
		const call = (token: string) =>
			guard.canActivate(
				createContext("/memos", {
					authorization: `Bearer ${token}`,
					"x-real-ip": "2.2.2.2",
				}).context,
			);

		for (let index = 0; index < DEFAULT_USER_LIMIT_PER_MINUTE; index += 1) {
			expect(await call("alice")).toBe(true);
		}

		expect((await catchError(() => call("alice")))?.getStatus()).toBe(429);
		expect(await call("bob")).toBe(true);
	});

	it("로그인 사용자의 요청은 IP 한도를 쓰지 않는다", async () => {
		const { guard } = createGuard({ RATE_LIMIT_IP_PER_MINUTE: 1 });
		const headers = { authorization: "Bearer alice", "x-real-ip": "3.3.3.3" };

		for (let index = 0; index < 5; index += 1) {
			expect(
				await guard.canActivate(createContext("/memos", headers).context),
			).toBe(true);
		}
	});

	it.each([
		["거절된 토큰", new TokenRejectedError("no")],
		["확인할 수 없는 토큰", new AuthUnavailableError("down")],
	])(
		"%s은 사용자로 인정하지 않고 IP 한도로 센다(401·503은 컨트롤러 가드가 만든다)",
		async (_name, failure) => {
			const { guard } = createGuard(
				{ RATE_LIMIT_IP_PER_MINUTE: 2 },
				async () => {
					throw failure;
				},
			);
			const headers = {
				authorization: "Bearer forged",
				"x-real-ip": "4.4.4.4",
			};
			const call = () =>
				guard.canActivate(createContext("/memos", headers).context);

			expect(await call()).toBe(true);
			expect(await call()).toBe(true);
			expect((await catchError(call))?.getStatus()).toBe(429);
		},
	);

	it("토큰 확인이 예상 밖으로 실패하면 삼키지 않고 던진다", async () => {
		const { guard } = createGuard({}, async () => {
			throw new Error("boom");
		});

		await expect(
			guard.canActivate(
				createContext("/memos", { authorization: "Bearer x" }).context,
			),
		).rejects.toThrow("boom");
	});

	it("제외 경로는 한도 없이 통과하고 토큰도 확인하지 않는다", async () => {
		const { guard, verifier } = createGuard({
			RATE_LIMIT_IP_PER_MINUTE: 1,
			RATE_LIMIT_USER_PER_MINUTE: 1,
		});

		for (const path of [
			"/health",
			"/webhooks/feedback",
			"/jobs/weekly-memo-report",
			"/weekly-report/click",
			"/weekly-report/unsubscribe",
			"/blog-catalog/ingest",
		]) {
			for (let index = 0; index < 5; index += 1) {
				expect(
					await guard.canActivate(
						createContext(path, { authorization: "Bearer a" }).context,
					),
				).toBe(true);
			}
		}

		expect(verifier.verify).not.toHaveBeenCalled();
	});

	it("환경 변수로 한도를 덮어쓸 수 있다", async () => {
		const { guard } = createGuard({ RATE_LIMIT_IP_PER_MINUTE: 2 });
		const call = () =>
			guard.canActivate(
				createContext("/x", { "x-real-ip": "5.5.5.5" }).context,
			);

		await call();
		await call();

		expect((await catchError(call))?.getStatus()).toBe(429);
	});
});
