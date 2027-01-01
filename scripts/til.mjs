#!/usr/bin/env node
/**
 * Settings, hooks and screenshot commands for the TIL plugin. No dependencies.
 *
 * Settings live in ~/.config/til-mcp/config.json, never in a repo. A repo's
 * `.til.json` is written by whoever wrote the repo, so it can only turn capture
 * off or suggest a destination.
 */
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { pick, upload } from './screenshot.mjs';

const MODES = ['off', 'asked', 'takeaways', 'everything'];
const NUDGE_EVERY_MS = 20 * 60_000;

const dir = process.env.TIL_MCP_CONFIG_DIR || path.join(homedir(), '.config', 'til-mcp');
const configFile = path.join(dir, 'config.json');
const stateFile = path.join(dir, 'state.json');
const startDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();

function git(...args) {
  try {
    return execFileSync('git', ['-C', startDir, 'rev-parse', ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

// A project is its git repository, so a subfolder or a worktree shares its
// settings. Hooks and skills run from different folders.
const common = git('--git-common-dir');
// Real paths, so a folder reached through a symlink is still the same project.
const projectKey = realpathSync(common ? path.resolve(startDir, common) : startDir);
const repoRoot = git('--show-toplevel') || startDir;

function readJson(file) {
  if (!existsSync(file)) return {};
  // A repo chooses what `.til.json` is, so only a small ordinary file is read.
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > 10_000) return {};
  try {
    const value = JSON.parse(readFileSync(file, 'utf8'));
    return value && typeof value === 'object' ? value : {};
  } catch {
    process.stderr.write(`til: ignoring ${file}, which is not valid JSON\n`);
    return {};
  }
}

function writeJson(file, value) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
}

/** Only a kind and an id, so nothing else can ride into the model's context. */
function destination(value) {
  const ok =
    value &&
    ['tree', 'orchard'].includes(value.kind) &&
    /^[a-z0-9]{20,40}$/.test(value.id ?? '');
  return ok ? { kind: value.kind, id: value.id } : null;
}

function settings() {
  const config = readJson(configFile);
  const mine = { ...config, ...config.projects?.[projectKey] };
  const repo = readJson(path.join(repoRoot, '.til.json'));
  return {
    capture: repo.capture === 'off' ? 'off' : MODES.includes(mine.capture) ? mine.capture : 'takeaways',
    askFirst: mine.askFirst === true,
    destination: destination(mine.destination),
    repoSuggests: destination(repo.destination),
  };
}

function set(args) {
  const change = {};
  let perProject = false;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (flag === '--project') {
      perProject = true;
      continue;
    }
    const value = args[++i] ?? '';
    if (flag === '--capture' && MODES.includes(value)) {
      change.capture = value;
    } else if (flag === '--ask-first' && ['true', 'false'].includes(value)) {
      change.askFirst = value === 'true';
    } else if (flag === '--destination') {
      const [kind, id] = value.split(':');
      const parsed = value === 'none' ? null : destination({ kind, id });
      if (value !== 'none' && !parsed) throw new Error('--destination is tree:<id>, orchard:<id> or none');
      change.destination = parsed;
    } else {
      throw new Error(`Not understood: ${flag} ${value}. --capture is one of ${MODES.join(', ')}.`);
    }
  }
  const config = readJson(configFile);
  if (perProject) {
    config.projects = {
      ...config.projects,
      [projectKey]: { ...config.projects?.[projectKey], ...change },
    };
  } else {
    Object.assign(config, change);
  }
  writeJson(configFile, config);
}

const say = (hookEventName, fields) =>
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName, ...fields } }));

const place = (d) => (d ? `${d.kind} ${d.id}` : 'none (save without one; it is chosen in TIL)');

