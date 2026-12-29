// The ledger schema is one idempotent script. Every table is created here before the
// guarded column migrations in server.mjs, so a fresh database and an upgraded one follow
// the same order. Keeping the DDL out of the request path makes it reviewable on its own.
export const CORE_SCHEMA = `
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,username TEXT UNIQUE NOT NULL,hash TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('master','player')),created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(id_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS invites(hash TEXT PRIMARY KEY,expires INTEGER NOT NULL,used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS players(id TEXT PRIMARY KEY,user_id TEXT UNIQUE NOT NULL REFERENCES users(id),name TEXT NOT NULL,avatar TEXT NOT NULL DEFAULT '🦊',legacy_deficit INTEGER);
CREATE TABLE IF NOT EXISTS school_snapshots(id TEXT PRIMARY KEY, player_id TEXT NOT NULL REFERENCES players(id), courses TEXT NOT NULL, saved TEXT NOT NULL, verification_status TEXT NOT NULL DEFAULT 'unverified_paste', proof_score INTEGER NOT NULL DEFAULT 0, integrity_checks TEXT NOT NULL DEFAULT '{}', evidence_hash TEXT, evidence_ref TEXT, verified_by TEXT, verified_at TEXT, review_notes TEXT);
CREATE TABLE IF NOT EXISTS weekly_funds(player_id TEXT NOT NULL REFERENCES players(id),week TEXT NOT NULL,amount_cents INTEGER NOT NULL,PRIMARY KEY(player_id,week));
CREATE TABLE IF NOT EXISTS activity(id TEXT PRIMARY KEY,player_id TEXT NOT NULL REFERENCES players(id),kind TEXT NOT NULL,ref TEXT NOT NULL,xp INTEGER NOT NULL,coins INTEGER NOT NULL,week TEXT NOT NULL,created TEXT NOT NULL,UNIQUE(player_id,kind,ref));
CREATE TABLE IF NOT EXISTS ledger(id TEXT PRIMARY KEY,player_id TEXT NOT NULL REFERENCES players(id),kind TEXT NOT NULL,coins INTEGER NOT NULL,amount_cents INTEGER NOT NULL DEFAULT 0,detail TEXT NOT NULL,created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS evidence(id TEXT PRIMARY KEY,player_id TEXT NOT NULL REFERENCES players(id),course_id TEXT NOT NULL,status TEXT NOT NULL,grade TEXT,source TEXT NOT NULL,filename TEXT,sha256 TEXT,state TEXT NOT NULL CHECK(state IN ('pending','accepted','rejected')),reviewer TEXT,reviewed_at TEXT,created TEXT NOT NULL);
-- Sizes live in their own table so a code-only rollback still sees the original 12-column
-- evidence table and its column-less INSERT keeps working against the upgraded database.
CREATE TABLE IF NOT EXISTS evidence_bytes(evidence_id TEXT PRIMARY KEY REFERENCES evidence(id),player_id TEXT NOT NULL REFERENCES players(id),bytes INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS school_snapshot_bytes(snapshot_id TEXT PRIMARY KEY REFERENCES school_snapshots(id),player_id TEXT NOT NULL REFERENCES players(id),bytes INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS official(player_id TEXT NOT NULL REFERENCES players(id),course_id TEXT NOT NULL,evidence_id TEXT NOT NULL REFERENCES evidence(id),reviewed_at TEXT NOT NULL,PRIMARY KEY(player_id,course_id));
-- An elective placeholder (ELEC, FTXXX-*) is an allocation bucket, not a course: the Game Master
-- maps it to the real elective the learner took before its credit can be awarded.
CREATE TABLE IF NOT EXISTS elective_maps(placeholder_id TEXT PRIMARY KEY,title TEXT NOT NULL,mapped_at TEXT NOT NULL);
-- Named rewards: the five vault price points are fixed server-side (10/20/40/60/200 coins);
-- the Game Master only renames them, and a missing row reads as the built-in default name.
CREATE TABLE IF NOT EXISTS reward_names(reward_id TEXT PRIMARY KEY,name TEXT NOT NULL,updated_at TEXT NOT NULL);
-- The study trail: one claim per (world, tile). The token position is derived from the activity
-- ledger, so only claims are stored and the board can never drift from what was studied.
CREATE TABLE IF NOT EXISTS trail_claims(player_id TEXT NOT NULL REFERENCES players(id),world INTEGER NOT NULL,tile INTEGER NOT NULL,claimed_at TEXT NOT NULL,PRIMARY KEY(player_id,world,tile));
CREATE TABLE IF NOT EXISTS claims(id TEXT PRIMARY KEY,player_id TEXT NOT NULL REFERENCES players(id),reward_id TEXT NOT NULL,coins INTEGER NOT NULL,amount_cents INTEGER NOT NULL,fulfilled INTEGER NOT NULL DEFAULT 0,created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS milestone_claims(player_id TEXT NOT NULL REFERENCES players(id),milestone_id TEXT NOT NULL,PRIMARY KEY(player_id,milestone_id));
CREATE TABLE IF NOT EXISTS mystery_claims(player_id TEXT NOT NULL REFERENCES players(id),week TEXT NOT NULL,PRIMARY KEY(player_id,week));
CREATE TABLE IF NOT EXISTS birthday_gift_claims(player_id TEXT NOT NULL REFERENCES players(id),gift_id TEXT NOT NULL,claim_id TEXT NOT NULL REFERENCES claims(id),PRIMARY KEY(player_id,gift_id));
CREATE TABLE IF NOT EXISTS birthday_wishes(claim_id TEXT PRIMARY KEY REFERENCES claims(id) ON DELETE CASCADE,wish TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS evidence_audits(evidence_id TEXT PRIMARY KEY REFERENCES evidence(id) ON DELETE CASCADE,player_id TEXT NOT NULL REFERENCES players(id),confidence INTEGER NOT NULL,verdict TEXT NOT NULL,course_code TEXT,grade TEXT,gpa REAL,notes TEXT,flags TEXT,created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS course_xp(player_id TEXT NOT NULL REFERENCES players(id),course_id TEXT NOT NULL,PRIMARY KEY(player_id,course_id));
CREATE TABLE IF NOT EXISTS onboarding(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, completed_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS birthday_events(
user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
event_id TEXT NOT NULL, viewed_at TEXT NOT NULL, dismissed_at TEXT,
PRIMARY KEY(user_id,event_id));
CREATE TABLE IF NOT EXISTS casino(
player_id TEXT PRIMARY KEY REFERENCES players(id),
spins INTEGER NOT NULL DEFAULT 10,
synced_at TEXT NOT NULL,
week TEXT NOT NULL DEFAULT '',
week_coins INTEGER NOT NULL DEFAULT 0,
last_round TEXT NOT NULL DEFAULT '',
visit_day TEXT NOT NULL DEFAULT '',
welcomed INTEGER NOT NULL DEFAULT 0,
cache_anchor TEXT NOT NULL DEFAULT '',
cache_bank INTEGER NOT NULL DEFAULT 0,
offer_day TEXT NOT NULL DEFAULT '',
offer_picks TEXT NOT NULL DEFAULT '',
jackpot INTEGER NOT NULL DEFAULT 0,
bonus TEXT NOT NULL DEFAULT '',
free_respins INTEGER NOT NULL DEFAULT 0,
machine TEXT NOT NULL DEFAULT 'ellies-slots',
xp INTEGER NOT NULL DEFAULT 0,
level INTEGER NOT NULL DEFAULT 1,
week_cap INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS high_roller(
player_id TEXT PRIMARY KEY REFERENCES players(id),
free_spins INTEGER NOT NULL DEFAULT 0,
bet_per_line INTEGER NOT NULL DEFAULT 1,
lines INTEGER NOT NULL DEFAULT 20,
last_round TEXT NOT NULL DEFAULT '',
updated TEXT NOT NULL);
-- 2026-12: the 3x3 raid/slot and the High Roller UI were unified into one 5x3 machine;
-- both tables stay so older databases and the account-deletion sweep behave exactly as before.
CREATE TABLE IF NOT EXISTS focus_sessions(
player_id TEXT PRIMARY KEY REFERENCES players(id),
token_hash TEXT NOT NULL,
preset TEXT NOT NULL,
started TEXT NOT NULL,
ends_at TEXT NOT NULL,
course_id TEXT NOT NULL DEFAULT '');
-- Focus plots are the garden board: only server-clocked sessions may grow one.
-- A cancel, or a session replaced after its clock expired, leaves a withered
-- marker; a block simply abandoned with no follow-up start leaves nothing.
CREATE TABLE IF NOT EXISTS focus_plots(id TEXT PRIMARY KEY,player_id TEXT NOT NULL REFERENCES players(id),kind TEXT NOT NULL CHECK(kind IN ('grown','withered')),preset TEXT NOT NULL,course_id TEXT NOT NULL DEFAULT '',created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS study_questions(player_id TEXT NOT NULL REFERENCES users(id),day TEXT NOT NULL,count INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(player_id,day));
CREATE TABLE IF NOT EXISTS study_checkins(player_id TEXT NOT NULL REFERENCES users(id),day TEXT NOT NULL,count INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(player_id,day));
CREATE TABLE IF NOT EXISTS study_streaks(player_id TEXT PRIMARY KEY REFERENCES players(id),current INTEGER NOT NULL DEFAULT 0,best INTEGER NOT NULL DEFAULT 0,last_date TEXT NOT NULL DEFAULT '');
-- Streak shields freeze a missed study day instead of breaking the chain; each row is
-- one shield so consumption is a single oldest-first delete. Weekly goals are the
-- Game Master's weekly XP contract: one row per player per New York week.
CREATE TABLE IF NOT EXISTS streak_shields(id TEXT PRIMARY KEY,player_id TEXT NOT NULL REFERENCES players(id),source TEXT NOT NULL,created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS weekly_goals(player_id TEXT NOT NULL REFERENCES players(id),week TEXT NOT NULL,target_xp INTEGER NOT NULL,bonus_coins INTEGER NOT NULL,claimed INTEGER NOT NULL DEFAULT 0,created TEXT NOT NULL,paid_coins INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(player_id,week));
-- Review Battle sets: GM-authored or Ellie-generated three-question checks keyed to a
-- curriculum module, so battles draw from the spaced-repetition queue instead of live
-- model calls. One active set per module; regenerating replaces the payload.
CREATE TABLE IF NOT EXISTS review_sets(id TEXT PRIMARY KEY,player_id TEXT NOT NULL REFERENCES players(id),course_id TEXT NOT NULL,module_index INTEGER NOT NULL,title TEXT NOT NULL,questions TEXT NOT NULL,source TEXT NOT NULL DEFAULT 'gm',created TEXT NOT NULL,UNIQUE(player_id,course_id,module_index));
-- Collection & powers: gear rows are Game Master grants on top of the catalog's
-- milestone rules; the loadout is the single equipped title/frame pair. Powers are
-- timed perks the Game Master grants; expiry is enforced by expires_at, no cron.
CREATE TABLE IF NOT EXISTS player_gear(id TEXT PRIMARY KEY,player_id TEXT NOT NULL REFERENCES players(id),item TEXT NOT NULL,source TEXT NOT NULL,created TEXT NOT NULL,UNIQUE(player_id,item));
CREATE TABLE IF NOT EXISTS player_loadout(player_id TEXT PRIMARY KEY REFERENCES players(id),title TEXT NOT NULL DEFAULT '',frame TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS player_powers(id TEXT PRIMARY KEY,player_id TEXT NOT NULL REFERENCES players(id),kind TEXT NOT NULL,expires_at TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',created TEXT NOT NULL);
-- World Boss: one Game Master-funded super encounter per player per New York week.
-- Strikes cost one ticket; HP (30) and bounty (40 coins) are fixed at funding, chips stay flat.
CREATE TABLE IF NOT EXISTS world_bosses(player_id TEXT NOT NULL REFERENCES players(id),week TEXT NOT NULL,name TEXT NOT NULL,hp INTEGER NOT NULL,max_hp INTEGER NOT NULL,bounty INTEGER NOT NULL,slain INTEGER NOT NULL DEFAULT 0,created TEXT NOT NULL,PRIMARY KEY(player_id,week));
-- Daily seeded battle: one shared question set per New York day, materialized once
-- from the pool of every review set so all players answer the same questions. The
-- day's row freezes on first view; results are one scored attempt per player per day.
CREATE TABLE IF NOT EXISTS daily_battles(day TEXT PRIMARY KEY,questions TEXT NOT NULL,created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS daily_battle_results(player_id TEXT NOT NULL REFERENCES players(id),day TEXT NOT NULL,score INTEGER NOT NULL,total INTEGER NOT NULL,xp INTEGER NOT NULL,coins INTEGER NOT NULL,created TEXT NOT NULL,PRIMARY KEY(player_id,day));
CREATE INDEX IF NOT EXISTS idx_daily_battle_results_day ON daily_battle_results(day);
-- Ellie seasonal events: server-owned windows the Game Master opens and closes.
-- Clients render the active event; every effect (casino multiplier, quest bonus,
-- cosmetic unlock) is applied server-side, never decided on the device.
CREATE TABLE IF NOT EXISTS game_events(id TEXT PRIMARY KEY,name TEXT NOT NULL,starts_at TEXT NOT NULL,ends_at TEXT NOT NULL,casino_mult INTEGER NOT NULL DEFAULT 1,quest_bonus INTEGER NOT NULL DEFAULT 0,cosmetic TEXT NOT NULL DEFAULT '',vault_mult INTEGER NOT NULL DEFAULT 1,jackpot_floor INTEGER NOT NULL DEFAULT 0,spotlight_machine TEXT NOT NULL DEFAULT '',spotlight_xp INTEGER NOT NULL DEFAULT 0,cache_mult INTEGER NOT NULL DEFAULT 1,created TEXT NOT NULL);
-- Legacy Christmas Mode table retained so existing databases keep their history; the
-- active seasonal mode uses newyear_promises. Account purge/export still covers it.
CREATE TABLE IF NOT EXISTS christmas_crackers(player_id TEXT NOT NULL REFERENCES players(id),year INTEGER NOT NULL,day TEXT NOT NULL,xp INTEGER NOT NULL,coins INTEGER NOT NULL,created TEXT NOT NULL,PRIMARY KEY(player_id,day));
-- New Year Mode's daily promise: one row per player per New York day. The reward and
-- self-improvement prompt are fixed server-side before they are shown, and the season
-- year keeps the 12-promise goal tied to the same New Year across December/January.
CREATE TABLE IF NOT EXISTS newyear_promises(player_id TEXT NOT NULL REFERENCES players(id),year INTEGER NOT NULL,day TEXT NOT NULL,xp INTEGER NOT NULL,coins INTEGER NOT NULL,created TEXT NOT NULL,PRIMARY KEY(player_id,day));
CREATE TABLE IF NOT EXISTS study_quizzes(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),course_id TEXT NOT NULL,module_index INTEGER NOT NULL,payload TEXT NOT NULL,claimed INTEGER NOT NULL DEFAULT 0,created TEXT NOT NULL,score INTEGER,scored TEXT);
CREATE TABLE IF NOT EXISTS study_notes(id TEXT PRIMARY KEY,player_id TEXT NOT NULL REFERENCES players(id),course_id TEXT NOT NULL,module_name TEXT NOT NULL,prompt TEXT NOT NULL,response TEXT NOT NULL,mode TEXT NOT NULL,created TEXT NOT NULL);
-- One server-owned inbox per account, shared by every client. Clearing is a per-user
-- watermark instead of a per-row sweep, so "clear all" is a single write that every
-- device observes on its next sync rather than a race between concurrent deletes.
CREATE TABLE IF NOT EXISTS notifications(
id TEXT PRIMARY KEY,
user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
kind TEXT NOT NULL,
title TEXT NOT NULL,
body TEXT NOT NULL,
tone TEXT NOT NULL DEFAULT 'info',
action TEXT,
created TEXT NOT NULL,
read_at TEXT,
dismissed_at TEXT);
CREATE INDEX IF NOT EXISTS notifications_user_created ON notifications(user_id,created);
CREATE TABLE IF NOT EXISTS notification_clears(
user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
cleared_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notification_prefs(
user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
kind TEXT NOT NULL,
enabled INTEGER NOT NULL DEFAULT 1,
PRIMARY KEY(user_id,kind));
-- Consent is captured per data category, with the copy the player agreed to and the version
-- of that copy. Withdrawing it never hides data the player already stored: reads and deletes
-- stay available, only new writes to that category are refused.
CREATE TABLE IF NOT EXISTS consents(
player_id TEXT NOT NULL REFERENCES players(id),
category TEXT NOT NULL,
granted INTEGER NOT NULL DEFAULT 0,
version INTEGER NOT NULL DEFAULT 1,
updated TEXT NOT NULL,
PRIMARY KEY(player_id,category));
-- Policy acceptance is separate from the per-category data consent above: it is the
-- notice-and-terms agreement every account gives once, and withdrawing it is account
-- deletion, not a toggle. The version pins which served text was read.
CREATE TABLE IF NOT EXISTS policy_acceptance(
player_id TEXT PRIMARY KEY REFERENCES players(id),
version INTEGER NOT NULL,
accepted TEXT NOT NULL);
-- Two-step sign-in (DIP-175). A secret stays pending until a code from the authenticator
-- confirms it, so a mistyped enrollment never locks the account out; last_step refuses a
-- replayed code. Recovery codes are stored only as SHA-256 hashes and are single-use, and a
-- login challenge is a short-lived token between the password and the code.
CREATE TABLE IF NOT EXISTS mfa_secrets(
user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
secret TEXT NOT NULL,
confirmed TEXT,
last_step INTEGER NOT NULL DEFAULT 0,
created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS mfa_recovery(
user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
code_hash TEXT NOT NULL,
used TEXT,
created TEXT NOT NULL,
PRIMARY KEY(user_id,code_hash));
CREATE TABLE IF NOT EXISTS mfa_challenges(
id_hash TEXT PRIMARY KEY,
user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
expires INTEGER NOT NULL,
attempts INTEGER NOT NULL DEFAULT 0);
`;
