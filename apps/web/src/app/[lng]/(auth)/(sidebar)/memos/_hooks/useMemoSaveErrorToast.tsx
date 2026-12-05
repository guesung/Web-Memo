import type { Language } from "@src/modules/i18n";
import useTranslation from "@src/modules/i18n/util.client";
import { PATHS } from "@web-memo/shared/constants";
import {
	FREE_MEMO_LIMIT,
	isMemoLimitError,
} from "@web-memo/shared/utils/memo-limit";
import { ToastAction, toast } from "@web-memo/ui";
import { useRouter } from "next/navigation";

/**
 * 메모 저장(생성·되살리기·일괄 변경) 실패를 토스트로 알리는 핸들러를 돌려준다.
 * @description 무료 한도 거절이면 휴지통 비우기·구독 안내와 설정 이동을, 그 밖의 실패는 일반 실패 문구를 보인다.
 * 저장이 실패했는데 성공 토스트를 남기지 않도록 호출한 쪽은 성공 안내를 onSuccess에서만 낸다.
 * @param fallbackTitle 한도가 아닌 실패에 쓸 문구. 없으면 공통 실패 문구
 */
export const useMemoSaveErrorToast = (lng: Language) => {
	const { t } = useTranslation(lng);
	const router = useRouter();

	return (error: unknown, fallbackTitle?: string) => {
		if (!isMemoLimitError(error)) {
			toast({
				title: fallbackTitle ?? t("billing.memoLimit.failed"),
				variant: "destructive",
			});
			return;
		}

		toast({
			title: t("billing.memoLimit.title", { limit: FREE_MEMO_LIMIT }),
			description: t("billing.memoLimit.description"),
			action: (
				<ToastAction
					altText={t("billing.memoLimit.action")}
					onClick={() => router.push(`/${lng}${PATHS.memosSetting}`)}
				>
					{t("billing.memoLimit.action")}
				</ToastAction>
			),
		});
	};
};
