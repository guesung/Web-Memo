import { randomUUID } from "node:crypto";
import { createBillingAdminClient } from "./admin";
import {
	calculateMaxReservationMicros,
	getAiEntitlement,
	type IFAiEntitlement,
	readAiPricing,
} from "./aiUsage";
import {
	FREE_MEMO_LIMIT,
	HISTORY_LIMIT,
	PAYMENT_FAILURE_NOTICE_MS,
	SUBSCRIPTION_ORDER_NAME,
	SUBSCRIPTION_PRICE_KRW,
} from "./config";
import { decryptBillingKey } from "./crypto";
import {
	computeChargePeriod,
	getKstDayOfMonth,
	isInitialChargeKey,
	parseRenewalChargeKey,
} from "./period";
import {
	chargeTossBillingKey,
	type IFTossPayment,
	isDefinitiveTossRejection,
	isFullyRefunded,
	isPartiallyRefunded,
	isPaymentConfirmed,
	TossApiError,
} from "./toss";

/** 청구 한 건의 상태입니다(`billing.charge_status`). */
export type TChargeStatus = "pending" | "succeeded" | "failed" | "unknown";

/** 청구 시도 결과입니다. */
export interface IFChargeResult {
	orderId: string;
	status: TChargeStatus;
	failureCode?: string | null;
}

/** 원장 한 줄에서 서버가 쓰는 필드입니다. */
export interface IFChargeRow {
	id: string;
	user_id: string;
	order_id: string;
	idempotency_key: string;
	amount_krw: number;
	status: TChargeStatus;
	requested_at: string;
	resolved_at: string | null;
	failure_code: string | null;
	raw_response: Record<string, unknown> | null;
}

const CHARGE_COLUMNS =
	"id,user_id,order_id,idempotency_key,amount_krw,status,requested_at,resolved_at,failure_code,raw_response";

const billingSchema = () => createBillingAdminClient().schema("billing");

/** 첫 청구·갱신 청구가 이미 활성 구독 때문에 막혔음을 나타냅니다. */
export class ActiveSubscriptionError extends Error {
	constructor() {
		super("ACTIVE_SUBSCRIPTION_EXISTS");
	}
}

/** 카드(빌링키)가 등록되지 않았음을 나타냅니다. */
export class BillingKeyMissingError extends Error {
	constructor() {
		super("BILLING_KEY_NOT_REGISTERED");
	}
}

/** 해결되지 않은(pending·unknown) 청구를 찾습니다. 계정당 최대 1건입니다. */
export const findUnresolvedCharge = async (
	userId: string,
): Promise<IFChargeRow | null> => {
	const { data, error } = await billingSchema()
		.from("charges")
		.select(CHARGE_COLUMNS)
		.eq("user_id", userId)
		.in("status", ["pending", "unknown"])
		.limit(1)
		.maybeSingle();

	if (error) {
		throw error;
	}

	return data as IFChargeRow | null;
};

/** 멱등 키로 이미 만든 청구를 찾습니다. */
export const findChargeByIdempotencyKey = async (
	userId: string,
	idempotencyKey: string,
): Promise<IFChargeRow | null> => {
	const { data, error } = await billingSchema()
		.from("charges")
		.select(CHARGE_COLUMNS)
		.eq("user_id", userId)
		.eq("idempotency_key", idempotencyKey)
		.maybeSingle();

	if (error) {
		throw error;
	}

	return data as IFChargeRow | null;
};

/** 현재 유료 기간 안에 있는 구독인지 확인합니다. */
export const hasActivePeriod = async (userId: string): Promise<boolean> => {
	const { data, error } = await billingSchema()
		.from("subscriptions")
		.select("user_id")
		.eq("user_id", userId)
		.eq("status", "active")
		.gt("current_period_end", new Date().toISOString())
		.maybeSingle();

	if (error) {
		throw error;
	}

	return Boolean(data);
};

/**
 * 갱신 기간 계산에 쓰는 anchor(첫 성공 청구일의 KST 일)를 구합니다.
 * @description 가장 최근의 성공한 첫 청구(initial)가 현재 구독 흐름의 시작입니다. 해지 후 재구독하면 새 anchor가 됩니다.
 */
