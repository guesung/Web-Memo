import { plainToInstance, Type } from "class-transformer";
import {
	IsInt,
	IsOptional,
	IsString,
	IsUrl,
	Matches,
	Max,
	Min,
	MinLength,
	validateSync,
} from "class-validator";

/**
 * 서버가 읽는 환경 변수 목록이자 검증 규칙.
 * @description 값이 빠졌거나 형식이 틀리면 요청을 처리할 때가 아니라 서버가 뜰 때 실패시킨다.
 */
class EnvironmentVariables {
	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(1)
	@Max(65535)
	PORT = 4000;

	/** Supabase가 웹훅을 부를 때 x-webhook-secret 헤더에 싣는 공유 비밀 */
	@MinLength(32)
	WEBHOOK_SECRET!: string;

	@IsUrl({ protocols: ["https"], require_protocol: true })
	SLACK_FEEDBACK_WEBHOOK_URL!: string;

	@IsUrl({ protocols: ["https"], require_protocol: true })
	SLACK_SIGNUP_WEBHOOK_URL!: string;

	/**
	 * Postgres 접속 주소(`postgresql://사용자:비밀번호@호스트:포트/DB`). API 전용 DB 역할로 붙는다.
	 * 형식만 본다. 실제 연결은 첫 쿼리 때 하므로 DB가 죽어 있어도 서버는 뜬다
	 */
	@Matches(/^postgres(ql)?:\/\/.+/)
	DATABASE_URL!: string;

	/** 주간 리포트 메일의 수신 거부·클릭 토큰 서명 키. 메일을 보내는 Edge Function과 같은 값이어야 한다 */
	@MinLength(32)
	UNSUBSCRIBE_SECRET!: string;

	/** 피드백 알림의 관리자 링크, 메일 링크의 리다이렉트 허용 판정에 쓴다. 없으면 링크 줄을 빼고 운영 주소로 판정한다 */
	@IsOptional()
	@IsUrl({ require_tld: false, require_protocol: true })
	WEB_URL?: string;

	/**
	 * Resend API 키. 주간 리포트 메일 발송에 쓴다. 없어도 서버는 뜨고, 메일을 보내는 작업(/jobs/weekly-memo-report)만
	 * 503으로 답한다(운영 GitHub Secrets에 등록되기 전에도 배포가 깨지지 않게 선택으로 둔다)
	 */
	@IsOptional()
	@IsString()
	RESEND_API_KEY?: string;

	/** 정확히 "true"일 때만 크론이 다시 꺼내기(resurface) 메일을 보낸다. 없거나 다른 값이면 꺼짐 */
	@IsOptional()
	@IsString()
	RESURFACE_ENABLED?: string;

	/** 정확히 "true"일 때만 긱뉴스 새 글 묶음 푸시를 보낸다. 없거나 다른 값이면 꺼짐 */
	@IsOptional()
	@IsString()
	BLOG_DIGEST_ENABLED?: string;

	/**
	 * Supabase 프로젝트 주소와 service_role 키. 카카오 로그인(POST /auth/kakao)이 GoTrue Admin API를 부를 때 쓴다.
	 * 없어도 서버는 뜨고 그 엔드포인트만 503(auth_not_configured)으로 답한다
	 */
	@IsOptional()
	@IsString()
	SUPABASE_URL?: string;

	@IsOptional()
	@IsString()
	SUPABASE_SERVICE_ROLE_KEY?: string;

	/**
	 * Supabase anon(공개) 키. 로그인 사용자 엔드포인트가 액세스 토큰을 GoTrue(`/auth/v1/user`)로 확인할 때 apikey 헤더에 싣는다.
	 * 없거나 SUPABASE_URL이 없으면 서버는 뜨고, 인증이 필요한 엔드포인트만 503(auth_unavailable)으로 답한다
	 */
	@IsOptional()
	@IsString()
	SUPABASE_ANON_KEY?: string;

	/**
	 * 블로그 카탈로그 수집(POST /blog-catalog/ingest) 전용 비밀. 수집기(GitHub Actions)가 x-blog-catalog-ingest-secret
	 * 헤더에 싣는다. 없거나 32자 미만이면 서버는 뜨고 그 엔드포인트만 503(not_configured)으로 답한다
	 */
	@IsOptional()
	@IsString()
	BLOG_CATALOG_INGEST_SECRET?: string;

	/** 정확히 "true"일 때만 OpenAPI 문서(`/docs` UI, `/docs-json`)를 연다. 스테이징·운영이 같은 서버라 기본은 꺼짐(404) */
	@IsOptional()
	@IsString()
	OPENAPI_ENABLED?: string;

	/** 로그인 사용자 한 명이 1분에 보낼 수 있는 요청 수. 없으면 120 */
	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(1)
	RATE_LIMIT_USER_PER_MINUTE?: number;

	/** 로그인하지 않은(또는 토큰이 거절된) 호출자 IP 하나가 1분에 보낼 수 있는 요청 수. 없으면 60 */
	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(1)
	RATE_LIMIT_IP_PER_MINUTE?: number;
}

export type Env = EnvironmentVariables;

export const validateEnv = (config: Record<string, unknown>) => {
	const env = plainToInstance(EnvironmentVariables, config, {
		enableImplicitConversion: false,
	});
	const errors = validateSync(env, { skipMissingProperties: false });

	if (errors.length > 0) {
		const names = errors.map((error) => error.property).join(", ");

		throw new Error(`환경 변수가 없거나 형식이 틀립니다: ${names}`);
	}

	return env;
};
