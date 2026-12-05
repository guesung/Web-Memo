import { useMutation, useQueryClient } from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";
import { analytics } from "../../../modules/analytics";
import type { MemoRow, MemoSupabaseResponse, MemoTable } from "../../../types";
import { getPageKey, getPathKey, MemoService } from "../../../utils";
import { toMemoSaveError } from "../../../utils/memoLimit";

import { useSupabaseClientQuery } from "../queries";

/** 메모 ID 또는 페이지 URL로 저장 대상을 지정한다. */
interface IFMemoUpsertVariables {
	id?: MemoRow["id"];
	url?: string;
	data: MemoTable["Insert"];
	/** true면 URL로 기존 메모를 찾지 않고 새로 만든다. id가 함께 오면 id가 우선한다. */
	forceInsert?: boolean;
	analyticsSource?: "side_panel";
	analyticsUserId?: string;
	/** 저장 직전 이 페이지의 현재 주소 메모 수. 첫 작성 이벤트에 싣는다 */
	pageMemoCount?: number;
}

/** 저장 후 무효화할 페이지 키. */
interface IFMemoUpsertContext {
	pageKey?: string;
}

/** 명시적인 ID 또는 중복이 없는 페이지 후보에만 메모를 저장한다. */
export default function useMemoUpsertMutation() {
	const queryClient = useQueryClient();
	const { data: supabaseClient } = useSupabaseClientQuery();
	const memoService = new MemoService(supabaseClient);

	return useMutation<
		MemoSupabaseResponse,
		Error,
		IFMemoUpsertVariables,
		IFMemoUpsertContext
	>({
		meta: {
			feature: "memo",
			operation: "upsert",
			stage: "save",
		},
		mutationFn: async ({
			id,
			url,
			data,
			forceInsert = false,
			analyticsSource,
			analyticsUserId,
			pageMemoCount,
		}) => {
			const targetUrl = url ?? data.url;
			let existingMemo: MemoRow | undefined;

			if (id !== undefined) {
				const result = await memoService.getMemoById(id);
				if (result.error) {
					throw result.error;
				}
				existingMemo = result.data?.[0];
				if (!existingMemo) {
					throw new Error("선택한 메모를 찾을 수 없습니다.");
				}
				// 쿼리만 다른 주소의 메모도 후보로 고를 수 있으므로 경로 키로 비교한다. 저장해도 메모의 원래 URL은 그대로다.
				if (
					url &&
					getPathKey(existingMemo.page_key || existingMemo.url) !==
						getPathKey(url)
				) {
					throw new Error("선택한 메모가 현재 페이지에 속하지 않습니다.");
				}
			} else if (targetUrl && !forceInsert) {
				const result = await memoService.getMemoByUrl(targetUrl);
				if (result.error) {
					throw result.error;
				}
				if ((result.data?.length ?? 0) > 1) {
					throw new Error("수정할 메모를 선택해 주세요.");
				}
				existingMemo = result.data?.[0];
			}

			let result: MemoSupabaseResponse;
			try {
				result = existingMemo
					? await memoService.updateMemo({
							id: existingMemo.id,
							request: { ...data, url: existingMemo.url },
						})
					: await memoService.insertMemo(data);
				if (result.error) throw toMemoSaveError(result.error);
			} catch (error) {
				if (analyticsSource && analyticsUserId) {
					analytics.trackMemoSaveResult({
						isSuccess: false,
						source: analyticsSource,
						userId: analyticsUserId,
						error,
					});
				}
				throw error;
			}
			if (analyticsSource && analyticsUserId) {
				analytics.trackMemoSaveResult({
					before: existingMemo,
					after: result.data?.[0],
					isSuccess: true,
					source: analyticsSource,
					userId: analyticsUserId,
				});
			}
			const trackExistingEvents = async () => {
				if (existingMemo) {
					const changedData = Object.fromEntries(
						Object.entries(data).filter(
							([key, value]) => value !== existingMemo[key as keyof MemoRow],
						),
					) as MemoTable["Update"];
					if (Object.keys(changedData).length > 0) {
						await analytics.trackMemoUpdate(changedData);
					}
				} else {
					await analytics.trackEvent({
						name: "memo_first_write",
						...(pageMemoCount !== undefined && {
							params: { page_memo_count: pageMemoCount },
						}),
					});
					await analytics.trackMemoCreate(data);
					// 저장 전 새 메모에 처음 날짜를 배정하는 경우도 배정 이벤트로 센다.
					if (data.plannedDate) {
						await analytics.trackMemoUpdate({ plannedDate: data.plannedDate });
					}
				}
			};
			if (analyticsSource === "side_panel") {
				void trackExistingEvents().catch(() => {
					console.warn("[analytics] 메모 작성 이벤트를 전송하지 못했습니다.");
				});
			} else {
				await trackExistingEvents();
			}

			return result;
		},
		onMutate: ({ url, data }) => {
			const targetUrl = url ?? data.url;
			const pageKey = targetUrl ? getPageKey(targetUrl) : undefined;

			return { pageKey };
		},
		onSuccess: async (_result, variables, context) => {
			await queryClient.invalidateQueries({
				queryKey: QUERY_KEY.memosPaginatedPrefix(),
			});
			await queryClient.invalidateQueries({
				queryKey: QUERY_KEY.memosPlannedPrefix(),
			});
			// 블로그 정주행 완료 표시·완료 수는 메모 내용에서 계산되므로 함께 다시 읽는다.
			await queryClient.invalidateQueries({
				queryKey: QUERY_KEY.blogCompletionPrefix(),
			});
			if (context.pageKey) {
				await queryClient.invalidateQueries({
					queryKey: QUERY_KEY.memo({ url: context.pageKey }),
				});
			}
			if (variables.id !== undefined) {
				await queryClient.invalidateQueries({
					queryKey: QUERY_KEY.memo({ id: variables.id }),
				});
			}
			await queryClient.invalidateQueries({
				queryKey: QUERY_KEY.samePathMemosPrefix(),
			});
		},
	});
}