const resolveAnchorDay = async (userId: string): Promise<number> => {
	const { data: firstCharge, error } = await billingSchema()
		.from("charges")
		.select("requested_at,raw_response")
		.eq("user_id", userId)
		.eq("status", "succeeded")
		.like("idempotency_key", "initial:%")
		.order("requested_at", { ascending: false })
		.limit(1)
		.maybeSingle();

	if (error) {
		throw error;
	}

	if (firstCharge) {
		const approvedAt = (firstCharge.raw_response as IFTossPayment | null)
			?.approvedAt;
		const anchor = new Date(approvedAt ?? firstCharge.requested_at);

		if (!Number.isNaN(anchor.getTime())) {
			return getKstDayOfMonth(anchor);
		}
	}

	const { data: subscription } = await billingSchema()
		.from("subscriptions")
		.select("current_period_start")
		.eq("user_id", userId)
		.maybeSingle();

	return getKstDayOfMonth(
		new Date(subscription?.current_period_start ?? Date.now()),
	);
};

/**
 * 승인된 결제를 원장 기간으로 확정합니다(DB 한 트랜잭션: 청구 확정 + 구독 기간 부여, 1회).
 * @description 승인 응답의 주문·금액·상태를 대조한 뒤에만 호출됩니다. 같은 주문을 다시 확정해도 결과는 같습니다.
 */
export const completeCharge = async (
	charge: IFChargeRow,
	payment: IFTossPayment,
): Promise<void> => {
	if (
		!isPaymentConfirmed(payment, {
			orderId: charge.order_id,
			amountKrw: charge.amount_krw,
		})
	) {
		throw new Error("PAYMENT_NOT_CONFIRMED");
	}

	const approvedAt = new Date(payment.approvedAt ?? charge.requested_at);

	if (Number.isNaN(approvedAt.getTime())) {
		throw new Error("PAYMENT_PERIOD_INVALID");
	}

	const period = computeChargePeriod({
		idempotencyKey: charge.idempotency_key,
		approvedAt,
		anchorDay: parseRenewalChargeKey(charge.idempotency_key)
			? await resolveAnchorDay(charge.user_id)
			: getKstDayOfMonth(approvedAt),
	});
	const { error } = await billingSchema().rpc("complete_subscription_charge", {
		target_user_id: charge.user_id,
		target_order_id: charge.order_id,
		target_period_start: period.start.toISOString(),
		target_period_end: period.end.toISOString(),
		target_payment_key: payment.paymentKey,
		// 동의·가격 버전 같은 서버 메타는 원장 응답 옆에 보존한다.
		target_payment: {
			...payment,
			webmemo: charge.raw_response?.webmemo ?? null,
		},
	});

	if (error) {
		throw error;
	}

	if (isInitialChargeKey(charge.idempotency_key)) {
		// 재구독이면 예전 해지 표시가 남아 있다. 새 구독 흐름은 자동 갱신 상태로 시작한다.
		const { error: resetError } = await billingSchema()
			.from("subscriptions")
			.update({
				cancel_at_period_end: false,
				updated_at: new Date().toISOString(),
			})
			.eq("user_id", charge.user_id)
			.eq("current_period_start", period.start.toISOString());

		if (resetError) {
			console.error("Cancel flag reset failed", resetError);
		}
	}
};

export const markSubscriptionPastDue = async (
	userId: string,
): Promise<void> => {
	const { error } = await billingSchema()
		.from("subscriptions")
		.update({ status: "past_due", updated_at: new Date().toISOString() })
		.eq("user_id", userId)
		.eq("status", "active");

	if (error) {
		console.error("Subscription past_due update failed", error);
	}
};

