#!/usr/bin/env node
/**
 * Typography token guard for the web skin layer.
 *
 * design/DESIGN.md and design/tokens.css put every typeface behind a token:
 *   --font-display  Outfit          titles, countdown numbers, big figures
 *   --font-body     Plus Jakarta    body copy, buttons, controls
 *   --font-pixel    Press Start 2P  eyebrows and micro-labels only
 *
 * A skin rule that names a raw family (the `Georgia, serif` cartridge headings
 * this guard was written for, or any future one) bypasses that contract and
 * re-introduces a second display voice. This script parses server/public/style.css
 * rule by rule and fails when a skin/scene rule - any selector in the `.dq-`
 * component namespace, or a `.world` / `.landing-` / `.tour-` surface - declares
 * a `font-family` or `font` shorthand whose family list is neither a
 * `var(--font-*)` token nor a generic CSS family keyword.
 *
 * @font-face blocks are the one place a raw family belongs, so they are skipped.
 * Base-shell and install-page rules are out of scope: only skin layers are policed.
 *
 * Usage: node scripts/check_design_tokens.mjs [css-file]
 * Exit:  0 = every skin rule uses tokens, 1 = at least one raw family.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'server/public/style.css');

const GENERIC_FAMILIES = new Set([
  'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy',
  'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded',
  'math', 'emoji', 'fangsong', '-apple-system', 'blinkmacsystemfont',
]);
const CSS_WIDE_KEYWORDS = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer']);
const NESTED_AT_RULES = /^@(media|supports|layer|container|document|scope|starting-style)\b/i;
// A size component of the `font` shorthand: unit-bearing number, math function,
// or a keyword size. Its presence marks where the family list begins.
const SIZE_TOKEN = /^(?:[+-]?(?:\d*\.)?\d+(?:px|em|rem|ex|ch|vw|vh|vmin|vmax|pt|pc|cm|mm|in|q|%)|clamp\(|calc\(|min\(|max\(|var\(|xx-small|x-small|small|medium|large|x-large|xx-large|xxx-large|smaller|larger)/i;

function stripComments(css) {
  // Keep newlines so reported line numbers stay true.
  return css.replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '));
}

function lineIndex(css) {
  const starts = [0];
  for (let i = 0; i < css.length; i += 1) if (css[i] === '\n') starts.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  };
}

/** Walk a CSS block, collecting style rules and descending into conditional at-rules. */
function collectRules(css, start, end, out) {
  let i = start;
  while (i < end) {
    while (i < end && /\s/.test(css[i])) i += 1;
    if (i >= end) return;
    let j = i;
    while (j < end && css[j] !== '{' && css[j] !== ';' && css[j] !== '}') j += 1;
    if (j >= end) return;
    if (css[j] !== '{') { i = j + 1; continue; }
    const prelude = css.slice(i, j).trim();
    let depth = 1;
    let k = j + 1;
    while (k < end && depth > 0) {
      if (css[k] === '{') depth += 1;
      else if (css[k] === '}') depth -= 1;
      k += 1;
    }
    const bodyStart = j + 1;
    const bodyEnd = depth === 0 ? k - 1 : end;
    if (prelude.startsWith('@')) {
      if (NESTED_AT_RULES.test(prelude)) collectRules(css, bodyStart, bodyEnd, out);
    } else if (prelude) {
      out.push({ selector: prelude, start: i, bodyStart, bodyEnd });
    }
    i = k;
  }
}

/** Split a declaration block on `;` at depth 0, ignoring parens and strings. */
function splitDeclarations(css, from, to) {
  const ranges = [];
  let depth = 0;
  let quote = null;
  let start = from;
  for (let i = from; i < to; i += 1) {
    const c = css[i];
    if (quote) { if (c === quote && css[i - 1] !== '\\') quote = null; continue; }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === '(') depth += 1;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (c === ';' && depth === 0) { ranges.push([start, i]); start = i + 1; }
  }
  if (start < to) ranges.push([start, to]);
  return ranges;
}

function splitDeclaration(css, from, to) {
  let depth = 0;
  let quote = null;
  for (let i = from; i < to; i += 1) {
    const c = css[i];
    if (quote) { if (c === quote && css[i - 1] !== '\\') quote = null; continue; }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === '(') depth += 1;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (c === ':' && depth === 0) {
      // Offset the first meaningful character (the property name) so diagnostics point
      // at the raw declaration, not the leading whitespace before it.
      let first = from;
      while (first < i && /\s/.test(css[first])) first += 1;
      return { prop: css.slice(from, i).trim().toLowerCase(), value: css.slice(i + 1, to).trim(), offset: first };
    }
  }
  return null;
}

