import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST_BAT = path.join(ROOT, 'native-host.bat');
const MANIFEST_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')).version;

function callNativeHost(payload) {
  return new Promise((resolve, reject) => {
    const child = spawn('cmd.exe', ['/c', HOST_BAT], {stdio:['pipe', 'pipe', 'pipe']});
    const chunks = [];
    let stderr = '';
    child.stdout.on('data', c => chunks.push(c));
    child.stderr.on('data', c => { stderr += c.toString('utf8'); });
    child.on('error', reject);
    child.on('close', (code) => {
      const buf = Buffer.concat(chunks);
      if (buf.length < 4) return reject(new Error(`Native host exited ${code} without framed output. stderr: ${stderr}`));
      const len = buf.readUInt32LE(0);
      if (buf.length !== 4 + len) {
        return reject(new Error(`Invalid native frame: header=${len}, total=${buf.length}, raw=${buf.toString('utf8')}, stderr=${stderr}`));
      }
      resolve({code, data:JSON.parse(buf.subarray(4).toString('utf8')), stderr});
    });

    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    const header = Buffer.alloc(4);
    header.writeUInt32LE(body.length, 0);
    child.stdin.write(Buffer.concat([header, body]));
    child.stdin.end();
  });
}

test('native-host.bat speaks strict 4-byte length-prefixed Chrome Native Messaging JSON for ping and rejects unknown actions', async () => {
  const ping = await callNativeHost({action:'ping'});
  assert.equal(ping.code, 0);
  assert.equal(ping.data.ok, true);
  assert.equal(ping.data.host, 'com.nextera.updater');
  assert.equal(ping.data.version, MANIFEST_VERSION);

  const bad = await callNativeHost({action:'rm_rf'});
  assert.equal(bad.code, 0);
  assert.equal(bad.data.ok, false);
  assert.match(bad.data.error, /Unsupported/i);
});
