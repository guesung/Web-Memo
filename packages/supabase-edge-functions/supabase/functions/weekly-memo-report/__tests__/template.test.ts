import { describe, expect, test } from "vitest";
import {
  buildResurfaceHtml,
  buildResurfaceSubject,
  buildWeekSummary,
  buildWeeklyReportHtml,
  type IFReportMemo,
  withUtm,
} from "../template";

const UNSUBSCRIBE_URL = "https://www.webmemo.xyz/ko/unsubscribe?token=u.sig";

const memo = (overrides: Partial<IFReportMemo> = {}): IFReportMemo => ({
  title: "제목",
  url: "https://a.com/x",
  memo: "본문",
  created_at: "2026-10-14T03:00:00Z",
  ...overrides,
});

describe("buildWeekSummary", () => {
  test("메모 수·사이트 수·최다 사이트·최다 요일을 센다", () => {
    const summary = buildWeekSummary([
      memo({ url: "https://a.com/1", created_at: "2026-10-14T03:00:00Z" }),
      memo({ url: "https://a.com/2", created_at: "2026-10-14T05:00:00Z" }),
      memo({ url: "https://b.com/1", created_at: "2026-10-12T05:00:00Z" }),
    ]);

    expect(summary.memoCount).toBe(3);
    expect(summary.siteCount).toBe(2);
    expect(summary.topSite).toEqual({ hostname: "a.com", count: 2 });
    expect(summary.topWeekday).toEqual({ name: "수요일", count: 2 });
  });

  test("사이트가 1곳뿐이면 최다 사이트를 생략한다", () => {
    const summary = buildWeekSummary([
      memo({ url: "https://a.com/1" }),
      memo({ url: "https://a.com/2" }),
    ]);

    expect(summary.siteCount).toBe(1);
    expect(summary.topSite).toBeNull();
  });

  test("사이트가 모두 달라 최다 개수가 1이면 최다 사이트를 생략한다", () => {
    const summary = buildWeekSummary([
      memo({ url: "https://a.com/1" }),
      memo({ url: "https://b.com/1" }),
    ]);

    expect(summary.siteCount).toBe(2);
    expect(summary.topSite).toBeNull();
  });

  test("최다 요일 개수가 1이면 요일을 생략한다", () => {
    const summary = buildWeekSummary([
      memo({ created_at: "2026-10-14T03:00:00Z" }),
      memo({ created_at: "2026-10-13T03:00:00Z" }),
    ]);

    expect(summary.topWeekday).toBeNull();
  });

  test("동률이면 최신(앞쪽) 메모가 속한 쪽을 고른다", () => {
    const summary = buildWeekSummary([
      memo({ url: "https://b.com/1", created_at: "2026-10-15T03:00:00Z" }),
      memo({ url: "https://a.com/1", created_at: "2026-10-14T03:00:00Z" }),
      memo({ url: "https://b.com/2", created_at: "2026-10-15T04:00:00Z" }),
      memo({ url: "https://a.com/2", created_at: "2026-10-14T04:00:00Z" }),
    ]);

    expect(summary.topSite?.hostname).toBe("b.com");
    expect(summary.topWeekday?.name).toBe("목요일");
  });

  test("요일은 KST 기준이다 (UTC 일요일 16시는 KST 월요일)", () => {
    const summary = buildWeekSummary([
      memo({ created_at: "2026-10-11T16:00:00Z" }),
      memo({ created_at: "2026-10-11T17:00:00Z" }),
    ]);

    expect(summary.topWeekday?.name).toBe("월요일");
  });

  test("hostname 파싱 실패와 created_at null은 집계에서 뺀다", () => {
    const summary = buildWeekSummary([
      memo({ url: "not a url", created_at: null }),
      memo({ url: "https://a.com/1", created_at: null }),
      memo({ url: "https://b.com/1", created_at: null }),
    ]);

    expect(summary.memoCount).toBe(3);
    expect(summary.siteCount).toBe(2);
    expect(summary.topWeekday).toBeNull();
  });
});

