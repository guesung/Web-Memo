import {
	bridge,
	type IFGuestPageMemo,
} from "@web-memo/shared/modules/extension-bridge";

/** 확장이 응답하지 않을 때 없는 것으로 볼 시간. 옛 버전 확장은 이 메시지를 처리하지 않아 응답이 없다. */
const GUEST_PAGE_MEMOS_TIMEOUT_MS = 1_000;

/**
 * 확장에 로그인 전에 이 기기에 저장된 해당 페이지의 메모를 묻는다.
 * @description 확장이 없거나, 옛 버전이라 응답하지 않거나, 시간 안에 답하지 않으면 빈 배열이다.
 * 설치 가이드의 첫 메모 감지가 확장 때문에 막히지 않게 하려는 것이다.
 */
export const requestGuestPageMemos = async (
	url: string,
): Promise<IFGuestPageMemo[]> => {
	let timeoutId: ReturnType<typeof setTimeout> | undefined;

	try {
		const response = await Promise.race([
			bridge.request.GET_GUEST_PAGE_MEMOS({ url }),
			new Promise<undefined>((resolve) => {
				timeoutId = setTimeout(
					() => resolve(undefined),
					GUEST_PAGE_MEMOS_TIMEOUT_MS,
				);
			}),
		]);

		return Array.isArray(response?.memos) ? response.memos : [];
	} catch {
		return [];
	} finally {
		clearTimeout(timeoutId);
	}
};
