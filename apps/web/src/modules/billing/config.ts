/** 토스 결제 API 기본 URL입니다. */
export const TOSS_PAYMENTS_API_URL = "https://api.tosspayments.com/v1";

/** 월 구독 가격(원)입니다. 청구 금액은 항상 서버가 이 값으로 정합니다. */
export const SUBSCRIPTION_PRICE_KRW = 500;

/** 가격 버전. 가격·혜택 문구가 바뀌면 올리고, 세션 발급 때 클라이언트가 본 버전과 대조합니다. */
export const PRICE_VERSION = "2026-12";

/** 이용약관·자동결제 동의 버전입니다. */
export const CONSENT_VERSION = "2026-12";

/** 결제 세션(state) 유효 시간입니다. */
export const BILLING_SESSION_TTL_MS = 30 * 60 * 1000;

/** 토스 주문명입니다. */
export const SUBSCRIPTION_ORDER_NAME = "Web Memo 월 구독";

/** 무료 계정의 클라우드 메모 보유 한도(휴지통 포함)입니다. DB 트리거 상수와 같아야 합니다. */
export const FREE_MEMO_LIMIT = 50;

/** 이 시간이 지난 pending·unknown 청구만 재조정 대상입니다. */
export const RECONCILE_AFTER_MS = 10 * 60 * 1000;

/** 작업 한 번에 처리하는 최대 건수입니다. */
export const JOB_BATCH_SIZE = 50;

/** 결제 내역 최대 건수입니다. */
export const HISTORY_LIMIT = 24;

/** 토스 응답 대기 시간입니다. 넘기면 결과 불명(unknown)으로 두고 재조정합니다. */
export const TOSS_REQUEST_TIMEOUT_MS = 20_000;

/** 마지막 청구가 실패한 뒤 "결제 실패" 상태로 안내하는 기간입니다. 지나면 일반 무료 상태로 돌아갑니다. */
export const PAYMENT_FAILURE_NOTICE_MS = 30 * 24 * 60 * 60 * 1000;
