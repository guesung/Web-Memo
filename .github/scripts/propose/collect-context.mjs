#!/usr/bin/env node
/**
 * 제안 워크플로 ①: 자리를 정리·계산하고, 빈자리가 있으면 후보 카드와 근거를 한 파일에 모읍니다.
 * .github/workflows/propose-backlog.yml 이 호출합니다. 다음 단계(Claude 매칭)는 이 파일만 읽습니다.
 *
 * GITHUB_OUTPUT 에 free_slots·candidate_count 를 남깁니다. 둘 중 하나가 0이면 워크플로는
 * Claude 를 부르지 않고 끝납니다(빈자리가 없거나 올릴 후보가 없을 때 구독 한도를 쓰지 않게).
 *
 * DRY_RUN=true 면 자리 정리를 노션에 쓰지 않고 로그로만 남깁니다. 읽기는 그대로 합니다.
 *
 * 로컬 실행:
 *   NOTION_TOKEN=... DRY_RUN=true node .github/scripts/propose/collect-context.mjs
 */

import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { fetchFeatureUsage } from "../ga/ga4-usage.mjs";
import { readSupabaseUrl } from "../ga/memo-retention.mjs";
import { requestJson } from "../shared/http.mjs";
import { requireEnv } from "../shared/run-context.mjs";
import {
	addDays,
	countOccupiedSlots,
	FEEDBACK_LOOKBACK_DAYS,
	normalizeFeedback,
	PROPOSAL_SLOTS,
	planSlotCleanup,
	readCompetitorKeys,
	selectCandidates,
} from "./collect-candidates.mjs";
import { queryWebMemoCards, readPageTexts, updateProposalState } from "./notion.mjs";

/** 개인 업무 로그 DB. 비밀이 아니라 audit-refactor.yml 과 같은 값을 그대로 씁니다. */
const WORK_LOG_DATABASE_ID = "5f408e05-0015-4532-bcd8-bd36439bec5a";

/** GA 사용량을 보는 기간(일). 주간 리포트와 같은 4주입니다. */
const GA_LOOKBACK_DAYS = 28;

const COMPARISON_PATH = fileURLToPath(
	new URL(
		"../../../apps/web/src/app/[lng]/(no-auth)/compare/chrome-memo-extensions/_constants/comparison.ts",
		import.meta.url,
	),
);

const DEFAULT_CONTEXT_PATH = "artifacts/propose/context.json";

const readSeoulDate = () =>
	new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());

const writeOutputs = (outputs) => {
	const lines = Object.entries(outputs).map(([key, value]) => `${key}=${value}`);

	console.log(lines.join("\n"));

	if (process.env.GITHUB_OUTPUT) {
		appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join("\n")}\n`);
	}
};

/** 근거 피드백. 키가 없으면 경고 후 빈 목록 — 피드백 없이도 GA·경쟁사 근거로 제안은 돕니다. */
const fetchFeedback = async (today) => {
	const serviceRoleKey = process.env.SUPABASE_REPORT_SERVICE_ROLE_KEY;

	if (!serviceRoleKey) {
		console.warn("::warning::SUPABASE_REPORT_SERVICE_ROLE_KEY 가 없어 피드백 근거를 건너뜁니다");

		return [];
	}

	const since = addDays(today, -FEEDBACK_LOOKBACK_DAYS);
	const rows = await requestJson(
		`${readSupabaseUrl()}/rest/v1/feedbacks?select=id,content,created_at&created_at=gte.${since}&order=created_at.desc&limit=500`,
		{
			headers: {
				apikey: serviceRoleKey,
				authorization: `Bearer ${serviceRoleKey}`,
				// 테이블이 feedback 스키마에 있습니다. 빠뜨리면 public 에서 찾다가 404 가 납니다.
				"accept-profile": "feedback",
			},
		},
	);

	return normalizeFeedback(rows);
};

/** GA 기능 사용량. 서비스 계정이 없으면 경고 후 빈 목록입니다. */
const fetchUsageRows = async (today) => {
	const serviceAccountJson = process.env.GA4_SERVICE_ACCOUNT_JSON;
	const propertyId = process.env.GA4_PROPERTY_ID;

	if (!serviceAccountJson || !propertyId) {
		console.warn("::warning::GA4 설정이 없어 GA 사용량 근거를 건너뜁니다");

		return [];
	}

	const report = await fetchFeatureUsage({
		serviceAccountJson,
		propertyId,
		period: { start: addDays(today, -GA_LOOKBACK_DAYS), end: addDays(today, -1) },
	});

	return report.rows.map(({ eventName, users }) => ({ eventName, users }));
};

const main = async () => {
	const token = requireEnv("NOTION_TOKEN");
	const isDryRun = process.env.DRY_RUN === "true";
	const today = readSeoulDate();
	const contextPath = process.env.PROPOSE_CONTEXT_PATH || DEFAULT_CONTEXT_PATH;

	const cards = await queryWebMemoCards({ token, databaseId: WORK_LOG_DATABASE_ID });
	const cleanup = planSlotCleanup(cards);

	for (const item of cleanup) {
		console.log(`자리 정리: ${item.title} → ${item.state}${isDryRun ? " (dry_run, 쓰지 않음)" : ""}`);

		if (!isDryRun) {
			await updateProposalState({
				token,
				pageId: item.pageId,
				state: item.state,
				date: item.state === "보류" ? today : null,
			});
		}
	}

	const occupied = countOccupiedSlots(cards, cleanup);
	const freeSlots = Math.max(0, PROPOSAL_SLOTS - occupied);
	const candidates = freeSlots > 0 ? selectCandidates(cards, today) : [];

	console.log(`자리 ${occupied}/${PROPOSAL_SLOTS} · 빈자리 ${freeSlots} · 후보 ${candidates.length}장`);

	if (freeSlots === 0 || candidates.length === 0) {
		writeOutputs({ free_slots: freeSlots, candidate_count: candidates.length });

		return;
	}

	const [texts, feedback, usageRows] = await Promise.all([
		readPageTexts({ token, pageIds: candidates.map((card) => card.pageId) }),
		fetchFeedback(today),
		fetchUsageRows(today),
	]);

	const context = {
		today,
		occupied,
		freeSlots,
		candidates: candidates.map((card) => ({ ...card, text: texts[card.pageId] ?? "" })),
		feedback,
		usageRows,
		competitorKeys: readCompetitorKeys(readFileSync(COMPARISON_PATH, "utf8")),
	};

	mkdirSync(dirname(contextPath), { recursive: true });
	writeFileSync(contextPath, `${JSON.stringify(context, null, 2)}\n`);
	console.log(
		`근거: 피드백 ${feedback.length}건 · GA 이벤트 ${usageRows.length}개 · 경쟁사 ${context.competitorKeys.length}곳 → ${contextPath}`,
	);

	writeOutputs({ free_slots: freeSlots, candidate_count: candidates.length });
};

await main();
