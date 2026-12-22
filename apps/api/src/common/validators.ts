import { applyDecorators } from "@nestjs/common";
import {
	IsBoolean,
	registerDecorator,
	ValidateIf,
	type ValidationOptions,
} from "class-validator";

/**
 * 필드가 있으면 `true`/`false`여야 한다(`null`은 거절). 필드를 빼는 것(undefined)만 허용한다.
 * @description `@IsOptional()`은 null도 통과시켜 NOT NULL 열에 null이 DB까지 내려간다. 경계에서 막는다.
 */
export const IsOptionalBoolean = () =>
	applyDecorators(
		ValidateIf((_object, value) => value !== undefined),
		IsBoolean(),
	);

/** 실행 환경의 Intl이 알아보는 시간대 이름(`Asia/Seoul`, `UTC` 등)인가. 알림 시각 계산이 같은 Intl을 쓴다 */
export const isTimeZone = (value: unknown): value is string => {
	if (typeof value !== "string" || value === "") {
		return false;
	}

	try {
		new Intl.DateTimeFormat("en-US", { timeZone: value });

		return true;
	} catch {
		return false;
	}
};

export const IsTimeZone =
	(options?: ValidationOptions) => (target: object, propertyName: string) =>
		registerDecorator({
			name: "isTimeZone",
			target: target.constructor,
			propertyName,
			options,
			validator: {
				validate: isTimeZone,
				defaultMessage: () =>
					"timezone은 시간대 이름(예: Asia/Seoul)이어야 합니다",
			},
		});
