export const CORS_HEADERS = {
	"Access-Control-Allow-Origin": "*",
	"Access-Control-Allow-Methods": "POST, OPTIONS",
	"Access-Control-Allow-Headers": "Content-Type, Authorization",
} as const;

export const HTTP_STATUS = {
	BAD_REQUEST: 400,
	UNAUTHENTICATED: 401,
	FORBIDDEN: 403,
	TOO_MANY_REQUESTS: 429,
	INTERNAL_SERVER_ERROR: 500,
	SERVICE_UNAVAILABLE: 503,
} as const;

export const ERROR_MESSAGES = {
	MISSING_MESSAGES: "메시지가 필요합니다.",
	INVALID_MESSAGE_FORMAT: "올바른 메시지 형식이 아닙니다.",
	API_KEY_NOT_SET: "OpenAI API 키가 설정되지 않았습니다.",
	QUOTA_EXCEEDED: "API 사용 한도를 초과했습니다.",
	CONTEXT_TOO_LONG: "입력 텍스트가 너무 깁니다.",
	STREAMING_ERROR: "요약 생성 중 오류가 발생했습니다.",
	GENERAL_SERVER_ERROR: "서버 오류가 발생했습니다.",
	UNAUTHORIZED: "권한이 없습니다.",
	LOGIN_REQUIRED: "로그인이 필요합니다.",
	PAYMENT_REQUIRED: "구독이 필요한 기능이에요.",
	TRIAL_EXHAUSTED: "이번 달 무료 AI 체험을 모두 사용했어요.",
	AI_QUOTA_EXCEEDED: "이번 기간 AI 사용량을 모두 사용했어요.",
	AI_BUSY: "이전 AI 요청을 처리하고 있어요. 잠시 후 다시 시도해 주세요.",
	AI_UNAVAILABLE: "AI 기능을 잠시 사용할 수 없어요.",
	RATE_LIMIT_EXCEEDED:
		"요청 한도를 초과했습니다. {time} 후에 다시 시도해주세요.",
} as const;
