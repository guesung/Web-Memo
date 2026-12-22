import { KakaoApiClient } from "./kakao-api.client.js";

describe("KakaoApiClient", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("access token으로 사용자 정보를 가져온다", async () => {
		const fetchMock = vi.fn(
			async () => new Response(JSON.stringify({ id: 1 }), { status: 200 }),
		);

		vi.stubGlobal("fetch", fetchMock);

		await expect(new KakaoApiClient().fetchUser("tok")).resolves.toEqual({
			id: 1,
		});

		const [url, init] = fetchMock.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];

		expect(url).toBe("https://kapi.kakao.com/v2/user/me");
		expect(init.headers).toEqual({ Authorization: "Bearer tok" });
	});

	it("카카오가 거절하면 401(Invalid Kakao token)이다", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response("{}", { status: 401 })),
		);

		await expect(new KakaoApiClient().fetchUser("bad")).rejects.toMatchObject({
			status: 401,
			message: "Invalid Kakao token",
		});
	});
});
