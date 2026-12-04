import { notifySlackSafely } from "./api";
import { SLACK_APPROVER_USER_ID } from "./config";
import { dispatchProposal } from "./github";
import { fetchProposalCard, updateNotionPageProperties } from "./notion";

/**
 * 백로그 제안 메시지의 버튼 처리(DB-1347 1단계).
 *
 * 메시지는 .github/scripts/propose/proposal-blocks.mjs 가 만들고, 버튼 value 에는 노션 페이지 id만
 * 실립니다. 여기서는 누른 사람이 승인자인지, 카드가 아직 답을 기다리는지(제안됨) 확인한 뒤 카드를 바꿉니다.
 *
 * - 만들자: 제안 상태=진행 중, 시작 단계=기획, 실행 상태=요청됨 → notion-orca 러너가 /web-memo:idea 를 시작합니다.
 *   실행할 Mac·실행 에이전트는 비워 Orca 기본값을 따릅니다.
 * - 보류: 제안 상태=보류, 제안일=오늘 → 4주 뒤 다시 후보가 됩니다.
 * - 다신 제안 X: 제안 상태=다신 X.
 * 보류·다신 X 는 자리를 비우므로 propose-backlog.yml 을 바로 실행해 다음 후보를 올립니다.
 */

/** 버튼 action_id 접두사. 라우트가 이 접두사로 제안 버튼을 가릅니다. */
export const PROPOSAL_ACTION_ID_PREFIX = "propose_";

export type TProposalDecision = "build" | "snooze" | "never";

const DECISION_BY_ACTION_ID: Record<string, TProposalDecision> = {
	propose_build: "build",
	propose_snooze: "snooze",
	propose_never: "never",
};

const DECISION_LABELS: Record<TProposalDecision, string> = {
	build: "✅ 만들기로 함",
	snooze: "⏸️ 보류함 (4주 뒤 다시 후보)",
	never: "🚫 다시 제안하지 않음",
};

/** action_id 를 결정으로 바꿉니다. 모르는 값이면 null. */
export const parseProposalDecision = (
	actionId: string,
): TProposalDecision | null => DECISION_BY_ACTION_ID[actionId] ?? null;

/** 서울 기준 오늘(YYYY-MM-DD). 노션 제안일은 날짜만 씁니다. */
const readSeoulDate = (): string =>
	new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(
		new Date(),
	);

const buildProperties = (
	decision: TProposalDecision,
): Record<string, unknown> => {
	if (decision === "build") {
		return {
			"제안 상태": { select: { name: "진행 중" } },
			"시작 단계": { select: { name: "기획" } },
			"실행 상태": { select: { name: "요청됨" } },
		};
	}

	if (decision === "snooze") {
		return {
			"제안 상태": { select: { name: "보류" } },
			제안일: { date: { start: readSeoulDate() } },
		};
	}

	return { "제안 상태": { select: { name: "다신 X" } } };
};

/**
 * 원 메시지에서 버튼만 걷어 내고 결과 한 줄을 붙입니다. 같은 제안을 다시 누를 수 없게 합니다.
 * response_url 은 봇 토큰 없이 원 메시지를 바꿀 수 있습니다.
 */
const replaceProposalMessage = async ({
	responseUrl,
	blocks,
	text,
}: {
	responseUrl: string;
	blocks: Array<{ type?: string }>;
	text: string;
}): Promise<void> => {
	const response = await fetch(responseUrl, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			replace_original: true,
			text,
			blocks: [
				...blocks.filter((block) => block.type !== "actions"),
				{ type: "context", elements: [{ type: "mrkdwn", text }] },
			],
		}),
	});
	const body = (await response.text()).trim();

	if (!response.ok || body !== "ok") {
		console.error(
			`제안 메시지 갱신 실패: ${response.status} ${body.slice(0, 200)}`,
		);
	}
};

export const handleProposalAction = async ({
	actionId,
	pageId,
	userId,
	responseUrl,
	messageBlocks,
}: {
	actionId: string;
	pageId: string;
	userId: string;
	responseUrl: string;
	/** 버튼이 달린 원 메시지의 블록. 결과를 붙여 다시 그릴 때 씁니다. */
	messageBlocks: Array<{ type?: string }>;
}): Promise<void> => {
	const decision = parseProposalDecision(actionId);

	if (!decision || !pageId) {
		await notifySlackSafely({
			responseUrl,
			isEphemeral: true,
			text: "⚠️ 알 수 없는 제안 버튼입니다",
		});

		return;
	}

	if (userId !== SLACK_APPROVER_USER_ID) {
		await notifySlackSafely({
			responseUrl,
			isEphemeral: true,
			text: "제안에는 승인자만 답할 수 있어요. 카드는 그대로 둡니다.",
		});

		return;
	}

	try {
		const card = await fetchProposalCard(pageId);

		// 두 번 누르거나 메시지가 갱신되기 전에 다시 누른 경우. 현재 상태로 판정해 한 번만 처리합니다.
		if (card.proposalState !== "제안됨") {
			await notifySlackSafely({
				responseUrl,
				isEphemeral: true,
				text: `이미 처리된 제안이에요 (현재: ${card.proposalState || "없음"})`,
			});

			return;
		}

		await updateNotionPageProperties({
			pageId,
			properties: buildProperties(decision),
		});

		let dispatchNote = "";

		if (decision !== "build") {
			try {
				await dispatchProposal();
			} catch (error) {
				console.error("propose-backlog.yml 실행 실패:", error);
				dispatchNote = " · 다음 제안은 내일 정기 점검 때 올라와요";
			}
		}

		const title = card.url ? `<${card.url}|${card.title}>` : card.title;

		await replaceProposalMessage({
			responseUrl,
			blocks: messageBlocks,
			text: `${DECISION_LABELS[decision]} — ${title} · <@${userId}>${dispatchNote}`,
		});
	} catch (error) {
		// 노션 갱신이 실패하면 메시지(버튼)는 그대로 둬 다시 누를 수 있게 하고, 사유만 본인에게 알립니다.
		await notifySlackSafely({
			responseUrl,
			isEphemeral: true,
			text: `⚠️ 카드를 바꾸지 못했어요 — ${error instanceof Error ? error.message.slice(0, 200) : String(error)}`,
		});
	}
};
