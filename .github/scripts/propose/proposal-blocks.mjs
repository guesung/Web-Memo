/**
 * 제안 메시지 Block Kit(DB-1347 결정 8).
 *
 * 버튼 action_id 는 apps/web/src/modules/slack/proposal.ts 의 PROPOSAL_ACTIONS 와 같아야 합니다.
 * value 에는 노션 페이지 id 만 싣습니다 — 제목·상태는 서버가 누를 때 노션에서 다시 읽습니다.
 */

import { PROPOSAL_SLOTS } from "./collect-candidates.mjs";
import { GA_TIER_LABELS } from "./score.mjs";

const FEEDBACK_ADMIN_URL = "https://www.webmemo.xyz/ko/admin/feedback";

/** 메시지에 펼쳐 보이는 피드백 수. 나머지는 건수로만 셉니다. */
const MAX_FEEDBACK_LINKS = 3;

export const PROPOSAL_BUTTONS = [
	{ actionId: "propose_build", label: "만들자", style: "primary" },
	// 기본값(노션 「Orca 기본값」)과 상관없이 이 제안만 Codex 로 돌릴 때.
	{ actionId: "propose_build_codex", label: "Codex로 만들자" },
	{ actionId: "propose_snooze", label: "보류" },
	{ actionId: "propose_never", label: "다신 제안 X", style: "danger" },
];

/** Slack mrkdwn 에서 링크·서식으로 읽히는 문자를 막습니다. */
export const escapeMrkdwn = (value) =>
	String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

const SOURCE_LABELS = { uninstall: "언인스톨", feedback: "피드백 폼" };

const describeFeedback = (feedback) => {
	if (feedback.length === 0) {
		return null;
	}

	const counts = new Map();

	for (const item of feedback) {
		const label = SOURCE_LABELS[item.source] ?? item.source;
		counts.set(label, (counts.get(label) ?? 0) + 1);
	}

	const bySource = [...counts].map(([label, count]) => `${label} ${count}`).join(", ");
	const links = feedback
		.slice(0, MAX_FEEDBACK_LINKS)
		.map((item) => `<${FEEDBACK_ADMIN_URL}?id=${item.id}|#${item.id}>`)
		.join(" ");

	return `• 피드백 ${feedback.length}건 — ${bySource} ${links}`;
};

const describeGa = (proposal) =>
	proposal.gaTier > 0
		? `• GA: ${proposal.gaEvents.map((event) => `\`${event}\``).join(", ")} 사용 ${GA_TIER_LABELS[proposal.gaTier]}`
		: null;

const describeCompetitors = (proposal) =>
	proposal.competitors.length > 0
		? `• 경쟁사 ${proposal.competitors.length}곳 — ${proposal.competitors.join(", ")}`
		: null;

/**
 * 제안 하나의 메시지. occupied 는 이 제안까지 포함한 자리 수입니다.
 *
 * @returns {{ text: string, blocks: object[] }}
 */
export const buildProposalMessage = ({ proposal, occupied }) => {
	const { card } = proposal;
	const evidence = [
		describeFeedback(proposal.feedback),
		describeGa(proposal),
		describeCompetitors(proposal),
	].filter(Boolean);
	const size = proposal.scope ? `${proposal.size} (${escapeMrkdwn(proposal.scope)})` : proposal.size;
	const cardLink = card.url ? `<${card.url}|${card.cardId || "카드 열기"}>` : card.cardId;

	return {
		text: `💡 이거 만들까요? ${card.title}`,
		blocks: [
			{
				type: "section",
				text: {
					type: "mrkdwn",
					text: [
						`💡 *이거 만들까요?* (자리 ${occupied}/${PROPOSAL_SLOTS})`,
						`*${escapeMrkdwn(card.title)}*`,
						...(proposal.summary ? [escapeMrkdwn(proposal.summary)] : []),
					].join("\n"),
				},
			},
			{
				type: "section",
				text: {
					type: "mrkdwn",
					text: [
						`*근거 (점수 ${proposal.score})*`,
						...evidence,
						`예상 크기: ${size}`,
						`카드: ${cardLink}`,
					].join("\n"),
				},
			},
			{
				type: "actions",
				block_id: "proposal_actions",
				elements: PROPOSAL_BUTTONS.map((button) => ({
					type: "button",
					action_id: button.actionId,
					text: { type: "plain_text", text: button.label },
					value: card.pageId,
					...(button.style ? { style: button.style } : {}),
				})),
			},
		],
	};
};

/** 노션 카드 `## 논의 필요`에 남길 한 줄. */
export const buildDiscussionLine = ({ proposal, date, messageUrl }) => {
	const parts = [
		`[제안 ${date}] 점수 ${proposal.score}`,
		`피드백 ${proposal.feedbackIds.length}건${proposal.feedbackIds.length ? `(#${proposal.feedbackIds.join(", #")})` : ""}`,
		`GA ${GA_TIER_LABELS[proposal.gaTier]}${proposal.gaEvents.length ? `(${proposal.gaEvents.join(", ")})` : ""}`,
		`경쟁사 ${proposal.competitors.length ? proposal.competitors.join(", ") : "없음"}`,
		`예상 크기 ${proposal.size}`,
	];

	return `${parts.join(" · ")}${messageUrl ? ` — Slack: ${messageUrl}` : ""}`;
};
