import { useMemoStoreQuery } from "@web-memo/shared/hooks";
import type { PropsWithChildren } from "react";

/**
 * 계정에 저장되는 설정 카드를 로그인한 동안에만 그린다.
 * @description 비로그인(기기 저장소)에는 저장할 계정 설정이 없어, 그리면 저장 훅이 Supabase 클라이언트를 찾지 못해
 * 카드가 "설정을 불러오지 못했어요"로 바뀐다. 로그인 여부는 사이드 패널과 같은 저장소 선택으로 판단한다.
 */
const AccountSettingOnly = ({ children }: PropsWithChildren) => {
	const { data: memoStore } = useMemoStoreQuery();

	if (memoStore.kind === "local") {
		return null;
	}

	return <>{children}</>;
};

export default AccountSettingOnly;
