import type { LanguageType } from "@src/modules/i18n";
import getTranslation from "@src/modules/i18n/util.server";
import { PATHS } from "@web-memo/shared/constants";
import { SidebarGroup, SidebarMenu } from "@web-memo/ui";
import { Bookmark, Highlighter, Home } from "lucide-react";

import { MEMO_STATUS_PATHS } from "../../_utils/memoStatusPaths";
import SidebarNavItem from "./SidebarNavItem";

/** 메모 종류별 탐색 항목을 표시하는 섹션. 위시·읽는 중·중요는 「내 메모」 안의 상태 필터다. */
const SidebarMainSection = async ({ lng }: LanguageType) => {
	const { t } = await getTranslation(lng);

	return (
		<SidebarGroup className="p-0">
			<SidebarMenu className="gap-0">
				<SidebarNavItem
					lng={lng}
					href={PATHS.memos}
					activePaths={MEMO_STATUS_PATHS}
					label={t("sideBar.memo")}
					icon={<Home size={16} className="text-primary" />}
					iconChipClassName="bg-primary/10 group-hover:bg-primary/20"
				/>
				<SidebarNavItem
					lng={lng}
					href={PATHS.highlights}
					label={t("sideBar.highlight")}
					icon={
						<Highlighter
							size={16}
							className="text-amber-600 dark:text-amber-400"
						/>
					}
					iconChipClassName="bg-amber-100 dark:bg-amber-900/30 group-hover:bg-amber-200 dark:group-hover:bg-amber-800/40"
				/>
				<SidebarNavItem
					lng={lng}
					href={PATHS.favorites}
					label={t("sideBar.favorite")}
					icon={
						<Bookmark size={16} className="text-sky-600 dark:text-sky-400" />
					}
					iconChipClassName="bg-sky-100 dark:bg-sky-900/30 group-hover:bg-sky-200 dark:group-hover:bg-sky-800/40"
				/>
			</SidebarMenu>
		</SidebarGroup>
	);
};

export default SidebarMainSection;
