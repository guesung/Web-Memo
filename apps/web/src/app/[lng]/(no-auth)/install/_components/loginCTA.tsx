"use client";

import type { LanguageType } from "@src/modules/i18n";
import { analytics } from "@web-memo/shared/modules/analytics";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type MouseEvent, useRef } from "react";

export function LoginCTA({
	lng,
	extCid,
	label,
	variant = "link",
	position,
}: LoginCTAProps) {
	const router = useRouter();
	const isNavigating = useRef(false);
	const loginPath = `/${lng}/login${extCid ? `?${new URLSearchParams({ ext_cid: extCid })}` : ""}`;

	function handleClick(event: MouseEvent<HTMLAnchorElement>) {
		const isModifiedClick =
			event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
		if (isNavigating.current && !isModifiedClick) {
			event.preventDefault();
			return;
		}

		try {
			window.localStorage.setItem("installGuideVisited", "1");
		} catch {
			// Navigation still works when browser storage is disabled.
		}

		if (isModifiedClick) {
			void analytics
				.trackEvent({ name: "install_guide_login_click", params: { position } })
				.catch(reportTrackingError);
			return;
		}

		isNavigating.current = true;
		event.preventDefault();
		void analytics
			.trackEvent({ name: "install_guide_login_click", params: { position } })
			.catch(reportTrackingError)
			.finally(() => router.push(loginPath));
	}

	return (
		<Link
			href={loginPath}
			onClick={handleClick}
			className={`${LINK_CLASS_NAMES[variant]} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring`}
		>
			{label}
		</Link>
	);
}

const LINK_CLASS_NAMES = {
	link: "text-primary underline underline-offset-4 hover:text-primary/80",
	button:
		"block w-full rounded-md bg-primary px-4 py-2 text-center text-sm font-semibold text-primary-foreground hover:bg-primary/90",
} as const;

function reportTrackingError(error: unknown) {
	console.warn(
		"[analytics] install_guide_login_click 전송에 실패했습니다.",
		error,
	);
}

interface LoginCTAProps extends LanguageType {
	extCid?: string;
	label: string;
	/** `button`은 전체 폭 primary 버튼 모양이다. */
	variant?: keyof typeof LINK_CLASS_NAMES;
	/** 이 로그인 링크가 놓인 자리. 클릭 이벤트의 `position`이 된다. */
	position: "notice" | "after_save";
}