/** 원장에 확보한 주문을 DB가 발송 가능하다고 확정한 뒤, 항상 같은 주문·멱등 키로 토스에 청구합니다. */
export const dispatchCharge = async (
	charge: IFChargeRow,
	secret: { billing_key_ciphertext: string; toss_customer_key: string },
	isRecovery: boolean,
): Promise<IFChargeResult> => {
	const { data: dispatchStatus, error: dispatchError } =
		await billingSchema().rpc("prepare_charge_dispatch", {
			target_user_id: charge.user_id,
			target_order_id: charge.order_id,
			target_recovery: isRecovery,
		});

	if (dispatchError) {
		throw dispatchError;
	}

	if (dispatchStatus !== "dispatch") {
		return {
			orderId: charge.order_id,
			status: (dispatchStatus as TChargeStatus) ?? "unknown",
		};
	}

	try {
		const payment = await chargeTossBillingKey({
			billingKey: decryptBillingKey(secret.billing_key_ciphertext),
			customerKey: secret.toss_customer_key,
			amount: charge.amount_krw,
			orderId: charge.order_id,
			orderName: SUBSCRIPTION_ORDER_NAME,
		});

		await completeCharge(charge, payment);

		return { orderId: charge.order_id, status: "succeeded" };
	} catch (error) {
		const isRejected = isDefinitiveTossRejection(error);
		const failureCode = error instanceof TossApiError ? error.code : null;
		const { error: persistenceError } = await billingSchema()
			.from("charges")
			.update({
				status: isRejected ? "failed" : "unknown",
				failure_code: failureCode,
				failure_message:
					error instanceof Error ? error.message : "Charge persistence failed",
				resolved_at: isRejected ? new Date().toISOString() : null,
			})
			.eq("order_id", charge.order_id)
			.in("status", ["pending", "unknown"]);

		if (persistenceError) {
			console.error(
				"Charge stays pending for reconciliation",
				persistenceError,
			);

			return { orderId: charge.order_id, status: "unknown" };
		}

		if (isRejected) {
			if (parseRenewalChargeKey(charge.idempotency_key)) {
				await markSubscriptionPastDue(charge.user_id);
			}

			return { orderId: charge.order_id, status: "failed", failureCode };
		}

		console.error("Charge result unknown; reconciling later", error);

		return { orderId: charge.order_id, status: "unknown" };
	}
};

/**
 * 원장 행을 먼저 확보한 뒤에만 토스에 청구합니다. 같은 멱등 키는 같은 주문을 돌려줍니다.
 * @description 해결되지 않은 청구가 있으면 새 주문을 만들지 않고 그 청구를 돌려줍니다.
 * 이미 실패한 갱신 키도 그대로 돌려주므로, 명확한 카드 거절은 자동으로 다시 청구하지 않습니다.
 */
export const chargeSubscription = async (input: {
	userId: string;
	idempotencyKey: string;
	/** 동의·가격 버전 등 원장에 남길 비밀 아닌 메타 */
	meta?: Record<string, unknown>;
}): Promise<IFChargeResult> => {
	const existing = await findChargeByIdempotencyKey(
		input.userId,
		input.idempotencyKey,
	);

	if (existing) {
		return {
			orderId: existing.order_id,
			status: existing.status,
			failureCode: existing.failure_code,
		};
	}

	const unresolved = await findUnresolvedCharge(input.userId);

	if (unresolved) {
		return { orderId: unresolved.order_id, status: unresolved.status };
	}

	if (
		!parseRenewalChargeKey(input.idempotencyKey) &&
		(await hasActivePeriod(input.userId))
	) {
		throw new ActiveSubscriptionError();
	}

	const { data: secret, error: secretError } = await billingSchema()
		.from("customer_secrets")
		.select("toss_customer_key,billing_key_ciphertext")
		.eq("user_id", input.userId)
		.maybeSingle();

	if (secretError) {
		throw secretError;
	}

	if (!secret) {
		throw new BillingKeyMissingError();
	}

	const orderId = `webmemo-${randomUUID()}`;
	const { data: inserted, error: insertError } = await billingSchema()
		.from("charges")
		.insert({
			user_id: input.userId,
			order_id: orderId,
			idempotency_key: input.idempotencyKey,
			amount_krw: SUBSCRIPTION_PRICE_KRW,
			status: "pending",
			raw_response: { webmemo: input.meta ?? null },
		})
		.select(CHARGE_COLUMNS)
		.single();

	if (insertError || !inserted) {
		if (insertError?.message.includes("ACTIVE_SUBSCRIPTION_EXISTS")) {
			throw new ActiveSubscriptionError();
		}

		if (insertError?.code === "23505") {
			// 동시 요청이 먼저 원장을 만들었다. 그 청구를 돌려준다.
			const concurrent =
				(await findChargeByIdempotencyKey(
					input.userId,
					input.idempotencyKey,
				)) ?? (await findUnresolvedCharge(input.userId));

			if (concurrent) {
				return { orderId: concurrent.order_id, status: concurrent.status };
			}
		}

		throw insertError ?? new Error("CHARGE_INSERT_FAILED");
	}

	return dispatchCharge(inserted as IFChargeRow, secret, false);
};

