import {
	type ExecutionContext,
	ForbiddenException,
	InternalServerErrorException,
} from "@nestjs/common";
import { AUTH_USER_KEY } from "../auth/supabase-auth.guard.js";
import { AdminGuard } from "./admin.guard.js";
import type { AdminStore } from "./admin.store.js";

const USER = { id: "11111111-2222-4333-8444-555555555555", email: "a@b.co" };

const createContext = (user?: typeof USER) => {
	const request = { [AUTH_USER_KEY]: user };

	return {
		switchToHttp: () => ({ getRequest: () => request }),
	} as unknown as ExecutionContext;
};

describe("AdminGuard", () => {
	const isAdmin = vi.fn();
	const guard = new AdminGuard({ isAdmin } as unknown as AdminStore);

	beforeEach(() => {
		isAdmin.mockReset();
	});

	it("관리자면 통과시키고 토큰의 사용자로 판정한다", async () => {
		isAdmin.mockResolvedValue(true);

		await expect(guard.canActivate(createContext(USER))).resolves.toBe(true);
		expect(isAdmin).toHaveBeenCalledWith(USER.id);
	});

	it("관리자가 아니면 403 forbidden이다", async () => {
		isAdmin.mockResolvedValue(false);

		const error = await guard.canActivate(createContext(USER)).catch((e) => e);

		expect(error).toBeInstanceOf(ForbiddenException);
		expect(error.getResponse()).toEqual({ error: "forbidden" });
	});

	it("판정에 실패하면 관리자 아님이 아니라 500이다", async () => {
		isAdmin.mockRejectedValue(new Error("db down"));

		await expect(guard.canActivate(createContext(USER))).rejects.toBeInstanceOf(
			InternalServerErrorException,
		);
	});

	it("SupabaseAuthGuard가 앞에 없으면(사용자가 없으면) 설정 실수로 던진다", async () => {
		await expect(guard.canActivate(createContext())).rejects.toThrow(
			"SupabaseAuthGuard 뒤",
		);
		expect(isAdmin).not.toHaveBeenCalled();
	});
});
