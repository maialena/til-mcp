/**
 * Sending a screenshot to TIL. The model running these commands may have been
 * talked into anything by text it read, so neither one trusts it:
 *
 * - the file is whatever the person picks in the system's chooser. No command
 *   takes a path. The chosen bytes are copied aside under a random handle.
 * - the bytes go only to TIL's upload address, fixed here. No setting, argument
 *   or server answer changes it.
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

export const UPLOAD_HOST = 'til-app-production.s3.us-west-1.amazonaws.com';
const UPLOAD_PATH = '/mcp-uploads/';
const MAX_BYTES = 10 * 1024 * 1024;
const HANDLE_MS = 15 * 60_000;
const PROMPT = 'Choose a screenshot to add to your TIL draft';

const AGAIN = 'No screenshot is waiting under that handle. Choose the screenshot again.';
const NO_CHOOSER =
  'There is no file chooser here, so a screenshot can’t be added from this machine. Add it in TIL.';

/** The system's own chooser, by full path so `PATH` can't stand in for it. */
function chooser(platform, env, exists) {
  if (platform === 'darwin') {
    return [
      '/usr/bin/osascript',
      [
        '-e',
        'activate',
        '-e',
        `POSIX path of (choose file with prompt "${PROMPT}" of type {"public.png", "public.jpeg", "org.webmproject.webp"})`,
      ],
    ];
  }
  if (platform === 'win32') {
    return [
      'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
      [
        '-NoProfile',
        '-STA',
        '-Command',
        `Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Title = '${PROMPT}'; $d.Filter = 'Pictures|*.png;*.jpg;*.jpeg;*.webp'; if ($d.ShowDialog() -eq 'OK') { [Console]::OutputEncoding = [Text.Encoding]::UTF8; $d.FileName }`,
      ],
    ];
  }
  if (platform === 'linux' && (env.DISPLAY || env.WAYLAND_DISPLAY)) {
    if (exists('/usr/bin/zenity')) {
      return [
        '/usr/bin/zenity',
        ['--file-selection', `--title=${PROMPT}`, '--file-filter=Pictures | *.png *.jpg *.jpeg *.webp'],
      ];
    }
    if (exists('/usr/bin/kdialog')) {
      return ['/usr/bin/kdialog', ['--getopenfilename', homedir(), 'image/png image/jpeg image/webp']];
    }
  }
  throw new Error(NO_CHOOSER);
}

const runChooser = (command, args) =>
  execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** By its first bytes, never its name. */
function checkPicture(bytes) {
  if (bytes.length > MAX_BYTES) throw new Error('Screenshots can be at most 10 MB.');
  const hex = bytes.subarray(0, 8).toString('hex');
  const webp =
    bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP';
  if (hex !== '89504e470d0a1a0a' && !hex.startsWith('ffd8ff') && !webp) {
    throw new Error('That isn’t a PNG, JPEG or WebP picture.');
  }
}

/** Copies nobody sent don't stay. */
function clearExpired(uploads) {
  for (const name of readdirSync(uploads)) {
    const file = path.join(uploads, name);
    if (Date.now() - lstatSync(file).mtimeMs > HANDLE_MS) rmSync(file, { force: true });
  }
}

export function pick({
  dir,
  platform = process.platform,
  env = process.env,
  exists = existsSync,
  run = runChooser,
}) {
  const [command, args] = chooser(platform, env, exists);
  let chosen;
  try {
    chosen = run(command, args).replace(/\r?\n$/, '');
  } catch {
    chosen = '';
  }
  if (!chosen) throw new Error('Nothing was chosen.');

  const stat = statSync(chosen);
  if (!stat.isFile()) throw new Error('That isn’t a file.');
  // Before reading, so a huge file is never loaded.
  if (stat.size > MAX_BYTES) throw new Error('Screenshots can be at most 10 MB.');
  const bytes = readFileSync(chosen);
  checkPicture(bytes);

  const uploads = path.join(dir, 'uploads');
  mkdirSync(uploads, { recursive: true, mode: 0o700 });
  clearExpired(uploads);
  const handle = randomBytes(16).toString('hex');
  writeFileSync(path.join(uploads, handle), bytes, { mode: 0o600 });
  return { handle, size: bytes.length };
}

function uploadAddress(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    url = null;
  }
  const ours =
    url &&
    url.protocol === 'https:' &&
    url.host === UPLOAD_HOST &&
    !url.username &&
    !url.password &&
    url.pathname.startsWith(UPLOAD_PATH);
  if (!ours) throw new Error('That is not TIL’s upload address, so nothing was sent.');
  return url;
}

/** A redirect would carry the picture elsewhere, so it is an error. */
const httpPut = async (url, body) =>
  (await fetch(url, { method: 'PUT', body, redirect: 'error' })).status;

function waiting(dir, handle) {
  if (!/^[0-9a-f]{32}$/.test(handle ?? '')) throw new Error(AGAIN);
  const file = path.join(dir, 'uploads', handle);
  const stat = existsSync(file) ? lstatSync(file) : null;
  if (!stat?.isFile() || Date.now() - stat.mtimeMs > HANDLE_MS || stat.size > MAX_BYTES) {
    throw new Error(AGAIN);
  }
  return file;
}

export async function upload(handle, value, { dir, put = httpPut }) {
  // The address first: nothing is even read for one that isn't TIL's.
  const url = uploadAddress(value);
  const file = waiting(dir, handle);
  const bytes = readFileSync(file);
  checkPicture(bytes);
  const status = await put(url.href, bytes);
  if (status < 200 || status > 299) {
    throw new Error(`TIL did not take the upload (${status}). Ask for a new upload address.`);
  }
  rmSync(file, { force: true });
  return { size: bytes.length };
}
