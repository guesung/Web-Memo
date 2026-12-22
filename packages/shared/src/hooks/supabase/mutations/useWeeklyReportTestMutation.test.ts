import { FunctionsHttpError } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { API_SERVER } from "../../../constants";
import {
	sendWeeklyReportTest,
	WeeklyReportTestError,
} from "./useWeeklyReportTestMutation";

// 훅의 쿼리 배럴이 env 설정을 읽어 오므로, 클라이언트를 직접 넘기는 이 테스트에서는 비운다.
vi.mock("../queries", () => ({
	supabaseClientQueryOptions: () => ({ queryKey: ["supabaseClient"] }),
}));

const createClient = (invoke = vi.fn()) =>
	({
		auth: {
			getSession: vi.fn(async () => ({
				data: { session: { access_token: "token-1" } },
			})),
		},
		functions: { invoke },
	}) as never;

const mockFetch = (status: number, body: unknown) => {
	const fetchMock = vi.fn(
		async () => new Response(JSON.stringify(body), { status }),
	);
	vi.stubGlobal("fetch", fetchMock);
	return fetchMock;
};

afterEach(() => {
	API_SERVER.dataApi.weeklyReportTest = false;
	vi.unstubAllGlobals();
});

describe("sendWeeklyReportTest 플래그 꺼짐(Edge Function)", () => {
	it("Edge Function으로 보내고 API는 부르지 않는다", async () => {
		const fetchMock = mockFetch(200, {});
		const invoke = vi.fn(async () => ({
			data: { email: "a@b.com" },
			error: null,
		}));

		const result = await sendWeeklyReportTest(createClient(invoke));

		expect(result).toEqual({ email: "a@b.com" });
		expect(invoke).toHaveBeenCalledWith("weekly-memo-report", {
			body: { mode: "test" },
		});
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("429는 rate_limited로 구분한다", async () => {
		const error = new FunctionsHttpError(new Response(null, { status: 429 }));
		const invoke = vi.fn(async () => ({ data: null, error }));

		await expect(
			sendWeeklyReportTest(createClient(invoke)),
		).rejects.toMatchObject({ reason: "rate_limited" });
	});
});

describe("sendWeeklyReportTest 플래그 켜짐(API)", () => {
	it("POST /weekly-report/test-send로 보내고 발송 주소를 돌려준다", async () => {
		API_SERVER.dataApi.weeklyReportTest = true;
		const fetchMock = mockFetch(200, { status: "ok", email: "a@b.com" });
		const invoke = vi.fn();

		const result = await sendWeeklyReportTest(createClient(invoke));

		expect(result).toEqual({ email: "a@b.com" });
		expect(fetchMock).toHaveBeenCalledWith(
			`${API_SERVER.url}/weekly-report/test-send`,
			expect.objectContaining({ method: "POST", body: "{}" }),
		);
		expect(invoke).not.toHaveBeenCalled();
	});

	it("429 rate_limited는 rate_limited 사유로 던진다", async () => {
		API_SERVER.dataApi.weeklyReportTest = true;
		mockFetch(429, { error: "rate_limited" });

		const error = await sendWeeklyReportTest(createClient()).catch(
			(caught) => caught,
		);

		expect(error).toBeInstanceOf(WeeklyReportTestError);
		expect(error.reason).toBe("rate_limited");
	});

	it.each([
		[404, "no_resurface_memos"],
		[502, "send_failed"],
		[503, "mail_not_configured"],
		[500, "internal_error"],
	])("%i %s는 failed 사유로 던진다", async (status, code) => {
		API_SERVER.dataApi.weeklyReportTest = true;
		mockFetch(status, { error: code });

		await expect(sendWeeklyReportTest(createClient())).rejects.toMatchObject({
			reason: "failed",
		});
	});
});
