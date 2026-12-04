import { isMemoLimitError } from "@web-memo/shared/utils/memo-limit";
import { Alert } from "react-native";

/** 무료 클라우드 저장 한도에 닿았지만 기기에 보관한 경로(동기화 대기·공유)의 문구. 앱에는 가격·구독·웹 링크를 두지 않는다. */
export const MEMO_LIMIT_NOTICE =
	"클라우드 저장 한도에 도달했어요 · 기기에는 보관돼요";

/** 기기 보관 없이 바로 저장하는 경로(에디터·상태 토글)의 문구. 보관하지 않으므로 보관됐다고 말하지 않는다. */
export const MEMO_LIMIT_SAVE_FAILED_NOTICE =
	"클라우드 저장 한도에 도달해 저장하지 못했어요";

/** 저장 오류가 클라우드 저장 한도 거절이면 안내를 띄운다. 그 밖의 오류는 건드리지 않는다. */
export const notifyIfMemoLimit = (error: unknown) => {
	if (isMemoLimitError(error)) {
		Alert.alert(MEMO_LIMIT_SAVE_FAILED_NOTICE);
	}
};
