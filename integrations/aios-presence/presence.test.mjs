import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyStatus, validateConfig, hello, heartbeat, Reporter } from './presence.mjs';
const c = { deviceId: '00000000-0000-4000-8000-000000000001', deviceName: 'LG TV test', driver: '/private/example/driver', driverSha256: '0'.repeat(64), tokenFile: '/private/example/token', tvAlias: 'tv', endpoint: 'ws://127.0.0.1:8788/device' };
const token = 'a'.repeat(64);
const status = state => ({ ssap: { ok: true, power: { state } } });
class FakeSocket extends EventTarget {
  static instances = [];
  constructor(url) { super(); this.url = url; this.readyState = 0; this.sent = []; FakeSocket.instances.push(this); queueMicrotask(() => { if (this.readyState === 0) { this.readyState = 1; this.dispatchEvent(new Event('open')); } }); }
  send(v) { this.sent.push(JSON.parse(v)); }
  close() { this.readyState = 3; this.dispatchEvent(new Event('close')); }
}
test('paired active and screen-off/saver count as online', () => { for (const s of ['Active', 'Screen Off', 'Screen Saver']) assert.equal(classifyStatus(status(s)), 'online'); });
test('explicit standby is distinct from transport failure', () => { assert.equal(classifyStatus(status('Standby')), 'standby'); for (const v of [null, {}, {ssap:{ok:false}}, status('unknown'), {...status('Active'),error:'failure'}]) assert.equal(classifyStatus(v), 'unknown'); });
test('endpoint refuses remote plaintext and credential-bearing URLs', () => { assert.equal(validateConfig(c).endpoint,c.endpoint); for (const endpoint of ['ws://example.test/device','https://example.test/device','wss://user:pass@example.test/device','wss://example.test/other','wss://example.test/device?token=x']) assert.throws(() => validateConfig({...c,endpoint})); });
test('strict wire envelopes without advertised commands or fake telemetry', () => { assert.deepEqual(hello(c,token).capabilities,[]); assert.deepEqual(Object.keys(heartbeat(c)).sort(),['device_id','sent_at','type','version']); assert.equal(hello(c,token).agent.name,'DC4I Commander Device Agent'); });
test('opens only on verified active observation, sends only hello then heartbeat, closes on uncertainty', async () => { const r=new Reporter(c,token,FakeSocket); await r.observe('unknown'); assert.equal(r.socket,null); await r.observe('online'); const s=r.socket; assert.equal(s.sent[0].type,'hello'); await r.observe('online'); assert.equal(s.sent[1].type,'heartbeat'); await r.observe('unknown'); assert.equal(s.readyState,3); assert.equal(r.socket,null); await r.observe('online'); assert.notEqual(r.socket,s); await r.observe('standby'); assert.equal(r.socket,null); });
test('incoming messages cannot cause tool execution', async () => { const r=new Reporter(c,token,FakeSocket); await r.observe('online'); const s=r.socket; s.dispatchEvent(new MessageEvent('message',{data:'{"type":"tool_call"}'})); assert.equal(r.socket,null); assert.equal(s.sent.length,1); });
test('a replaced driver fails closed and a local read-only fixture is parsed', async () => {
  const {mkdtemp,writeFile,chmod,rm,realpath}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os'); const {join}=await import('node:path');
  const {createHash}=await import('node:crypto'); const {probe}=await import('./presence.mjs');
  const dir=await realpath(await mkdtemp(join(tmpdir(),'fmtv-presence-')));
  try {
    const driver=join(dir,'driver');
    const source='#!/bin/sh\n[ "$1" = status ] && [ "$2" = --tv ] && [ "$3" = tv ] || exit 1\nprintf \'%s\\n\' \'{"ssap":{"ok":true,"power":{"state":"Active"}}}\'\n';
    await writeFile(driver,source); await chmod(driver,0o700);
    const cfg={...c,driver,driverSha256:createHash('sha256').update(source).digest('hex')};
    assert.equal(await probe(cfg),'online');
    await writeFile(driver,source+'# changed\n'); assert.equal(await probe(cfg),'unknown');
  } finally { await rm(dir,{recursive:true,force:true}); }
});
