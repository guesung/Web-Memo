import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { buildActionBlock } from "../shared/slack-blocks.mjs";
import {
	postRootMessage,
	readSlackEnv,
	sendSlackMessage,
} from "../shared/slack-api.mjs";
import {
	collectDeployPrs,
	detectAffectedByScript,
	RANGE,
} from "./collect-deploy-prs.mjs";
import { parseLatestRefSha, TARGETS } from "./record-deploy.mjs";
import {
	buildPreviewContext,
	parsePreviewSummaries,
} from "./preview-summary.mjs";
import {
	buildArtifactDownloadUrl,
	fetchRunArtifacts,
} from "./run-artifacts.mjs";

const labels = { web: "🌐 웹", extension: "🧩 확장", app: "📱 앱" };
const escape = (value) =>
	value
		.replace(/[\r\n]/g, " ")
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.slice(0, 210);
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const section = (text) => ({
	type: "section",
	text: { type: "mrkdwn", text, verbatim: true },
});

export const collectPreview = ({
	ref,
	logRef = "origin/deploy-log",
	detect = detectAffectedByScript,
}) => {
	const files = git("ls-tree", "--name-only", logRef).split("\n");
	const cache = new Map();
	const detectAffected = (args) => {
		if (!cache.has(args.headRef)) cache.set(args.headRef, detect(args));
		return cache.get(args.headRef);
	};
	return TARGETS.map((target) => {
		const file = target + ".md";
		const record = files.includes(file) ? git("show", logRef + ":" + file) : "";
		const previousSha = parseLatestRefSha(record);
		if (record && !previousSha)
			return { target, kind: "invalid", prs: [], warnings: [] };
		return {
			target,
			baseline: record.match(/^## (.+)$/m)?.[1],
			...collectDeployPrs({
				previousSha,
				ref,
				target,
				detectAffected,
				includeDirect: true,
			}),
		};
	});
};

const status = {
	[RANGE.first]: "첫 배포 기록이 없어 비교할 수 없습니다.",
	[RANGE.rollback]:
		"이전 버전으로 돌아가는 배포입니다. 비교 링크를 확인하세요.",
	[RANGE.diverged]: "배포 이력이 갈라졌거나 기준 커밋을 찾을 수 없습니다.",
	invalid: "배포 기록을 읽지 못했습니다.",
};

const linkLabels = {
	web: "웹 미리보기",
	extension: "확장 다운로드",
	app: "Android AAB 다운로드",
};

const targetSections = ({ report, summary, repo, ref, runId, url }) => {
	const { target, kind, prs, previousSha, baseline, warnings } = report;
	const lines = [
		`*${labels[target]}*${baseline ? " · " + escape(baseline.slice(0, 90)) : ""}`,
	];
	if (previousSha && previousSha !== ref)
		lines.push(
			`<${repo}/compare/${previousSha}..${ref}|전체 코드 비교 (저장소)>`,
		);
	if (url) lines.push(`<${url}|${linkLabels[target]}>`);
	if (!prs.length)
		return [section([...lines, status[kind] ?? "변경 없음"].join("\n"))];
	if (warnings.length)
		lines.push(
			`! 영향 판정에 실패한 변경 ${warnings.length}건도 포함했습니다.`,
		);
	if (summary?.changes.length)
		lines.push(
			"*주요 변경 (AI)*",
			...summary.changes
				.slice(0, 3)
				.map((line) => `• ${escape(line.slice(0, 130))}`),
		);

	const changes = [`*관련 변경 ${prs.length}건*`];
	for (const { number, sha, title } of prs.slice(0, 5)) {
		const link = number
			? `pull/${number}|#${number}`
			: `commit/${sha}|${sha.slice(0, 7)}`;
		changes.push(`• <${repo}/${link}> ${escape(title.slice(0, 90))}`);
	}
	if (prs.length > 5)
		changes.push(
			`외 ${prs.length - 5}건 · <${repo}/actions/runs/${runId}|전체 목록>`,
		);
	const checks = summary?.checks.length
		? summary.checks
		: prs
				.slice(0, 3)
				.map(({ title }) => `${title.slice(0, 95)} — 변경 전후 동작 확인`);
	const checklist = [
		summary?.checks.length ? "*중점 테스트 (AI 제안)*" : "*중점 테스트*",
		...checks.slice(0, 4).map((line) => `☐ ${escape(line.slice(0, 130))}`),
	];
	return [
		section(lines.join("\n")),
		section(changes.join("\n")),
		section(checklist.join("\n")),
	];
};

export const buildPreviewPayload = ({
	reports,
	summaries = {},
	ref,
	repository,
	requestedBy,
	runId,
	links = {},
	eligible = [],
}) => {
	const repo = `https://github.com/${repository}`;
	const mention = /^[UW][A-Z0-9]+$/.test(requestedBy ?? "")
		? `<@${requestedBy}> `
		: "";
	const text = `배포 예정 · master ${ref.slice(0, 7)}`;
	const blocks = [
		section(
			`${mention}*${text}* · <${repo}/commit/${ref}|커밋 보기>\n웹은 마지막 운영 배포, 확장·앱은 마지막 제출 기록 기준입니다.`,
		),
	];
	for (const report of reports) {
		blocks.push(
			{ type: "divider" },
			...targetSections({
				report,
				summary: summaries[report.target],
				repo,
				ref,
				runId,
				url: links[report.target],
			}),
		);
	}
	if (eligible.length)
		blocks.push(buildActionBlock({ targets: eligible, ref, refSubject: text }));
	return { text, blocks };
};

export const artifactLinks = ({ artifacts, repository, runId }) => {
	const links = {};
	for (const { expired, name, id } of artifacts) {
		if (expired) continue;
		const host = name.match(/^web-preview-([a-z0-9-]+\.vercel\.app)$/)?.[1];
		if (host) links.web = "https://" + host;
		const target = name.startsWith("extension-production-")
			? "extension"
			: name === "android-build-ci"
				? "app"
				: null;
		if (target)
			links[target] = buildArtifactDownloadUrl({
				repository,
				runId,
				serverUrl: "https://github.com",
				artifactId: id,
			});
	}
	return links;
};

const resolveBuild = async ({ repository, ref, token }) => {
	try {
		const runs = JSON.parse(
			execFileSync(
				"gh",
				[
					"api",
					"repos/" +
						repository +
						"/actions/workflows/ci.yml/runs?branch=master&event=push&head_sha=" +
						ref +
						"&per_page=1",
				],
				{ encoding: "utf8", timeout: 10000 },
			),
		).workflow_runs;
		const run = runs[0];
		if (!run || run.head_sha !== ref) return {};
		const artifacts = await fetchRunArtifacts({
			repository,
			runId: run.id,
			token,
		});
		const links = artifactLinks({ artifacts, repository, runId: run.id });
		return {
			links,
			eligible: run.conclusion === "success" ? Object.keys(links) : [],
		};
	} catch {
		console.warn("::warning::빌드 결과를 조회하지 못했습니다.");
		return {};
	}
};

export const buildPreviewList = (reports) =>
	reports
		.map(({ target, prs, kind }) => {
			const rows = prs.map(
				({ number, sha, title }) =>
					(number ? "#" + number : sha.slice(0, 7)) +
					" " +
					title.replace(/[\r\n]/g, " ").slice(0, 180),
			);
			return (
				"### " +
				labels[target] +
				" · " +
				prs.length +
				"건\n\n" +
				(rows.length
					? rows.map((row) => "    " + row).join("\n")
					: (status[kind] ?? "변경 없음"))
			);
		})
		.join("\n\n");

const main = async () => {
	const {
		GITHUB_SHA: ref,
		GITHUB_REPOSITORY: repository,
		RUNNER_TEMP: dir,
		REQUESTED_BY: requestedBy,
	} = process.env;
	const path = dir + "/deploy-preview.json";
	if (process.argv[2] === "collect") {
		const reports = collectPreview({ ref });
		writeFileSync(path, JSON.stringify(reports));
		appendFileSync(
			process.env.GITHUB_STEP_SUMMARY,
			buildPreviewList(reports) + "\n",
		);
		const context = reports
			.filter((r) => r.prs.length)
			.map(buildPreviewContext);
		writeFileSync("preview-context.json", JSON.stringify(context));
		appendFileSync(
			process.env.GITHUB_OUTPUT,
			"has_changes=" + Boolean(context.length) + "\n",
		);
		return;
	}
	const reports = JSON.parse(readFileSync(path, "utf8"));
	const summaries = parsePreviewSummaries(process.env.PREVIEW_RESULT ?? "");
	const slack = readSlackEnv();
	const build = await resolveBuild({
		repository,
		ref,
		token: process.env.GH_TOKEN,
	});
	const payload = buildPreviewPayload({
		reports,
		summaries,
		repository,
		ref,
		requestedBy,
		runId: process.env.GITHUB_RUN_ID,
		links: build.links,
		eligible: slack.threadTs ? [] : build.eligible,
	});
	const result = slack.threadTs
		? await sendSlackMessage({ payload, slack })
		: await postRootMessage({ payload, ...slack });
	if (!result.ok) throw new Error("배포 예정 리포트를 전송하지 못했습니다.");
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
	await main();
