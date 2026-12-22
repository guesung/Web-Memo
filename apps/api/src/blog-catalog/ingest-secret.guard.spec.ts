import type { ExecutionContext } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import type { Env } from "../config/env.validation.js";
import {
	INGEST_SECRET_HEADER,
	IngestSecretGuard,
	isSecretMatch,
} from "./ingest-secret.guard.js";

const SECRET = "s".repeat(40);

const createGuard = (expected: string | undefined) =>
	new IngestSecretGuard({
		get: () => expected,
	} as unknown as ConfigService<Env, true>);

const contextWith = (provided: string | undefined) =>
	({
		switchToHttp: () => ({
			getRequest: () => ({
				header: (name: string) =>
					name === INGEST_SECRET_HEADER ? provided : undefined,
			}),
		}),
	}) as unknown as ExecutionContext;

const statusOf = (run: () => unknown) => {
	try {
		run();
	} catch (error) {
		return error as { getStatus: () => number; getResponse: () => unknown };
	}

	return null;
};

describe("isSecretMatch", () => {
	it("같은 값만 통과한다", () => {
		expect(isSecretMatch(SECRET, SECRET)).toBe(true);
		expect(isSecretMatch(`${SECRET}x`, SECRET)).toBe(false);
		expect(isSecretMatch(SECRET.slice(1), SECRET)).toBe(false);
		expect(isSecretMatch("", SECRET)).toBe(false);
		expect(isSecretMatch(undefined, SECRET)).toBe(false);
	});
});

describe("IngestSecretGuard", () => {
	it("맞는 secret이면 통과한다", () => {
		expect(createGuard(SECRET).canActivate(contextWith(SECRET))).toBe(true);
	});

	it("secret이 없거나 틀리면 401(unauthorized)이다", () => {
		for (const provided of [undefined, "x".repeat(40)]) {
			const error = statusOf(() =>
				createGuard(SECRET).canActivate(contextWith(provided)),
			);

			expect(error?.getStatus()).toBe(401);
			expect(error?.getResponse()).toMatchObject({ code: "unauthorized" });
		}
	});

	it.each([undefined, "", "short"])(
		"서버 secret이 %j이면 503(not_configured)이고 값이 응답에 없다",
		(expected) => {
			const error = statusOf(() =>
				createGuard(expected).canActivate(contextWith(expected ?? "")),
			);

			expect(error?.getStatus()).toBe(503);
			expect(error?.getResponse()).toMatchObject({ code: "not_configured" });
			expect(JSON.stringify(error?.getResponse())).not.toContain("short");
		},
	);
});
