import {
	useMutation,
	useQueryClient,
	useSuspenseQuery,
} from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";
import { analytics } from "../../../modules/analytics";
import { CategoryService } from "../../../utils";
import { supabaseClientQueryOptions } from "../queries";

export default function useCategoryUpdateMutation() {
	const queryClient = useQueryClient();
	const { data: supabaseClient } = useSuspenseQuery(
		supabaseClientQueryOptions(),
	);

	return useMutation({
		meta: {
			feature: "category",
			operation: "update",
			stage: "save",
		},
		mutationFn: new CategoryService(supabaseClient).updateCategory,
		onSuccess: () => {
			analytics.trackEvent({ name: "category_update" });
			queryClient.invalidateQueries({ queryKey: QUERY_KEY.category() });
		},
	});
}
