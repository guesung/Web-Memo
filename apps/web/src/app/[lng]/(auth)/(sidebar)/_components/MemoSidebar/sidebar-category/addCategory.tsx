"use client";

import type { LanguageType } from "@src/modules/i18n";
import useTranslation from "@src/modules/i18n/util.client";
import { useSuspenseQuery } from "@tanstack/react-query";
import {
	categoryQueryOptions,
	supabaseClientQueryOptions,
	useCategoryPostMutation,
} from "@web-memo/shared/hooks";
import { generateRandomPastelColor } from "@web-memo/shared/utils";
import { Input, toast } from "@web-memo/ui";
import { PlusIcon } from "lucide-react";
import { memo, useCallback, useRef, useState } from "react";

export default memo(function SidebarMenuItemAddCategory({ lng }: LanguageType) {
	const { t } = useTranslation(lng);
	const [isEditMode, setIsEditMode] = useState(false);
	const [name, setName] = useState("");
	const [color, setColor] = useState(() => generateRandomPastelColor());

	const { data: supabaseClient } = useSuspenseQuery(
		supabaseClientQueryOptions(),
	);
	const { data: categories } = useSuspenseQuery(
		categoryQueryOptions(supabaseClient),
	);
	const { mutate: mutateCategoryPost, isPending } = useCategoryPostMutation();

	const textInputRef = useRef<HTMLInputElement>(null);
	/** Escape로 닫을 때 언마운트 blur가 제출로 이어지지 않게 막는다. */
	const isCancelledRef = useRef(false);

	const colorInputCallbackRef = useCallback((el: HTMLInputElement | null) => {
		if (!el) return;
		const handleChange = (e: Event) => {
			setColor((e.target as HTMLInputElement).value);
		};
		el.addEventListener("change", handleChange);
	}, []);

	const handleSubmit = useCallback(() => {
		if (isPending || isCancelledRef.current) return;

		const trimmedName = name.trim();
		if (!trimmedName) {
			setIsEditMode(false);
			return;
		}

		const isDuplicate = categories?.some(
			(c) => c.name.toLowerCase() === trimmedName.toLowerCase(),
		);

		if (isDuplicate) {
			toast({ title: t("toastTitle.duplicateCategory") });
			setIsEditMode(false);
			setName("");
			setColor(generateRandomPastelColor());
			return;
		}

		mutateCategoryPost(
			{ name: trimmedName, color },
			{
				onSuccess: () => {
					setIsEditMode(false);
					setName("");
					setColor(generateRandomPastelColor());
				},
			},
		);
	}, [isPending, name, color, categories, mutateCategoryPost, t]);

	const handleCancel = useCallback(() => {
		isCancelledRef.current = true;
		setIsEditMode(false);
		setName("");
		setColor(generateRandomPastelColor());
	}, []);

	const handlePlusClick = useCallback(() => {
		isCancelledRef.current = false;
		setIsEditMode(true);
		setTimeout(() => textInputRef.current?.focus(), 50);
	}, []);

	if (!isEditMode) {
		return (
			<button
				type="button"
				onClick={handlePlusClick}
				className="flex h-12 w-full items-center gap-3 px-3 text-muted-foreground hover:bg-muted dark:hover:bg-muted/50 hover:text-foreground transition-all duration-200"
				aria-label={t("setting.addCategory")}
			>
				<PlusIcon size={14} />
				<span className="text-sm font-medium">{t("setting.addCategory")}</span>
			</button>
		);
	}

	return (
		<div
			className="flex h-12 w-full items-center gap-3 px-3"
			style={{ borderLeft: `3px solid ${color}` }}
		>
			<div
				className="relative w-2 h-2 rounded-full flex-shrink-0 ring-2 ring-sidebar shadow-sm cursor-pointer"
				style={{ backgroundColor: color }}
			>
				<input
					ref={colorInputCallbackRef}
					type="color"
					defaultValue={color}
					className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
					aria-label="Pick color"
				/>
			</div>
			<Input
				ref={textInputRef}
				value={name}
				onChange={(e) => setName(e.target.value)}
				autoFocus
				className="h-7 text-sm"
				placeholder={t("setting.addCategory")}
				onBlur={handleSubmit}
				onKeyDown={(e) => {
					if (e.key === "Enter") {
						e.preventDefault();
						e.currentTarget.blur();
					}
					if (e.key === "Escape") {
						handleCancel();
					}
				}}
			/>
		</div>
	);
});
