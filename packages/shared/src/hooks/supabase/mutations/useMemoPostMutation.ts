import {
	useMutation,
	useQueryClient,
	useSuspenseQuery,
} from "@tanstack/react-query";
import { NoMemosError, QUERY_KEY } from "../../../constants";
import { analytics } from "../../../modules/analytics";
import type { MemoSupabaseResponse, MemoTable } from "../../../types";
import { MemoService } from "../../../utils";
import { toMemoSaveError } from "../../../utils/memoLimit";

import { supabaseClientQueryOptions } from "../queries";

/** 메모 생성 요청의 오류 타입이다. */
type TMutationError = Error;

/** 메모를 생성하고 모든 메모 목록 캐시를 갱신한다. */
const useMemoPostMutation = () => {
	const queryClient = useQueryClient();
	const { data: supabaseClient } = useSuspenseQuery(
		supabaseClientQueryOptions(),
	);
	const memoService = new MemoService(supabaseClient);

	return useMutation<MemoSupabaseResponse, TMutationError, MemoTable["Insert"]>(
		{
			meta: {
				feature: "memo",
				operation: "create",
				stage: "save",
			},
			mutationFn: async (request) => {
				const result = await memoService.insertMemo(request);
				if (result.error || !result.data) {
					throw result.error
						? toMemoSaveError(result.error)
						: new NoMemosError();
				}

				return result;
			},
			onSuccess: async (_result, request) => {
				void analytics.trackMemoCreate(request);
				await queryClient.invalidateQueries({ queryKey: QUERY_KEY.memos() });
			},
		},
	);
};

export default useMemoPostMutation;
