import { createBillingAdminClient } from "./admin";
import { JOB_BATCH_SIZE, RECONCILE_AFTER_MS } from "./config";
import { buildRenewalChargeKey, parseRenewalChargeKey } from "./period";
import {
	applyPaymentState,
	chargeSubscription,
	dispatchCharge,
	type IFChargeRow,
	markSubscriptionPastDue,
} from "./subscription";
import { getTossPaymentByOrderId, isTossOrderNotFound } from "./toss";

/** 작업 한 번의 처리 건수입니다. */
export interface IFBillingJobResult {
	renewal: {
		processed: number;
		succeeded: number;
		failed: number;
		unresolved: number;
	};
	reconcile: { processed: number; resolved: number; unresolved: number };
}

const billingSchema = () => createBillingAdminClient().schema("billing");

/** 만기가 지난 활성·미해지 구독을 같은 주문 키로 갱신 청구합니다. 이미 실패한 기간은 다시 청구하지 않습니다. */
export const renewDueSubscriptions = async (): Promise<
	IFBillingJobResult["renewal"]
> => {
	const { data: due, error } = await billingSchema()
		.from("subscriptions")
		.select("user_id,current_period_end")
		.eq("status", "active")
		.eq("cancel_at_period_end", false)
		.lte("current_period_end", new Date().toISOString())
		.order("current_period_end", { ascending: true })
		.limit(JOB_BATCH_SIZE);

	if (error) {
		throw error;
	}

	const result = { processed: 0, succeeded: 0, failed: 0, unresolved: 0 };

	for (const subscription of due ?? []) {
		result.processed += 1;

		try {
			const charge = await chargeSubscription({
				userId: subscription.user_id,
				idempotencyKey: buildRenewalChargeKey(
					subscription.user_id,
					subscription.current_period_end,
				),
				meta: { kind: "renewal" },
			});

			if (charge.status === "succeeded") {
				result.succeeded += 1;
			} else if (charge.status === "failed") {
				result.failed += 1;
			} else {
				result.unresolved += 1;
			}
		} catch (renewalError) {
			// 한 계정의 오류가 다른 계정의 갱신을 막지 않는다. 같은 키로 다음 실행이 다시 시도한다.
			result.unresolved += 1;
			console.error("Subscription renewal needs retry", renewalError);
		}
	}

	return result;
};

/**
 * 오래된 pending·unknown 청구를 같은 주문으로 재조회해 결론 냅니다.
 * @description 승인 확인 → 확정, 취소·만료 확인 → 실패, 주문 없음 확인 → 같은 주문으로 복구 발송.
 * 불확실한 상태를 실패로 단정하지 않습니다.
 */
export const reconcileCharges = async (): Promise<
	IFBillingJobResult["reconcile"]
> => {
	const { data: charges, error } = await billingSchema()
		.from("charges")
		.select(
			"id,user_id,order_id,idempotency_key,amount_krw,status,requested_at,resolved_at,failure_code,raw_response",
		)
		.in("status", ["pending", "unknown"])
		.lte(
			"requested_at",
			new Date(Date.now() - RECONCILE_AFTER_MS).toISOString(),
		)
		.limit(JOB_BATCH_SIZE);

	if (error) {
		throw error;
	}

	const result = { processed: 0, resolved: 0, unresolved: 0 };

	for (const charge of (charges ?? []) as IFChargeRow[]) {
		result.processed += 1;

		try {
			const payment = await getTossPaymentByOrderId(charge.order_id);

			if (payment.status === "DONE") {
				await applyPaymentState(charge, payment);
				result.resolved += 1;
			} else if (["ABORTED", "CANCELED", "EXPIRED"].includes(payment.status)) {
				const { error: updateError } = await billingSchema()
					.from("charges")
					.update({
						status: "failed",
						toss_payment_key: payment.paymentKey,
						resolved_at: new Date().toISOString(),
						raw_response: {
							...payment,
							webmemo: charge.raw_response?.webmemo ?? null,
						},
					})
					.eq("id", charge.id)
					.in("status", ["pending", "unknown"]);

				if (updateError) {
					throw updateError;
				}

				if (parseRenewalChargeKey(charge.idempotency_key)) {
					await markSubscriptionPastDue(charge.user_id);
				}

				result.resolved += 1;
			} else {
				result.unresolved += 1;
			}
		} catch (lookupError) {
			if (!isTossOrderNotFound(lookupError)) {
				result.unresolved += 1;
				console.error("Charge stays unresolved", lookupError);
				continue;
			}

			try {
				const { data: secret, error: secretError } = await billingSchema()
					.from("customer_secrets")
					.select("toss_customer_key,billing_key_ciphertext")
					.eq("user_id", charge.user_id)
					.single();

				if (secretError || !secret) {
					throw secretError ?? new Error("BILLING_KEY_NOT_REGISTERED");
				}

				const dispatched = await dispatchCharge(charge, secret, true);

				if (["succeeded", "failed"].includes(dispatched.status)) {
					result.resolved += 1;
				} else {
					result.unresolved += 1;
				}
			} catch (recoveryError) {
				result.unresolved += 1;
				console.error("Charge recovery stays unresolved", recoveryError);
			}
		}
	}

	return result;
};

/** Supabase Cron이 부르는 작업: 먼저 불명 청구를 재조정하고, 그다음 만기 구독을 갱신합니다. */
export const runBillingJobs = async (): Promise<IFBillingJobResult> => {
	const reconcile = await reconcileCharges();
	const renewal = await renewDueSubscriptions();

	return { renewal, reconcile };
};
