import type { LanguageType } from "@src/modules/i18n";
import useTranslation from "@src/modules/i18n/util.client";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@web-memo/ui";

interface IFLogoutPendingDialogProps extends LanguageType {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** 계정으로 옮기지 못한 기기 메모 개수 */
	pendingCount: number;
	onConfirm: () => void;
}

/**
 * 계정으로 아직 옮기지 못한 기기 메모가 있을 때 로그아웃 전에 한 번 확인한다.
 * @description 경고가 아니라 안내에 가깝다. 로그아웃해도 메모는 기기에 남고, 같은 계정으로 다시 로그인하면 이어서 옮겨진다.
 * 현재 사용처: HeaderRight.tsx
 */
export default function LogoutPendingDialog({
	lng,
	open,
	onOpenChange,
	pendingCount,
	onConfirm,
}: IFLogoutPendingDialogProps) {
	const { t } = useTranslation(lng);

	return (
		<AlertDialog open={open} onOpenChange={onOpenChange}>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>
						{t("header.logoutPending.title", { count: pendingCount })}
					</AlertDialogTitle>
					<AlertDialogDescription>
						{t("header.logoutPending.description")}
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>
						{t("header.logoutPending.cancel")}
					</AlertDialogCancel>
					<AlertDialogAction onClick={onConfirm}>
						{t("header.logoutPending.confirm")}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
