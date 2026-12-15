import { STORAGE_KEYS } from "@web-memo/shared/modules/chrome-storage";

/**
 * 이 기기에서 패널이 로그인돼 있었다는 표식.
 * @description 로그인 화면이 떴을 때 "로그인돼 있다가 풀렸는지"를 가리는 데만 쓴다. 로그인 여부의 원천이 아니다.
 * 웹 로그아웃 신호를 받은 시각(`logoutSignalAt`)을 함께 둬서 풀림이 그 신호와 가까운지 본다.
 */
interface IFLoginMarker {
	logoutSignalAt?: number;
}

const readLoginMarker = async (): Promise<IFLoginMarker | null> => {
	const stored = await chrome.storage.local.get(STORAGE_KEYS.loginMarker);
	const marker: unknown = stored[STORAGE_KEYS.loginMarker];

	if (typeof marker !== "object" || marker === null) {
		return null;
	}

	const { logoutSignalAt } = marker as IFLoginMarker;

	return typeof logoutSignalAt === "number" ? { logoutSignalAt } : {};
};

/**
 * 사용자 확인 시 표식을 남긴다. 이미 있으면 신호 시각을 지우지 않도록 그대로 둔다.
 * @description 진단용이라 저장소 오류는 삼킨다.
 */
export const markLoggedIn = async (): Promise<void> => {
	try {
		if (await readLoginMarker()) {
			return;
		}

		await chrome.storage.local.set({ [STORAGE_KEYS.loginMarker]: {} });
	} catch {
		// 표식을 못 남기면 풀림을 보고하지 못할 뿐이다.
	}
};

/** 웹 로그아웃 신호를 받은 시각을 표식에 적는다. 표식이 없으면(로그인돼 있던 적이 없으면) 적지 않는다. */
export const recordLogoutSignal = async (): Promise<void> => {
	try {
		if (!(await readLoginMarker())) {
			return;
		}

		await chrome.storage.local.set({
			[STORAGE_KEYS.loginMarker]: { logoutSignalAt: Date.now() },
		});
	} catch {
		// 신호 시각은 진단 보조라 못 적어도 된다.
	}
};

/** 표식이 있으면 지우고 그 내용을 돌려준다. 없으면 `null`. */
export const takeLoginMarker = async (): Promise<IFLoginMarker | null> => {
	try {
		const marker = await readLoginMarker();

		if (marker) {
			await chrome.storage.local.remove(STORAGE_KEYS.loginMarker);
		}

		return marker;
	} catch {
		return null;
	}
};
