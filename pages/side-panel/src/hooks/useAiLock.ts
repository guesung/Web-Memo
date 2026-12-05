import { useSyncExternalStore } from "react";
import { getAiLock, subscribeAiLock } from "../utils/aiLock";

/** 서버가 AI 사용을 거절해 잠긴 상태를 읽는다. 잠금이 풀리면 다시 그린다. */
export default function useAiLock() {
	return useSyncExternalStore(subscribeAiLock, getAiLock);
}
