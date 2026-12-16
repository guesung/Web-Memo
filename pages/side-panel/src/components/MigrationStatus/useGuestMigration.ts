import { useQueryClient } from "@tanstack/react-query";
import { QUERY_KEY } from "@web-memo/shared/constants";
import { supabaseClientQueryOptions } from "@web-memo/shared/hooks";
import { analytics } from "@web-memo/shared/modules/analytics";
import {
	HighlightService,
	LocalHighlightService,
	LocalMemoService,
	MemoService,
	migrateGuestData,
} from "@web-memo/shared/utils";
import { useCallback, useEffect, useRef, useState } from "react";
import { reportSidePanelError } from "../../utils";
import { type TMigrationStatus, toMigrationStatus } from "./toMigrationStatus";

/**
 * 로그인한 계정으로 기기의 메모·하이라이트를 옮기고 진행 상태를 돌려준다.
 * @description 패널이 열렸을 때와 로그인으로 `userId`가 생겼을 때 한 번씩 시작한다. 두 신호가 모두
 * 같은 `userId`로 모이므로(MemoSectionBody는 `userId`가 바뀌면 다시 마운트된다) 로그인 신호별 분기는 두지 않는다.
 * 옮길 항목이 없으면 안내하지 않는다. 실패분은 기기에 남아 `retry`나 다음 패널 열림에서 이어서 옮겨진다.
 * 현재 사용처: MemoSection/index.tsx
 */
export default function useGuestMigration({ userId }: { userId?: string }) {
	const queryClient = useQueryClient();
	const [status, setStatus] = useState<TMigrationStatus>({ phase: "idle" });
	const isRunningRef = useRef(false);

	const run = useCallback(async () => {
		if (!userId || isRunningRef.current) return;
		isRunningRef.current = true;

		try {
			const memoCount = await new LocalMemoService().countPendingFor(userId);
			const highlightCount = await new LocalHighlightService().countPendingFor(
				userId,
			);
			if (memoCount + highlightCount === 0) return;

			setStatus({ phase: "running", memoCount });
			const supabaseClient = await queryClient.ensureQueryData(
				supabaseClientQueryOptions(),
			);
			const result = await migrateGuestData({
				userId,
				memoStore: new MemoService(supabaseClient),
				highlightStore: new HighlightService(supabaseClient),
			});

			if (result.migratedMemoCount + result.migratedHighlightCount > 0) {
				await Promise.all([
					queryClient.invalidateQueries({ queryKey: QUERY_KEY.memos() }),
					queryClient.invalidateQueries({ queryKey: ["memo"] }),
					queryClient.invalidateQueries({ queryKey: QUERY_KEY.highlights() }),
				]);
			}
			setStatus(toMigrationStatus(result));
			if (!result.isSkipped) {
				const failedCount =
					result.failedMemoCount + result.failedHighlightCount;
				analytics.trackEvent({
					name: "migration_complete",
					params: {
						is_success: failedCount === 0,
						migrated_count:
							result.migratedMemoCount + result.migratedHighlightCount,
						failed_count: failedCount,
					},
				});
			}
		} catch (error) {
			reportSidePanelError({
				error,
				feature: "guest_migration",
				operation: "migrate",
				stage: "run",
			});
			setStatus({ phase: "partial", migratedMemoCount: 0, failedMemoCount: 0 });
			analytics.trackEvent({
				name: "migration_complete",
				params: { is_success: false, migrated_count: 0, failed_count: 0 },
			});
		} finally {
			isRunningRef.current = false;
		}
	}, [userId, queryClient]);

	useEffect(
		function migrateOnLogin() {
			void run();
		},
		[run],
	);

	return {
		status,
		retry: run,
		dismiss: () => setStatus({ phase: "idle" }),
	};
}
