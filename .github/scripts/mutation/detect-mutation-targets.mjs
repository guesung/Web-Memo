// PR에서 바뀐 파일을 stryker.config.json의 mutate 목록과 대조해, 이번에 돌릴 뮤테이션 대상을 고른다.
// 대상 파일이나 그 테스트(<이름>.test.ts)가 바뀌면 그 파일만, 설정 파일이 바뀌면 mutate 전체를 고른다.
// 결과는 GITHUB_OUTPUT의 targets(쉼표 구분, 없으면 빈 값)로 남긴다.
// 사용: node detect-mutation-targets.mjs <base-ref>
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const CONFIG_PATH = "stryker.config.json";

export const selectTargets = ({ mutate, changedFiles }) => {
	const changed = new Set(changedFiles);
	if (changed.has(CONFIG_PATH)) return [...mutate];
	return mutate.filter(
		(file) => changed.has(file) || changed.has(file.replace(/\.ts$/, ".test.ts")),
	);
};

const main = () => {
	const baseRef = process.argv[2];
	if (!baseRef) throw new Error("base ref 인자가 필요합니다.");

	const { mutate } = JSON.parse(readFileSync(CONFIG_PATH, "utf8"));
	const changedFiles = execFileSync("git", ["diff", "--name-only", `${baseRef}...HEAD`], {
		encoding: "utf8",
	})
		.split("\n")
		.filter(Boolean);

	const targets = selectTargets({ mutate, changedFiles });
	console.log(targets.length ? `뮤테이션 대상: ${targets.join(", ")}` : "뮤테이션 대상 변경 없음");

	if (process.env.GITHUB_OUTPUT) {
		appendFileSync(process.env.GITHUB_OUTPUT, `targets=${targets.join(",")}\n`);
	}
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