/** 해지 결과입니다. `isProcessing`은 청구 승인이 진행 중이라 결과 확정 뒤 반영된다는 뜻입니다(202). */
export interface IFCancelResult {
	cancelAtPeriodEnd: true;
	paidThrough: string | null;
	isProcessing: boolean;
}

/** 구독을 기간말에 해지합니다. 청구 선점과 같은 계정 잠금 아래 직렬화됩니다(`cancel_subscription`). */
export const cancelSubscription = async (
	userId: string,
): Promise<IFCancelResult | "no_subscription" | "charge_in_progress"> => {
	const { data: subscription, error } = await billingSchema()
		.from("subscriptions")
		.select("status,current_period_end")
		.eq("user_id", userId)
		.maybeSingle();

	if (error) {
		throw error;
	}

	const unresolved = await findUnresolvedCharge(userId);

	if (!subscription || subscription.status !== "active") {
		return unresolved ? "charge_in_progress" : "no_subscription";
	}

	const { error: cancelError } = await billingSchema().rpc(
		"cancel_subscription",
		{
			target_user_id: userId,
		},
	);

	if (cancelError) {
		throw cancelError;
	}

	return {
		cancelAtPeriodEnd: true,
		paidThrough: subscription.current_period_end,
		isProcessing: Boolean(unresolved),
	};
};

/** 구독 화면이 쓰는 요약입니다. 비밀(빌링키·고객키·토큰)은 담지 않습니다. */
export interface IFSubscriptionSummary {
	/** 지금 적용되는 권한. 유료는 활성 기간(또는 갱신 확인 중 유지 구간) 안일 때입니다. */
	plan: "free" | "paid";
	/**
	 * free: 구독 없음/만료, active: 구독 중, processing: 결제 결과 확인 중,
	 * past_due: 결제 실패(카드 다시 등록 필요)
	 */
	status: "free" | "active" | "processing" | "past_due";
	paidThrough: string | null;
	nextBillingAt: string | null;
	cancelAtPeriodEnd: boolean;
	memoCount: number;
	/** 무료 한도(50). 한도가 적용되지 않는 계정(유료·유예)은 null입니다. */
	memoLimit: number | null;
	/** 유예 중인 기존 계정의 유예 종료 시각. 아니면 null. */
	memoLimitGraceUntil: string | null;
	/** 유료 기간 AI 사용 횟수·한도. 유료가 아니면 0 / 0 */
	aiUsed: number;
	aiLimit: number;
	/** 지금 AI 한 건을 더 호출할 수 있는지(횟수·원가 모두 여유) */
	aiAvailable: boolean;
	/** 무료 체험(KST 달력 월) 사용 횟수·한도. 유료면 0 / 0 */
	aiFreeUsed: number;
	aiFreeLimit: number;
	/** 유료는 구독 기간 종료, 무료는 다음 KST 월 시작 */
	aiResetAt: string;
	/** 마스킹된 카드 번호(예: 4330****123*). 없으면 null */
	cardMasked: string | null;
}

const toIso = (value: string | null | undefined): string | null =>
	value ? new Date(value).toISOString() : null;

/** AI 한 건을 더 호출할 수 있는지(여유 횟수·원가)를 계산합니다. */
export const isAiAvailable = (
	entitlement: IFAiEntitlement,
	reservationMicros: number | null,
): boolean =>
	reservationMicros !== null &&
	entitlement.usedCount < entitlement.countLimit &&
	entitlement.usedCostMicros + reservationMicros <= entitlement.costLimitMicros;

