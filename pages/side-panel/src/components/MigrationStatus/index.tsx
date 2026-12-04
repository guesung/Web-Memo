import { I18n } from "@web-memo/shared/utils/extension";
import { Button } from "@web-memo/ui";
import {
	CircleAlertIcon,
	CircleCheckIcon,
	Loader2Icon,
	XIcon,
} from "lucide-react";
import type { TMigrationStatus } from "./toMigrationStatus";

interface IFMigrationStatusProps {
	status: TMigrationStatus;
	onRetry: () => void;
	onClose: () => void;
}

/**
 * 로그인 뒤 기기 메모를 계정으로 옮기는 진행 상태를 메모 폼 위에 한 줄로 알린다.
 * @description 진행 중에는 닫을 수 없고, 완료·일부 실패는 닫기 버튼으로 닫기 전까지 남는다.
 * 옮길 것이 없었으면(`idle`) 아무것도 그리지 않는다. 개수는 메모 기준이다.
 * 현재 사용처: MemoSection/index.tsx
 */
export default function MigrationStatus({
	status,
	onRetry,
	onClose,
}: IFMigrationStatusProps) {
	if (status.phase === "idle") return null;

	const isRunning = status.phase === "running";
	const isPartial = status.phase === "partial";

	return (
		<div
			// biome-ignore lint/a11y/useSemanticElements: output은 phrasing content만 담을 수 있어 버튼을 넣지 못한다
			role="status"
			aria-live="polite"
			data-testid="migration-status"
			data-phase={status.phase}
			className={`mt-2 flex min-w-0 shrink-0 animate-in fade-in items-center gap-2 rounded-md border bg-background px-2 py-1 text-xs motion-reduce:animate-none ${
				isPartial ? "border-destructive/50 text-destructive" : ""
			}`}
		>
			<StatusIcon phase={status.phase} />
			<p
				className={`min-w-0 flex-1 ${isPartial ? "" : "text-muted-foreground"}`}
			>
				{getMessage(status)}
			</p>
			{isPartial && (
				<Button
					type="button"
					variant="link"
					className="h-8 shrink-0 px-0 text-destructive text-xs"
					onClick={onRetry}
				>
					{I18n.get("migration_retry")}
				</Button>
			)}
			{!isRunning && (
				<Button
					type="button"
					variant="ghost"
					size="icon"
					className="size-8 shrink-0"
					aria-label={I18n.get("migration_close")}
					title={I18n.get("migration_close")}
					onClick={onClose}
				>
					<XIcon aria-hidden="true" />
				</Button>
			)}
		</div>
	);
}

const StatusIcon = ({ phase }: { phase: TMigrationStatus["phase"] }) => {
	if (phase === "running") {
		return (
			<Loader2Icon
				className="size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none"
				aria-hidden="true"
			/>
		);
	}
	const Icon = phase === "partial" ? CircleAlertIcon : CircleCheckIcon;
	return (
		<Icon
			className={`size-4 shrink-0 ${phase === "partial" ? "" : "text-muted-foreground"}`}
			aria-hidden="true"
		/>
	);
};

// chrome.i18n에는 복수형 규칙이 없어 1개일 때만 `_one` 키로 단수형 문구를 고른다.
const getCountMessage = (key: string, count: number) =>
	I18n.get(count === 1 ? `${key}_one` : key, String(count));

const getMessage = (status: Exclude<TMigrationStatus, { phase: "idle" }>) => {
	switch (status.phase) {
		case "running":
			return getCountMessage("migration_running", status.memoCount);
		case "done":
			return getCountMessage("migration_done", status.migratedMemoCount);
		case "partial":
			return status.failedMemoCount > 0
				? getCountMessage("migration_partial", status.failedMemoCount)
				: I18n.get("migration_partial_generic");
	}
};
