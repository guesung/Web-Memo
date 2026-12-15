/** 배포 전 Claude 입력 맥락과 structured_output 검증. 외부 쓰기는 호출자가 담당한다. */

import { execFileSync } from "node:child_process";

const TARGETS = ["web", "extension", "app"];
const MAX_PRS = 12;
const MAX_TITLE = 160;
const MAX_STAT = 250;
const MAX_DESCRIPTION = 350;
const MAX_LINES = 5;
const MAX_LINE = 160;
const SHA_PATTERN = /^[0-9a-f]{40}$/i;
const SECRET_PATTERN =
	/BEGIN [A-Z ]*PRIVATE KEY|"private_key"|private_key_id|gh[opsu]_[A-Za-z0-9]{20,}/;

const getDiffStat = (sha) => {
	try {
		return execFileSync("git", ["diff", "--stat", `${sha}^1`, sha], {
			encoding: "utf8",
			stdio: ["ignore", "pipe", "pipe"],
			maxBuffer: 64 * 1024,
		}).slice(0, MAX_STAT);
	} catch {
		return "";
	}
};

const getDescription = (sha) => {
	try {
		return execFileSync("git", ["log", "-1", "--format=%b", sha], {
			encoding: "utf8",
			stdio: ["ignore", "pipe", "pipe"],
			maxBuffer: 64 * 1024,
		})
			.trim()
			.slice(0, MAX_DESCRIPTION);
	} catch {
		return "";
	}
};

/**
 * PR 제목·머지 본문·변경 파일 통계만 전달한다. 파일 내용이나 비밀값을 AI 입력에 싣지 않는다.
 * 처음 MAX_PRS건만 AI에 주고 실제 전체 PR 수는 별도 보존한다.
 *
 * @param {{ target: 'web' | 'extension' | 'app', prs: Array<{number: number | null, title: string, sha: string}>, getStat?: (sha: string) => string, getBody?: (sha: string) => string }} options
 */
export const buildPreviewContext = ({
	target,
	prs,
	getStat = getDiffStat,
	getBody = getDescription,
}) => {
	if (!TARGETS.includes(target) || !Array.isArray(prs)) {
		throw new Error("유효하지 않은 배포 미리보기 입력");
	}

	const entries = prs.slice(0, MAX_PRS).map((pr) => ({
		number: Number.isInteger(pr.number) ? pr.number : null,
		title: String(pr.title ?? "").slice(0, MAX_TITLE),
		sha: SHA_PATTERN.test(pr.sha) ? pr.sha : "",
		description: SHA_PATTERN.test(pr.sha)
			? String(getBody(pr.sha)).slice(0, MAX_DESCRIPTION)
			: "",
		files: SHA_PATTERN.test(pr.sha)
			? String(getStat(pr.sha)).slice(0, MAX_STAT)
			: "",
	}));

	return {
		target,
		prs: entries,
		omittedCount: Math.max(0, prs.length - entries.length),
	};
};

const cleanLines = (value) =>
	(Array.isArray(value) ? value : [])
		.filter((line) => typeof line === "string")
		.map((line) =>
			line
				.replace(/<[^>]*>/g, "")
				.trim()
				.slice(0, MAX_LINE),
		)
		.filter(Boolean)
		.slice(0, MAX_LINES);

/**
 * claude-code-action/base-action의 structured_output을 Slack 표시용으로 제한한다.
 * 실패/부정형은 빈 객체를 돌려 호출자가 PR 제목으로 대체한다.
 * @param {unknown} raw
 * @returns {Record<string, {changes: string[], checks: string[]}>}
 */
export const parsePreviewSummaries = (raw) => {
	try {
		const serialized = typeof raw === "string" ? raw : JSON.stringify(raw);
		if (!serialized || SECRET_PATTERN.test(serialized)) return {};
		const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
			return {};
		const result = {};
		for (const target of TARGETS) {
			const value = parsed[target];
			if (
				!value ||
				!Array.isArray(value.changes) ||
				!Array.isArray(value.checks)
			)
				continue;
			const changes = cleanLines(value.changes);
			const checks = cleanLines(value.checks);
			if (changes.length === 0 && checks.length === 0) continue;
			result[target] = { changes, checks };
		}
		return result;
	} catch {
		return {};
	}
};