describe("buildWeeklyReportHtml", () => {
  const base = {
    rangeLabel: "10월 13일(월) ~ 10월 19일(일)",
    isTest: false,
    unsubscribeUrl: UNSUBSCRIBE_URL,
  };

  test("제목·본문·URL을 이스케이프한다", () => {
    const html = buildWeeklyReportHtml({
      ...base,
      total: 1,
      memos: [
        memo({
          title: "<script>alert(1)</script>",
          memo: "a & <b>\n둘째 줄",
          url: 'https://a.com/?q="x"',
        }),
      ],
    });

    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("a &amp; &lt;b&gt;<br>둘째 줄");
    expect(html).toContain("&quot;x&quot;");
  });

  test("http(s) 외 URL은 링크로 만들지 않는다", () => {
    const html = buildWeeklyReportHtml({
      ...base,
      total: 1,
      memos: [memo({ url: "javascript:alert(1)", title: "위험" })],
    });

    expect(html).not.toContain("javascript:");
    expect(html).toContain("위험");
  });

  test("메모 본문을 자르지 않고 받은 순서대로 번호를 매긴다", () => {
    const long = "가".repeat(3000);
    const html = buildWeeklyReportHtml({
      ...base,
      total: 2,
      memos: [
        memo({ title: "첫째", memo: long }),
        memo({ title: "둘째", url: "https://b.com" }),
      ],
    });

    expect(html).toContain(long);
    expect(html.indexOf("첫째")).toBeLessThan(html.indexOf("둘째"));
    expect(html).toContain(">01<");
    expect(html).toContain(">02<");
  });

  test("메일 호환을 위해 <style> 없이 table 레이아웃만 쓴다", () => {
    const html = buildWeeklyReportHtml({ ...base, total: 1, memos: [memo()] });

    expect(html).not.toContain("<style");
    expect(html).toContain('role="presentation"');
  });

  test("메타는 도메인·날짜 중 있는 것만 보이고 둘 다 없으면 줄을 생략한다", () => {
    const noHost = buildWeeklyReportHtml({
      ...base,
      total: 1,
      memos: [memo({ url: "bad", title: "t" })],
    });
    expect(noHost).toContain("10월 14일(수)</div>");

    const noDate = buildWeeklyReportHtml({
      ...base,
      total: 1,
      memos: [memo({ created_at: null })],
    });
    expect(noDate).toContain(">a.com</div>");

    const neither = buildWeeklyReportHtml({
      ...base,
      total: 1,
      memos: [memo({ url: "bad", created_at: null, title: "t" })],
    });
    expect(neither).not.toContain("font-size:12px;color:#6b7280;\">");
  });

  test("제목이 비면 hostname, 그다음 url로 대신한다", () => {
    const byHost = buildWeeklyReportHtml({
      ...base,
      total: 1,
      memos: [memo({ title: "  " })],
    });
    expect(byHost).toContain(">a.com</a>");

    const byUrl = buildWeeklyReportHtml({
      ...base,
      total: 1,
      memos: [memo({ title: "", url: "bad" })],
    });
    expect(byUrl).toContain("bad</div>");
  });

  test("테스트 여부로 헤더 표식과 푸터 문구가 갈린다", () => {
    const regular = buildWeeklyReportHtml({ ...base, total: 1, memos: [memo()] });
    const test = buildWeeklyReportHtml({
      ...base,
      isTest: true,
      unsubscribeUrl: UNSUBSCRIBE_URL,
      total: 1,
      memos: [memo()],
    });

    expect(regular).toContain("매주 토요일 오전 10시에 보내 드려요.");
    expect(regular).not.toContain("[테스트]");
    expect(test).toContain("[테스트]");
    expect(test).toContain("테스트로 보낸 메일이에요.");
  });

  test("테스트이면서 0개면 빈 주 안내를 보낸다", () => {
    const html = buildWeeklyReportHtml({
      ...base,
      isTest: true,
      unsubscribeUrl: UNSUBSCRIBE_URL,
      total: 0,
      memos: [],
    });

    expect(html).toContain("이번 주엔 아직 메모가 없어요");
    expect(html).toContain(
      "메모를 남기면 토요일 오전 10시에 이 주소로 모아 보내 드려요.",
    );
    expect(html).toContain("웹 메모 열기 →");
    expect(html).not.toContain("웹에서 정리하기");
  });

  test("정기 발송은 0개여도 정상 경로를 탄다", () => {
    const html = buildWeeklyReportHtml({ ...base, total: 0, memos: [] });

    expect(html).toContain("이번 주, 메모 0개를 남겼어요");
  });
});

describe("withUtm", () => {
  test("메일 유입을 가를 UTM을 붙이고 href용으로 이스케이프한다", () => {
    expect(
      withUtm("https://webmemo.xyz/ko/memos", {
        content: "view_all",
        isTest: false,
      }),
    ).toBe(
      "https://webmemo.xyz/ko/memos?utm_source=weekly_report&amp;utm_medium=email&amp;utm_campaign=weekly_memo_report&amp;utm_content=view_all",
    );
  });

  test("테스트 메일은 캠페인을 따로 둔다", () => {
    expect(
      withUtm("https://webmemo.xyz/ko/memos", { content: "organize", isTest: true }),
    ).toContain("utm_campaign=weekly_memo_report_test");
  });
});

