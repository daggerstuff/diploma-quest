// Coursework drafts and cross-device checkpoints (DIP-53). Drafts are local
// work-in-progress only: they never imply a submission, a grade or USCI state.
// Every table is learner-keyed, so docs/PILOT_READINESS.md's deletion runbook
// and tests/deletion.test.mjs must cover them.

export const COURSEWORK_SCHEMA=`
CREATE TABLE IF NOT EXISTS coursework_drafts(
  id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id),
  source TEXT NOT NULL DEFAULT 'usci',
  assignment_ref TEXT NOT NULL,
  assignment_version TEXT,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  attachments TEXT NOT NULL DEFAULT '[]',
  revision INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','discarded')),
  created TEXT NOT NULL,
  updated TEXT NOT NULL,
  UNIQUE(player_id,source,assignment_ref));
CREATE INDEX IF NOT EXISTS idx_coursework_drafts_player ON coursework_drafts(player_id,updated DESC);
CREATE TABLE IF NOT EXISTS coursework_checkpoints(
  player_id TEXT NOT NULL REFERENCES players(id),
  source TEXT NOT NULL,
  scope TEXT NOT NULL,
  ref TEXT NOT NULL,
  position TEXT NOT NULL,
  updated TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(player_id,source,scope,ref));`;
