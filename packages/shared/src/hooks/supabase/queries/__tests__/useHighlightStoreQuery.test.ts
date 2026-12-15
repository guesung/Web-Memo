import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QUERY_KEY } from "../../../../constants";
import { HighlightService, LocalHighlightService } from "../../../../utils";
import { SupabaseSessionRequiredError } from "../../../../utils/extension";
import { highlightStoreQueryOptions } from "../useHighlightStoreQuery";

const { isExtension } = vi.hoisted(() => ({ isExtension: vi.fn() }));

vi.mock("@web-memo/env", () => ({
	CONFIG: { webUrl: "https://webmemo.example", buildEnv: "development" },
}));
vi.mock("../../../../modules/chrome-storage", () => ({
	ChromeSyncStorage: {},
}));
vi.mock("../../../../utils/Environment", async (importOriginal) => ({
	...(await importOriginal<typeof import("../../../../utils/Environment")>()),
	isExtension,
}));

const run = (queryClient: QueryClient) =>
	(
		highlightStoreQueryOptions(queryClient)
			.queryFn as unknown as () => Promise<unknown>
	)();

describe("하이라이트 저장소 선택", () => {
	beforeEach(() => {
		isExtension.mockReturnValue(true);
	});

	it("세션이 있으면 서버 저장소를 쓴다", async () => {
		const queryClient = new QueryClient();
		queryClient.setQueryData(QUERY_KEY.supabaseClient(), {});

		expect(await run(queryClient)).toBeInstanceOf(HighlightService);
	});

	it("로그인했다가 세션이 사라지면 캐시에 남은 클라이언트 대신 기기 저장소를 쓴다", async () => {
		const queryClient = new QueryClient();
		const queryKey = QUERY_KEY.supabaseClient();
		queryClient.setQueryData(queryKey, {});
		// 로그아웃 신호로 다시 가져온 클라이언트 조회가 실패해도 직전 값은 캐시에 남는다.
		await queryClient
			.fetchQuery({
				queryKey,
				queryFn: () => {
					throw new SupabaseSessionRequiredError("로그인을 먼저 해주세요");
				},
				retry: false,
			})
			.catch(() => {});

		expect(await run(queryClient)).toBeInstanceOf(LocalHighlightService);
	});
});
