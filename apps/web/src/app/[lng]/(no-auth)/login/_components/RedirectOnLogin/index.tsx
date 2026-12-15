"use client";

import { useWebLoginWatch } from "@src/hooks";
import type { LanguageType } from "@src/modules/i18n";
import { PATHS } from "@web-memo/shared/constants";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

export default function RedirectOnLogin({
	lng,
	nextPath,
}: RedirectOnLoginProps) {
	const isLoggedIn = useWebLoginWatch();
	const router = useRouter();
	const hasRedirected = useRef(false);

	useEffect(() => {
		if (!isLoggedIn || hasRedirected.current) return;
		hasRedirected.current = true;
		router.replace(nextPath ?? `/${lng}${PATHS.memos}`);
	}, [isLoggedIn, lng, nextPath, router]);

	return null;
}

interface RedirectOnLoginProps extends LanguageType {
	nextPath: string | null;
}
