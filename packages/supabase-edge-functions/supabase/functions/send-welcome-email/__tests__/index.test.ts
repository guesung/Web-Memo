import { beforeEach, describe, expect, it, vi } from "vitest";

type THandler = (request: Request) => Promise<Response>;

let handler: THandler;
let environment: Record<string, string | undefined>;

const fetchMock = vi.fn<typeof fetch>();
const SECRET = "cron-secret";
const API_KEY = "resend-key";
const EMAIL = "new-user@example.com";

vi.mock("https://deno.land/std@0.177.0/http/server.ts", () => ({
	serve: (registered: THandler) => {
		handler = registered;
	},
}));

const call = (
	record: { id: string; email: string | null; name: string | null },
	secret: string | null = SECRET,
) => {
	const headers = new Headers({ "Content-Type": "application/json" });
	if (secret !== null) {
		headers.set("x-cron-secret", secret);
	}
	return handler(
		new Request("http://localhost/functions/v1/send-welcome-email", {
			method: "POST",
			headers,
			body: JSON.stringify({ record }),
		}),
	);
};

const record = (email: string | null = EMAIL, name: string | null = "규성") => ({
	id: "user-1",
	email,
	name,
});

beforeEach(async () => {
	environment = { CRON_SECRET: SECRET, RESEND_API_KEY: API_KEY };
	fetchMock.mockReset();
	fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
	vi.stubGlobal("fetch", fetchMock);
	vi.stubGlobal("Deno", { env: { get: (name: string) => environment[name] } });
	vi.spyOn(console, "info").mockImplementation(() => undefined);
	vi.spyOn(console, "error").mockImplementation(() => undefined);
	vi.resetModules();
	await import("../index");
});

describe("send-welcome-email HTTP handler", () => {
	it.each([null, "wrong-secret"])("rejects missing or invalid auth before sending (%s)", async (secret) => {
		const response = await call(record(), secret);
		expect(response.status).toBe(401);
		expect(await response.json()).toEqual({ status: "unauthorized" });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it.each([null, ""])("skips a user without email even when API key is missing (%s)", async (email) => {
		environment.RESEND_API_KEY = undefined;
		const response = await call(record(email));
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ status: "skipped" });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it.each([null, ""])("skips a user without email when API key exists (%s)", async (email) => {
		const response = await call(record(email));
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ status: "skipped" });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("sends one email with the existing sender, recipient, reply address, subject and HTML", async () => {
		const response = await call(record());
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ status: "sent" });
		expect(fetchMock).toHaveBeenCalledOnce();
		const [url, options] = fetchMock.mock.calls[0];
		expect(url).toBe("https://api.resend.com/emails");
		expect(options?.method).toBe("POST");
		expect(options?.headers).toEqual({
			Authorization: `Bearer ${API_KEY}`,
			"Content-Type": "application/json",
		});
		const body = JSON.parse(options?.body as string);
		expect(body).toMatchObject({
			from: "웹 메모 <hello@webmemo.xyz>",
			to: [EMAIL],
			reply_to: "gueit214@naver.com",
			subject: "규성님, 웹 메모에 오신 걸 환영해요",
		});
		expect(body.html).toContain("안녕하세요, 규성님.");
		expect(body.html).toContain("https://webmemo.xyz/memos");
		expect(body.html).toContain("https://chromewebstore.google.com/detail/web-memo/eaiojpmgklfngpjddhoalgcpkepgkclh");
	});

	it("returns 500 without sending when API key is missing for an email recipient", async () => {
		environment.RESEND_API_KEY = undefined;
		const response = await call(record());
		expect(response.status).toBe(500);
		expect(await response.json()).toMatchObject({ status: "error" });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("returns the existing error response when Resend rejects the message", async () => {
		fetchMock.mockResolvedValue(new Response("bad request", { status: 400 }));
		const response = await call(record());
		expect(response.status).toBe(500);
		expect(await response.json()).toEqual({
			status: "error",
			message: "Resend 전송 실패 — status 400, body bad request",
		});
	});

	it("returns 500 when the Resend network call throws", async () => {
		fetchMock.mockRejectedValue(new Error("network unavailable"));
		const response = await call(record());
		expect(response.status).toBe(500);
		expect(await response.json()).toEqual({ status: "error", message: "network unavailable" });
	});

	it.each([null, "  ", "\n\t"])("uses the generic greeting for absent or blank names (%s)", async (name) => {
		await call(record(EMAIL, name));
		const body = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
		expect(body.subject).toBe("웹 메모에 오신 걸 환영해요");
		expect(body.html).toContain("<p>안녕하세요.</p>");
	});

	it("normalizes newlines in the subject and escapes the name in HTML", async () => {
		await call(record(EMAIL, "  <규성>\n\t& '친구'  "));
		const body = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
		expect(body.subject).toBe("<규성> & '친구'님, 웹 메모에 오신 걸 환영해요");
		expect(body.html).toContain("안녕하세요, &lt;규성&gt; &amp; &#39;친구&#39;님.");
		expect(body.html).not.toContain("<규성>");
	});
});
