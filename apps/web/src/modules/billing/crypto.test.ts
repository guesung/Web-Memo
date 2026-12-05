import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	createBillingSession,
	decryptBillingKey,
	encryptBillingKey,
	verifyBillingSession,
} from "./crypto";

beforeEach(() => {
	vi.stubEnv(
		"BILLING_KEY_ENCRYPTION_KEY",
		Buffer.alloc(32, 7).toString("base64"),
	);
	vi.stubEnv("BILLING_SESSION_SECRET", "test-session-secret");
});
afterEach(() => vi.unstubAllEnvs());

describe("빌링키 암호화", () => {
	it("암호화한 값은 복호화로 되돌아오고 평문을 담지 않는다", () => {
		const ciphertext = encryptBillingKey("billing-key-123");

		expect(ciphertext).not.toContain("billing-key-123");
		expect(decryptBillingKey(ciphertext)).toBe("billing-key-123");
	});

	it("변조하면 복호화가 실패한다", () => {
		const [iv, tag, body] = encryptBillingKey("k").split(".");

		expect(() =>
			decryptBillingKey(
				[iv, tag, Buffer.from("x").toString("base64")].join("."),
			),
		).toThrow();
		expect(() => decryptBillingKey(`${iv}.${tag}`)).toThrow();
		expect(body).toBeTruthy();
	});

	it("키 길이가 32바이트가 아니면 거부한다", () => {
		vi.stubEnv(
			"BILLING_KEY_ENCRYPTION_KEY",
			Buffer.alloc(8).toString("base64"),
		);
		expect(() => encryptBillingKey("k")).toThrow();
	});
});

describe("결제 세션", () => {
	const base = {
		userId: "user-1",
		customerKey: "webmemo_x",
		priceVersion: "p",
		consentVersion: "c",
	};

	it("발급한 세션은 같은 계정·state로 검증된다", () => {
		const session = createBillingSession(base);
		const result = verifyBillingSession({
			sessionId: session.sessionId,
			state: session.state,
			userId: "user-1",
		});

		expect(result.ok && result.payload.customerKey).toBe("webmemo_x");
		expect(result.ok && result.isExpired).toBe(false);
	});

	it("다른 계정·틀린 state·변조된 세션은 거부한다", () => {
		const session = createBillingSession(base);

		expect(
			verifyBillingSession({
				sessionId: session.sessionId,
				state: session.state,
				userId: "user-2",
			}).ok,
		).toBe(false);
		expect(
			verifyBillingSession({
				sessionId: session.sessionId,
				state: "wrong",
				userId: "user-1",
			}).ok,
		).toBe(false);
		const [body, signature] = session.sessionId.split(".");
		const forged = `${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), userId: "user-2" })).toString("base64url")}.${signature}`;

		expect(
			verifyBillingSession({
				sessionId: forged,
				state: session.state,
				userId: "user-2",
			}).ok,
		).toBe(false);
		expect(
			verifyBillingSession({
				sessionId: "garbage",
				state: session.state,
				userId: "user-1",
			}).ok,
		).toBe(false);
	});

	it("만료는 검증 실패가 아니라 isExpired로 알린다(이미 만든 청구의 재시도를 위해)", () => {
		const session = createBillingSession({ ...base, now: 0 });
		const result = verifyBillingSession({
			sessionId: session.sessionId,
			state: session.state,
			userId: "user-1",
			now: 31 * 60 * 1000,
		});

		expect(result.ok && result.isExpired).toBe(true);
	});

	it("세션마다 nonce가 달라 첫 청구 멱등 키가 겹치지 않는다", () => {
		const a = createBillingSession(base);
		const b = createBillingSession(base);

		expect(a.sessionId).not.toBe(b.sessionId);
	});
});