function sessionStart() {
  const s = settings();
  if (s.capture === 'off') return;
  const { unreviewed = 0 } = readJson(stateFile);
  const lines = [
    `TIL capture is "${s.capture}". Default destination: ${place(s.destination)}.`,
    s.askFirst ? 'Ask before saving each draft.' : '',
    s.repoSuggests && !s.destination
      ? `This repo suggests ${place(s.repoSuggests)}; use it only if the user agrees.`
      : '',
    unreviewed ? `The user has ${unreviewed} TIL drafts saved since their last /til:review.` : '',
  ];
  say('SessionStart', { additionalContext: lines.filter(Boolean).join(' ') });
}

function afterCommit(input) {
  const { capture } = settings();
  if (!['takeaways', 'everything'].includes(capture)) return;
  if (!/\bgit\b[^|;&]*\bcommit\b/.test(input.tool_input?.command ?? '')) return;
  const state = readJson(stateFile);
  const session = String(input.session_id ?? '');
  if (state.nudged?.session === session && Date.now() - state.nudged.at < NUDGE_EVERY_MS) return;
  writeJson(stateFile, { ...state, nudged: { session, at: Date.now() } });
  const what =
    capture === 'everything' ? 'anything new was learned' : 'there was a real, reusable lesson';
  say('PostToolUse', {
    additionalContext: `A commit just landed. If ${what} in this work, save it as a TIL draft with save_draft (see the til:capture skill). If not, say nothing about it.`,
  });
}

const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/,
  /\bsk-(?:ant-|proj-|live_|test_)?[A-Za-z0-9_-]{24,}/,
  /\b[rs]k_(?:live|test)_[A-Za-z0-9]{16,}/,
  /\bAIza[0-9A-Za-z_-]{35}/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\btil_pat_[A-Za-z0-9_-]{20,}/,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]{3,}@/i,
  /(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)["']?\s*[:=]\s*["'][^"'\s$<{]{8,}["']/i,
  /\b[A-Z0-9_]*(?:PASSWORD|SECRET|TOKEN|API_KEY)=[^\s"'$<{]{8,}/,
];

/**
 * The last check before a draft leaves the machine: capture off and "ask first"
 * are enforced here, not left to the model. The server checks credentials again.
 */
function beforeSave(input) {
  const { title = '', body = '' } = input.tool_input ?? {};
  const decide = (permissionDecision, permissionDecisionReason) =>
    say('PreToolUse', { permissionDecision, permissionDecisionReason });
  const { capture, askFirst } = settings();
  if (capture === 'off') {
    return decide('deny', 'TIL capture is off here. /til:setup or /til:pause turns it back on.');
  }
  if (SECRETS.some((pattern) => pattern.test(`${title}\n${body}`))) {
    return decide('deny', 'This draft looks like it holds a credential. Remove it, then save again.');
  }
  if (askFirst) decide('ask', 'You asked to check each TIL draft before it is saved.');
}

function countDraft(reset) {
  const state = readJson(stateFile);
  writeJson(stateFile, { ...state, unreviewed: reset ? 0 : (state.unreviewed ?? 0) + 1 });
}

function hookInput() {
  try {
    return JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return {};
  }
}

const print = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);

function pickScreenshot(args) {
  // A path here would let the model choose the file.
  if (args.length) throw new Error('pick-screenshot takes nothing: the person chooses the file.');
  print(pick({ dir }));
}

const [command, ...args] = process.argv.slice(2);
const commands = {
  show: () => process.stdout.write(`${JSON.stringify(settings(), null, 2)}\n`),
  set: () => set(args),
  reviewed: () => countDraft(true),
  'pick-screenshot': () => pickScreenshot(args),
  'upload-screenshot': async () => print(await upload(args[0], args[1], { dir })),
  'after-save': () => countDraft(false),
  'session-start': sessionStart,
  'after-commit': () => afterCommit(hookInput()),
  'before-save': () => beforeSave(hookInput()),
};
if (!commands[command]) {
  process.stderr.write(`til: unknown command ${command}\n`);
  process.exit(1);
}
try {
  await commands[command]();
} catch (error) {
  process.stderr.write(`til: ${error.message}\n`);
  process.exit(1);
}
