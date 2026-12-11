export function splitEditorialNote(html) {
  const open = [];
  const tokens = /<!--[^]*?-->|<(?:[^<>"']|"[^"]*"|'[^']*')+>|(?:%|&#0*37;|&#x0*25;|&percnt;){2}/gi;
  for (const token of html.matchAll(tokens)) {
    const markup = token[0];
    if (!markup.startsWith("<")) {
      return {
        body: html.slice(0, token.index) + open.slice().reverse().map(({ name }) => "</" + name + ">").join(""),
        note: open.map((tag) => tag.markup).join("") + html.slice(token.index)
      };
    }
    const tag = markup.match(/^<(\/?)([a-z][\w-]*)\b/i);
    if (!tag) continue;
    const name = tag[2].toLowerCase();
    if (tag[1]) {
      const index = open.map((item) => item.name).lastIndexOf(name);
      if (index >= 0) open.length = index;
    } else if (!/^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/.test(name)) {
      open.push({ name, markup });
    }
  }
  return { body: html, note: "" };
}
