/**
 * 구조화 데이터에 싣는 요금 오퍼. 무료 범위와 월 구독 두 가지다.
 * @description 가격이 바뀌면 이 상수와 랜딩 PricingSection의 번역을 함께 고친다.
 */
export const SOFTWARE_OFFERS = [
	{
		"@type": "Offer",
		name: "Free",
		price: "0",
		priceCurrency: "KRW",
	},
	{
		"@type": "Offer",
		name: "Subscription",
		price: "500",
		priceCurrency: "KRW",
		priceSpecification: {
			"@type": "UnitPriceSpecification",
			price: "500",
			priceCurrency: "KRW",
			billingDuration: "P1M",
		},
	},
] as const;
