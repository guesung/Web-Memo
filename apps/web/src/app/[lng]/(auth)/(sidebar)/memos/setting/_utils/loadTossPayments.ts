const TOSS_SDK_URL = "https://js.tosspayments.com/v2/standard";

interface ITossBillingAuthParams {
	method: "CARD";
	successUrl: string;
	failUrl: string;
}

interface ITossPayment {
	requestBillingAuth: (params: ITossBillingAuthParams) => Promise<void>;
}

export interface ITossPayments {
	payment: (params: { customerKey: string }) => ITossPayment;
}

type TTossPaymentsFactory = (clientKey: string) => ITossPayments;

type TWindowWithToss = Window & { TossPayments?: TTossPaymentsFactory };

let sdkPromise: Promise<TTossPaymentsFactory> | null = null;

const loadSdk = (): Promise<TTossPaymentsFactory> =>
	new Promise((resolve, reject) => {
		const existing = (window as TWindowWithToss).TossPayments;
		if (existing) {
			resolve(existing);
			return;
		}

		const script = document.createElement("script");
		script.src = TOSS_SDK_URL;
		script.async = true;
		script.onload = () => {
			const factory = (window as TWindowWithToss).TossPayments;
			if (factory) resolve(factory);
			else reject(new Error("TOSS_SDK_UNAVAILABLE"));
		};
		script.onerror = () => reject(new Error("TOSS_SDK_LOAD_FAILED"));
		document.head.appendChild(script);
	});

/**
 * 토스페이먼츠 v2 결제 SDK를 공식 스크립트로 불러와 clientKey로 초기화한다.
 * @description 패키지 의존성을 들이지 않고 결제창이 필요한 순간에만 스크립트를 받는다.
 * 실패한 로드는 캐시하지 않아 다음 시도에서 다시 받는다.
 */
export const loadTossPayments = async (
	clientKey: string,
): Promise<ITossPayments> => {
	sdkPromise ??= loadSdk();
	try {
		return (await sdkPromise)(clientKey);
	} catch (error) {
		sdkPromise = null;
		throw error;
	}
};

/** 사용자가 결제창을 닫아 SDK가 거절한 경우인지 */
export const isTossUserCancel = (error: unknown): boolean =>
	typeof error === "object" &&
	error !== null &&
	"code" in error &&
	(error as { code: unknown }).code === "USER_CANCEL";