function splitTokens(value) {
  const out = [];
  let depth = 0;
  let quote = null;
  let cur = '';
  for (const c of value) {
    if (quote) { cur += c; if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'") { quote = c; cur += c; continue; }
    if (c === '(') { depth += 1; cur += c; continue; }
    if (c === ')') { depth = Math.max(0, depth - 1); cur += c; continue; }
    if (/\s/.test(c) && depth === 0) { if (cur) { out.push(cur); cur = ''; } continue; }
    cur += c;
  }
  if (cur) out.push(cur);
  return out;
}

/** Family list of a `font` shorthand value, or the whole value when it carries no size. */
function familyListOf(value) {
  const tokens = splitTokens(value);
  for (let i = 0; i < tokens.length; i += 1) {
    if (!SIZE_TOKEN.test(tokens[i])) continue;
    let next = i + 1;
    if (!tokens[i].includes('/')) {
      // line-height may sit on its own (`20px / 1.4`) or on the next token (`20px/1.4`).
      if (tokens[next] === '/') next += 2;
      else if (tokens[next] && tokens[next].startsWith('/')) next += 1;
    }
    return tokens.slice(next).join(' ');
  }
  return value;
}

/** Comma-separated family entries; a comma inside var() does not split. */
function splitFamilyEntries(familyList) {
  const entries = [];
  let depth = 0;
  let quote = null;
  let escaped = false;
  let cur = '';
  for (let i = 0; i < familyList.length; i += 1) {
    const c = familyList[i];
    if (quote) {
      cur += c;
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; cur += c; continue; }
    if (c === '(') depth += 1;
    else if (c === ')') depth = Math.max(0, depth - 1);
    if (c === ',' && depth === 0) { entries.push(cur); cur = ''; continue; }
    cur += c;
  }
  entries.push(cur);
  return entries
    .map((entry) => entry.trim().replace(/^["']|["']$/g, '').toLowerCase())
    .filter(Boolean);
}
// A well-formed reference to the skin typeface tokens; the tokens are always defined
// in design/tokens.css, so a fallback inside var() is dead and allowed. The fallback
// may hold nested var() calls, so the closing paren is matched by depth.
function isFontToken(entry) {
  if (!entry.startsWith('var(') || !entry.endsWith(')')) return false;
  let depth = 0;
  let name = null;
  for (let i = 3; i < entry.length; i += 1) {
    const c = entry[i];
    if (c === '(') depth += 1;
    else if (c === ')') {
      depth -= 1;
      if (depth === 0) {
        if (i !== entry.length - 1) return false;
        if (name === null) name = entry.slice(4, i);
        break;
      }
    }
    if (depth === 1 && c === ',' && name === null) name = entry.slice(4, i);
  }
  return name !== null && /^--font-[\w-]+$/.test(name.trim());
}

/**
 * Judged per entry, so a list is clean only when every entry is a var(--font-*) token
 * or a generic family keyword - `var(--font-display), Georgia` fails on Georgia.
 */
function rawFamilies(familyList) {
  const entries = splitFamilyEntries(familyList);
  if (entries.length === 1 && CSS_WIDE_KEYWORDS.has(entries[0])) return [];
  return entries.filter((entry) => !isFontToken(entry) && !GENERIC_FAMILIES.has(entry));
}

const isSkinSelector = (selector) => selector.includes('.dq-')
  || /\.world(?![\w-])/.test(selector)
  || selector.includes('.landing-')
  || selector.includes('.tour-');

let css;
try {
  css = stripComments(readFileSync(TARGET, 'utf8'));
} catch (error) {
  console.error(`design tokens: cannot read ${TARGET}: ${error.message}`);
  process.exit(1);
}

const lineOf = lineIndex(css);
const rules = [];
collectRules(css, 0, css.length, rules);

const violations = [];
let skinRules = 0;
let fontDeclarations = 0;
for (const rule of rules) {
  if (!isSkinSelector(rule.selector)) continue;
  skinRules += 1;
  for (const [from, to] of splitDeclarations(css, rule.bodyStart, rule.bodyEnd)) {
    const decl = splitDeclaration(css, from, to);
    if (!decl) continue;
    if (decl.prop !== 'font-family' && decl.prop !== 'font') continue;
    fontDeclarations += 1;
    const familyList = decl.prop === 'font' ? familyListOf(decl.value) : decl.value;
    const raw = rawFamilies(familyList);
    if (!raw.length) continue;
    violations.push({
      line: lineOf(decl.offset),
      selector: rule.selector.replace(/\s+/g, ' '),
      prop: decl.prop,
      raw: raw.join(', '),
      familyList,
    });
  }
}

if (violations.length) {
  for (const v of violations) {
    console.error(`${path.relative(ROOT, TARGET) || TARGET}:${v.line}  ${v.selector}`);
    console.error(`  ${v.prop}: ${v.familyList}  ->  raw family "${v.raw}"`);
  }
  console.error(`\ndesign tokens: ${violations.length} skin rule(s) name a raw font family; use var(--font-display), var(--font-body) or var(--font-pixel).`);
  process.exit(1);
}

console.log(`design tokens: ${fontDeclarations} font declaration(s) across ${skinRules} skin rule(s) use tokens.`);
