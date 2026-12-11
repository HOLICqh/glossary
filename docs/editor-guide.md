# Chinese Logic Glossary: Editor Guide

**Draft, 11 December 2026.** A working guide for the Handbook editors.

## Finding and editing records

Public readers can search and read the glossary. Sign in as an editor to add, edit,
import, or export records. Use the workspace icons to switch among Glossary,
Passages, and Bibliography.

- **Glossary:** Open an entry to edit its heading and body. Changes autosave. Use
  the usual formatting shortcuts (for example, Command-I on a Mac). Select
  body text and use the hotlink picker to link it to another headword. If you
  create a placeholder from the picker, the new entry is hidden from public search.
- **Passages:** A passage stores the quotation, translation, and citation in a
  shared record. Use **Link passage** from a glossary entry to reuse it. Unlinking
  removes that attachment only; editing the shared passage affects every entry
  that uses it. Review highlighted body references after unlinking or renumbering.
- **Bibliography:** A reference is a shared record with citation keys and formatted
  text. Citations in the body or passage citations, such as `Graham (1978: 403)`,
  can match a key such as `Graham (1978)` automatically. A title-only key can
  match a title followed by a locator. If there is no reliable automatic match,
  link the record manually from the glossary entry. Separate alternative keys
  with semicolons, e.g. `Fung (1952); Bodde (1952)`.

Use `#tag` to search for a tag and `-#tag` to exclude it. Tags are editorial
metadata, not reader-facing text. In the glossary body, `%%` starts an editorial
note that is hidden in view mode.

## Importing a bibliography

1. Open **Bibliography**, choose **Import bibliography**, and paste one reference
   per paragraph. Paste formatted text if you want to keep italics. A repeated-author
   dash at the start of a reference uses the author above it; include that preceding
   reference in the paste.
2. Click **Scan references**. The importer suggests citation keys where it can.
   **Accept all suggested keys** collapses ready rows into their keys; it does not
   save anything. Click a collapsed key to reopen the row.
3. For a missing or incorrect key, edit the key or reference and click **Check**.
   A successful check collapses a ready row; unresolved rows stay open. You can
   edit italics directly in the incoming reference with the usual shortcut.
4. Resolve or skip flagged rows, then click **Import accepted records**. That is
   the step that writes to the library. **Cancel import** before then leaves the
   library unchanged. If the library changed after preview, check again before
   retrying.

### When a key clashes

Compare the incoming reference with the existing one shown beside it, including
its current tags. Then choose the action that fits:

| Choice | What happens on import |
| --- | --- |
| **Import unchanged** | Keeps the existing text, key, and links; adds the batch tag. Identical matches can already be classified as **Unchanged** without this click. |
| **Replace existing reference text** | Replaces the stored text without changing the record or its key, so existing links remain. Use this for a correction, not a separate edition. Copy any old tags or notes you want to retain into the incoming text first. |
| **Keep both editions** | Keeps the original record, text, key, and links. Creates a separate record with a provisional key such as `Graham (1978)%`. Both records receive the batch tag and `#bib-review`. |
| **Skip** | Does not create, replace, or tag a record for that row. |

### After importing

The confirmation shows the batch tag, such as `#import2612111430`. Search for it
to find the whole batch, including unchanged records. To label references for a
chapter, search for the batch tag, select the results, and use **Manage tags**.

The confirmation also counts records marked for review when applicable. Search
for `#bib-review` alone for the backlog, or combine it with the batch tag for
just this import. Review records appear in red in the bibliography list.
Provisional keys sort beside the original keys. Give each edition a distinct,
meaningful key, retain any original key still needed as an alias on the correct
edition, and remove `#bib-review` when finished.

## Glossary import and export

Glossary file import accepts plain text or RTF. Use one entry per paragraph:
pinyin heading, Hanzi heading, then the body. Imported entries receive a batch
tag. Leave **Replace duplicates** off unless you intend to replace existing entries.

To export, select the desired rows first and use the export icon. Glossary RTF
export can omit tags and editorial notes and include selected parts of the
textual attestations. Bibliography RTF export uses the selected references and
preserves italics. Check a small sample in your word processor before exporting
a large batch.
