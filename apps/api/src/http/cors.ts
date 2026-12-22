import type {
	CorsOptions,
	CorsOptionsDelegate,
} from "@nestjs/common/interfaces/external/cors-options.interface.js";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { Request } from "express";

/**
 * 배포된 크롬 확장 ID. packages/shared/src/constants/ChromeExtension.ts의 CHROME_EXTENSION_ID와 같은 값이다
 * (API는 워크스페이스 패키지를 import하지 않아 복사한다. 확장 ID가 바뀌면 함께 고친다)
 */
const CHROME_EXTENSION_ID = "eaiojpmgklfngpjddhoalgcpkepgkclh";

/** 어느 환경 설정에서도 허용하는 출처: 운영 웹, 스테이징 웹, 로컬 개발 웹, 배포된 크롬 확장 */
const STATIC_ORIGINS = [
	"https://www.webmemo.xyz",
	"https://webmemo.xyz",
	"https://staging.webmemo.xyz",
	"http://localhost:3000",
	`chrome-extension://${CHROME_EXTENSION_ID}`,
];

/**
 * 수신 거부 엔드포인트는 메일 링크에서 오는 호출이라 출처를 가리지 않고 자체 핸들러가 CORS를 직접 답한다
 * (weekly-report.controller.ts). 허용 목록이 그 사전 요청(OPTIONS)을 가로채지 않게 비켜 준다.
 */
const SELF_MANAGED_CORS_PATHS = new Set(["/weekly-report/unsubscribe"]);

/** WEB_URL(예: 로컬 다른 포트)의 출처를 허용 목록에 더한다. 형식이 틀리면 더하지 않는다 */
export const buildAllowedOrigins = (webUrl: string | undefined) => {
	const origins = new Set(STATIC_ORIGINS);

	if (webUrl) {
		try {
			origins.add(new URL(webUrl).origin);
		} catch {
			// 환경 변수 검증이 URL 형식을 이미 확인한다. 그래도 파싱이 안 되면 목록에 더하지 않는다
		}
	}

	return origins;
};

/**
 * 브라우저에서 API를 직접 부르는 출처의 허용 목록.
 * @description 인증은 Authorization 헤더(Bearer)라 쿠키를 쓰지 않고 credentials도 열지 않는다.
 * 목록에 없는 출처에는 CORS 헤더를 주지 않아 브라우저가 응답을 막는다(서버 간·앱 호출은 CORS와 무관하다).
 */
export const configureCors = (
	app: NestExpressApplication,
	webUrl: string | undefined,
) => {
	const allowedOrigins = buildAllowedOrigins(webUrl);
	const allowed: CorsOptions = {
		origin: (origin, callback) => {
			// Origin 헤더가 없는 요청(서버 간 호출·curl)은 브라우저 CORS 대상이 아니다
			callback(null, !origin || allowedOrigins.has(origin));
		},
		methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
		allowedHeaders: ["authorization", "content-type"],
		credentials: false,
		maxAge: 600,
	};

	const delegate: CorsOptionsDelegate<Request> = (request, callback) => {
		callback(
			null,
			SELF_MANAGED_CORS_PATHS.has(request.path)
				? { origin: false, preflightContinue: true }
				: allowed,
		);
	};

	app.enableCors(delegate);
};
