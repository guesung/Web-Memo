import {
	useMutation,
	useQueryClient,
	useSuspenseQuery,
} from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";
import { analytics } from "../../../modules/analytics";
import { AuthService } from "../../../utils/Supabase";
import { supabaseClientQueryOptions } from "../queries";

export default function useSignoutMutation() {
	const queryClient = useQueryClient();
	const { data: supabaseClient } = useSuspenseQuery(
		supabaseClientQueryOptions(),
	);

	return useMutation({
		meta: {
			feature: "auth",
			operation: "signout",
			stage: "request",
		},
		mutationFn: new AuthService(supabaseClient).signout,
		onSuccess: () => {
			// 다른 계정이 로그인해도 이전 계정의 구독·완료 현황이 남지 않게 한다.
			queryClient.removeQueries({ queryKey: QUERY_KEY.blogCompletionPrefix() });
			// 헤더가 로그인 상태로 남지 않게 한다. remove하면 suspense 쿼리가 다시 suspend되어 깜빡이므로 무효화한다.
			queryClient.invalidateQueries({ queryKey: QUERY_KEY.user() });
			analytics.trackEvent({ name: "logout" });
		},
	});
}
