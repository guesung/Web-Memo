import { Module } from "@nestjs/common";
import { SupabaseAuthGuard } from "./supabase-auth.guard.js";
import { SupabaseTokenVerifier } from "./supabase-token-verifier.service.js";

/** 로그인 사용자용 엔드포인트가 import해 `@UseGuards(SupabaseAuthGuard)`를 쓴다 */
@Module({
	providers: [SupabaseTokenVerifier, SupabaseAuthGuard],
	exports: [SupabaseTokenVerifier, SupabaseAuthGuard],
})
export class AuthModule {}
