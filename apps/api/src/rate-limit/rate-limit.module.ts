import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { AuthModule } from "../auth/auth.module.js";
import { GlobalRateLimitGuard } from "./global-rate-limit.guard.js";

/** 모든 엔드포인트에 전역 rate limit을 건다. 제외 경로는 `rate-limit-exempt.ts` */
@Module({
	imports: [AuthModule],
	providers: [{ provide: APP_GUARD, useClass: GlobalRateLimitGuard }],
})
export class RateLimitModule {}
