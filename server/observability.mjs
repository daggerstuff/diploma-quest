// Request metrics, error traces and host gauges for the operator (DIP-195).
//
// The deployment has no metrics agent and no error tracker, so the smallest honest thing
// is in-process: every response is counted into a one-minute bucket with its latency, a
// 5xx gets a short id that rides the response and a bounded ring of stacks, and the host
// gauges come from /proc and statfs - the same numbers a node exporter would scrape, with
// nothing new to install. Everything is read back through two master-only routes.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MAX_BUCKETS = 180;
const MAX_DURATIONS = 4000;
const MAX_ERRORS = 40;

function percentile(sorted, fraction) {
  if (!sorted.length) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * fraction)));
  return sorted[index];
}

function readCpuSample() {
  try {
    const line = fs.readFileSync('/proc/stat', 'utf8').split('\n')[0];
    const values = line.trim().split(/\s+/).slice(1).map(Number);
    const idle = values[3] + (values[4] || 0);
    const total = values.reduce((sum, value) => sum + value, 0);
    return {idle, total};
  } catch {
    return null;
  }
}

function readMemory() {
  try {
    const text = fs.readFileSync('/proc/meminfo', 'utf8');
    const value = (key) => Number(new RegExp(`^${key}:\\s+(\\d+)`, 'm').exec(text)?.[1] || 0);
    const total = value('MemTotal');
    const available = value('MemAvailable');
    return total ? {totalBytes: total * 1024, usedPercent: Math.round(((total - available) / total) * 1000) / 10} : null;
  } catch {
    return null;
  }
}

function readDisk(dir) {
  try {
    const stats = fs.statfsSync(dir);
    const total = stats.blocks * stats.bsize;
    const free = stats.bavail * stats.bsize;
    return total ? {totalBytes: total, usedPercent: Math.round(((total - free) / total) * 1000) / 10} : null;
  } catch {
    return null;
  }
}

const LOG_LIMIT_BYTES = 5 * 1024 * 1024;

