import { describe, expect, it, vi } from "vitest";
import { QUERY_KEY } from "../../constants";
import { tabQueryOptions } from "./tabQueryOptions";

vi.mock("../../utils/extension", () => ({ Tab: { get: vi.fn() } }));

describe("tabQueryOptions", () => {
	it("queryKey가 QUERY_KEY.tab()과 같고 오프라인에서도 조회한다", () => {
		const options = tabQueryOptions();

		expect(options.queryKey).toEqual(QUERY_KEY.tab());
		expect(options.networkMode).toBe("always");
	});
});
