"use client";

import type { ReactNode } from "react";
import { useInstallGuideProgress } from "./installGuideProgress";

/**
 * 로그인은 선택이라는 하단 안내. 로그인 전이고 첫 메모를 저장하기 전에만 보인다.
 * @description 로그인 여부를 확인하는 동안에는 숨겨 로그인한 사용자에게 깜빡이지 않게 한다.
 */
export function InstallGuideLoginNotice({ children }: { children: ReactNode }) {
	const { isLoggedIn, isLoginChecked, hasSavedMemo } =
		useInstallGuideProgress();

	if (!isLoginChecked || isLoggedIn || hasSavedMemo) return null;

	return <p className="mt-8 text-sm text-muted-foreground">{children}</p>;
}
