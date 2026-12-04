import { isMemoLimitError } from "@web-memo/shared/utils/memo-limit";
import { Alert } from "react-native";

/** 무료 클라우드 저장 한도에 닿았을 때 앱이 보여주는 문구. 앱에는 가격·구독·웹 링크를 두지 않는다. */
export const MEMO_LIMIT_NOTICE =
	"클라우드 저장 한도에 도달했어요 · 기기에는 보관돼요";

/** 저장 오류가 클라우드 저장 한도 거절이면 안내를 띄운다. 그 밖의 오류는 건드리지 않는다. */
export const notifyIfMemoLimit = (error: unknown) => {
	if (isMemoLimitError(error)) {
		Alert.alert(MEMO_LIMIT_NOTICE);
	}
};
