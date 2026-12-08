import { notifySlackSafely } from "./api";
import { SLACK_APPROVER_USER_ID } from "./config";
import { dispatchProposal } from "./github";
import {
	fetchOrcaDefaults,
	fetchProposalCard,
	type IFOrcaDefaults,
	updateNotionPageProperties,
} from "./notion";

/**
 * 백로그 제안 메시지의 버튼 처리(DB-1347 1단계).
 *
 * 메시지는 .github/scripts/propose/proposal-blocks.mjs 가 만들고, 버튼 value 에는 노션 페이지 id만
 * 실립니다. 여기서는 누른 사람이 승인자인지, 카드가 아직 답을 기다리는지(제안됨) 확인한 뒤 카드를 바꿉니다.
 *
 * - 만들자: 제안 상태=진행 중, 시작 단계=기획, 실행 상태=요청됨 → notion-orca 러너가 /web-memo:idea 를 시작합니다.
 *   실행할 Mac·실행 에이전트는 「Orca 기본값」 DB의 웹 메모 행에서 읽어 같은 요청에 적습니다(러너는 빈 에이전트를 받지 않습니다).
 * - Codex로 만들자: 만들자와 같되 실행 에이전트만 Codex 로 적습니다. Mac 은 기본값을 따릅니다.
 * - 보류: 제안 상태=보류, 제안일=오늘 → 4주 뒤 다시 후보가 됩니다.
 * - 다신 제안 X: 제안 상태=다신 X.
 * 보류·다신 X 는 자리를 비우므로 propose-backlog.yml 을 바로 실행해 다음 후보를 올립니다.
 */

/** 버튼 action_id 접두사. 라우트가 이 접두사로 제안 버튼을 가릅니다. */
export const PROPOSAL_ACTION_ID_PREFIX = "propose_";

export type TProposalDecision = "build" | "buildCodex" | "snooze" | "never";

const DECISION_BY_ACTION_ID: Record<string, TProposalDecision> = {
	propose_build: "build",
	propose_build_codex: "buildCodex",
	propose_snooze: "snooze",
	propose_never: "never",
};

const DECISION_LABELS: Record<TProposalDecision, string> = {
	build: "✅ 만들기로 함",
	buildCodex: "✅ Codex로 만들기로 함",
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

/** Orca 기본값을 읽는 프로젝트 이름. 업무 로그 `프로젝트` 옵션과 같습니다. */
const ORCA_PROJECT = "웹 메모";

const isBuild = (decision: TProposalDecision): boolean =>
	decision === "build" || decision === "buildCodex";

/** 서버가 그대로 적을 수 있는 에이전트. `자동`은 사용량 스크립트로 골라야 해서 서버가 대신 정하지 않습니다. */
const EXPLICIT_AGENTS = new Set(["Claude Code", "Codex"]);

const buildProperties = (
	decision: TProposalDecision,
	orca: IFOrcaDefaults | null,
): Record<string, unknown> => {
	if (isBuild(decision) && orca) {
		// Mac 을 요청됨과 같은 요청에 적어야, 다른 Mac 의 러너가 먼저 카드를 가져가지 않습니다.
		return {
			"제안 상태": { select: { name: "진행 중" } },
			"시작 단계": { select: { name: "기획" } },
			"실행 에이전트": { select: { name: orca.agent } },
			"실행할 Mac": orca.mac
				? { select: { name: orca.mac } }
				: { select: null },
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

		const defaults = isBuild(decision)
			? await fetchOrcaDefaults(ORCA_PROJECT)
			: null;
		// Codex로 만들자는 에이전트만 덮어씁니다. 기본값이 `자동`이어도 Codex 로 갈 수 있습니다.
		const orca =
			defaults && decision === "buildCodex"
				? { ...defaults, agent: "Codex" }
				: defaults;

		if (orca && !EXPLICIT_AGENTS.has(orca.agent)) {
			throw new Error(
				`Orca 기본값의 실행 에이전트가 「${orca.agent || "빈 값"}」이라 서버가 고를 수 없어요. 노션 Orca 기본값에서 Claude Code나 Codex로 정해 주세요`,
			);
		}

		await updateNotionPageProperties({
			pageId,
			properties: buildProperties(decision, orca),
		});

		let dispatchNote = "";

		if (!isBuild(decision)) {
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
