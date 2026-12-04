#!/usr/bin/env node
/**
 * 제안 워크플로 ③: Claude 매칭 결과에 점수를 매겨 빈자리만큼 Slack에 제안하고 카드를 제안됨으로 바꿉니다.
 *
 * 모델 출력(MATCH_RESULT)은 믿지 않습니다. score.mjs 가 실제로 있는 근거만 남기고 점수를 다시 셉니다.
 * 노션·Slack 쓰기는 이 스크립트만 합니다 — 모델에게는 읽기 도구만 줍니다.
 *
 * DRY_RUN=true 면 보낼 메시지와 카드 갱신을 로그로만 남깁니다.
 *
 * 로컬 실행:
 *   MATCH_RESULT='{"matches":[...]}' DRY_RUN=true node .github/scripts/propose/post-proposals.mjs
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { postSlackMessage } from "../shared/slack-api.mjs";
import { requireEnv } from "../shared/run-context.mjs";
import { appendDiscussionLine, updateProposalState } from "./notion.mjs";
import { buildDiscussionLine, buildProposalMessage } from "./proposal-blocks.mjs";
import { rankProposals } from "./score.mjs";

const DEFAULT_CONTEXT_PATH = "artifacts/propose/context.json";

/** 웹 메모 Slack 워크스페이스 주소. 메시지 링크를 chat.getPermalink 없이 만듭니다. */
const SLACK_WORKSPACE_URL = "https://web-memohq.slack.com";

export const buildMessageUrl = (channel, ts) =>
	`${SLACK_WORKSPACE_URL}/archives/${channel}/p${String(ts).replace(".", "")}`;

/** 모델 출력은 JSON 문자열 또는 객체입니다. matches 배열이 없으면 던집니다 — 빈 결과를 "후보 없음"으로 오인하지 않게. */
export const parseMatchResult = (raw) => {
	const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;

	if (!parsed || !Array.isArray(parsed.matches)) {
		throw new Error("매칭 결과에 matches 배열이 없습니다");
	}

	return parsed.matches;
};

const main = async () => {
	const isDryRun = process.env.DRY_RUN === "true";
	const context = JSON.parse(
		readFileSync(process.env.PROPOSE_CONTEXT_PATH || DEFAULT_CONTEXT_PATH, "utf8"),
	);
	const proposals = rankProposals({
		matches: parseMatchResult(requireEnv("MATCH_RESULT")),
		candidates: context.candidates,
		feedback: context.feedback,
		usageRows: context.usageRows,
		competitorKeys: context.competitorKeys,
		freeSlots: context.freeSlots,
	});

	if (proposals.length === 0) {
		console.log("제안할 후보 없음 — 근거가 있는 후보가 없습니다");

		return;
	}

	const token = isDryRun ? "" : requireEnv("NOTION_TOKEN");
	const botToken = isDryRun ? "" : requireEnv("SLACK_BOT_TOKEN");
	const channel = requireEnv("SLACK_CHANNEL_ID");
	let occupied = context.occupied;

	for (const proposal of proposals) {
		occupied += 1;
		const message = buildProposalMessage({ proposal, occupied });

		if (isDryRun) {
			console.log(`[dry_run] ${proposal.card.cardId} ${proposal.card.title} — 점수 ${proposal.score}`);
			console.log(JSON.stringify(message, null, 2));
			console.log(buildDiscussionLine({ proposal, date: context.today, messageUrl: null }));
			continue;
		}

		const posted = await postSlackMessage({ token: botToken, channel, payload: message });

		// 게시하지 못한 제안은 카드를 제안됨으로 두지 않습니다. 답할 메시지가 없는데 자리만 차지하게 됩니다.
		if (!posted.ok) {
			throw new Error(`Slack 게시 실패(${proposal.card.cardId}): ${posted.error}`);
		}

		await updateProposalState({
			token,
			pageId: proposal.pageId,
			state: "제안됨",
			date: context.today,
		});
		await appendDiscussionLine({
			token,
			pageId: proposal.pageId,
			line: buildDiscussionLine({
				proposal,
				date: context.today,
				messageUrl: buildMessageUrl(channel, posted.ts),
			}),
		});

		console.log(`제안: ${proposal.card.cardId} ${proposal.card.title} — 점수 ${proposal.score}`);
	}
};

// 테스트가 buildMessageUrl·parseMatchResult 를 import 할 때는 실행하지 않습니다.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
	await main();
}
