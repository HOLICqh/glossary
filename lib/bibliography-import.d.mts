export function planBibliographyImport(
  source: string,
  catalogue: { id: string; citation_key: string; reference_html: string }[],
  keyOverrides?: Record<string, string>
): {
  number: number;
  key: string;
  inferred: boolean;
  text: string;
  status: "new" | "update" | "unchanged" | "review";
  id?: string;
  previous?: string;
  reason?: string;
  html?: string;
}[];
