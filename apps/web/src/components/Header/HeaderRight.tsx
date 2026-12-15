"use client";

import LocalizedLink from "@src/components/LocalizedLink";
import {
	Avatar,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuLabel,
	DropdownMenuTrigger,
} from "@src/components/ui";
import type { LanguageType } from "@src/modules/i18n";
import useTranslation from "@src/modules/i18n/util.client";
import { useSuspenseQuery } from "@tanstack/react-query";
import { PATHS } from "@web-memo/shared/constants";
import {
	supabaseClientQueryOptions,
	userQueryOptions,
	useSignoutMutation,
} from "@web-memo/shared/hooks";
import { analytics } from "@web-memo/shared/modules/analytics";
import { bridge } from "@web-memo/shared/modules/extension-bridge";
import { Button } from "@web-memo/ui";
import { LogIn, NotebookText } from "lucide-react";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import LogoutPendingDialog from "./LogoutPendingDialog";
import { requestPendingGuestCount } from "./requestPendingGuestCount";
import ToggleTheme from "./ToggleTheme";

export default function HeaderRight({ lng }: LanguageType) {
	const { t } = useTranslation(lng);
	const { data: supabaseClient } = useSuspenseQuery(
		supabaseClientQueryOptions(),
	);
	const { data: user } = useSuspenseQuery(userQueryOptions(supabaseClient));
	const { mutate: mutateSignout } = useSignoutMutation();
	const router = useRouter();
	const pathname = usePathname();

	const isUserLogin = !!user?.data?.user;

	const userAvatarUrl =
		user?.data?.user?.identities?.[0]?.identity_data?.avatar_url ??
		"/images/pngs/default_image_user.png";

	const isLoginPage = pathname === `/${lng}${PATHS.login}`;

	const [pendingGuestCount, setPendingGuestCount] = useState(0);
	const [isMenuOpen, setIsMenuOpen] = useState(false);

	const handleSignoutClick = async () => {
		// 메뉴가 열린 채 확인 창이 뜨면 두 오버레이가 겹쳐 닫힐 때 화면이 먹통이 되므로 먼저 닫는다.
		setIsMenuOpen(false);
		const pendingCount = await requestPendingGuestCount();
		if (pendingCount > 0) {
			setPendingGuestCount(pendingCount);
			return;
		}
		signout();
	};

	const signout = () => {
		// 세션 쿠키가 지워진 뒤에 이동해야 로그인 페이지 서버 컴포넌트가 비로그인으로 판단한다.
		mutateSignout(undefined, {
			onSuccess: () => {
				void syncLoginStatusToExtension();
				router.replace(`/${lng}${PATHS.login}`);
				router.refresh();
			},
		});
	};

	return (
		<div className="flex items-center gap-2">
			{isUserLogin && <HeaderMemosLink lng={lng} pathname={pathname} />}
			{!isUserLogin && !isLoginPage && (
				<HeaderLoginLink lng={lng} pathname={pathname} />
			)}
			<ToggleTheme />
			{isUserLogin && (
				<DropdownMenu open={isMenuOpen} onOpenChange={setIsMenuOpen}>
					<DropdownMenuTrigger>
						<Avatar className="h-8 w-8">
							<Image src={userAvatarUrl} alt="avatar" width={32} height={32} />
						</Avatar>
					</DropdownMenuTrigger>
					<DropdownMenuContent>
						<DropdownMenuLabel>
							<button type="button" onClick={() => void handleSignoutClick()}>
								{t("header.logout")}
							</button>
						</DropdownMenuLabel>
					</DropdownMenuContent>
				</DropdownMenu>
			)}
			<LogoutPendingDialog
				lng={lng}
				open={pendingGuestCount > 0}
				onOpenChange={(open) => !open && setPendingGuestCount(0)}
				pendingCount={pendingGuestCount}
				onConfirm={signout}
			/>
		</div>
	);
}

/** 로그인한 사용자를 메모 목록으로 보내는 헤더 진입점입니다. */
const HeaderMemosLink = ({ lng, pathname }: IFHeaderEntryLinkProps) => {
	const { t } = useTranslation(lng);

	const handleMemosLinkClick = () => {
		analytics.trackEvent({
			name: "header_memos_click",
			params: { from: getPathWithoutLanguage(pathname, lng) },
		});
	};

	return (
		<Button
			variant="outline"
			size="default"
			asChild
			className={HEADER_ENTRY_BUTTON_CLASS_NAME}
		>
			<LocalizedLink
				lng={lng}
				href={PATHS.memos}
				onClick={handleMemosLinkClick}
			>
				<NotebookText />
				<span className="sr-only sm:not-sr-only">{t("header.myMemos")}</span>
			</LocalizedLink>
		</Button>
	);
};

/** 로그아웃한 사용자를 로그인 화면으로 보내는 헤더 진입점입니다. */
const HeaderLoginLink = ({ lng, pathname }: IFHeaderEntryLinkProps) => {
	const { t } = useTranslation(lng);

	const handleLoginLinkClick = () => {
		analytics.trackEvent({
			name: "header_login_click",
			params: { from: getPathWithoutLanguage(pathname, lng) },
		});
	};

	return (
		<Button
			variant="outline"
			size="default"
			asChild
			className={HEADER_ENTRY_BUTTON_CLASS_NAME}
		>
			<LocalizedLink
				lng={lng}
				href={PATHS.login}
				onClick={handleLoginLinkClick}
			>
				<LogIn />
				<span className="sr-only sm:not-sr-only">{t("header.login")}</span>
			</LocalizedLink>
		</Button>
	);
};

/** sm 미만에서는 아이콘만 남는 36px 정사각, sm 이상에서는 원래 폭으로 되돌린다. */
const HEADER_ENTRY_BUTTON_CLASS_NAME = "w-9 px-0 sm:w-auto sm:px-4";

/** 언어 접두사를 뺀 경로를 돌려준다. 언어 루트처럼 남는 경로가 없으면 "/"다. */
const getPathWithoutLanguage = (pathname: string, lng: LanguageType["lng"]) => {
	const languagePrefix = `/${lng}`;

	if (!pathname.startsWith(languagePrefix)) {
		return pathname;
	}

	return pathname.slice(languagePrefix.length) || "/";
};

/** 로그아웃을 확장에 알린다. 확장의 응답 때문에 로그인 화면 이동이 늦어지지 않도록 호출 쪽에서 await하지 않는다. */
const syncLoginStatusToExtension = async () => {
	try {
		await bridge.request.SYNC_LOGIN_STATUS({ isLoggedIn: false });
	} catch {
		// 확장이 없거나 사이드 패널이 닫혀 수신자가 없으면 알릴 대상이 없으므로 무시한다.
	}
};

/** 헤더 진입점 링크가 받는 값. 클릭 계측의 출발 경로를 만들려고 현재 경로를 함께 받는다. */
interface IFHeaderEntryLinkProps extends LanguageType {
	pathname: string;
}
