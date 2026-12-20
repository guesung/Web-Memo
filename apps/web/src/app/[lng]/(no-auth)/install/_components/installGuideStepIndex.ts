/**
 * 설치 가이드에서 지금 강조할 단계의 위치(0부터)를 정한다.
 * @description 패널을 열기 전에는 1단계, 연 뒤에는 로그인 여부와 상관없이 2단계(메모 쓰기)다.
 */
export const getActiveStepIndex = ({
	isPanelOpen,
}: {
	isPanelOpen: boolean;
}) => (isPanelOpen ? 1 : 0);

/**
 * 완료 표시할 단계의 수를 정한다.
 * @description 첫 메모가 저장되면 2단계까지 완료다. 패널만 열었다면 1단계까지다.
 */
export const getCompletedStepCount = ({
	isPanelOpen,
	hasSavedMemo,
}: {
	isPanelOpen: boolean;
	hasSavedMemo: boolean;
}) => {
	if (hasSavedMemo) return 2;
	return isPanelOpen ? 1 : 0;
};
