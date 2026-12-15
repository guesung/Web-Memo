"use server";
import type { LanguageParams } from "@src/modules/i18n";
import {
	LOGIN_NEXT_PARAM,
	sanitizeNextPath,
} from "@src/modules/supabase/nextPath";
import { getSupabaseClient } from "@src/modules/supabase/util.server";
import { PATHS } from "@web-memo/shared/constants";
import { AuthService } from "@web-memo/shared/utils";
import { redirect } from "next/navigation";

import { LoginErrorAlert, LoginSection, RedirectOnLogin } from "./_components";
import { getLoginMetadata } from "./_utils";

export async function generateMetadata({ params }: LanguageParams) {
	const { lng } = await params;
	return getLoginMetadata(lng);
}

/** 로그인 상태와 오류에 맞춰 로그인 화면을 표시합니다. */
const LoginPage = async ({ params, searchParams }: IFPageProps) => {
	const { lng } = await params;
	const supabaseClient = await getSupabaseClient();
	const isUserLogin = await new AuthService(supabaseClient).checkUserLogin();

	if (isUserLogin) {
		redirect(`/${lng}${PATHS.memos}`);
	}

	const resolvedSearchParams = await searchParams;
	const hasLoginError = Boolean(resolvedSearchParams.error);
	const nextPath = sanitizeNextPath(resolvedSearchParams[LOGIN_NEXT_PARAM]);

	return (
		<main className="relative min-h-screen">
			<RedirectOnLogin lng={lng} nextPath={nextPath} />
			<div className="absolute inset-0 gradient-mesh dark:gradient-mesh-dark opacity-5" />

			<div className="relative z-10 flex min-h-screen items-center justify-center px-4 py-12">
				<div className="flex w-full max-w-sm flex-col gap-8">
					{hasLoginError && <LoginErrorAlert lng={lng} />}
					<LoginSection lng={lng} nextPath={nextPath} />
				</div>
			</div>
		</main>
	);
};

export default LoginPage;

/** 로그인 페이지의 props입니다. */
interface IFPageProps extends LanguageParams {
	/** error: OAuth 콜백 실패 여부(값은 노출하지 않음), next: 로그인 뒤 돌아갈 경로 */
	searchParams: Promise<{ error?: string; next?: string }>;
}
