/**
 * 매칭 결과에 점수를 매겨 제안할 카드를 고릅니다(DB-1347 결정 7).
 *
 *   점수 = 피드백 건수 × 3 + GA 등급(상 3 · 중 2 · 하 1 · 없음 0) + 경쟁사 보유 수
 *
 * 모델은 "이 카드에 해당하는 피드백·이벤트·경쟁사가 무엇인가"만 고릅니다. 그 목록을 믿지 않고
 * 실제로 있는 피드백 id·이벤트·경쟁사 키만 남긴 뒤 점수는 여기서 셉니다.
 */

const FEEDBACK_WEIGHT = 3;

const SIZE_VALUES = new Set(["작음", "중간", "큼"]);

export const GA_TIER_LABELS = { 3: "상", 2: "중", 1: "하", 0: "없음" };

/**
 * 이벤트별 사용자 수 순위로 등급을 매깁니다. 상위 1/3 은 상, 가운데는 중, 나머지는 하.
 * 사용자가 0명인 이벤트는 등급을 주지 않습니다(쓰이지 않는 화면을 근거로 삼지 않습니다).
 */
export const buildGaTiers = (usageRows = []) => {
	const ranked = usageRows
		.filter((row) => row.users > 0)
		.toSorted((left, right) => right.users - left.users);
	const tiers = {};

	ranked.forEach((row, index) => {
		const position = index / ranked.length;
		tiers[row.eventName] = position < 1 / 3 ? 3 : position < 2 / 3 ? 2 : 1;
	});

	return tiers;
};

const uniqueStrings = (values) =>
	[...new Set((Array.isArray(values) ? values : []).map((value) => String(value).trim()))].filter(
		Boolean,
	);

/** 모델이 준 매칭 하나를 실제로 있는 근거만 남긴 모양으로 다듬습니다. */
export const normalizeMatch = (raw, { feedbackById, gaTiers, competitorKeys }) => {
	const feedbackIds = uniqueStrings(raw?.feedbackIds).filter((id) => feedbackById.has(id));
	const gaEvents = uniqueStrings(raw?.gaEvents).filter((event) => Object.hasOwn(gaTiers, event));
	const competitors = uniqueStrings(raw?.competitors).filter((key) => competitorKeys.includes(key));
	const gaTier = Math.max(0, ...gaEvents.map((event) => gaTiers[event]));

	return {
		pageId: String(raw?.pageId ?? ""),
		summary: String(raw?.summary ?? "").trim().slice(0, 200),
		size: SIZE_VALUES.has(raw?.size) ? raw.size : "중간",
		scope: String(raw?.scope ?? "").trim().slice(0, 80),
		feedbackIds,
		gaEvents,
		gaTier,
		competitors,
		excluded: raw?.identityConflict === true || raw?.alreadyDone === true,
		excludeReason: String(raw?.excludeReason ?? "").trim().slice(0, 200),
		score: feedbackIds.length * FEEDBACK_WEIGHT + gaTier + competitors.length,
	};
};

/**
 * 후보 카드에 해당하는 매칭만 골라 점수 순으로 freeSlots 개를 돌려줍니다.
 *
 * 근거가 하나도 없는 카드(점수 0)는 빈자리가 있어도 올리지 않습니다(결정 7). 같은 점수면
 * 피드백이 많은 쪽, 그다음 카드 번호가 앞선 쪽(오래된 백로그)을 먼저 둡니다.
 */
export const rankProposals = ({ matches, candidates, feedback, usageRows, competitorKeys, freeSlots }) => {
	const candidateById = new Map(candidates.map((card) => [card.pageId, card]));
	const feedbackById = new Map(feedback.map((item) => [String(item.id), item]));
	const gaTiers = buildGaTiers(usageRows);
	const seen = new Set();

	const scored = (Array.isArray(matches) ? matches : [])
		.map((raw) => normalizeMatch(raw, { feedbackById, gaTiers, competitorKeys }))
		.filter((match) => {
			if (!candidateById.has(match.pageId) || seen.has(match.pageId)) {
				return false;
			}

			seen.add(match.pageId);

			return !match.excluded && match.score > 0;
		})
		.map((match) => ({
			...match,
			card: candidateById.get(match.pageId),
			feedback: match.feedbackIds.map((id) => feedbackById.get(id)),
		}))
		.toSorted(
			(left, right) =>
				right.score - left.score ||
				right.feedbackIds.length - left.feedbackIds.length ||
				left.card.cardId.localeCompare(right.card.cardId, "en", { numeric: true }),
		);

	return scored.slice(0, Math.max(0, freeSlots));
};
