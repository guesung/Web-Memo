import { CONFIG } from "@web-memo/env";

/** 메시지를 보낸 곳이 이 서비스의 웹 오리진인지 확인한다. */
export const isFromWeb = (sender: chrome.runtime.MessageSender) => {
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
