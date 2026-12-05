/**
 * 설치 가이드에서 지금 강조할 단계의 위치(0부터)를 정한다.
 * @description 패널을 연 적이 없으면 웹에 이미 로그인돼 있어도 1단계에 둔다. 다음 할 일이 패널 열기이기 때문이다.
 */
export const getActiveStepIndex = ({
	isPanelOpen,
	isLoggedIn,
}: {
	isPanelOpen: boolean;
	isLoggedIn: boolean;
}) => {
	if (!isPanelOpen) return 0;
	return isLoggedIn ? 2 : 1;
};
