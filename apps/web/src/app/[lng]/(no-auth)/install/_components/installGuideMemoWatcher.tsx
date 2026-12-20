"use client";

import { useQuery } from "@tanstack/react-query";
import { QUERY_KEY } from "@web-memo/shared/constants";
import { getPageKey, MemoService } from "@web-memo/shared/utils";
import { getSupabaseClient } from "@web-memo/shared/utils/web";
import { useEffect, useRef, useState } from "react";
import {
	type InstallGuideMemo,
	judgeFirstMemoSave,
} from "./installGuideMemoStatus";
import { requestGuestPageMemos } from "./requestGuestPageMemos";

/** 첫 메모를 확인하는 간격. */
const MEMO_POLL_MS = 1_000;

/**
 * 로그인 상태에 맞는 곳에서 첫 메모 저장을 지켜본다. 감지하면 `onSaved`를 부른다.
 * @description 로그인했으면 서버를, 아니면 확장의 기기 메모를 1초마다 조회한다.
 * 조회 경로가 바뀌면 이 컴포넌트가 새로 만들어져 기준선도 새로 잡는다.
 */
export function InstallGuideMemoWatcher({
	source,
	url,
	startedAt,
	isFirstSource,
	onSaved,
}: InstallGuideMemoWatcherProps) {
	const Watcher = source === "server" ? ServerMemoWatcher : GuestMemoWatcher;

	return (
		<Watcher
			url={url}
			startedAt={startedAt}
			isFirstSource={isFirstSource}
			onSaved={onSaved}
		/>
	);
}

function ServerMemoWatcher({
	url,
	startedAt,
	isFirstSource,
	onSaved,
}: MemoWatcherProps) {
	const [memoService] = useState(() => new MemoService(getSupabaseClient()));
	const { data, isSuccess } = useQuery({
		queryKey: QUERY_KEY.memo({ url: getPageKey(url) }),
		queryFn: async () => {
			const result = await memoService.getMemoByUrl(url);
			if (result.error) throw result.error;
			return result;
		},
		refetchInterval: MEMO_POLL_MS,
		refetchOnMount: "always",
		retry: false,
	});

	useDetectNewMemo({
		memos: data?.data ?? [],
		isReady: isSuccess,
		startedAt,
		isFirstSource,
		onSaved,
	});

	return null;
}

function GuestMemoWatcher({
	url,
	startedAt,
	isFirstSource,
	onSaved,
}: MemoWatcherProps) {
	const { data, isSuccess } = useQuery({
		queryKey: ["installGuide", "guestPageMemos", getPageKey(url)],
		queryFn: () => requestGuestPageMemos(url),
		refetchInterval: MEMO_POLL_MS,
		refetchOnMount: "always",
		retry: false,
	});

	useDetectNewMemo({
		memos: data ?? [],
		isReady: isSuccess,
		startedAt,
		isFirstSource,
		onSaved,
	});

	return null;
}

/** 응답마다 첫 메모 저장 여부를 판정한다. 판정 규칙은 `judgeFirstMemoSave`에 있다. */
function useDetectNewMemo({
	memos,
	isReady,
	startedAt,
	isFirstSource,
	onSaved,
}: {
	memos: InstallGuideMemo[];
	isReady: boolean;
	startedAt: number;
	isFirstSource: boolean;
	onSaved: () => void;
}) {
	const baseline = useRef<ReadonlyMap<number, string> | undefined>(undefined);

	useEffect(() => {
		if (!isReady) return;

		const result = judgeFirstMemoSave({
			memos,
			startedAt,
			baseline: baseline.current,
			isFirstSource,
		});
		baseline.current = result.baseline;
		if (result.isSaved) onSaved();
	}, [memos, isReady, startedAt, isFirstSource, onSaved]);
}

export type MemoSource = "server" | "guest";

interface InstallGuideMemoWatcherProps extends MemoWatcherProps {
	source: MemoSource;
}

interface MemoWatcherProps {
	url: string;
	startedAt: number;
	/** 감지를 시작할 때 처음 쓴 조회 경로인지. */
	isFirstSource: boolean;
	onSaved: () => void;
}
