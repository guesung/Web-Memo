import { readServerEnv, requireServerEnv } from "@src/utils/serverEnv";
import { TOSS_PAYMENTS_API_URL, TOSS_REQUEST_TIMEOUT_MS } from "./config";

/** 토스 빌링키 발급 결과입니다. */
export interface IFTossBillingAuthorization {
	billingKey: string;
	customerKey: string;
	cardCompany?: string;
	cardNumber?: string;
}

/** 토스 결제 취소(환불) 내역입니다. */
export interface IFTossCancel {
	cancelAmount: number;
	canceledAt?: string;
}

/** 토스 결제 객체에서 서버가 쓰는 필드입니다. */
export interface IFTossPayment {
	paymentKey: string;
	orderId: string;
	status: string;
	approvedAt?: string;
	totalAmount?: number;
	balanceAmount?: number;
	currency?: string;
	cancels?: IFTossCancel[] | null;
	card?: { number?: string; issuerCode?: string } | null;
	[key: string]: unknown;
}

/** 토스 API 오류입니다. 청구 요청인지 여부로 명확한 거절과 결과 불명을 가릅니다. */
export class TossApiError extends Error {
	constructor(
		message: string,
		readonly httpStatus: number | null,
		readonly code: string | null,
		readonly isChargeRequest: boolean,
	) {
		super(message);
		this.name = "TossApiError";
	}
}

const getAuthorizationHeader = (): string =>
	`Basic ${Buffer.from(`${requireServerEnv("TOSS_PAYMENTS_SECRET_KEY")}:`).toString("base64")}`;

const callToss = async <T>(input: {
	path: string;
	method: "GET" | "POST";
	body?: Record<string, unknown>;
	idempotencyKey?: string;
	isChargeRequest: boolean;
}): Promise<T> => {
	let response: Response;

	try {
		response = await fetch(`${TOSS_PAYMENTS_API_URL}${input.path}`, {
			method: input.method,
			headers: {
				Authorization: getAuthorizationHeader(),
				"Content-Type": "application/json",
				...(input.idempotencyKey
					? { "Idempotency-Key": input.idempotencyKey }
					: {}),
			},
			body: input.body ? JSON.stringify(input.body) : undefined,
			signal: AbortSignal.timeout(TOSS_REQUEST_TIMEOUT_MS),
		});
	} catch (error) {
		// 타임아웃·네트워크 오류: 토스가 처리했는지 알 수 없다.
		throw new TossApiError(
			error instanceof Error ? error.message : "TOSS_NETWORK_ERROR",
			null,
			null,
			input.isChargeRequest,
		);
	}

	let responseBody: (T & { code?: string; message?: string }) | null = null;

	try {
		responseBody = (await response.json()) as T & {
			code?: string;
			message?: string;
		};
	} catch {
		responseBody = null;
	}

	if (!response.ok || !responseBody) {
		throw new TossApiError(
			`TOSS_${responseBody?.code ?? "REQUEST_FAILED"}`,
			response.status,
			responseBody?.code ?? null,
			input.isChargeRequest,
		);
	}

	return responseBody;
};

/** 결제창 인증키(authKey)를 빌링키로 교환합니다. */
export const issueTossBillingKey = (input: {
	authKey: string;
	customerKey: string;
}): Promise<IFTossBillingAuthorization> =>
	callToss({
		path: "/billing/authorizations/issue",
		method: "POST",
		body: input,
		isChargeRequest: false,
	});

/** 저장된 빌링키로 자동결제를 승인합니다. 주문 ID를 멱등 키로 씁니다. */
export const chargeTossBillingKey = (input: {
	billingKey: string;
	customerKey: string;
	amount: number;
	orderId: string;
	orderName: string;
}): Promise<IFTossPayment> => {
	const { billingKey, ...body } = input;

	return callToss({
		path: `/billing/${encodeURIComponent(billingKey)}`,
		method: "POST",
		body: { ...body, currency: "KRW" },
		idempotencyKey: input.orderId,
		isChargeRequest: true,
	});
};

/** 주문 ID로 결제를 조회합니다. 재조정·웹훅 검증의 기준입니다. */
export const getTossPaymentByOrderId = (
	orderId: string,
): Promise<IFTossPayment> =>
	callToss({
		path: `/payments/orders/${encodeURIComponent(orderId)}`,
		method: "GET",
		isChargeRequest: false,
	});

/** 토스 결제창에 넘기는 공개용 클라이언트 키입니다. 없으면 undefined입니다. */
export const getTossClientKey = (): string | undefined =>
	readServerEnv("TOSS_PAYMENTS_CLIENT_KEY");

/** 네트워크·타임아웃·서버·충돌·속도 제한과 구별되는, 청구가 명확히 거절된 응답인지 확인합니다. */
export const isDefinitiveTossRejection = (error: unknown): boolean => {
	if (!(error instanceof TossApiError) || !error.isChargeRequest) {
		return false;
	}

	const status = error.httpStatus;

	return (
		status !== null &&
		status >= 400 &&
		status < 500 &&
		![408, 409, 429].includes(status)
	);
};

/** 조회 API가 해당 주문의 부재를 명시적으로 확인했는지 판별합니다. */
export const isTossOrderNotFound = (error: unknown): boolean =>
	error instanceof TossApiError &&
	error.httpStatus === 404 &&
	error.code === "NOT_FOUND_PAYMENT";

/** 승인 응답이 우리가 낸 주문·금액·상태와 일치하는지 대조합니다. */
export const isPaymentConfirmed = (
	payment: IFTossPayment,
	expected: { orderId: string; amountKrw: number },
): boolean =>
	payment.status === "DONE" &&
	payment.orderId === expected.orderId &&
	payment.totalAmount === expected.amountKrw &&
	(payment.currency === undefined || payment.currency === "KRW");

/** 전액 환불(취소)된 결제인지 판별합니다. 부분 환불은 false입니다. */
export const isFullyRefunded = (payment: IFTossPayment): boolean =>
	payment.status === "CANCELED" ||
	(payment.balanceAmount === 0 && (payment.cancels?.length ?? 0) > 0);

/** 일부만 환불된 결제인지 판별합니다. */
export const isPartiallyRefunded = (payment: IFTossPayment): boolean =>
	!isFullyRefunded(payment) &&
	(payment.status === "PARTIAL_CANCELED" || (payment.cancels?.length ?? 0) > 0);
