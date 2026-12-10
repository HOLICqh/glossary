export function splitCitationKeys(value) {
  return value.split(/\s*;\s*|(?<=\(\s*\d{4}[a-z]?\s*\))\s*,\s*/iu)
    .map((key) => key.normalize("NFC").trim().replace(/^[*]+|[*:：]+$/g, "").trim().replace(/\s+/g, " "))
    .filter(Boolean);
}
