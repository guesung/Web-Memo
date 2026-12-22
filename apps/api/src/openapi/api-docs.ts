import { applyDecorators } from "@nestjs/common";
import {
	ApiBadRequestResponse,
	ApiBearerAuth,
	ApiInternalServerErrorResponse,
	ApiSecurity,
	ApiServiceUnavailableResponse,
	ApiTags,
	ApiTooManyRequestsResponse,
	ApiUnauthorizedResponse,
} from "@nestjs/swagger";

/** 보안 스키마 이름. `buildOpenApiDocument`가 같은 이름으로 등록한다 */
export const BEARER_SCHEME = "bearer";
export const WEBHOOK_SECRET_SCHEME = "webhook-secret";
export const BLOG_CATALOG_INGEST_SCHEME = "blog-catalog-ingest-secret";

const errorBody = (error: string) => ({
	schema: {
		type: "object",
		properties: { error: { type: "string", example: error } },
	},
});

/** 전역 rate limit가 모든 엔드포인트에 거는 429(제외 경로는 이 데코레이터를 쓰지 않는 컨트롤러뿐이다) */
const rateLimited = () =>
	ApiTooManyRequestsResponse({
		description: "요청이 너무 많다. `Retry-After`(초) 뒤에 다시 시도한다",
		...errorBody("rate_limited"),
	});

const internalError = () =>
	ApiInternalServerErrorResponse({
		description: "서버 오류",
		...errorBody("internal_error"),
	});

/**
 * 로그인 사용자(Supabase 액세스 토큰)가 부르는 컨트롤러에 단다. 태그·Bearer 보안·공통 오류 응답(400·401·429·500·503)을 문서에 싣는다.
 * @description 로그인이 선택인 엔드포인트(`POST /feedbacks`)도 토큰을 보내면 쓰므로 같은 보안 스키마를 단다.
 */
export const ApiUserController = (tag: string) =>
	applyDecorators(
		ApiTags(tag),
		ApiBearerAuth(BEARER_SCHEME),
		ApiBadRequestResponse({
			description: "잘못된 쿼리·본문",
			schema: {
				type: "object",
				properties: {
					error: { type: "string", example: "invalid_query" },
					message: { type: "string" },
				},
			},
		}),
		ApiUnauthorizedResponse({
			description: "토큰이 없거나 거절됨",
			...errorBody("unauthorized"),
		}),
		rateLimited(),
		internalError(),
		ApiServiceUnavailableResponse({
			description: "인증 서버를 확인할 수 없음",
			...errorBody("auth_unavailable"),
		}),
	);

/** 로그인 없이 부르는 공개 컨트롤러 */
export const ApiPublicController = (tag: string) =>
	applyDecorators(ApiTags(tag), rateLimited(), internalError());

/** Supabase(DB 웹훅·pg_cron)만 부르는 컨트롤러. `x-webhook-secret` 헤더로 호출자를 확인한다 */
export const ApiWebhookController = (tag: string) =>
	applyDecorators(
		ApiTags(tag),
		ApiSecurity(WEBHOOK_SECRET_SCHEME),
		ApiUnauthorizedResponse({
			description: "공유 비밀이 틀림",
			...errorBody("unauthorized"),
		}),
	);
