import { CONFIG } from "@web-memo/env";
import type { IFPendingGuestCountResponse } from "@web-memo/shared/modules/extension-bridge";
import {
	countPendingGuestMemos,
	LocalHighlightService,
	LocalMemoService,
} from "@web-memo/shared/utils";
import { getAuthenticatedClient } from "./supabaseAuth";

/** 웹 로그아웃 경고가 확장에 묻는 미전송 개수. 알 수 없으면 0이라 웹은 바로 로그아웃한다. */
const NO_PENDING: IFPendingGuestCountResponse = { count: 0 };

const isFromWeb = (sender: chrome.runtime.MessageSender) => {
	try {
		const webOrigin = new URL(CONFIG.webUrl).origin;
		return (
			new URL(sender.url ?? "").origin === webOrigin &&
			(sender.origin === undefined || sender.origin === webOrigin)
		);
	} catch {
		return false;
	}
};

/**
 * 웹 로그아웃 전에 계정으로 옮기지 못한 메모 개수를 돌려준다.
 * @description 개수는 로그인 상태에서 기기에 남은 메모(이전 실패분·진행 중)와 이 계정의 오프라인 대기열 항목이다.
 * 세고 나서 기기 항목을 현재 계정에 귀속한다. 로그아웃해 비로그인 패널이 되어도 이 항목이 비로그인 메모로 보이지 않고,
 * 같은 계정이 다시 로그인하면 이어서 옮겨지며, 다른 계정이 로그인하면 옮겨지지 않고 그대로 남는다.
 * 웹 오리진이 아닌 발신자와 세션이 없는 경우, 세션을 확인하지 못한 경우는 0을 돌려준다.
 */
export const handleGetPendingGuestCount = async (
	sender: chrome.runtime.MessageSender,
): Promise<IFPendingGuestCountResponse> => {
	if (!isFromWeb(sender)) return NO_PENDING;

	try {
		const supabaseClient = await getAuthenticatedClient();
		if (!supabaseClient) return NO_PENDING;
		const { data, error } = await supabaseClient.auth.getUser();
		if (error || !data.user) return NO_PENDING;

		const userId = data.user.id;
		const localMemoService = new LocalMemoService();
		await localMemoService.claimForUser(userId);
		await new LocalHighlightService().claimForUser(userId);

		return { count: await countPendingGuestMemos(userId, localMemoService) };
	} catch {
		return NO_PENDING;
	}
};
