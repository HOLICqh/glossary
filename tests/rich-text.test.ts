import { JSDOM } from "jsdom";

import {
  normalizeInsertedText,
  sanitizePastedHtml,
  sanitizePastedText
} from "@/lib/editor-html";

describe("paste sanitization", () => {
  beforeEach(() => {
    const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>");
    globalThis.DOMParser = dom.window.DOMParser as typeof DOMParser;
    globalThis.Node = dom.window.Node as typeof Node;
  });

  it("removes pasted font styling while keeping emphasis", () => {
    const html =
      '<div><span style="font-family: Arial; font-size: 28px;">Alpha <i>Beta</i></span></div>';

    expect(sanitizePastedHtml(html)).toBe("<p>Alpha <em>Beta</em></p>");
  });


  it("normalizes heading paste to a single inline line", () => {
    const html = "<div><b>Mòzǐ</b> <span style='font-size: 30px;'>墨子</span></div>";

    expect(sanitizePastedHtml(html, true)).toBe("<strong>Mòzǐ</strong> 墨子");
  });

  it("keeps only canonical internal links when a translation opts in", () => {
    const id = "a0000000-0000-4000-8000-000000000001";
    const target = `/entries/${id}`;
    const html = `<p><a href="${target}" data-entry-id="${id}" onclick="bad()"><i>Mòzǐ</i></a>
      <a href="javascript:alert(1)" data-entry-id="${id}">external</a></p>`;
    expect(sanitizePastedHtml(html, true, true)).toBe(
      `<a class="glossary-link" href="${target}" data-entry-id="${id}"><em>Mòzǐ</em></a> external`
    );
    expect(sanitizePastedHtml(html, true)).toBe("<em>Mòzǐ</em> external");
  });

  it("makes safe ctext URLs compact in citations without losing query strings or fragments", () => {
    const url = "https://ctext.org/mozi?x=1&amp;y=2#n123";
    const html = `<p>Mozi (${url}). #draft <a href="https://www.ctext.org/mozi" onclick="bad()">source</a></p>`;
    const view = sanitizePastedHtml(html, false, false, "view");
    expect(view).toContain(`(<a class="ctext-link" href="${url}">ctext</a>).`);
    expect(view).toContain('<a class="ctext-link" href="https://www.ctext.org/mozi">ctext</a>');
    expect(view).not.toMatch(/#draft|onclick/);
    const edit = sanitizePastedHtml(html, false, false, "edit");
    expect(edit).toContain(`href="${url}">${url}</a>`);
    expect(edit).toContain("#draft");
    expect(sanitizePastedHtml(html)).not.toContain("ctext-link");
  });

  it("does not link lookalike hosts, credential URLs, or unsafe schemes", () => {
    const html = '<p>https://ctext.org.example/x https://example@ctext.org/x <a href="javascript:alert(1)">no</a></p>';
    expect(sanitizePastedHtml(html, false, false, "view")).not.toContain("<a");
  });

  it("turns plain text paragraphs into normalized HTML", () => {
    const text = "First line\nstill first\n\nSecond paragraph";

    expect(sanitizePastedText(text)).toBe(
      "<p>First line<br>still first</p><p>Second paragraph</p>"
    );
  });

  it("converts straight quotes to smart quotes from context", () => {
    expect(normalizeInsertedText("\"", "")).toBe("“");
    expect(normalizeInsertedText("\"", "quoted")).toBe("”");
    expect(normalizeInsertedText("'", "can")).toBe("’");
    expect(normalizeInsertedText("'", " (")).toBe("‘");
  });
});
