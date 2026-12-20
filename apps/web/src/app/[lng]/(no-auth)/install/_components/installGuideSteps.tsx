"use client";

import { getLocalizedHref } from "@src/components/LocalizedLink/getLocalizedHref";
import type { Language } from "@src/modules/i18n";
import { useQuery } from "@tanstack/react-query";
import { PATHS, QUERY_KEY } from "@web-memo/shared/constants";
import { analytics } from "@web-memo/shared/modules/analytics";
import { getPageKey, MemoService } from "@web-memo/shared/utils";
import { getSupabaseClient } from "@web-memo/shared/utils/web";
import { CheckIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { hasNewSavedMemo } from "./installGuideMemoStatus";
import { useInstallGuideProgress } from "./installGuideProgress";
import {
	getActiveStepIndex,
	getCompletedStepCount,
} from "./installGuideStepIndex";

/**
 * 설치 가이드의 두 단계. 패널이 열리면 2단계(메모 쓰기)로 강조를 옮기고, 첫 메모가 저장되면 두 단계 모두 완료로 바꾼다.
 */
export function InstallGuideSteps({
	lng,
	steps,
	completedLabel,
	memoLinkLabel,
	memoPendingLabel,
	memoSavedLabel,
}: InstallGuideStepsProps) {
	const { isPanelOpen, isLoggedIn, hasSavedMemo } = useInstallGuideProgress();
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
				params: { step: activeIndex + 1 },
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
			<MemoLink
				lng={lng}
				isActive={isPanelOpen && isLoggedIn}
				startedAt={startedAt}
				label={memoLinkLabel}
				pendingLabel={memoPendingLabel}
				savedLabel={memoSavedLabel}
			/>
		</div>
	);
}

function MemoLink({
	lng,
	isActive,
	startedAt,
	label,
	pendingLabel,
	savedLabel,
}: MemoLinkProps) {
	const router = useRouter();
	const [url, setUrl] = useState("");
	const { hasSavedMemo: isSaved, markMemoSaved } = useInstallGuideProgress();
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

	useEffect(() => setUrl(window.location.href), []);

	return (
		<div className="mt-4">
			{isActive && url && !isSaved && (
				<MemoStatusWatcher
					url={url}
					startedAt={startedAt}
					onSaved={markMemoSaved}
				/>
			)}
			<output className="mb-2 block text-xs text-muted-foreground">
				{isSaved ? savedLabel : pendingLabel}
			</output>
			<button
				type="button"
				disabled={!isSaved}
				onClick={handleMemoClick}
				className="w-full rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground enabled:hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
			>
				{label}
			</button>
		</div>
	);
}

function MemoStatusWatcher({
	url,
	startedAt,
	onSaved,
}: MemoStatusWatcherProps) {
	const [memoService] = useState(() => new MemoService(getSupabaseClient()));
	const baseline = useRef<Map<number, string> | undefined>(undefined);
	const { data, isSuccess } = useQuery({
		queryKey: QUERY_KEY.memo({ url: getPageKey(url) }),
		queryFn: async () => {
			const result = await memoService.getMemoByUrl(url);
			if (result.error) throw result.error;
			return result;
		},
		refetchInterval: 1_000,
		refetchOnMount: "always",
		retry: false,
	});

	useEffect(() => {
		if (!isSuccess) return;
		const memos = data?.data ?? [];
		if (hasNewSavedMemo(memos, startedAt, baseline.current)) onSaved();
		baseline.current ??= new Map(memos.map((memo) => [memo.id, memo.memo]));
	}, [data, isSuccess, onSaved, startedAt]);

	return null;
}

interface InstallGuideStepsProps {
	lng: Language;
	steps: { title: string; description: string }[];
	completedLabel: string;
	memoLinkLabel: string;
	memoPendingLabel: string;
	memoSavedLabel: string;
}

interface MemoLinkProps {
	lng: Language;
	isActive: boolean;
	startedAt: number;
	label: string;
	pendingLabel: string;
	savedLabel: string;
}

interface MemoStatusWatcherProps {
	url: string;
	startedAt: number;
	onSaved: () => void;
}
