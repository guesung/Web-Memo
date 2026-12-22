import { API_SERVER, SUPABASE } from "../../constants";
import type { MemoSupabaseClient, SettingTable } from "../../types";
import { requestApiResult } from "../apiServer";

type TSettingUpsertRequest = Omit<SettingTable["Insert"], "user_id">;

/**
 * 사용자 메모 설정을 조회하고 저장한다.
 * @description `API_SERVER.dataApi.setting`이 켜져 있으면 API 서버(`/settings`)로, 꺼져 있으면 Supabase로 처리한다.
 * 두 경로 모두 실패하면 던지고, 성공하면 `{ data }`를 돌려준다.
 */
export class SettingService {
	supabaseClient: MemoSupabaseClient;

	constructor(supabaseClient: MemoSupabaseClient) {
		this.supabaseClient = supabaseClient;
	}

	getSetting = async () => {
		const result = API_SERVER.dataApi.setting
			? await requestApiResult<SettingTable["Row"] | null>(
					this.supabaseClient,
					"/settings",
				)
			: await this.supabaseClient
					.schema(SUPABASE.table.memo)
					.from(SUPABASE.table.setting)
					.select("*")
					.maybeSingle();

		if (result.error) {
			throw result.error;
		}

		return result;
	};

	upsertSetting = async (request: TSettingUpsertRequest) =>
		API_SERVER.dataApi.setting
			? this.upsertSettingFromApi(request)
			: this.upsertSettingFromSupabase(request);

	private upsertSettingFromApi = async (request: TSettingUpsertRequest) => {
		const result = await requestApiResult<SettingTable["Row"]>(
			this.supabaseClient,
			"/settings",
			{ method: "PUT", body: request },
		);

		if (result.error) {
			throw result.error;
		}

		return result;
	};

	private upsertSettingFromSupabase = async (
		request: TSettingUpsertRequest,
	) => {
		const { data, error: authError } = await this.supabaseClient.auth.getUser();

		if (authError) {
			throw authError;
		}

		if (!data.user) {
			throw new Error("Setting update requires an authenticated user");
		}

		const result = await this.supabaseClient
			.schema(SUPABASE.table.memo)
			.from(SUPABASE.table.setting)
			.upsert({ ...request, user_id: data.user.id }, { onConflict: "user_id" })
			.select()
			.single();

		if (result.error) {
			throw result.error;
		}

		return result;
	};
}
