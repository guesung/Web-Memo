import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";
import { PATHS } from "@web-memo/shared/constants";
import { expect, test } from "../fixtures/web";
import { gotoSafely, LANGUAGE } from "../lib";
import { WEB_BASE_URL } from "../lib/constants";
import {
	createMockMemo,
	guardUnhandledSupabaseRequests,
	MockSupabaseStore,
	resetMockIds,
	setupSupabaseMocks,
} from "../lib/mocks";

test("페이지 확대율에 관계없이 드래그 박스가 포인터와 맞고 교차한 메모를 선택한다", async ({
	page,
}) => {
	test.setTimeout(180_000);

	const extensionPath = await mkdtemp(path.join(tmpdir(), "memo-zoom-"));
	await writeFile(
		path.join(extensionPath, "manifest.json"),
		JSON.stringify({
			manifest_version: 3,
			name: "Memo zoom test",
			version: "1.0.0",
			permissions: ["tabs"],
			background: { service_worker: "service-worker.js" },
		}),
	);
	await writeFile(path.join(extensionPath, "service-worker.js"), "");
	await writeFile(
		path.join(extensionPath, "zoom.html"),
		"<!doctype html><title>Zoom controller</title>",
	);

	const context = await chromium.launchPersistentContext("", {
		channel: "chromium",
		baseURL: WEB_BASE_URL,
		headless: true,
		locale: "en-US",
		args: [
			`--disable-extensions-except=${extensionPath}`,
			`--load-extension=${extensionPath}`,
		],
	});

	try {
		await context.addCookies(await page.context().cookies());
		const unhandledRequests = await guardUnhandledSupabaseRequests(context);
		await context.route("https://cdn.channel.io/**", (route) => route.abort());
		const zoomPage = await context.newPage();
		const store = new MockSupabaseStore();
		resetMockIds();
		store.addMemo(createMockMemo({ title: "First drag memo" }));
		store.addMemo(createMockMemo({ title: "Second drag memo" }));
		await setupSupabaseMocks(zoomPage, store);
		await gotoSafely({
			page: zoomPage,
			url: `${LANGUAGE}${PATHS.memos}`,
			regexp: new RegExp(PATHS.memos),
		});
		const firstMemo = zoomPage.locator(".memo-item", {
			hasText: "First drag memo",
		});
		await expect(firstMemo).toBeVisible();

		const serviceWorker =
			context.serviceWorkers()[0] ??
			(await context.waitForEvent("serviceworker"));
		const extensionId = new URL(serviceWorker.url()).host;
		const controller = await context.newPage();
		await controller.goto(`chrome-extension://${extensionId}/zoom.html`);
		const tabId = await controller.evaluate(async (baseUrl) => {
			const [tab] = await chrome.tabs.query({ url: `${baseUrl}/*` });
			return tab?.id;
		}, WEB_BASE_URL);
		if (tabId === undefined) throw new Error("Zoom test tab was not found");

		const grid = zoomPage.locator("#memo-grid");
		const box = grid.locator("xpath=../div[1]");

		for (const zoom of [0.8, 1, 1.25, 1.5]) {
			await controller.evaluate(
				({ tabId, zoom }) => chrome.tabs.setZoom(tabId, zoom),
				{ tabId, zoom },
			);
			await zoomPage.bringToFront();
			await zoomPage.waitForFunction(
				(value) => Math.abs(window.devicePixelRatio - value) < 0.01,
				zoom,
			);
			await firstMemo.scrollIntoViewIfNeeded();
			const cardRect = await firstMemo.boundingBox();
			const gridRect = await grid.boundingBox();
			if (!cardRect || !gridRect) throw new Error("Memo grid was not laid out");

			const startX = gridRect.x + 4;
			const startY = cardRect.y + cardRect.height / 2;
			const endX =
				zoom === 0.8 ? startX + 800 : cardRect.x + cardRect.width / 2;
			const endY = startY + 30;
			await zoomPage.mouse.move(startX, startY);
			await zoomPage.mouse.down();
			await zoomPage.mouse.move(endX, endY, { steps: 4 });
			await expect(firstMemo.locator(".ring-4")).toBeVisible();

			const rect = await box.evaluate((element) => {
				const { left, top, width, height } = element.getBoundingClientRect();
				return { left, top, width, height };
			});
			expect(Math.abs(rect.left - startX)).toBeLessThan(1);
			expect(Math.abs(rect.top - startY)).toBeLessThan(1);
			expect(Math.abs(rect.width - (endX - startX))).toBeLessThan(1);
			expect(Math.abs(rect.height - (endY - startY))).toBeLessThan(1);

			await zoomPage.mouse.up();
			await expect(box).toHaveCSS("width", "0px");
			await expect(box).toHaveCSS("height", "0px");
			await expect(firstMemo.locator(".ring-4")).toBeVisible();
			await zoomPage.keyboard.press("Escape");
		}
		expect(unhandledRequests).toEqual([]);
	} finally {
		await context.close();
		await rm(extensionPath, { recursive: true, force: true });
	}
});
