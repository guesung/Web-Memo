"use client";

import { getLocalizedHref } from "@src/components/LocalizedLink/getLocalizedHref";
import type { Language } from "@src/modules/i18n";
import { PATHS } from "@web-memo/shared/constants";
import { analytics } from "@web-memo/shared/modules/analytics";
import { CheckIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
	InstallGuideMemoWatcher,
	type MemoSource,
} from "./installGuideMemoWatcher";
import { useInstallGuideProgress } from "./installGuideProgress";
import {
	getActiveStepIndex,
	getCompletedStepCount,
} from "./installGuideStepIndex";
import { LoginCTA } from "./loginCTA";

/**
 * 설치 가이드의 두 단계. 패널이 열리면 2단계(메모 쓰기)로 강조를 옮기고, 첫 메모가 저장되면 두 단계 모두 완료로 바꾼다.
 */
export function InstallGuideSteps({
	lng,
	extCid,
	steps,
	completedLabel,
	memoStatusLabels,
}: InstallGuideStepsProps) {
	const { isPanelOpen, hasSavedMemo } = useInstallGuideProgress();
	const activeIndex = getActiveStepIndex({ isPanelOpen });
	const completedStepCount = getCompletedStepCount({
		isPanelOpen,
		hasSavedMemo,
	});
	const [startedAt] = useState(() => Date.now());
	const isMountedRef = useRef(false);

	useEffect(() => {
		if (!isMountedRef.current) {
			isMountedRef.current = true;
			return;
		}
		if (activeIndex < 1) return;
		void analytics
			.trackEvent({
				name: "install_guide_step_reach",
				params: { step_name: "panel_open" },
			})
			.catch((error) =>
				console.warn(
					"[analytics] install_guide_step_reach 전송에 실패했습니다.",
					error,
				),
			);
	}, [activeIndex]);

	return (
		<div className="md:col-span-2">
			<ol className="flex flex-col gap-3">
				{steps.map((step, index) => {
					const isCompleted = index < completedStepCount;

					return (
						<li
							key={step.title}
							aria-current={
								index === activeIndex && !isCompleted ? "step" : undefined
							}
							className={`flex gap-4 rounded-lg border bg-card p-5 transition-opacity ${index === activeIndex && !isCompleted ? "border-primary" : "border-border"} ${isCompleted ? "opacity-60" : ""}`}
						>
							<span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-bold text-primary">
								{isCompleted ? (
									<CheckIcon className="size-4" aria-label={completedLabel} />
								) : (
									index + 1
								)}
							</span>
							<div>
								<h2 className="mb-2 text-base font-semibold">{step.title}</h2>
								<p className="text-sm leading-relaxed text-muted-foreground">
									{step.description}
								</p>
							</div>
						</li>
					);
				})}
			</ol>
			<MemoStatus
				lng={lng}
				extCid={extCid}
				startedAt={startedAt}
				labels={memoStatusLabels}
			/>
		</div>
	);
}

function MemoStatus({ lng, extCid, startedAt, labels }: MemoStatusProps) {
	const router = useRouter();
	const hasTrackedSavedRef = useRef(false);
	const [url, setUrl] = useState("");
	const [firstSource, setFirstSource] = useState<MemoSource | null>(null);
	const {
		isPanelOpen,
		isLoggedIn,
		isLoginChecked,
		hasSavedMemo,
		markMemoSaved,
	} = useInstallGuideProgress();
	const source = getMemoSource({
		isPanelOpen,
		isLoginChecked,
		isLoggedIn,
		hasSavedMemo,
	});
	const handleMemoClick = () => {
		void analytics
			.trackEvent({ name: "install_guide_memos_click" })
			.catch((error) =>
				console.warn(
					"[analytics] install_guide_memos_click 전송에 실패했습니다.",
					error,
				),
			);
		router.push(getLocalizedHref(lng, PATHS.memos) as string);
	};

	const handleSaved = useCallback(() => {
		markMemoSaved();
		if (!source || hasTrackedSavedRef.current) return;
		hasTrackedSavedRef.current = true;
		void analytics
			.trackEvent({ name: "install_guide_memo_saved", params: { source } })
			.catch((error) =>
				console.warn(
					"[analytics] install_guide_memo_saved 전송에 실패했습니다.",
					error,
				),
			);
	}, [markMemoSaved, source]);

	useEffect(() => setUrl(window.location.href), []);
	useEffect(() => {
		if (source) setFirstSource((current) => current ?? source);
	}, [source]);

	return (
		<div className="mt-4">
			{source && url && (
				<InstallGuideMemoWatcher
					key={source}
					source={source}
					url={url}
					startedAt={startedAt}
					isFirstSource={(firstSource ?? source) === source}
					onSaved={handleSaved}
				/>
			)}
			<output className="mb-3 flex items-center gap-2 text-sm text-muted-foreground">
				{hasSavedMemo && (
					<CheckIcon className="size-4 shrink-0 text-primary" aria-hidden />
				)}
				<span className={hasSavedMemo ? "text-foreground" : undefined}>
					{getStatusText({ hasSavedMemo, isLoggedIn, labels })}
				</span>
			</output>
			{hasSavedMemo && !isLoggedIn && (
				<>
					<LoginCTA
						lng={lng}
						extCid={extCid}
						label={labels.guestLoginCta}
						variant="button"
						position="after_save"
					/>
					<p className="mt-2 text-xs text-muted-foreground">
						{labels.guestLoginNote}
					</p>
				</>
			)}
			{hasSavedMemo && isLoggedIn && (
				<button
					type="button"
					onClick={handleMemoClick}
					className="w-full rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
				>
					{labels.memosCta}
				</button>
			)}
		</div>
	);
}

/**
 * 첫 메모를 지켜볼 조회 경로. 지켜볼 때가 아니면 `null`이다.
 * @description 패널이 열린 뒤부터, 로그인 여부가 정해진 뒤에, 저장을 감지하기 전까지만 지켜본다.
 */
function getMemoSource({
	isPanelOpen,
	isLoginChecked,
	isLoggedIn,
	hasSavedMemo,
}: {
	isPanelOpen: boolean;
	isLoginChecked: boolean;
	isLoggedIn: boolean;
	hasSavedMemo: boolean;
}): MemoSource | null {
	if (!isPanelOpen || !isLoginChecked || hasSavedMemo) return null;
	return isLoggedIn ? "server" : "guest";
}

function getStatusText({
	hasSavedMemo,
	isLoggedIn,
	labels,
}: {
	hasSavedMemo: boolean;
	isLoggedIn: boolean;
	labels: MemoStatusLabels;
}) {
	if (!hasSavedMemo) return labels.pending;
	return isLoggedIn ? labels.saved : labels.guestSaved;
}

interface InstallGuideStepsProps {
	lng: Language;
	extCid?: string;
	steps: { title: string; description: string }[];
	completedLabel: string;
	memoStatusLabels: MemoStatusLabels;
}

interface MemoStatusLabels {
	pending: string;
	saved: string;
	memosCta: string;
	guestSaved: string;
	guestLoginCta: string;
	guestLoginNote: string;
}

interface MemoStatusProps {
	lng: Language;
	extCid?: string;
	startedAt: number;
	labels: MemoStatusLabels;
}