/** 현재 사용자의 구독 요약을 만듭니다. 하나라도 읽지 못하면 던집니다(라우트가 503으로 응답). */
export const getSubscriptionSummary = async (
	userId: string,
): Promise<IFSubscriptionSummary> => {
	const admin = createBillingAdminClient();
	const billing = admin.schema("billing");
	const [
		subscription,
		entitlement,
		unresolved,
		latestCharge,
		cardCharge,
		memoCount,
		policy,
	] = await Promise.all([
		billing
			.from("subscriptions")
			.select("status,current_period_end,cancel_at_period_end")
			.eq("user_id", userId)
			.maybeSingle(),
		getAiEntitlement(userId),
		findUnresolvedCharge(userId),
		billing
			.from("charges")
			.select("status,requested_at")
			.eq("user_id", userId)
			.order("requested_at", { ascending: false })
			.limit(1)
			.maybeSingle(),
		billing
			.from("charges")
			.select("raw_response")
			.eq("user_id", userId)
			.eq("status", "succeeded")
			.order("requested_at", { ascending: false })
			.limit(1)
			.maybeSingle(),
		admin
			.schema("memo")
			.from("memo")
			.select("id", { count: "exact", head: true })
			.eq("user_id", userId),
		billing.rpc("memo_limit_policy", { target_user_id: userId }),
	]);

	for (const result of [
		subscription,
		latestCharge,
		cardCharge,
		memoCount,
		policy,
	]) {
		if (result.error) {
			throw result.error;
		}
	}

	const policyRow = Array.isArray(policy.data) ? policy.data[0] : policy.data;
	const isPaid = entitlement.plan === "paid";
	const row = subscription.data;
	const status: IFSubscriptionSummary["status"] = unresolved
		? "processing"
		: row?.status === "past_due" ||
				(!isPaid &&
					latestCharge.data?.status === "failed" &&
					row?.status !== "cancelled" &&
					Date.now() - new Date(latestCharge.data.requested_at).getTime() <
						PAYMENT_FAILURE_NOTICE_MS)
			? "past_due"
			: isPaid
				? "active"
				: "free";
	const reservationMicros = (() => {
		const pricing = readAiPricing();

		return pricing ? calculateMaxReservationMicros(pricing) : null;
	})();
	const cardMasked =
		(cardCharge.data?.raw_response as IFTossPayment | null)?.card?.number ??
		null;

	return {
		plan: isPaid ? "paid" : "free",
		status,
		paidThrough: isPaid ? toIso(row?.current_period_end) : null,
		nextBillingAt:
			isPaid && !row?.cancel_at_period_end
				? toIso(row?.current_period_end)
				: null,
		cancelAtPeriodEnd: Boolean(row?.cancel_at_period_end) && isPaid,
		memoCount: memoCount.count ?? 0,
		memoLimit:
			policyRow?.applies || policyRow?.grace_until ? FREE_MEMO_LIMIT : null,
		memoLimitGraceUntil: toIso(policyRow?.grace_until),
		aiUsed: isPaid ? entitlement.usedCount : 0,
		aiLimit: isPaid ? entitlement.countLimit : 0,
		aiAvailable: isAiAvailable(entitlement, reservationMicros),
		aiFreeUsed: isPaid ? 0 : entitlement.usedCount,
		aiFreeLimit: isPaid ? 0 : entitlement.countLimit,
		aiResetAt: new Date(entitlement.periodEnd).toISOString(),
		cardMasked: typeof cardMasked === "string" ? cardMasked : null,
	};
};

/** 결제 내역 한 줄입니다. */
export interface IFBillingHistoryItem {
	date: string;
	kind: "charge" | "refund" | "failure";
	amountKrw: number;
	status: "succeeded" | "failed" | "processing" | "refunded";
}

/** 최근 결제·환불·실패 내역(최대 24건)을 최신순으로 만듭니다. 세션 사용자의 원장만 읽습니다. */
export const getBillingHistory = async (
	userId: string,
): Promise<IFBillingHistoryItem[]> => {
	const { data, error } = await billingSchema()
		.from("charges")
		.select("amount_krw,status,requested_at,resolved_at,raw_response")
		.eq("user_id", userId)
		.order("requested_at", { ascending: false })
		.limit(HISTORY_LIMIT);

	if (error) {
		throw error;
	}

	const items: IFBillingHistoryItem[] = [];

	for (const charge of data ?? []) {
		const date = toIso(charge.resolved_at ?? charge.requested_at) as string;
		const payment = charge.raw_response as IFTossPayment | null;

		if (charge.status === "failed") {
			items.push({
				date,
				kind: "failure",
				amountKrw: charge.amount_krw,
				status: "failed",
			});
			continue;
		}

		items.push({
			date,
			kind: "charge",
			amountKrw: charge.amount_krw,
			status: charge.status === "succeeded" ? "succeeded" : "processing",
		});

		const cancels = payment?.cancels ?? [];

		if (charge.status === "succeeded" && cancels.length > 0) {
			const refunded = cancels.reduce(
				(sum, cancel) => sum + cancel.cancelAmount,
				0,
			);

			items.push({
				date: toIso(cancels[cancels.length - 1].canceledAt) ?? date,
				kind: "refund",
				amountKrw: refunded,
				status: "refunded",
			});
		}
	}

	return items
		.sort((left, right) => right.date.localeCompare(left.date))
		.slice(0, HISTORY_LIMIT);
};

