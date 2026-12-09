# JOURNAL

## 2026-11-21 — pdf-guard: bounded structural PDF verification (DIP-41..46)

Replaced the raw-byte `pdfActiveContent` heuristic in `diploma-quest-v3/server.mjs` (now `server/server.mjs`)
with `pdf-guard.mjs`, a bounded structural parser that closes the
compressed-active-content hole: content hidden inside `/FlateDecode` streams and
object streams is now decoded (within inflate budgets) and scanned.

- `pdfVerdict(bytes)` returns `{ok:true}` for an accepted file and
  `{ok:false, reason, detail}` for a rejected one, with reasons `damaged`,
  `too-complex`, `active-content`. Exported budgets: `PDF_MAX_BYTES`,
  `PDF_MAX_TOTAL_INFLATE`, `PDF_MAX_STREAM_INFLATE`, `PDF_MAX_OBJECTS`,
  `PDF_MAX_REVISIONS`, `PDF_MAX_LENGTH_HOPS`, `PDF_MAX_WALL_MS`.
- Stream decoding covers FlateDecode, ASCIIHexDecode, ASCII85Decode and a bounded
  LZWDecode (9-12 bit codes, clear/eod, pdf.js-compatible table growth) that
  honours `/EarlyChange` and gives raster images the declared-size inflate
  limit a 300 dpi page needs. A stream that ends before its eod code is scanned
  for content streams and refused as too complex when it is an object stream;
  undecodable streams fall back to scanning raw bytes and undecodable object
  streams are rejected as too complex.
- `/DecodeParms` is honoured: PNG predictors 10-15 and TIFF predictor 2 are
  reversed before scanning, so a predicted object stream is inspected as the
  bytes a viewer resolves; a predictor that cannot be reversed is refused as
  too complex rather than scanned in its differenced form.
- Xref walk covers classic tables and `/Type /XRef` streams with `/Prev` chains,
  sequential `N G obj` fallback, indirect `/Length` resolution with `endstream`
  resync, and per-object wall-clock checks. Undecodable non-object-stream
  payloads fall back to scanning the raw stream bytes; undecodable object
  streams are rejected as too complex.
- Wired into evidence upload (400 on rejection), Game Master download (409),
  and accept-review re-verification (409). Every one of those three paths logs
  `evidence_pdf_rejected` with reason/detail/bytes and no learner data when a
  verdict fails; accepted files log nothing.
- Legacy heuristic (`pdfActiveContent`, `pdfSkipSpace`, `pdfIntToken`,
  `pdfNumberAfter`, `PDF_ACTIVE_NAMES`, `PDF_DELIMITER`) deleted; `package.json`
  still has no dependencies. Verified live against a sandbox server: accept,
  active-content, too-complex and damaged uploads each return the documented
  status and log `evidence_pdf_rejected`. Covered by `tests/pdf-guard.test.mjs`
  (30 cases), including LZW image allowance, truncated object streams,
  predictor reversal, `/EarlyChange 0` and 12-bit table growth.
