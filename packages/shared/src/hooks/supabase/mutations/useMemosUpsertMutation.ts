import {
	useMutation,
	useQueryClient,
	useSuspenseQuery,
} from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";
import type { GetMemoResponse } from "../../../types";
import { MemoService } from "../../../utils";
import { toMemoSaveError } from "../../../utils/memoLimit";

import { supabaseClientQueryOptions } from "../queries";

/** 일괄 메모 저장의 MutationVariables 계약이다. */
type TMutationVariables = GetMemoResponse[];
/** 일괄 메모 저장의 MutationData 계약이다. */
type TMutationData = Awaited<ReturnType<MemoService["upsertMemos"]>>;
/** 일괄 메모 저장의 MutationError 계약이다. */
type TMutationError = Error;

/** 메모를 일괄 저장한 뒤 카테고리와 메모 목록 캐시를 갱신한다. */
const useMemosUpsertMutation = () => {
	const queryClient = useQueryClient();
	const { data: supabaseClient } = useSuspenseQuery(
		supabaseClientQueryOptions(),
	);

	return useMutation<TMutationData, TMutationError, TMutationVariables>({
		meta: {
			feature: "memo",
			operation: "bulk-upsert",
			stage: "save",
		},
		mutationFn: async (request) => {
			const result = await new MemoService(supabaseClient).upsertMemos(request);
			// 한도 거절·RLS 거절을 성공으로 넘기지 않는다. 한도면 호출한 쪽이 안내할 수 있게 바꾼다.
			if (result.error) throw toMemoSaveError(result.error);
			return result;
		},
		onSuccess: async () => {
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: QUERY_KEY.category() }),
				queryClient.invalidateQueries({ queryKey: QUERY_KEY.memos() }),
			]);
		},
	});
};

export default useMemosUpsertMutation;
