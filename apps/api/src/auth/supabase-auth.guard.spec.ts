import {
	type ExecutionContext,
	ServiceUnavailableException,
	UnauthorizedException,
} from "@nestjs/common";
import { AuthUnavailableError, TokenRejectedError } from "./auth-user.js";
import { AUTH_USER_KEY, SupabaseAuthGuard } from "./supabase-auth.guard.js";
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

describe("SupabaseAuthGuard", () => {
	const verify = vi.fn();
	const guard = new SupabaseAuthGuard({
		verify,
	} as unknown as SupabaseTokenVerifier);

	beforeEach(() => {
		verify.mockReset();
	});

	it("유효한 토큰이면 통과시키고 요청에 사용자를 붙인다", async () => {
		verify.mockResolvedValue(USER);
		const { context, request } = createContext("Bearer abc.def.ghi");

		await expect(guard.canActivate(context)).resolves.toBe(true);
		expect(verify).toHaveBeenCalledWith("abc.def.ghi");
		expect(request[AUTH_USER_KEY]).toEqual(USER);
	});

	it("Bearer 스킴은 대소문자를 가리지 않는다", async () => {
		verify.mockResolvedValue(USER);

		await expect(
			guard.canActivate(createContext("bearer abc").context),
		).resolves.toBe(true);
	});

	it.each([
		undefined,
		"",
		"Bearer",
		"Bearer ",
		"Basic abc",
		"abc",
		"Bearer a b",
	])("헤더가 %j이면 확인 없이 401", async (header) => {
		await expect(
			guard.canActivate(createContext(header).context),
		).rejects.toMatchObject({
			status: 401,
			response: { error: "unauthorized" },
		});
		expect(verify).not.toHaveBeenCalled();
	});

	it("토큰이 거절되면 401", async () => {
		verify.mockRejectedValue(new TokenRejectedError("401"));

		await expect(
			guard.canActivate(createContext("Bearer x").context),
		).rejects.toBeInstanceOf(UnauthorizedException);
	});

	it("확인할 수 없으면 503(거절로 바꾸지 않는다)", async () => {
		verify.mockRejectedValue(new AuthUnavailableError("down"));

		await expect(
			guard.canActivate(createContext("Bearer x").context),
		).rejects.toMatchObject({
			response: { error: "auth_unavailable" },
		});
		await expect(
			guard.canActivate(createContext("Bearer x").context),
		).rejects.toBeInstanceOf(ServiceUnavailableException);
	});

	it("예상 못 한 에러는 삼키지 않고 그대로 던진다", async () => {
		verify.mockRejectedValue(new Error("bug"));

		await expect(
			guard.canActivate(createContext("Bearer x").context),
		).rejects.toThrow("bug");
	});
});
