import type {
	MailDeliveryError,
	OutgoingEmail,
	ResendService,
} from "../mail/resend.service.js";
import { WelcomeEmailService } from "./welcome-email.service.js";

const createService = () => {
	const resend = {
		isConfigured: true,
		send: vi.fn(async (_email: OutgoingEmail) => undefined),
	};
	const service = new WelcomeEmailService(resend as unknown as ResendService);

	return { service, resend };
};

describe("WelcomeEmailService", () => {
	it.each([null, "", undefined])(
		"이메일이 %s이면 보내지 않고 건너뛴다",
		async (email) => {
			const { service, resend } = createService();

			await expect(service.send({ id: "user-1", email })).resolves.toBe(
				"skipped",
			);
			expect(resend.send).not.toHaveBeenCalled();
		},
	);

	it("record가 없어도 건너뛴다", async () => {
		const { service, resend } = createService();

		await expect(service.send(undefined)).resolves.toBe("skipped");
		expect(resend.send).not.toHaveBeenCalled();
	});

	it("기존과 같은 발신·수신·회신 주소와 제목·본문으로 한 통을 보낸다", async () => {
		const { service, resend } = createService();

		await expect(
			service.send({
				id: "user-1",
				email: "new-user@example.com",
				name: "규성",
			}),
		).resolves.toBe("sent");

		expect(resend.send).toHaveBeenCalledOnce();
		expect(resend.send.mock.calls[0]?.[0]).toMatchObject({
			from: "웹 메모 <hello@webmemo.xyz>",
			to: "new-user@example.com",
			replyTo: "gueit214@naver.com",
			subject: "규성님, 웹 메모에 오신 걸 환영해요",
		});
	});

	it.each([null, "  ", "\n\t"])(
		"이름이 %j이면 호칭 없는 인사를 쓴다",
		async (name) => {
			const { service, resend } = createService();

			await service.send({ email: "a@example.com", name });

			const sent = resend.send.mock.calls[0]?.[0] as OutgoingEmail;

			expect(sent.subject).toBe("웹 메모에 오신 걸 환영해요");
			expect(sent.html).toContain("<p>안녕하세요.</p>");
		},
	);

	it("제목의 줄바꿈을 펴고 본문의 이름을 이스케이프한다", async () => {
		const { service, resend } = createService();

		await service.send({
			email: "a@example.com",
			name: "  <규성>\n\t& '친구'  ",
		});

		const sent = resend.send.mock.calls[0]?.[0] as OutgoingEmail;

		expect(sent.subject).toBe("<규성> & '친구'님, 웹 메모에 오신 걸 환영해요");
		expect(sent.html).toContain(
			"안녕하세요, &lt;규성&gt; &amp; &#39;친구&#39;님.",
		);
	});

	it("Resend 실패는 삼키지 않고 위로 던진다", async () => {
		const { service, resend } = createService();
		const failure = new Error(
			"Resend 전송 실패 — status 400",
		) as MailDeliveryError;

		resend.send.mockRejectedValue(failure);

		await expect(service.send({ email: "a@example.com" })).rejects.toBe(
			failure,
		);
	});
});
