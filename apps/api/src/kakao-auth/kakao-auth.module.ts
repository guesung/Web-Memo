import { Module } from "@nestjs/common";
import { KakaoApiClient } from "./kakao-api.client.js";
import { KakaoAuthController } from "./kakao-auth.controller.js";
import { KakaoAuthService } from "./kakao-auth.service.js";
import { SupabaseAdminClient } from "./supabase-admin.client.js";

@Module({
	controllers: [KakaoAuthController],
	providers: [KakaoAuthService, KakaoApiClient, SupabaseAdminClient],
})
export class KakaoAuthModule {}
