import { getPageKey } from "../memos/page-key.js";
import { InvalidInputError } from "./db-errors.js";

/** 주소에서 page_key를 계산한다. 주소 형식이 아니면 InvalidInputError(`runDb`가 400으로 바꾼다) */
export const pageKeyOf = (url: string): string => {
	try {
		return getPageKey(url);
	} catch {
		throw new InvalidInputError("url이 올바른 주소가 아닙니다");
	}
};
