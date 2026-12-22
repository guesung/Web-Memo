import { type ExecutionContext, UnauthorizedException } from "@nestjs/common";
import { TokenRejectedError } from "./auth-user.js";
import { OptionalSupabaseAuthGuard } from "./optional-supabase-auth.guard.js";
import { AUTH_USER_KEY } from "./supabase-auth.guard.js";
import type { SupabaseTokenVerifier } from "./supabase-token-verifier.service.js";

const USER = { id: "11111111-2222-4333-8444-555555555555", email: "a@b.co" };

const createContext = (authorization?: string) => {
	const request: Record<string, unknown> = {
		header: (name: string) =>
			name.toLowerCase() === "authorization" ? authorization : undefined,
	};
	const context = {
		switchToHttp: () => ({ getRequest: () => request }),
	} as unknown as ExecutionContext;

	return { context, request };
};

describe("OptionalSupabaseAuthGuard", () => {
	const verify = vi.fn();
	const guard = new OptionalSupabaseAuthGuard({
		verify,
	} as unknown as SupabaseTokenVerifier);

	beforeEach(() => {
		verify.mockReset();
	});

	it("헤더가 없으면 인증 서버를 부르지 않고 익명으로 통과시킨다", async () => {
		const { context, request } = createContext();

		await expect(guard.canActivate(context)).resolves.toBe(true);
		expect(verify).not.toHaveBeenCalled();
		expect(request[AUTH_USER_KEY]).toBeUndefined();
	});

	it("유효한 토큰이면 사용자를 붙인다", async () => {
		verify.mockResolvedValue(USER);
		const { context, request } = createContext("Bearer abc");

		await expect(guard.canActivate(context)).resolves.toBe(true);
		expect(request[AUTH_USER_KEY]).toEqual(USER);
	});

	it("거절된 토큰은 익명으로 낮추지 않고 401", async () => {
		verify.mockRejectedValue(new TokenRejectedError());

		await expect(
			guard.canActivate(createContext("Bearer expired").context),
		).rejects.toBeInstanceOf(UnauthorizedException);
	});

	it("형식이 틀린 헤더(빈 값·Bearer 아님)도 401", async () => {
		for (const header of ["", "Basic abc"]) {
			await expect(
				guard.canActivate(createContext(header).context),
			).rejects.toBeInstanceOf(UnauthorizedException);
		}

		expect(verify).not.toHaveBeenCalled();
	});
});
