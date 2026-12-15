import {
	useMutation,
	useQueryClient,
	useSuspenseQuery,
} from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";
import { analytics } from "../../../modules/analytics";
import { CategoryService } from "../../../utils";
import { supabaseClientQueryOptions } from "../queries";

export default function useCategoryDeleteMutation() {
	const queryClient = useQueryClient();
	const { data: supabaseClient } = useSuspenseQuery(
		supabaseClientQueryOptions(),
	);

	return useMutation({
		meta: {
			feature: "category",
			operation: "delete",
			stage: "save",
		},
		mutationFn: new CategoryService(supabaseClient).deleteCategory,
		onSuccess: () => {
			analytics.trackEvent({ name: "category_delete" });
			queryClient.invalidateQueries({ queryKey: QUERY_KEY.category() });
		},
	});
}