export function createObservability({dataDir, now = Date.now} = {}) {
  const startedAt = now();
  // The error trail also lands in the data volume, because the daily off-box backup already
  // archives everything in it except the live database files: a lost host therefore does not
  // take the incident record with it, with no new timer or credential to install.
  const logDir = dataDir ? path.join(dataDir, 'logs') : null;
  const logFile = logDir ? path.join(logDir, 'app.log') : null;
  function appendLog(entry) {
    if (!logFile) return;
    try {
      fs.mkdirSync(logDir, {recursive: true, mode: 0o700});
      let size = 0;
      try { size = fs.statSync(logFile).size; } catch { size = 0; }
      if (size > LOG_LIMIT_BYTES) fs.renameSync(logFile, logFile + '.1');
      fs.appendFileSync(logFile, JSON.stringify(entry) + '\n', {mode: 0o600});
    } catch { /* a log write must never break the response */ }
  }
  const buckets = new Map();
  const errors = [];
  let cpu = readCpuSample();
  let cpuPercent = null;
  let total = 0;

  function bucket(t) {
    const minute = Math.floor(t / 60000);
    let entry = buckets.get(minute);
    if (!entry) {
      entry = {minute, count: 0, errors: 0, statuses: {}, durations: [], cursor: 0};
      buckets.set(minute, entry);
      if (buckets.size > MAX_BUCKETS) buckets.delete(Math.min(...buckets.keys()));
    }
    return entry;
  }

  function record(status, durationMs, t = now()) {
    const entry = bucket(t);
    entry.count++;
    total++;
    entry.statuses[status] = (entry.statuses[status] || 0) + 1;
    if (status >= 500) entry.errors++;
    // A ring, not a cap: a minute with more than MAX_DURATIONS responses keeps its latest
    // samples instead of dropping everything after the first burst.
    if (entry.durations.length >= MAX_DURATIONS) entry.durations[entry.cursor % MAX_DURATIONS] = durationMs;
    else entry.durations.push(durationMs);
    entry.cursor = (entry.cursor || 0) + 1;
  }

  function capture(req, status, error, t = now()) {
    const id = crypto.randomBytes(6).toString('hex');
    const entry = {
      id,
      at: new Date(t).toISOString(),
      method: String(req?.method || ''),
      path: String(req?.url || '').split('?')[0],
      status,
      message: String(error?.message ?? error ?? '').slice(0, 300),
      stack: String(error?.stack || '').split('\n').slice(0, 8).join('\n'),
    };
    errors.unshift(entry);
    if (errors.length > MAX_ERRORS) errors.pop();
    appendLog({level: 'error', ...entry});
    return id;
  }

  // The gauges are also kept as an hour of samples, because a spike between two reads of a
  // single number is invisible. Thirty seconds gives 120 points without a scrape agent.
  const hostSeries = [];
  const HOST_SAMPLE_MS = 30000;
  const HOST_SERIES_MAX = 120;
  function sampleHost() {
    const sample = readCpuSample();
    if (sample && cpu) {
      const totalDelta = sample.total - cpu.total;
      const idleDelta = sample.idle - cpu.idle;
      if (totalDelta > 0) cpuPercent = Math.round((1 - idleDelta / totalDelta) * 1000) / 10;
    }
    cpu = sample;
    const memory = readMemory();
    const disk = dataDir ? readDisk(dataDir) : null;
    const point = {
      at: new Date(now()).toISOString(),
      cpuPercent,
      memoryPercent: memory?.usedPercent ?? null,
      diskPercent: disk?.usedPercent ?? null,
    };
    if (point.cpuPercent !== null || point.memoryPercent !== null || point.diskPercent !== null) {
      hostSeries.push(point);
      if (hostSeries.length > HOST_SERIES_MAX) hostSeries.shift();
    }
    return point;
  }
  const hostTimer = setInterval(sampleHost, HOST_SAMPLE_MS);
  if (typeof hostTimer.unref === 'function') hostTimer.unref();
  function host() {
    const point = sampleHost();
    const memory = readMemory();
    const disk = dataDir ? readDisk(dataDir) : null;
    if (!memory && !disk && cpuPercent === null) return null;
    return {
      ...point,
      memoryTotalBytes: memory?.totalBytes ?? null,
      diskTotalBytes: disk?.totalBytes ?? null,
      loadAverage: (() => { try { return fs.readFileSync('/proc/loadavg', 'utf8').split(' ').slice(0, 3).map(Number); } catch { return null; } })(),
      series: [...hostSeries],
    };
  }

  // The chart wants a timeline, not only the minutes that saw traffic: an idle hour is a row
  // of empty slots, which is what makes a spike readable. The last 60 minutes are returned.
  function series(minutes = 60) {
    const current = Math.floor(now() / 60000);
    const out = [];
    for (let minute = current - minutes + 1; minute <= current; minute++) {
      const entry = buckets.get(minute);
      const sorted = entry ? [...entry.durations].sort((a, b) => a - b) : [];
      out.push({
        at: new Date(minute * 60000).toISOString(),
        count: entry?.count || 0,
        errors: entry?.errors || 0,
        p50: Math.round(percentile(sorted, 0.5)),
        p95: Math.round(percentile(sorted, 0.95)),
      });
    }
    return out;
  }

  function snapshot() {
    // Idle gaps do not evict buckets on their own, so prune by age before anything claims a
    // window: byStatus and the latency percentiles must cover the last MAX_BUCKETS minutes.
    const currentMinute = Math.floor(now() / 60000);
    for (const minute of [...buckets.keys()]) if (minute <= currentMinute - MAX_BUCKETS) buckets.delete(minute);
    const all = [...buckets.values()].flatMap((entry) => entry.durations).sort((a, b) => a - b);
    const lastMinute = bucket(now());
    const memory = process.memoryUsage();
    return {
      uptimeSec: Math.round((now() - startedAt) / 1000),
      requests: {
        lifetimeTotal: total,
        windowMinutes: MAX_BUCKETS,
        lastMinute: lastMinute.count,
        errorsLastMinute: lastMinute.errors,
        byStatus: [...buckets.values()].reduce((acc, entry) => {
          for (const [status, count] of Object.entries(entry.statuses)) acc[status] = (acc[status] || 0) + count;
          return acc;
        }, {}),
      },
      latency: {
        count: all.length,
        p50: Math.round(percentile(all, 0.5)),
        p95: Math.round(percentile(all, 0.95)),
        p99: Math.round(percentile(all, 0.99)),
      },
      process: {rssBytes: memory.rss, heapUsedBytes: memory.heapUsed},
      logFile,
      series: series(),
      host: host(),
      recentErrors: errors.slice(0, 5).map(({id, at, method, path: errorPath, status, message}) => ({id, at, method, path: errorPath, status, message})),
    };
  }

  return {record, capture, snapshot, errors: () => errors};
}
