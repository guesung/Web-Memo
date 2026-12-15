import { CONFIG } from "@web-memo/env";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ init: vi.fn() }));

vi.mock("@web-memo/env", () => ({
	CONFIG: { buildEnv: "production" },
}));
vi.mock("@web-memo/shared/constants", () => ({
	SENTRY: { dsnWeb: "https://public@example.com/1" },
}));
vi.mock("@sentry/nextjs", () => ({
	init: mocks.init,
	captureRouterTransitionStart: vi.fn(),
}));
vi.mock("@src/modules/observability/client", () => ({
	initializeMemoObservability: vi.fn(),
	startMemoNavigation: vi.fn(),
}));

beforeEach(() => {
	vi.resetModules();
	mocks.init.mockClear();
});

describe.each<{ environment: typeof CONFIG.buildEnv; enabled: boolean }>([
	{ environment: "staging", enabled: true },
	{ environment: "production", enabled: true },
	{ environment: "development", enabled: false },
])("웹 Sentry $environment 환경", ({ environment, enabled }) => {
	beforeEach(() => {
		CONFIG.buildEnv = environment;
	});

	it("서버·Edge 공통 옵션에 빌드 환경과 보고 여부를 설정한다", async () => {
		const { SENTRY_COMMON_OPTIONS } = await import("../sentry.common.config");

		expect(SENTRY_COMMON_OPTIONS).toMatchObject({ environment, enabled });
	});

	it("브라우저 초기화에 빌드 환경과 보고 여부를 전달한다", async () => {
		await import("../instrumentation-client");

		expect(mocks.init).toHaveBeenCalledWith(
			expect.objectContaining({ environment, enabled }),
		);
	});
});
