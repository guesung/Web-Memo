import type { KakaoApiClient, KakaoUser } from "./kakao-api.client.js";
import { KakaoAuthError } from "./kakao-auth.error.js";
import { KakaoAuthService } from "./kakao-auth.service.js";
import {
	type CreateUserInput,
	type SupabaseAdminClient,
	SupabaseAdminError,
} from "./supabase-admin.client.js";

const KAKAO_USER: KakaoUser = {
	id: 1234567890,
	properties: { nickname: "규성", profile_image: "https://img.test/p.png" },
	kakao_account: { email: "user@example.com" },
};

const createService = (kakaoUser: KakaoUser = KAKAO_USER) => {
	const kakao = { fetchUser: vi.fn(async () => kakaoUser) };
	const admin = {
		isConfigured: true,
		generateMagicLinkToken: vi.fn(async () => "hashed-token"),
		createUser: vi.fn(async (_input: CreateUserInput) => undefined),
	};
	const service = new KakaoAuthService(
		kakao as unknown as KakaoApiClient,
		admin as unknown as SupabaseAdminClient,
	);

	return { service, kakao, admin };
};

describe("KakaoAuthService", () => {
	it("기존 사용자는 만들지 않고 토큰만 발급한다", async () => {
		const { service, kakao, admin } = createService();

		await expect(service.login("kakao-token")).resolves.toEqual({
			email: "user@example.com",
			token: "hashed-token",
		});
		expect(kakao.fetchUser).toHaveBeenCalledWith("kakao-token");
		expect(admin.createUser).not.toHaveBeenCalled();
	});

	it("카카오 토큰 검증 실패(401)는 그대로 던지고 Supabase를 부르지 않는다", async () => {
		const { service, kakao, admin } = createService();

		kakao.fetchUser.mockRejectedValue(
			new KakaoAuthError(401, "Invalid Kakao token"),
		);

		await expect(service.login("bad")).rejects.toMatchObject({
			status: 401,
			message: "Invalid Kakao token",
		});
		expect(admin.generateMagicLinkToken).not.toHaveBeenCalled();
	});

	it("카카오 계정에 이메일이 없으면 400이다", async () => {
		const { service, admin } = createService({ id: 1, kakao_account: {} });

		await expect(service.login("t")).rejects.toMatchObject({
			status: 400,
			message: "Email not available from Kakao account",
		});
		expect(admin.generateMagicLinkToken).not.toHaveBeenCalled();
	});

	it("발급이 실패하면 프로필과 함께 사용자를 만든 뒤 다시 발급한다", async () => {
		const { service, admin } = createService();

		admin.generateMagicLinkToken
			.mockRejectedValueOnce(new SupabaseAdminError("User not found"))
			.mockResolvedValueOnce("second-token");

		await expect(service.login("t")).resolves.toEqual({
			email: "user@example.com",
			token: "second-token",
		});
		expect(admin.createUser).toHaveBeenCalledWith({
			email: "user@example.com",
			metadata: {
				name: "규성",
				avatar_url: "https://img.test/p.png",
				provider: "kakao",
				kakao_id: "1234567890",
			},
		});
	});

	it("properties가 없으면 kakao_account.profile의 닉네임·사진을 쓴다", async () => {
		const { service, admin } = createService({
			id: 7,
			kakao_account: {
				email: "a@example.com",
				profile: {
					nickname: "닉",
					profile_image_url: "https://img.test/a.png",
				},
			},
		});

		admin.generateMagicLinkToken
			.mockRejectedValueOnce(new SupabaseAdminError("nope"))
			.mockResolvedValueOnce("t2");
		await service.login("t");

		expect(admin.createUser.mock.calls[0]?.[0]).toMatchObject({
			metadata: { name: "닉", avatar_url: "https://img.test/a.png" },
		});
	});

	it("사용자 생성이 실패하면 그 문구로 500이다", async () => {
		const { service, admin } = createService();

		admin.generateMagicLinkToken.mockRejectedValue(new SupabaseAdminError("x"));
		admin.createUser.mockRejectedValue(
			new SupabaseAdminError("Database error creating new user"),
		);

		await expect(service.login("t")).rejects.toMatchObject({
			status: 500,
			message: "Database error creating new user",
		});
	});

	it("생성 뒤 재발급이 실패해도 500이다", async () => {
		const { service, admin } = createService();

		admin.generateMagicLinkToken.mockRejectedValue(
			new SupabaseAdminError("Failed to generate auth link"),
		);

		await expect(service.login("t")).rejects.toMatchObject({
			status: 500,
			message: "Failed to generate auth link",
		});
		expect(admin.generateMagicLinkToken).toHaveBeenCalledTimes(2);
	});
});
