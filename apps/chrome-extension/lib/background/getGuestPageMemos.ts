import type {
	IFGuestPageMemosPayload,
	IFGuestPageMemosResponse,
} from "@web-memo/shared/modules/extension-bridge";
import { LocalMemoService } from "@web-memo/shared/utils";
import { isFromWeb } from "./isFromWeb";
import { getAuthenticatedClient } from "./supabaseAuth";

const NO_MEMOS: IFGuestPageMemosResponse = { memos: [] };

/**
 * 설치 가이드가 묻는 현재 페이지의 로그인 전 기기 메모를 돌려준다.
 * @description 웹 오리진이 아닌 발신자와 로그인 세션이 있는 경우는 빈 배열이다. 로그인 상태의 메모는 서버에서 읽는다.
 * 세션을 확인하지 못하거나 조회가 실패해도 빈 배열이라 가이드가 막히지 않는다.
 */
export const handleGetGuestPageMemos = async (
	{ url }: IFGuestPageMemosPayload,
	sender: chrome.runtime.MessageSender,
): Promise<IFGuestPageMemosResponse> => {
	if (!isFromWeb(sender)) return NO_MEMOS;

	try {
		if (await getAuthenticatedClient()) return NO_MEMOS;

		const { data, error } = await new LocalMemoService().getMemoByUrl(url);
		if (error) return NO_MEMOS;

		return {
			memos: (data ?? []).map(({ id, memo, created_at, updated_at }) => ({
				id,
				memo,
				created_at,
				updated_at,
			})),
		};
	} catch {
		return NO_MEMOS;
	}
};