describe("클릭 경유 링크", () => {
  const trackLink = (destination: string, position: string) =>
    `https://p.supabase.co/functions/v1/weekly-report-click?pos=${position}&to=${encodeURIComponent(destination)}`;
  const tracked = buildWeeklyReportHtml({
    memos: [memo({ url: "https://a.com/x" })],
    total: 1,
    rangeLabel: "10월 12일(월) ~ 10월 18일(일)",
    isTest: false,
    unsubscribeUrl: UNSUBSCRIBE_URL,
    trackLink,
  });

  test("우리 링크는 모두 클릭 함수를 거치고 목적지에 UTM이 남는다", () => {
    for (const position of ["organize", "view_all", "footer_web", "footer_setting"]) {
      expect(tracked).toContain(`weekly-report-click?pos=${position}&amp;to=`);
    }
    expect(tracked).toContain(encodeURIComponent("utm_content=view_all"));
  });

  test("원문 링크와 수신 거부 링크는 경유하지 않는다", () => {
    expect(tracked).toContain('href="https://a.com/x"');
    expect(tracked).toContain(`href="${UNSUBSCRIBE_URL}"`);
  });

  test("trackLink가 없으면(테스트 메일) 목적지로 바로 간다", () => {
    const direct = buildWeeklyReportHtml({
      memos: [memo()],
      total: 1,
      rangeLabel: "x",
      isTest: true,
      unsubscribeUrl: UNSUBSCRIBE_URL,
    });

    expect(direct).not.toContain("weekly-report-click");
    expect(direct).toContain("utm_campaign=weekly_memo_report_test");
  });
});

describe("buildWeeklyReportHtml 링크", () => {
  const html = buildWeeklyReportHtml({
    memos: [memo({ url: "https://a.com/x" })],
    total: 1,
    rangeLabel: "10월 12일(월) ~ 10월 18일(일)",
    isTest: false,
    unsubscribeUrl: UNSUBSCRIBE_URL,
  });

  test("웹 메모 링크는 버튼 위치별 utm_content를 단다", () => {
    for (const content of ["organize", "view_all", "footer_web", "footer_setting"]) {
      expect(html).toContain(`utm_content=${content}"`);
    }
  });

  test("푸터 수신 거부 링크는 웹 확인 페이지로 가고 UTM이 없다", () => {
    expect(html).toContain(`href="${UNSUBSCRIBE_URL}"`);
    expect(html).toContain("수신 거부</a>");
  });

  test("메모 원문 링크에는 UTM을 붙이지 않는다", () => {
    expect(html).toContain('href="https://a.com/x"');
  });
});

describe("resurface 메일", () => {
  const NOW = new Date("2026-11-07T01:00:00Z");
  const resurfaceMemos = [
    { ...memo({ url: "https://a.com/x", title: "첫째", created_at: "2026-10-14T03:00:00Z" }), id: 11 },
    { ...memo({ url: "https://b.com/y", title: "둘째", created_at: "2026-09-01T03:00:00Z" }), id: 12 },
  ];
  const trackLink = (destination: string, position: string) =>
    `https://p.supabase.co/functions/v1/weekly-report-click?pos=${position}&to=${encodeURIComponent(destination)}`;

  test("제목은 가장 오래된 메모 기준 경과 시간이고, 시기가 섞이면 '부터'를 쓴다", () => {
    expect(
      buildResurfaceSubject({ memos: [resurfaceMemos[0]], now: NOW, isTest: false }),
    ).toBe("3주 전에 남긴 메모 1개");
    expect(
      buildResurfaceSubject({ memos: resurfaceMemos, now: NOW, isTest: false }),
    ).toBe("2개월 전부터 남긴 메모 2개");
    expect(
      buildResurfaceSubject({ memos: [resurfaceMemos[0]], now: NOW, isTest: true }),
    ).toBe("[테스트] 3주 전에 남긴 메모 1개");
  });

  test("메모마다 /ko/memos?id=<id> 링크를 memo_N 위치와 resurface 캠페인 UTM으로 단다", () => {
    const html = buildResurfaceHtml({
      memos: resurfaceMemos,
      isTest: false,
      unsubscribeUrl: UNSUBSCRIBE_URL,
      trackLink,
    });

    for (const [index, id] of [[1, 11], [2, 12]]) {
      expect(html).toContain(`pos=memo_${index}&amp;`);
      expect(html).toContain(encodeURIComponent(`https://webmemo.xyz/ko/memos?id=${id}&utm_source=weekly_report&utm_medium=email&utm_campaign=weekly_memo_resurface&utm_content=memo_${index}`));
    }
    expect(html).toContain('href="https://a.com/x"');
    expect(html).toContain(`href="${UNSUBSCRIBE_URL}"`);
    expect(html).not.toContain("<style");
  });

  test("본문은 발췌로 줄이고 사용자 입력은 이스케이프한다", () => {
    const html = buildResurfaceHtml({
      memos: [{ ...resurfaceMemos[0], title: "<b>x</b>", memo: `${"가".repeat(300)}<script>` }],
      isTest: true,
      unsubscribeUrl: UNSUBSCRIBE_URL,
    });

    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain(`${"가".repeat(200)}…`);
    expect(html).not.toContain("가".repeat(201));
    expect(html).toContain("utm_campaign=weekly_memo_resurface_test");
  });
});
