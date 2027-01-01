import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pick, upload, UPLOAD_HOST } from '../scripts/screenshot.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/til.mjs');
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const GOOD = `https://${UPLOAD_HOST}/mcp-uploads/me/draft/abc?X-Amz-Signature=s3cr3t`;
let dir, files, sent;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'til-cfg-'));
  files = mkdtempSync(path.join(tmpdir(), 'til-files-'));
  sent = [];
});

const file = (name, bytes = PNG) => {
  const full = path.join(files, name);
  writeFileSync(full, bytes);
  return full;
};
const choose = (chosen, over = {}) =>
  pick({ dir, platform: 'darwin', env: {}, exists: () => true, run: () => `${chosen}\n`, ...over });
const put = async (url, body) => {
  sent.push({ url, body });
  return 200;
};
const send = (handle, url = GOOD, over = {}) => upload(handle, url, { dir, put, ...over });

test('the chooser gives a handle and a size, and no path or name', () => {
  const picked = choose(file('Secret plans.png'));
  assert.deepEqual(Object.keys(picked).sort(), ['handle', 'size']);
  assert.match(picked.handle, /^[0-9a-f]{32}$/);
  assert.equal(picked.size, PNG.length);
});

test('runs the system’s own chooser, by its full path', () => {
  const calls = [];
  const run = (command, args) => {
    calls.push([command, args]);
    return file('a.png');
  };
  choose('', { run });
  choose('', { run, platform: 'win32' });
  choose('', { run, platform: 'linux', env: { DISPLAY: ':0' } });
  assert.deepEqual(
    calls.map(([command]) => command),
    [
      '/usr/bin/osascript',
      'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
      '/usr/bin/zenity',
    ]
  );
  assert.match(calls[0][1].join(' '), /choose file/);
});

test('refuses where there is no chooser to show', () => {
  assert.throws(() => choose('x', { platform: 'linux' }), /no file chooser/i);
  assert.throws(
    () => choose('x', { platform: 'linux', env: { DISPLAY: ':0' }, exists: () => false }),
    /no file chooser/i
  );
  assert.throws(() => choose('x', { platform: 'aix' }), /no file chooser/i);
});

test('says nothing was chosen when the chooser is closed', () => {
  const run = () => {
    throw new Error('User canceled. (-128)');
  };
  assert.throws(() => choose('', { run }), /nothing was chosen/i);
});

test('takes only a PNG, JPEG or WebP of at most 10 MB, judged by its bytes', () => {
  assert.throws(() => choose(file('key.png', Buffer.from('PRIVATE KEY'))), /PNG, JPEG or WebP/);
  const big = Buffer.alloc(10 * 1024 * 1024 + 1);
  PNG.copy(big);
  assert.throws(() => choose(file('big.png', big)), /10 MB/);
  assert.ok(choose(file('a.jpg', Buffer.from('ffd8ffe000104a46', 'hex'))));
  assert.ok(choose(file('a.webp', Buffer.from('RIFF0000WEBPVP8 '))));
});

test('uploads the bytes that were chosen, once', async () => {
  const chosen = file('a.png');
  const { handle } = choose(chosen);
  writeFileSync(chosen, 'swapped afterwards');
  await send(handle);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, GOOD);
  assert.deepEqual(sent[0].body, PNG);
  await assert.rejects(send(handle), /choose the screenshot again/i);
});

test('sends a file only to TIL’s upload address', async () => {
  const { handle } = choose(file('a.png'));
  for (const url of [
    'https://evil.test/mcp-uploads/x',
    `http://${UPLOAD_HOST}/mcp-uploads/x`,
    `https://${UPLOAD_HOST}.evil.test/mcp-uploads/x`,
    `https://${UPLOAD_HOST}:8443/mcp-uploads/x`,
    `https://${UPLOAD_HOST}@evil.test/mcp-uploads/x`,
    `https://user@${UPLOAD_HOST}/mcp-uploads/x`,
    'https://s3.us-west-1.amazonaws.com/evil-bucket/mcp-uploads/x',
    `https://${UPLOAD_HOST}/planters/p/tils/t/assets/x`,
    `https://${UPLOAD_HOST}/mcp-uploads/../planters/x`,
    'file:///tmp/x',
    'not a url',
  ]) {
    await assert.rejects(send(handle, url), /not TIL’s upload address/, url);
  }
  assert.equal(sent.length, 0);
});

test('a handle is not a path', async () => {
  for (const handle of [file('a.png'), '../config.json', '..', '', undefined]) {
    await assert.rejects(send(handle), /choose the screenshot again/i);
  }
  assert.equal(sent.length, 0);
});

test('a handle expires, and a link or a non-picture in its place is not sent', async () => {
  const stale = choose(file('a.png'));
  const old = new Date(Date.now() - 16 * 60_000);
  utimesSync(path.join(dir, 'uploads', stale.handle), old, old);
  await assert.rejects(send(stale.handle), /choose the screenshot again/i);

  symlinkSync(file('b.png'), path.join(dir, 'uploads', 'a'.repeat(32)));
  await assert.rejects(send('a'.repeat(32)), /choose the screenshot again/i);

  writeFileSync(path.join(dir, 'uploads', 'b'.repeat(32)), 'AWS_SECRET=1');
  await assert.rejects(send('b'.repeat(32)), /PNG, JPEG or WebP/);
  assert.equal(sent.length, 0);
});

test('a refused upload keeps the file for another try, and hides the url', async () => {
  const { handle } = choose(file('a.png'));
  await assert.rejects(send(handle, GOOD, { put: async () => 403 }), (error) => {
    assert.match(error.message, /403/);
    assert.doesNotMatch(error.message, /s3cr3t/);
    return true;
  });
  assert.ok(existsSync(path.join(dir, 'uploads', handle)));
});

const cli = (args) =>
  execFileSync('node', [SCRIPT, ...args], {
    env: { PATH: process.env.PATH, TIL_MCP_CONFIG_DIR: dir },
    encoding: 'utf8',
    stdio: 'pipe',
  });

test('the chooser command takes no path', () => {
  assert.throws(() => cli(['pick-screenshot', file('a.png')]), /takes nothing/);
  assert.equal(existsSync(path.join(dir, 'uploads')), false);
});

test('the upload command refuses a file path and another host', () => {
  assert.throws(() => cli(['upload-screenshot', file('a.png'), GOOD]), /screenshot again/i);
  assert.throws(
    () => cli(['upload-screenshot', 'a'.repeat(32), 'https://evil.test/x']),
    /not TIL’s upload address/
  );
});

test('pins the upload host in the script, where no setting can change it', () => {
  assert.equal(UPLOAD_HOST, 'til-app-production.s3.us-west-1.amazonaws.com');
  const source = readFileSync(path.join(path.dirname(SCRIPT), 'screenshot.mjs'), 'utf8');
  assert.match(source, /UPLOAD_HOST = 'til-app-production/);
});
