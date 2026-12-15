import { LoginSection } from "@src/components";
import { useSuspenseQuery } from "@tanstack/react-query";
import {
	supabaseClientQueryOptions,
	userQueryOptions,
} from "@web-memo/shared/hooks";
import type { ReactElement } from "react";

export default function withAuthentication(
	WrappedComponent: () => ReactElement,
) {
	const AuthenticatedComponent = () => {
		const { data: supabaseClient } = useSuspenseQuery(
			supabaseClientQueryOptions(),
		);
		const { data: user } = useSuspenseQuery(userQueryOptions(supabaseClient));

		if (user?.data.user) return <WrappedComponent />;
		return <LoginSection />;
	};

	return AuthenticatedComponent;
}
