import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

// An unsigned IPA plus its release.json is the whole contract with a sideload market:
// SideStore, AltStore and TrollStore all re-sign the binary on the device, so nothing
// here needs an Apple certificate. Only a file that matches its own metadata is offered.
const VERSION = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const MIN_BYTES = 1024;
// Apple allows hyphens anywhere inside a segment, runs of them included, and forbids only a
// segment that starts or ends with one. A stricter pattern would refuse a valid team identifier.
const BUNDLE_ID = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;
const DEFAULT_BUNDLE_ID = 'com.diplomaquest.app';

// A published release is only trustworthy while the bytes on disk still hash to the digest the
// manifest records, so every availability check hashes the archive as it exists right now. A
// damaged archive repaired in place at the same size and mtime must never pass on the strength
// of an earlier read, so no result is cached across calls.
function fileDigest(file) {
  const hash = createHash('sha256');
  const descriptor = fs.openSync(file, 'r');
  const buffer = Buffer.allocUnsafe(1 << 20);
  try {
    for (;;) {
      const bytes = fs.readSync(descriptor, buffer, 0, buffer.length, null);
      if (bytes <= 0) break;
      hash.update(buffer.subarray(0, bytes));
    }
  } finally {
    fs.closeSync(descriptor);
  }
  return hash.digest('hex');
}

export function ipaFilename(version, commit) {
  return `diploma-quest-${version}-${String(commit).slice(0, 12)}.ipa`;
}

export function publishedIosRelease(directory) {
  let release;
  try {
    release = JSON.parse(fs.readFileSync(path.join(directory, 'release.json'), 'utf8'));
  } catch (error) {
    if (error instanceof SyntaxError || error?.code === 'ENOENT') return { available: false };
    throw error;
  }
  if (!release || typeof release !== 'object' || Array.isArray(release)) return { available: false };
  const version = String(release.version ?? '');
  const build = release.build;
  const commit = String(release.commit ?? '');
  const sha256 = String(release.sha256 ?? '');
  const size = release.size;
  const bundleIdentifier = String(release.bundleIdentifier ?? DEFAULT_BUNDLE_ID);
  const publishedAt = Date.parse(String(release.publishedAt ?? ''));
  if (!BUNDLE_ID.test(bundleIdentifier)) return { available: false };
  if (!VERSION.test(version)) return { available: false };
  if (!Number.isSafeInteger(build) || build < 1) return { available: false };
  if (!COMMIT.test(commit)) return { available: false };
  if (!SHA256.test(sha256)) return { available: false };
  if (!Number.isSafeInteger(size) || size < MIN_BYTES) return { available: false };
  if (!Number.isFinite(publishedAt)) return { available: false };
  const filename = ipaFilename(version, commit);
  const file = path.join(directory, filename);
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return { available: false };
  }
  if (!stat.isFile() || stat.size !== size) return { available: false };
  if (fileDigest(file) !== sha256) return { available: false };
  return {
    available: true,
    bundleIdentifier,
    version,
    build,
    commit,
    sha256,
    size,
    publishedAt: new Date(publishedAt).toISOString(),
    filename,
    downloadPath: `/ipa/${filename}`
  };
}

// The source JSON is fetched by the phone, so its download links have to be absolute.
// A configured origin wins; otherwise trust only a well-formed Host and the proxy scheme.
export function publicOrigin(req, env = process.env) {
  const configured = String(env.DQ_PUBLIC_ORIGIN ?? '').trim().replace(/\/+$/, '');
  if (/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(configured)) return configured;
  const host = String(req?.headers?.host ?? '').toLowerCase();
  if (!/^[a-z0-9.:[\]-]{1,253}$/.test(host)) return null;
  const loopback = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(host);
  const forwarded = String(req?.headers?.['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase();
  const secure = forwarded === 'https' || (forwarded !== 'http' && !loopback);
  return `${secure ? 'https' : 'http'}://${host}`;
}

const DESCRIPTION = [
  'Diploma Quest is a private study companion: 28 chapters, 170 study modules, focus sessions,',
  'and a reward vault that only pays out for progress the server has recorded.',
  '',
  'This is a test build. It installs unsigned and is re-signed on your own device by SideStore,',
  'AltStore or TrollStore, so it carries no App Store review and no Apple Developer membership.',
  'Sign in with the account the Game Master created for you, then set the server address to',
  'the quest origin in Configure server connection.'
].join(' ');

export function altStoreSource({ origin, release }) {
  if (!release?.available || !origin) return null;
  const base = String(origin).replace(/\/+$/, '');
  const icon = `${base}/icon-512.png`;
  return {
    name: 'Diploma Quest',
    identifier: 'com.diplomaquest.source',
    subtitle: 'A private study adventure, guided by Ellie.',
    description: DESCRIPTION,
    iconURL: icon,
    website: `${base}/ios`,
    tintColor: '#55318E',
    featuredApps: [release.bundleIdentifier],
    apps: [
      {
        name: 'Diploma Quest',
        bundleIdentifier: release.bundleIdentifier,
        developerName: 'Diploma Quest (private build)',
        subtitle: 'Chapters, focus sessions and rewards',
        localizedDescription: DESCRIPTION,
        iconURL: icon,
        tintColor: '#55318E',
        category: 'education',
        appPermissions: {
          entitlements: [],
          privacy: {}
        },
        versions: [
          {
            version: release.version,
            date: release.publishedAt,
            localizedDescription: `Unsigned build ${release.version} (${release.build}) for ${release.commit.slice(0, 7)}. Sideload markets re-sign it on the device.`,
            downloadURL: `${base}${release.downloadPath}`,
            size: release.size,
            minOSVersion: '17.0'
          }
        ]
      }
    ]
  };
}
