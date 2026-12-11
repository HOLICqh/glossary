import { splitEditorialNote } from "./editorial-note.mjs";

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Shanghai", year: "2-digit", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23"
});

export function importTimestampTag(date = new Date()) {
  const parts = Object.fromEntries(clock.formatToParts(date).map(({ type, value }) => [type, value]));
  return "#import" + parts.year + parts.month + parts.day + parts.hour + parts.minute;
}

export function stampImportedHtml(html, tag) {
  const { body, note } = splitEditorialNote(html);
  const stamp = `<p>${tag}</p>`;
  return body.includes(stamp) ? html : body + stamp + note;
}

export function omitImportTagParagraphs(html) {
  return html.replace(/<p>\s*#import\d{10}\s*<\/p>/gi, "").trim();
}

