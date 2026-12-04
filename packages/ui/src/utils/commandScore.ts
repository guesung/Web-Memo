/**
 * cmdk 1.0.0의 기본 검색 점수 함수(command-score)를 옮긴 것
 *
 * @description
 * cmdk는 이 함수를 export하지 않는다. 카테고리 팝업은 단축키 번호를 화면 순서와 맞추려고
 * `shouldFilter={false}`로 직접 거르는데, 검색 결과·순서가 지금과 같아야 하므로 원본을 그대로 옮겼다.
 * 원본: https://github.com/pacocoursey/cmdk (MIT)
 */

const SCORE_CONTINUE_MATCH = 1;
const SCORE_SPACE_WORD_JUMP = 0.9;
const SCORE_NON_SPACE_WORD_JUMP = 0.8;
const SCORE_CHARACTER_JUMP = 0.17;
const SCORE_TRANSPOSITION = 0.1;
const PENALTY_SKIPPED = 0.999;
const PENALTY_CASE_MISMATCH = 0.9999;
const PENALTY_NOT_COMPLETE = 0.99;

const IS_GAP_REGEXP = /[\\/_+.#"@[({&]/;
const COUNT_GAPS_REGEXP = /[\\/_+.#"@[({&]/g;
const IS_SPACE_REGEXP = /[\s-]/;
const COUNT_SPACE_REGEXP = /[\s-]/g;

function commandScoreInner(
	string: string,
	abbreviation: string,
	lowerString: string,
	lowerAbbreviation: string,
	stringIndex: number,
	abbreviationIndex: number,
	memoizedResults: Record<string, number>,
): number {
	if (abbreviationIndex === abbreviation.length) {
		return stringIndex === string.length
			? SCORE_CONTINUE_MATCH
			: PENALTY_NOT_COMPLETE;
	}

	const memoizeKey = `${stringIndex},${abbreviationIndex}`;
	const memoized = memoizedResults[memoizeKey];
	if (memoized !== undefined) return memoized;

	const abbreviationChar = lowerAbbreviation.charAt(abbreviationIndex);
	let index = lowerString.indexOf(abbreviationChar, stringIndex);
	let highScore = 0;

	while (index >= 0) {
		let score = commandScoreInner(
			string,
			abbreviation,
			lowerString,
			lowerAbbreviation,
			index + 1,
			abbreviationIndex + 1,
			memoizedResults,
		);

		if (score > highScore) {
			if (index === stringIndex) {
				score *= SCORE_CONTINUE_MATCH;
			} else if (IS_GAP_REGEXP.test(string.charAt(index - 1))) {
				score *= SCORE_NON_SPACE_WORD_JUMP;
				const wordBreaks = string
					.slice(stringIndex, index - 1)
					.match(COUNT_GAPS_REGEXP);
				if (wordBreaks && stringIndex > 0) {
					score *= PENALTY_SKIPPED ** wordBreaks.length;
				}
			} else if (IS_SPACE_REGEXP.test(string.charAt(index - 1))) {
				score *= SCORE_SPACE_WORD_JUMP;
				const spaceBreaks = string
					.slice(stringIndex, index - 1)
					.match(COUNT_SPACE_REGEXP);
				if (spaceBreaks && stringIndex > 0) {
					score *= PENALTY_SKIPPED ** spaceBreaks.length;
				}
			} else {
				score *= SCORE_CHARACTER_JUMP;
				if (stringIndex > 0) {
					score *= PENALTY_SKIPPED ** (index - stringIndex);
				}
			}

			if (string.charAt(index) !== abbreviation.charAt(abbreviationIndex)) {
				score *= PENALTY_CASE_MISMATCH;
			}
		}

		if (
			(score < SCORE_TRANSPOSITION &&
				lowerString.charAt(index - 1) ===
					lowerAbbreviation.charAt(abbreviationIndex + 1)) ||
			(lowerAbbreviation.charAt(abbreviationIndex + 1) ===
				lowerAbbreviation.charAt(abbreviationIndex) &&
				lowerString.charAt(index - 1) !==
					lowerAbbreviation.charAt(abbreviationIndex))
		) {
			const transposedScore = commandScoreInner(
				string,
				abbreviation,
				lowerString,
				lowerAbbreviation,
				index + 1,
				abbreviationIndex + 2,
				memoizedResults,
			);
			if (transposedScore * SCORE_TRANSPOSITION > score) {
				score = transposedScore * SCORE_TRANSPOSITION;
			}
		}

		if (score > highScore) highScore = score;
		index = lowerString.indexOf(abbreviationChar, index + 1);
	}

	memoizedResults[memoizeKey] = highScore;
	return highScore;
}

function formatInput(string: string) {
	return string.toLowerCase().replace(COUNT_SPACE_REGEXP, " ");
}

/** 검색어가 값과 얼마나 맞는지 0~1로 돌려준다. 0이면 맞지 않는다 */
export function commandScore(
	value: string,
	search: string,
	keywords?: string[],
): number {
	const target =
		keywords && keywords.length > 0 ? `${value} ${keywords.join(" ")}` : value;
	return commandScoreInner(
		target,
		search,
		formatInput(target),
		formatInput(search),
		0,
		0,
		{},
	);
}
