"use client";

import LocalizedLink from "@src/components/LocalizedLink";
import type { LanguageType } from "@src/modules/i18n";
import useTranslation from "@src/modules/i18n/util.client";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { PATHS } from "@web-memo/shared/constants";
import { supabaseClientQueryOptions } from "@web-memo/shared/hooks";
import {
	billingQueryKey,
	requestBilling,
} from "@web-memo/shared/hooks/billing";
import { Button, Card, CardContent } from "@web-memo/ui";
import { AlertCircle, CheckCircle2, Info, Loader2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import {
	getOutcomeFromError,
	getOutcomeFromStatus,
	type IFConfirmParams,
	parseCallbackParams,
	type TCallbackInput,
	type TConfirmOutcome,
} from "../_utils";

type TViewState = { status: "processing" } | TConfirmOutcome;

const getInitialState = (input: TCallbackInput): TViewState => {
	if (input.kind === "fail") return { status: "failed", reason: "cancelled" };
	if (input.kind === "invalid") return { status: "failed", reason: "invalid" };

	return { status: "processing" };
};

interface IFBillingCallbackProps extends LanguageType {}

/**
 * 토스 카드 등록 인증 뒤에 돌아오는 화면. 인증 성공은 결제 성공이 아니므로 서버 확정을 거친다.
 *
 * @description 결과를 모르는 상태(202·네트워크 불명)에서는 재결제 버튼 없이 같은 확정 요청만 다시 보낸다.
 * 서버가 같은 요청에 같은 결과를 돌려주므로 두 번 청구되지 않는다.
 */
export default function BillingCallback({ lng }: IFBillingCallbackProps) {
	const { t } = useTranslation(lng);
	const router = useRouter();
	const queryClient = useQueryClient();
	const { data: supabaseClient } = useSuspenseQuery(
		supabaseClientQueryOptions(),
	);
	const searchParams = useSearchParams();
	const [input] = useState(() => parseCallbackParams(searchParams));
	const [state, setState] = useState<TViewState>(() => getInitialState(input));
	const hasStartedRef = useRef(false);

	const confirm = async (params: IFConfirmParams) => {
		setState({ status: "processing" });

		let outcome: TConfirmOutcome;
		try {
			const { status } = await requestBilling<unknown>({
				supabaseClient,
				path: "confirm",
				init: { method: "POST", body: JSON.stringify(params) },
			});
			outcome = getOutcomeFromStatus(status);
		} catch (error) {
			outcome = getOutcomeFromError(error);
		}

		await queryClient.invalidateQueries({ queryKey: billingQueryKey.all() });
		setState(outcome);
		if (outcome.status === "success") {
			router.replace(`/${lng}${PATHS.memosSetting}`);
		}
	};

	// biome-ignore lint/correctness/useExhaustiveDependencies: 마운트 때 한 번만 확정한다. 개발 모드 이중 실행은 ref로 막는다
	useEffect(() => {
		if (input.kind !== "confirm" || hasStartedRef.current) return;
		hasStartedRef.current = true;
		void confirm(input.params);
	}, []);

	const handleRecheck = () => {
		if (input.kind === "confirm") void confirm(input.params);
	};

	return (
		<main className="mx-auto flex min-h-screen w-full max-w-md items-center px-4">
			<Card className="w-full">
				<CardContent className="space-y-4 p-6">
					{state.status === "processing" && (
						<output className="block space-y-2">
							<p className="flex items-center gap-2 font-medium">
								<Loader2 className="size-4 animate-spin" aria-hidden />
								{t("billing.callback.processing.title")}
							</p>
							<p className="text-sm text-muted-foreground">
								{t("billing.callback.processing.note")}
							</p>
						</output>
					)}

					{state.status === "success" && (
						<output className="block space-y-2">
							<p className="flex items-center gap-2 font-medium">
								<CheckCircle2 className="size-4" aria-hidden />
								{t("billing.callback.success.title")}
							</p>
							<p className="text-sm text-muted-foreground">
								{t("billing.callback.success.note")}
							</p>
						</output>
					)}

					{state.status === "unknown" && (
						<>
							<output className="block space-y-2">
								<p className="flex items-center gap-2 font-medium">
									<Info className="size-4" aria-hidden />
									{t("billing.callback.unknown.title")}
								</p>
								<p className="text-sm text-muted-foreground">
									{t("billing.callback.unknown.note")}
								</p>
							</output>
							<div className="flex flex-wrap gap-2">
								<Button onClick={handleRecheck}>
									{t("billing.callback.unknown.recheck")}
								</Button>
								<SettingsLink lng={lng} variant="outline" />
							</div>
						</>
					)}

					{state.status === "failed" && (
						<>
							<div role="alert" className="space-y-2">
								<p className="flex items-center gap-2 font-medium">
									<AlertCircle
										className="size-4 text-destructive"
										aria-hidden
									/>
									{t("billing.callback.failed.title")}
								</p>
								<p className="text-sm text-muted-foreground">
									{t(`billing.callback.failed.${state.reason}`)}
								</p>
							</div>
							<SettingsLink lng={lng} variant="default" isRetry />
						</>
					)}
				</CardContent>
			</Card>
		</main>
	);
}

interface IFSettingsLinkProps extends LanguageType {
	variant: "default" | "outline";
	isRetry?: boolean;
}

function SettingsLink({ lng, variant, isRetry = false }: IFSettingsLinkProps) {
	const { t } = useTranslation(lng);

	return (
		<Button asChild variant={variant}>
			<LocalizedLink lng={lng} href={PATHS.memosSetting}>
				{isRetry
					? t("billing.callback.retry")
					: t("billing.callback.toSettings")}
			</LocalizedLink>
		</Button>
	);
}
