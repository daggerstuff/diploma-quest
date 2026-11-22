# JOURNAL

## 2026-11-21 — pdf-guard: bounded structural PDF verification (DIP-41..46)

Replaced the raw-byte `pdfActiveContent` heuristic in `diploma-quest-v3/server.mjs`
with `pdf-guard.mjs`, a bounded structural parser that closes the
compressed-active-content hole: content hidden inside `/FlateDecode` streams and
object streams is now decoded (within inflate budgets) and scanned.

- `pdfVerdict(bytes)` returns `{ok, reason, detail}` with reasons `damaged`,
  `too-complex`, `active-content`. Exported budgets: `PDF_MAX_BYTES`,
  `PDF_MAX_TOTAL_INFLATE`, `PDF_MAX_STREAM_INFLATE`, `PDF_MAX_OBJECTS`,
  `PDF_MAX_REVISIONS`, `PDF_MAX_LENGTH_HOPS`, `PDF_MAX_WALL_MS`.
- Stream decoding covers FlateDecode, ASCIIHexDecode, ASCII85Decode and a bounded
  LZWDecode (EarlyChange=1, 9-12 bit codes, clear/eod, pdf.js-compatible table
  growth); undecodable streams fall back to scanning raw bytes and undecodable
  object streams are rejected as too complex.
- Xref walk covers classic tables and `/Type /XRef` streams with `/Prev` chains,
  sequential `N G obj` fallback, indirect `/Length` resolution with `endstream`
  resync, and per-object wall-clock checks. Undecodable non-object-stream
  payloads fall back to scanning the raw stream bytes; undecodable object
  streams are rejected as too complex.
- Wired into evidence upload (400 on rejection), Game Master download (409),
  and accept-review re-verification; rejections emit `evidence_pdf_rejected`
  with reason/detail/bytes and no learner data.
- Legacy heuristic (`pdfActiveContent`, `pdfSkipSpace`, `pdfIntToken`,
  `pdfNumberAfter`, `PDF_ACTIVE_NAMES`, `PDF_DELIMITER`) deleted; `package.json`
  still has no dependencies. Verified live against a sandbox server: accept,
  active-content, too-complex and damaged uploads each return the documented
  status and log `evidence_pdf_rejected`. Covered by `tests/pdf-guard.test.mjs`
  (52 tests passing via `npm test`).
