// Owner-hosted, presence-only bridge for a paired LG webOS television.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, lstat, realpath } from 'node:fs/promises';
import { dirname, isAbsolute } from 'node:path';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
const run = promisify(execFile);
const ACTIVE = new Set(['Active', 'Screen Off', 'Screen Saver']);
const STANDBY = new Set(['Standby', 'Suspend', 'Power Off', 'Off']);
const WAIT_MS = 15000;

export function classifyStatus(value) {
  if (!value || value.error !== undefined || value.ssap?.ok !== true || typeof value.ssap.power?.state !== 'string') return 'unknown';
  const power = value.ssap.power.state;
  if (ACTIVE.has(power)) return 'online';
  if (STANDBY.has(power)) return 'standby';
  return 'unknown';
}

export function validateConfig(c) {
  if (!c || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c.deviceId ?? '') ||
      typeof c.deviceName !== 'string' || !c.deviceName.trim() || c.deviceName.length > 80 ||
      typeof c.driver !== 'string' || !isAbsolute(c.driver) || !/^[a-f0-9]{64}$/.test(c.driverSha256 ?? '') ||
      typeof c.tokenFile !== 'string' || !isAbsolute(c.tokenFile) || !/^[a-zA-Z0-9_-]{1,40}$/.test(c.tvAlias ?? '')) throw Error('INVALID_CONFIG');
  const u = new URL(c.endpoint);
  if ((u.protocol !== 'wss:' && !(u.protocol === 'ws:' && u.hostname === '127.0.0.1')) || u.pathname !== '/device' || u.username || u.password || u.search || u.hash) throw Error('INVALID_ENDPOINT');
  return { ...c, endpoint: u.href };
}

async function privateText(path, max) {
  const st = await lstat(path);
  if (!st.isFile() || st.isSymbolicLink() || st.uid !== process.getuid() || (st.mode & 0o077) !== 0 || st.size < 1 || st.size > max) throw Error('UNSAFE_PRIVATE_FILE');
  return readFile(path, 'utf8');
}

export async function probe(c) {
  try {
    const st = await lstat(c.driver);
    if (!st.isFile() || st.isSymbolicLink() || st.uid !== process.getuid() || (st.mode & 0o022) !== 0 || await realpath(c.driver) !== c.driver || st.size > 1048576) return 'unknown';
    if (createHash('sha256').update(await readFile(c.driver)).digest('hex') !== c.driverSha256) return 'unknown';
    const { stdout } = await run(c.driver, ['status', '--tv', c.tvAlias], { cwd: dirname(c.driver), timeout: 7000, maxBuffer: 65536, killSignal: 'SIGKILL' });
    return classifyStatus(JSON.parse(stdout));
  } catch { return 'unknown'; }
}

export function hello(c, token) {
  return { type: 'hello', version: 1, device_id: c.deviceId, device_name: c.deviceName, token,
    agent: { name: 'DC4I Commander Device Agent', version: 'free-my-tv-presence/0.1.0' }, capabilities: [] };
}
export function heartbeat(c, now = new Date()) {
  return { type: 'heartbeat', version: 1, device_id: c.deviceId, sent_at: now.toISOString() };
}

export class Reporter {
  constructor(config, token, Socket = WebSocket) { this.c = config; this.token = token; this.Socket = Socket; this.socket = null; }
  close() { const s = this.socket; this.socket = null; if (s) { try { s.close(); } catch {} } }
  async observe(state) {
    if (state !== 'online') { this.close(); return; }
    if (this.socket?.readyState === 1) {
      try { this.socket.send(JSON.stringify(heartbeat(this.c))); } catch { this.close(); }
      return;
    }
    this.close();
    let s;
    try { s = new this.Socket(this.c.endpoint); } catch { return; }
    this.socket = s;
    // The server authenticates the hello. Do not claim online until the fleet readback confirms it.
    await new Promise(resolve => {
      let done = false;
      const finish = () => { if (done) return; done = true; clearTimeout(timer); resolve(); };
      const drop = () => { if (this.socket === s) this.close(); finish(); };
      const timer = setTimeout(drop, 4000);
      s.addEventListener('open', () => {
        if (done || this.socket !== s) return;
        try { s.send(JSON.stringify(hello(this.c, this.token))); finish(); } catch { drop(); }
      }, { once: true });
      s.addEventListener('error', drop, { once: true });
      s.addEventListener('close', drop, { once: true });
      // This observer advertises no tools and never executes messages received from the relay.
      s.addEventListener('message', () => { if (this.socket === s) this.close(); });
    });
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (!args[0] || args.length > 2 || (args[1] && args[1] !== '--probe-only')) throw Error('USAGE: node presence.mjs PRIVATE_CONFIG.json [--probe-only]');
  const c = validateConfig(JSON.parse(await privateText(args[0], 8192)));
  if (args[1] === '--probe-only') { console.log(await probe(c)); return; }
  const token = (await privateText(c.tokenFile, 4096)).trim();
  if (!/^[a-f0-9]{64}$/i.test(token)) throw Error('INVALID_DEDICATED_TOKEN');
  const reporter = new Reporter(c, token);
  let stopped = false, timer;
  const stop = () => { stopped = true; clearTimeout(timer); reporter.close(); };
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
  let previous;
  const tick = async () => {
    const state = await probe(c);
    if (stopped) return;
    if (state !== previous) console.log('TV observation:', state);
    previous = state;
    await reporter.observe(state);
    if (!stopped) timer = setTimeout(tick, WAIT_MS);
  };
  await tick();
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(() => { console.error('TV presence bridge configuration/start failed'); process.exitCode = 1; });
