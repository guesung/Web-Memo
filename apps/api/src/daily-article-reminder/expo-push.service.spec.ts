import { ExpoPushService } from "./expo-push.service.js";

const PAYLOAD = { title: "제목", body: "본문", data: { url: "https://x" } };
const TOKENS = [{ token: "t1" }, { token: "t2" }];

const stubFetch = (response: Response | Error) => {
	const fetchMock = vi.fn(async (_url: string, _init: { body: string }) => {
		if (response instanceof Error) {
			throw response;
		}

		return response;
	});

	vi.stubGlobal("fetch", fetchMock);

	return fetchMock;
};

describe("ExpoPushService", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("토큰마다 메시지를 만들어 한 번에 보낸다", async () => {
		const fetchMock = stubFetch(
			Response.json({ data: [{ status: "ok" }, { status: "ok" }] }),
		);

		const result = await new ExpoPushService().send(TOKENS, PAYLOAD);

		expect(result).toEqual({ isSent: true, deadTokens: [] });
		expect(fetchMock.mock.calls[0]?.[0]).toBe(
			"https://exp.host/--/api/v2/push/send",
		);
		expect(JSON.parse(fetchMock.mock.calls[0]?.[1].body ?? "[]")).toEqual([
			{ to: "t1", ...PAYLOAD },
			{ to: "t2", ...PAYLOAD },
		]);
	});

	it("하나라도 성공하면 isSent, DeviceNotRegistered 토큰은 deadTokens로 돌려준다", async () => {
		stubFetch(
			Response.json({
				data: [
					{ status: "error", details: { error: "DeviceNotRegistered" } },
					{ status: "ok" },
				],
			}),
		);

		await expect(new ExpoPushService().send(TOKENS, PAYLOAD)).resolves.toEqual({
			isSent: true,
			deadTokens: ["t1"],
		});
	});

	it("전부 실패하면 isSent false", async () => {
		stubFetch(
			Response.json({ data: [{ status: "error" }, { status: "error" }] }),
		);

		await expect(new ExpoPushService().send(TOKENS, PAYLOAD)).resolves.toEqual({
			isSent: false,
			deadTokens: [],
		});
	});

	it("HTTP 오류와 네트워크 오류는 던지지 않고 isSent false로 돌려준다", async () => {
		stubFetch(new Response("bad", { status: 500 }));
		await expect(
			new ExpoPushService().send(TOKENS, PAYLOAD),
		).resolves.toMatchObject({
			isSent: false,
		});

		stubFetch(new Error("timeout"));
		await expect(
			new ExpoPushService().send(TOKENS, PAYLOAD),
		).resolves.toMatchObject({
			isSent: false,
		});
	});
});
