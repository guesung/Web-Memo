import { bridge } from "@web-memo/shared/modules/extension-bridge";

/** 확장이 응답하지 않을 때 없는 것으로 볼 시간. 옛 버전 확장은 이 메시지를 처리하지 않아 응답이 없다. */
const PENDING_COUNT_TIMEOUT_MS = 1_000;

/**
 * 확장에 계정으로 옮기지 못한 기기 메모 개수를 묻는다.
 * @description 확장이 없거나, 옛 버전이라 응답하지 않거나, 시간 안에 답하지 않으면 0이다.
 * 로그아웃이 확장 때문에 막히거나 늦어지지 않게 하려는 것이다.
 */
export const requestPendingGuestCount = async (): Promise<number> => {
	let timeoutId: ReturnType<typeof setTimeout> | undefined;

	try {
		const response = await Promise.race([
			bridge.request.GET_PENDING_GUEST_COUNT(),
			new Promise<undefined>((resolve) => {
				timeoutId = setTimeout(
					() => resolve(undefined),
					PENDING_COUNT_TIMEOUT_MS,
				);
			}),
		]);

		return typeof response?.count === "number" ? response.count : 0;
	} catch {
		return 0;
	} finally {
		clearTimeout(timeoutId);
	}
};
