// Stryker JSON 리포트(mutation-testing-report-schema)를 파일별 점수 표(마크다운)로 바꿔 표준 출력에 쓴다.
// 워크플로가 이 출력을 GITHUB_STEP_SUMMARY에 붙인다.
// 사용: node summarize-mutation-report.mjs [reports/mutation/mutation.json]
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const DETECTED = new Set(["Killed", "Timeout"]);
const UNDETECTED = new Set(["Survived", "NoCoverage"]);

const countStatuses = (mutants) => {
	const counts = { Killed: 0, Timeout: 0, Survived: 0, NoCoverage: 0 };
	for (const { status } of mutants) {
		if (status in counts) counts[status] += 1;
	}
	return counts;
};

const toScore = (counts) => {
	const detected = [...DETECTED].reduce((sum, key) => sum + counts[key], 0);
	const valid = detected + [...UNDETECTED].reduce((sum, key) => sum + counts[key], 0);
	return valid === 0 ? "-" : `${((detected / valid) * 100).toFixed(1)}%`;
};

export const summarize = (report) => {
	const rows = Object.entries(report.files)
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([file, { mutants }]) => ({ file, counts: countStatuses(mutants) }));

	const total = countStatuses(Object.values(report.files).flatMap(({ mutants }) => mutants));

	const line = (name, counts) =>
		`| ${name} | ${toScore(counts)} | ${counts.Killed} | ${counts.Timeout} | ${counts.Survived} | ${counts.NoCoverage} |`;

	return [
		"## 뮤테이션 테스트",
		"",
		"| 파일 | 점수 | Killed | Timeout | Survived | NoCoverage |",
		"| --- | --- | --- | --- | --- | --- |",
		...rows.map(({ file, counts }) => line(`\`${file}\``, counts)),
		line("**합계**", total),
		"",
		"보고 전용입니다. 점수와 관계없이 체크는 통과합니다. 살아남은 변종은 아티팩트의 HTML 리포트에서 확인합니다.",
	].join("\n");
};

const main = () => {
	const path = process.argv[2] ?? "reports/mutation/mutation.json";
	console.log(summarize(JSON.parse(readFileSync(path, "utf8"))));
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
