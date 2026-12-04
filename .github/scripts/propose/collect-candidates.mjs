/**
 * 제안 자리 계산과 후보·근거 정리. 노션·Supabase를 부르지 않는 순수 함수만 둡니다.
 *
 * 자리 규칙(DB-1347 결정 6·9): `제안 상태`가 제안됨·진행 중인 카드가 자리를 차지하고,
 * 그 수가 PROPOSAL_SLOTS 미만일 때만 빈자리만큼 새로 제안합니다.
 */

/** 동시에 답을 기다리거나 진행 중일 수 있는 제안 수. */
export const PROPOSAL_SLOTS = 10;

/** 보류한 카드가 다시 후보가 되기까지의 일수(4주). */
export const SNOOZE_DAYS = 28;

/** 근거로 읽는 피드백 기간. 오래된 불만은 이미 고쳤을 가능성이 커서 반년으로 자릅니다. */
export const FEEDBACK_LOOKBACK_DAYS = 180;

const OCCUPYING_STATES = new Set(["제안됨", "진행 중"]);

/** 날짜 문자열(YYYY-MM-DD)에 일수를 더합니다. 시간대와 무관하게 UTC로 계산합니다. */
export const addDays = (dateString, days) =>
	new Date(Date.parse(`${dateString}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * 진행 중인데 사람이 이미 끝낸(완료) 카드는 배포됨으로, 접은(중단) 카드는 보류로 돌려 자리를 비웁니다.
 * 3단계에서 배포 워크플로가 배포됨을 직접 쓰기 전까지 쓰는 임시 규칙입니다.
 */
export const planSlotCleanup = (cards) =>
	cards.flatMap((card) => {
		if (card.proposalState !== "진행 중") {
			return [];
		}

		if (card.status === "완료") {
			return [{ pageId: card.pageId, title: card.title, state: "배포됨" }];
		}

		if (card.status === "중단") {
			return [{ pageId: card.pageId, title: card.title, state: "보류" }];
		}

		return [];
	});

/** 정리를 반영한 뒤의 자리 수. */
export const countOccupiedSlots = (cards, cleanup = []) => {
	const released = new Set(cleanup.map((item) => item.pageId));

	return cards.filter(
		(card) => OCCUPYING_STATES.has(card.proposalState) && !released.has(card.pageId),
	).length;
};

/**
 * 제안할 수 있는 카드: 상태가 백로그이고, 제안한 적이 없거나 보류한 지 SNOOZE_DAYS 가 지난 것.
 * 다신 X·배포됨·제안됨·진행 중은 빠집니다.
 */
export const selectCandidates = (cards, today) =>
	cards.filter((card) => {
		if (card.status !== "백로그" || !card.title) {
			return false;
		}

		if (card.proposalState === "") {
			return true;
		}

		return (
			card.proposalState === "보류" &&
			(card.proposedAt === "" || addDays(card.proposedAt, SNOOZE_DAYS) <= today)
		);
	});

/**
 * 언인스톨 사유 코드를 사람이 읽는 말로. 코드는 apps/web 언인스톨 페이지의
 * UNINSTALL_REASON_VALUES 와 같고, 문구는 관리자 피드백 화면(ko)과 같습니다.
 */
const UNINSTALL_REASON_LABELS = {
	not_useful: "쓸 일이 없었어요",
	hard_to_use: "쓰기 어려웠어요",
	found_alternative: "다른 걸 쓰게 됐어요",
	privacy_concerns: "개인정보가 걱정됐어요",
	performance_issues: "느리거나 불안정했어요",
	other: "그 외",
};

/**
 * feedback.feedbacks 행을 매칭 입력으로 다듬습니다.
 *
 * content 는 평문(피드백 폼)이거나 언인스톨 JSON입니다. 언인스톨 페이지 방문 기록
 * (uninstall_page_visit)은 사람이 쓴 글이 아니라 버립니다. 언인스톨 JSON은 사용자가 직접 쓴
 * 문장이 있을 때만 남깁니다 — "쓸모가 없다" 같은 사유 코드만으로는 어느 카드인지 고를 수 없습니다.
 */
export const normalizeFeedback = (rows) =>
	rows.flatMap((row) => {
		const content = typeof row.content === "string" ? row.content.trim() : "";

		if (!content) {
			return [];
		}

		let parsed = null;

		if (content.startsWith("{")) {
			try {
				parsed = JSON.parse(content);
			} catch {
				parsed = null;
			}
		}

		if (parsed?.type === "uninstall_page_visit") {
			return [];
		}

		if (parsed?.type === "uninstall") {
			const text = typeof parsed.feedback === "string" ? parsed.feedback.trim() : "";

			if (!text) {
				return [];
			}

			const reason = UNINSTALL_REASON_LABELS[parsed.reason] ?? parsed.reason ?? "";

			return [
				{
					id: row.id,
					source: "uninstall",
					date: String(row.created_at ?? "").slice(0, 10),
					text: `${reason ? `[삭제 사유: ${reason}] ` : ""}${text}`.slice(0, 500),
				},
			];
		}

		return [
			{
				id: row.id,
				source: "feedback",
				date: String(row.created_at ?? "").slice(0, 10),
				text: content.slice(0, 500),
			},
		];
	});

/** 비교 페이지 상수 파일에서 경쟁 제품 키를 뽑습니다. 웹 메모 자신은 뺍니다. */
export const readCompetitorKeys = (comparisonSource) => {
	const start = comparisonSource.indexOf("COMPARE_PRODUCTS");
	const end = comparisonSource.indexOf("];", start);
	const block = start >= 0 ? comparisonSource.slice(start, end) : "";
	const keys = [...block.matchAll(/key:\s*"([A-Za-z]+)"/g)].map((match) => match[1]);

	return [...new Set(keys)].filter((key) => key !== "webMemo");
};
