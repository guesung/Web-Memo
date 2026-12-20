"use client";

import { useWebLoginStatus } from "@src/hooks";
import { bridge } from "@web-memo/shared/modules/extension-bridge";
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useState,
} from "react";

/** 패널이 열렸는지 확인하는 간격. 툴바 아이콘·Alt+S처럼 버튼 밖에서 연 경우를 잡는다. */
const PANEL_OPEN_POLL_MS = 1_000;

interface IFInstallGuideProgress {
	isPanelOpen: boolean;
	isLoggedIn: boolean;
	/** 로그인 여부를 처음 확인했는지. 확인 전에는 로그인 안내를 보이지 않는다. */
	isLoginChecked: boolean;
	/** 이 화면을 연 뒤 첫 메모가 저장된 것을 감지했는지. */
	hasSavedMemo: boolean;
	markPanelOpen: () => void;
	markMemoSaved: () => void;
}

const InstallGuideProgressContext = createContext<IFInstallGuideProgress>({
	isPanelOpen: false,
	isLoggedIn: false,
	isLoginChecked: false,
	hasSavedMemo: false,
	markPanelOpen: () => {},
	markMemoSaved: () => {},
});

/**
 * 설치 가이드에서 사이드 패널이 열렸는지, 로그인했는지, 첫 메모가 저장됐는지 공유한다.
 * @description 패널은 버튼으로 열면 응답을 받는 즉시, 다른 방법으로 열면 주기 확인으로 알아챈다.
 * 웹 가이드(useGuide)와 같이 패널이 GET_SIDE_PANEL_OPEN에 답하는지로 본다. 한 번 열린 뒤에는 확인을 멈춘다.
 * 로그인은 웹 세션으로 본다. 패널 로그인도 웹 로그인 흐름을 거쳐 웹 쿠키에 세션을 만들기 때문이다.
 */
export function InstallGuideProgressProvider({
	children,
}: {
	children: ReactNode;
}) {
	const [isPanelOpen, setIsPanelOpen] = useState(false);
	const [hasSavedMemo, setHasSavedMemo] = useState(false);
	const { isLoggedIn, isChecked: isLoginChecked } = useWebLoginStatus();
	const markPanelOpen = useCallback(() => setIsPanelOpen(true), []);
	const markMemoSaved = useCallback(() => setHasSavedMemo(true), []);

	useEffect(() => {
		if (isPanelOpen) return;

		const intervalId = setInterval(() => {
			bridge.request
				.GET_SIDE_PANEL_OPEN()
				.then((isOpen) => {
					if (isOpen === true) setIsPanelOpen(true);
				})
				.catch(() => {
					// 패널이 닫혀 있으면 받을 쪽이 없어 거부된다. 다음 주기에 다시 확인한다.
				});
		}, PANEL_OPEN_POLL_MS);

		return () => clearInterval(intervalId);
	}, [isPanelOpen]);

	const value = useMemo(
		() => ({
			isPanelOpen,
			isLoggedIn,
			isLoginChecked,
			hasSavedMemo,
			markPanelOpen,
			markMemoSaved,
		}),
		[
			isPanelOpen,
			isLoggedIn,
			isLoginChecked,
			hasSavedMemo,
			markPanelOpen,
			markMemoSaved,
		],
	);

	return (
		<InstallGuideProgressContext.Provider value={value}>
			{children}
		</InstallGuideProgressContext.Provider>
	);
}

export const useInstallGuideProgress = () =>
	useContext(InstallGuideProgressContext);