/** 웹훅·재조정이 환불을 반영한 결과입니다. */
export type TPaymentSyncResult =
	| "unknown_order"
	| "completed"
	| "refund_applied"
	| "partial_refund_pending_review"
	| "no_change";

/**
 * 토스에서 다시 조회한 결제 상태를 원장에 반영합니다(웹훅 검증·재조정 공용).
 * - 승인됐는데 우리 쪽이 미확정이면 원장 기간으로 확정합니다.
 * - 전액 환불이 확인되면 그 청구가 현재 이용 기간의 결제일 때 권한을 철회하고 자동 갱신을 멈춥니다.
 * - 부분 환불은 응답만 보존하고 권한은 건드리지 않습니다(검토 대기).
 * @description 본문(웹훅 payload)이 아니라 결제 API 재조회 결과만 믿습니다.
 */
export const applyPaymentState = async (
	charge: IFChargeRow,
	payment: IFTossPayment,
): Promise<TPaymentSyncResult> => {
	if (payment.orderId !== charge.order_id) {
		throw new Error("PAYMENT_ORDER_MISMATCH");
	}

	if (
		payment.status === "DONE" &&
		(charge.status === "pending" || charge.status === "unknown")
	) {
		await completeCharge(charge, payment);

		return "completed";
	}

	if (charge.status !== "succeeded") {
		return "no_change";
	}

	const isFull = isFullyRefunded(payment);

	if (!isFull && !isPartiallyRefunded(payment)) {
		return "no_change";
	}

	const { error: updateError } = await billingSchema()
		.from("charges")
		.update({
			raw_response: {
				...payment,
				webmemo: charge.raw_response?.webmemo ?? null,
			},
		})
		.eq("id", charge.id);

	if (updateError) {
		throw updateError;
	}

	if (!isFull) {
		return "partial_refund_pending_review";
	}

	// 가장 최근에 성공한 청구가 환불된 경우만 현재 이용 기간의 권한을 철회한다.
	const { data: latestSucceeded, error: latestError } = await billingSchema()
		.from("charges")
		.select("id")
		.eq("user_id", charge.user_id)
		.eq("status", "succeeded")
		.order("requested_at", { ascending: false })
		.limit(1)
		.maybeSingle();

	if (latestError) {
		throw latestError;
	}

	if (latestSucceeded?.id === charge.id) {
		const { error: cancelError } = await billingSchema().rpc(
			"cancel_subscription",
			{
				target_user_id: charge.user_id,
			},
		);

		if (cancelError) {
			throw cancelError;
		}

		const { error: revokeError } = await billingSchema()
			.from("subscriptions")
			.update({
				status: "cancelled",
				current_period_end: new Date().toISOString(),
				updated_at: new Date().toISOString(),
			})
			.eq("user_id", charge.user_id);

		if (revokeError) {
			throw revokeError;
		}
	}

	return "refund_applied";
};

/** 주문 ID로 원장 행을 찾습니다. 우리 주문이 아니면 null입니다. */
export const findChargeByOrderId = async (
	orderId: string,
): Promise<IFChargeRow | null> => {
	const { data, error } = await billingSchema()
		.from("charges")
		.select(CHARGE_COLUMNS)
		.eq("order_id", orderId)
		.maybeSingle();

	if (error) {
		throw error;
	}

	return data as IFChargeRow | null;
};

/** 고객키가 이 계정의 것인지(또는 아직 없는지) 확인하고 저장된 고객키를 돌려줍니다. */
export const getStoredCustomerKey = async (
	userId: string,
): Promise<string | null> => {
	const { data, error } = await billingSchema()
		.from("customer_secrets")
		.select("toss_customer_key")
		.eq("user_id", userId)
		.maybeSingle();

	if (error) {
		throw error;
	}

	return data?.toss_customer_key ?? null;
};

/** 발급된 빌링키를 암호화한 값으로 저장합니다(같은 계정이면 교체). */
export const saveBillingKey = async (input: {
	userId: string;
	customerKey: string;
	billingKeyCiphertext: string;
}): Promise<void> => {
	const { error } = await billingSchema().from("customer_secrets").upsert({
		user_id: input.userId,
		toss_customer_key: input.customerKey,
		billing_key_ciphertext: input.billingKeyCiphertext,
		updated_at: new Date().toISOString(),
	});

	if (error) {
		throw error;
	}
};
