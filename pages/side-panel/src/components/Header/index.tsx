import { useQuery } from "@tanstack/react-query";
import { tabQueryOptions } from "@web-memo/shared/hooks";
import { I18n } from "@web-memo/shared/utils/extension";
import { Button, IconTooltip } from "@web-memo/ui";
import { GlobeIcon, SettingsIcon } from "lucide-react";
import { ToggleTheme } from "./components";

export default function Header() {
	return (
		<header className="shrink-0 mt-4 flex items-center justify-between gap-2">
			<HeaderTabInfo />
			<div className="flex gap-1 shrink-0">
				<ToggleTheme />
				<IconTooltip label={I18n.get("open_settings")}>
					<Button
						variant="outline"
						size="sm"
						aria-label={I18n.get("open_settings")}
						onClick={() => chrome.runtime.openOptionsPage()}
					>
						<SettingsIcon size={16} />
					</Button>
				</IconTooltip>
			</div>
		</header>
	);
}

function HeaderTabInfo() {
	const { data: tab } = useQuery(tabQueryOptions());

	return (
		<div className="flex items-center gap-2 min-w-0 flex-1">
			{tab?.favIconUrl ? (
				<img
					src={tab.favIconUrl}
					alt=""
					className="size-5 shrink-0"
					onError={(e) => {
						e.currentTarget.style.display = "none";
					}}
				/>
			) : (
				<GlobeIcon className="size-5 shrink-0 text-muted-foreground" />
			)}
			<span className="truncate text-sm font-medium" title={tab?.title || ""}>
				{tab?.title ?? "Web Memo"}
			</span>
		</div>
	);
}
