import { API_SERVER } from "@web-memo/shared/constants";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	getNotificationScheduleErrorMessage,
	useNotificationScheduleAddMutation,
	useNotificationScheduleQuery,
	useNotificationScheduleToggleMutation,
} from "./useNotificationSchedules";

const mocks = vi.hoisted(() => ({
	useQuery: vi.fn((options: unknown) => ({ data: undefined, options })),
	useMutation: vi.fn((options: unknown) => options),
	from: vi.fn(),
}));

vi.mock("@tanstack/react-query", () => ({
	useQuery: mocks.useQuery,
	useMutation: mocks.useMutation,
	useQueryClient: () => ({}),
}));
vi.mock("@/lib/auth/AuthProvider", () => ({
	useAuth: () => ({ isLoggedIn: true, session: { user: { id: "u1" } } }),
}));
vi.mock("@/lib/supabase/client", () => ({
	supabase: {
		auth: {
			getSession: vi.fn(async () => ({
				data: { session: { access_token: "t1" } },
			})),
		},
		from: mocks.from,
	},
}));

const mockFetch = (status: number, body: unknown) => {
	const fetchMock = vi.fn(
		async () => new Response(JSON.stringify(body), { status }),
	);
	vi.stubGlobal("fetch", fetchMock);
	return fetchMock;
};

const lastOptions = <T>(mock: { mock: { lastCall?: unknown[] } }) =>
	mock.mock.lastCall?.[0] as T;

afterEach(() => {
	API_SERVER.dataApi.notification = false;
	vi.unstubAllGlobals();
});

describe("getNotificationScheduleErrorMessage", () => {
	it("Postgres 코드와 API 코드를 같은 안내 문구로 푼다", () => {
		expect(getNotificationScheduleErrorMessage({ code: "23505" })).toBe(
			getNotificationScheduleErrorMessage({ code: "schedule_duplicate" }),
		);
		expect(getNotificationScheduleErrorMessage({ code: "23514" })).toBe(
			getNotificationScheduleErrorMessage({ code: "schedule_limit_reached" }),
		);
		expect(
			getNotificationScheduleErrorMessage({ code: "schedule_duplicate" }),
		).toBe("이미 등록된 시각입니다");
	});
});

describe("알림 시각의 API 전환 플래그", () => {
	it("플래그가 꺼져 있으면 API를 부르지 않는다", async () => {
		const fetchMock = mockFetch(200, { data: [] });
		const order = vi.fn(async () => ({ data: [], error: null }));
		mocks.from.mockReturnValue({ select: () => ({ order }) });

		useNotificationScheduleQuery();
		await lastOptions<{ queryFn: () => Promise<unknown> }>(
			mocks.useQuery,
		).queryFn();

		expect(order).toHaveBeenCalledOnce();
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("목록은 GET /notification-schedules의 시각을 HH:MM으로 줄여 돌려준다", async () => {
		API_SERVER.dataApi.notification = true;
		mockFetch(200, {
			data: [{ id: 1, notifyTime: "08:00:00", isEnabled: true }],
		});

		useNotificationScheduleQuery();
		const schedules = await lastOptions<{ queryFn: () => Promise<unknown> }>(
			mocks.useQuery,
		).queryFn();

		expect(schedules).toEqual([
			{ id: 1, notifyTime: "08:00", isEnabled: true },
		]);
	});

	it("추가는 POST로 HH:MM을 보내고, 409 오류는 기존 안내 문구로 이어진다", async () => {
		API_SERVER.dataApi.notification = true;
		const fetchMock = mockFetch(201, { data: null });

		useNotificationScheduleAddMutation();
		const { mutationFn } = lastOptions<{
			mutationFn: (time: string) => Promise<void>;
		}>(mocks.useMutation);
		await mutationFn("08:30");

		const [, init] = fetchMock.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];
		expect(init.method).toBe("POST");
		expect(JSON.parse(String(init.body))).toEqual({ notifyTime: "08:30" });

		mockFetch(409, { error: "schedule_duplicate" });
		const duplicate = await mutationFn("08:30").catch((error) => error);
		expect(getNotificationScheduleErrorMessage(duplicate)).toBe(
			"이미 등록된 시각입니다",
		);

		mockFetch(409, { error: "schedule_limit_reached" });
		const limit = await mutationFn("09:00").catch((error) => error);
		expect(getNotificationScheduleErrorMessage(limit)).toBe(
			"최대 5개까지 등록할 수 있어요",
		);
	});

	it("켜기/끄기는 PATCH /notification-schedules/:id로 isEnabled만 보낸다", async () => {
		API_SERVER.dataApi.notification = true;
		const fetchMock = mockFetch(200, { data: null });

		useNotificationScheduleToggleMutation();
		const { mutationFn } = lastOptions<{
			mutationFn: (request: {
				id: number;
				isEnabled: boolean;
			}) => Promise<void>;
		}>(mocks.useMutation);
		await mutationFn({ id: 7, isEnabled: false });

		const [url, init] = fetchMock.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];
		expect(new URL(url).pathname).toBe("/notification-schedules/7");
		expect(init.method).toBe("PATCH");
		expect(JSON.parse(String(init.body))).toEqual({ isEnabled: false });
	});
});
