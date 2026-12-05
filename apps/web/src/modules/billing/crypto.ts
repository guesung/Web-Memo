import {
	createCipheriv,
	createDecipheriv,
	createHmac,
	randomBytes,
	randomUUID,
} from "node:crypto";
import { requireServerEnv } from "@src/utils/serverEnv";
import { safeEqual } from "./auth";
import { BILLING_SESSION_TTL_MS } from "./config";

const ALGORITHM = "aes-256-gcm";

const getEncryptionKey = (): Buffer => {
	const key = Buffer.from(
		requireServerEnv("BILLING_KEY_ENCRYPTION_KEY"),
		"base64",
	);

	if (key.length !== 32) {
		throw new Error("BILLING_KEY_ENCRYPTION_KEY must be 32 bytes in base64");
	}

	return key;
};

/** 빌링키를 AES-256-GCM으로 암호화합니다. 결과는 `iv.tag.ciphertext`(base64)입니다. */
export const encryptBillingKey = (billingKey: string): string => {
	const initializationVector = randomBytes(12);
	const cipher = createCipheriv(
		ALGORITHM,
		getEncryptionKey(),
		initializationVector,
	);
	const encrypted = Buffer.concat([
		cipher.update(billingKey, "utf8"),
		cipher.final(),
	]);

	return [
		initializationVector.toString("base64"),
		cipher.getAuthTag().toString("base64"),
		encrypted.toString("base64"),
	].join(".");
};

/** 서버 비밀 테이블에 저장된 빌링키를 복호화합니다. */
export const decryptBillingKey = (ciphertext: string): string => {
	const [initializationVector, authenticationTag, encrypted] =
		ciphertext.split(".");

	if (!initializationVector || !authenticationTag || !encrypted) {
		throw new Error("Encrypted billing key has an invalid format");
	}

	const decipher = createDecipheriv(
		ALGORITHM,
		getEncryptionKey(),
		Buffer.from(initializationVector, "base64"),
	);
	decipher.setAuthTag(Buffer.from(authenticationTag, "base64"));

	return Buffer.concat([
		decipher.update(Buffer.from(encrypted, "base64")),
		decipher.final(),
	]).toString("utf8");
};

/** 결제 세션이 서명해 담는 값입니다. 계정·고객키·동의 버전이 묶여 있습니다. */
export interface IFBillingSessionPayload {
	/** 세션 소유 사용자 ID */
	userId: string;
	/** 토스 customerKey */
	customerKey: string;
	/** 첫 청구 멱등 키를 만드는 일회성 값 */
	nonce: string;
	priceVersion: string;
	consentVersion: string;
	/** 만료 시각(epoch ms) */
	expiresAt: number;
}

const getSessionSecret = (): string =>
	requireServerEnv("BILLING_SESSION_SECRET");

const signValue = (value: string, purpose: string): string =>
	createHmac("sha256", getSessionSecret())
		.update(`${purpose}:${value}`)
		.digest("base64url");

/** 서명된 일회성 결제 세션 ID를 만듭니다. DB 테이블 없이 계정·만료를 검증할 수 있습니다. */
export const createBillingSession = (input: {
	userId: string;
	customerKey: string;
	priceVersion: string;
	consentVersion: string;
	now?: number;
}): { sessionId: string; state: string; expiresAt: number } => {
	const expiresAt = (input.now ?? Date.now()) + BILLING_SESSION_TTL_MS;
	const payload: IFBillingSessionPayload = {
		userId: input.userId,
		customerKey: input.customerKey,
		nonce: randomUUID(),
		priceVersion: input.priceVersion,
		consentVersion: input.consentVersion,
		expiresAt,
	};
	const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
	const sessionId = `${body}.${signValue(body, "session")}`;

	return { sessionId, state: signValue(sessionId, "state"), expiresAt };
};

/**
 * 세션 ID·state의 서명과 소유 계정을 검증하고 담긴 값을 돌려줍니다.
 * @description 만료는 실패로 막지 않고 `isExpired`로 알립니다. 이미 만들어진 청구의 재시도(같은 세션)는
 * 만료 뒤에도 같은 결과를 돌려줘야 하기 때문입니다. 새 청구는 호출부가 `isExpired`를 보고 막습니다.
 */
export const verifyBillingSession = (input: {
	sessionId: string;
	state: string;
	userId: string;
	now?: number;
}):
	| { ok: true; payload: IFBillingSessionPayload; isExpired: boolean }
	| { ok: false } => {
	const [body, signature, ...rest] = input.sessionId.split(".");

	if (!body || !signature || rest.length > 0) {
		return { ok: false };
	}

	if (
		!safeEqual(signature, signValue(body, "session")) ||
		!safeEqual(input.state, signValue(input.sessionId, "state"))
	) {
		return { ok: false };
	}

	let payload: IFBillingSessionPayload;

	try {
		payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
	} catch {
		return { ok: false };
	}

	if (payload.userId !== input.userId) {
		return { ok: false };
	}

	return {
		ok: true,
		payload,
		isExpired: (input.now ?? Date.now()) > payload.expiresAt,
	};
};
