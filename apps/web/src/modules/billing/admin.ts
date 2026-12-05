import { requireServerEnv } from "@src/utils/serverEnv";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE } from "@web-memo/shared/constants";

/**
 * service-role로 billing·memo 스키마에 접근하는 서버 전용 클라이언트를 만듭니다.
 * @description service-role 키는 웹 서버 런타임(Vercel 환경변수)에만 있고 번들·packages/env에 넣지 않습니다.
 */
export const createBillingAdminClient = () =>
	createClient(SUPABASE.url, requireServerEnv("SUPABASE_SERVICE_ROLE_KEY"), {
		auth: { persistSession: false, autoRefreshToken: false },
	});
