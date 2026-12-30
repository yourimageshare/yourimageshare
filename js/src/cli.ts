#!/usr/bin/env node
/**
 * `yis` - upload images and videos to YourImageShare from the command line and get the link.
 *
 *   yis shot.png                 upload, print the link, copy it to the clipboard
 *   yis a.png b.jpg clip.mp4     several files, one link per line
 *   cat shot.png | yis           upload from stdin
 *   yis https://example.com/x.jpg  re-host a file from a link
 *
 * Works without an account (unlisted uploads, lower limits, each upload prints a delete link).
 * With a free key (`yis login <key>` or YIS_API_KEY) uploads go into your account.
 * No dependencies: Node 18+ fetch/FormData/Blob. Large files (over 90 MB, key needed) use the SDK's chunked upload.
 */
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { YourImageShare } from './index';

const VERSION = '1.2.0';
const BASE = (process.env.YIS_BASE_URL || 'https://yourimageshare.com').replace(/\/+$/, '');
const BIG = 90 * 1024 * 1024;
const CONFIG_DIR = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'yourimageshare');
const CONFIG = join(CONFIG_DIR, 'config.json');

const HELP = `yis ${VERSION} - upload to YourImageShare and get a link

Usage
  yis <file|url>...            upload files (or re-host links), print the links
  <command> | yis              upload what comes in on stdin (an image, a video or a link)
  yis login <key>              save an API key (My account > API at yourimageshare.com)
  yis logout                   forget the saved key
  yis delete <id>              delete one of your uploads (needs a key)

Options
  -p, --page                   print the page link instead of the direct file link
  -m, --markdown               print Markdown: ![name](link)
  -e, --expire <time>          auto-delete after 10m, 2h, 7d ... (up to 30d)
      --private                only you can see the page (needs a key)
      --public                 listed and indexable (needs a key)
  -t, --title <text>           title for the upload
      --tags <a,b>             up to 10 tags, comma separated (needs a key)
      --json                   print the full API answer as JSON
      --no-copy                do not copy the link to the clipboard
  -k, --key <key>              API key for this run (else YIS_API_KEY, else the saved key)
  -h, --help / -v, --version

Without a key uploads are unlisted, have lower limits and print a delete link: keep it if you may want to remove the file.
More: https://yourimageshare.com/about/api`;

interface Opts { page: boolean; markdown: boolean; json: boolean; copy: boolean; expire?: number; visibility?: string; title?: string; tags?: string; key?: string }

function fail(msg: string, code = 1): never {
  process.stderr.write(`yis: ${msg}\n`);
  process.exit(code);
}

function parseExpire(v: string): number {
  const m = /^(\d+)\s*([smhdw]?)$/i.exec(v.trim());
  if (!m) { fail(`--expire: use a number with m, h, d or w, like 30m, 2h or 7d (got "${v}")`); }
  const n = Number(m[1]) * ({ s: 1, m: 60, h: 3600, d: 86400, w: 604800 } as Record<string, number>)[(m[2] || 's').toLowerCase()];
  if (n < 60 || n > 2592000) { fail('--expire: pick between 1 minute and 30 days'); }
  return n;
}

async function savedKey(): Promise<string | undefined> {
  try { return JSON.parse(await readFile(CONFIG, 'utf8')).apiKey || undefined; } catch { return undefined; }
}

async function saveKey(key: string | null): Promise<void> {
  await mkdir(CONFIG_DIR, { recursive: true, mode: 0o700 });
  await writeFile(CONFIG, JSON.stringify(key ? { apiKey: key } : {}, null, 2) + '\n', { mode: 0o600 });
}

function copy(text: string): boolean {
  const tries: [string, string[]][] = process.platform === 'darwin' ? [['pbcopy', []]]
    : process.platform === 'win32' ? [['clip', []]]
    : [['wl-copy', []], ['xclip', ['-selection', 'clipboard']], ['xsel', ['--clipboard', '--input']], ['clip.exe', []]];
  for (const [cmd, args] of tries) {
    try {
      const r = spawnSync(cmd, args, { input: text, stdio: ['pipe', 'ignore', 'ignore'], timeout: 3000 });
      if (r.status === 0) { return true; }
    } catch { /* try the next one */ }
  }
  return false;
}

/** A file name with the right extension for bytes that came in on stdin (the server checks the content anyway). */
function sniffName(b: Uint8Array): string {
  const hex = Buffer.from(b.subarray(0, 12)).toString('hex');
  const ascii = Buffer.from(b.subarray(0, 12)).toString('latin1');
  if (hex.startsWith('89504e47')) return 'stdin.png';
  if (hex.startsWith('ffd8ff')) return 'stdin.jpg';
  if (ascii.startsWith('GIF8')) return 'stdin.gif';
  if (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP') return 'stdin.webp';
  if (ascii.slice(4, 8) === 'ftyp') return /heic|heix|mif1/.test(ascii.slice(8, 12)) ? 'stdin.heic' : (/avif/.test(ascii.slice(8, 12)) ? 'stdin.avif' : 'stdin.mp4');
  if (hex.startsWith('1a45dfa3')) return 'stdin.webm';
  if (ascii.startsWith('BM')) return 'stdin.bmp';
  if (hex.startsWith('49492a00') || hex.startsWith('4d4d002a')) return 'stdin.tiff';
  return 'stdin.png';
}

async function readStdin(): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const c of process.stdin) { parts.push(c as Buffer); }
  return Buffer.concat(parts);
}

type Source = { kind: 'url'; url: string; label: string } | { kind: 'bytes'; bytes: Uint8Array; name: string; label: string };

async function post(o: Opts, fill: (f: FormData) => void): Promise<any> {
  const f = new FormData();
  f.append('client', 'yis-cli');
  if (o.expire) f.append('expires_in', String(o.expire));
  if (o.visibility) f.append('visibility', o.visibility);
  if (o.title !== undefined) f.append('title', o.title);
  if (o.tags !== undefined) f.append('tags', o.tags);
  fill(f);
  const headers: Record<string, string> = { 'User-Agent': `yourimageshare-cli/${VERSION}`, Accept: 'application/json' };
  if (o.key) headers['X-API-Key'] = o.key;
  let res: Response;
  try {
    res = await fetch(`${BASE}/api/widget`, { method: 'POST', headers, body: f });
  } catch (e: any) {
    throw new Error(`could not reach ${BASE} (${e?.cause?.code || e?.message || 'network error'})`);
  }
  let body: any = null;
  try { body = await res.json(); } catch { throw new Error(`unexpected answer from the server (HTTP ${res.status})`); }
  if (!res.ok || body?.type !== 'success' || !body.data) {
    throw new Error(typeof body?.errors === 'string' ? body.errors : (body?.errors ? JSON.stringify(body.errors) : `upload failed (HTTP ${res.status})`));
  }
  return body.data;
}

async function upload(src: Source, o: Opts): Promise<any> {
  if (src.kind === 'url') { return post(o, (f) => f.append('url', src.url)); }
  if (src.bytes.byteLength > BIG) {
    if (!o.key) { throw new Error('files over 90 MB need a free API key: run `yis login <key>` (My account > API)'); }
    const sdk = new YourImageShare({ apiKey: o.key, baseUrl: `${BASE}/api` });
    return sdk.upload(src.bytes, {
      filename: src.name, expiresIn: o.expire, visibility: o.visibility as any, title: o.title, tags: o.tags,
      onProgress: (sent, total) => { if (process.stderr.isTTY) process.stderr.write(`\r${src.label}: ${Math.round((sent / total) * 100)}%`); },
    }).finally(() => { if (process.stderr.isTTY) process.stderr.write('\r\x1b[K'); });
  }
  return post(o, (f) => f.append('uploads', new Blob([src.bytes as BlobPart]), src.name));
}

async function main(argv: string[]): Promise<void> {
  const o: Opts = { page: false, markdown: false, json: false, copy: true };
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => { const v = argv[++i]; if (v === undefined) fail(`${a} needs a value`); return v; };
    if (a === '-h' || a === '--help') { process.stdout.write(HELP + '\n'); return; }
    else if (a === '-v' || a === '--version') { process.stdout.write(VERSION + '\n'); return; }
    else if (a === '-p' || a === '--page') o.page = true;
    else if (a === '-m' || a === '--markdown') o.markdown = true;
    else if (a === '--json') o.json = true;
    else if (a === '--no-copy') o.copy = false;
    else if (a === '-e' || a === '--expire') o.expire = parseExpire(val());
    else if (a === '--private') o.visibility = 'private';
    else if (a === '--public') o.visibility = 'public';
    else if (a === '--unlisted') o.visibility = 'unlisted';
    else if (a === '-t' || a === '--title') o.title = val();
    else if (a === '--tags') o.tags = val();
    else if (a === '-k' || a === '--key') o.key = val();
    else if (a === '--') { rest.push(...argv.slice(i + 1)); break; }
    else if (a.startsWith('-') && a !== '-') fail(`unknown option ${a} (see yis --help)`);
    else rest.push(a);
  }
  o.key = o.key || process.env.YIS_API_KEY || (await savedKey());

  // commands
  if (rest[0] === 'login') {
    const k = rest[1] || fail('usage: yis login <key>   (the key is under My account > API)');
    await saveKey(k.trim());
    process.stdout.write(`Key saved in ${CONFIG}\n`);
    return;
  }
  if (rest[0] === 'logout') { await saveKey(null); process.stdout.write('Key removed.\n'); return; }
  if (rest[0] === 'delete') {
    if (!o.key) fail('delete needs an API key (yis login <key>); without a key, open the delete link the upload printed');
    const ids = rest.slice(1); if (!ids.length) fail('usage: yis delete <id>...');
    const sdk = new YourImageShare({ apiKey: o.key, baseUrl: `${BASE}/api` });
    for (const id of ids) { await sdk.delete(id.replace(/^.*\/ib\//, '').replace(/\..*$/, '')); process.stdout.write(`deleted ${id}\n`); }
    return;
  }
  if (!o.key && o.tags) fail('--tags needs a free API key (yis login <key>)');
  if (!o.key && (o.visibility === 'private' || o.visibility === 'public')) {
    fail(`--${o.visibility} needs a free API key (yis login <key>); without one, uploads are unlisted`);
  }

  // what to upload
  const sources: Source[] = [];
  if (!rest.length || (rest.length === 1 && rest[0] === '-')) {
    if (process.stdin.isTTY) { process.stdout.write(HELP + '\n'); return; }
    const buf = await readStdin();
    if (!buf.length) fail('nothing came in on stdin');
    const text = buf.length < 4096 ? buf.toString('utf8').trim() : '';
    if (/^https?:\/\/\S+$/i.test(text)) sources.push({ kind: 'url', url: text, label: text });
    else sources.push({ kind: 'bytes', bytes: new Uint8Array(buf), name: sniffName(buf), label: 'stdin' });
  } else {
    for (const a of rest) {
      if (/^https?:\/\//i.test(a)) { sources.push({ kind: 'url', url: a, label: a }); continue; }
      let st;
      try { st = await stat(a); } catch { fail(`${a}: no such file`); }
      if (!st.isFile()) fail(`${a}: not a file`);
      sources.push({ kind: 'bytes', bytes: new Uint8Array(await readFile(a)), name: basename(a), label: a });
    }
  }

  // upload one by one; links to stdout, notes to stderr, so `yis x.png > link.txt` stays clean
  const out: string[] = [];
  const results: any[] = [];
  let failed = 0;
  for (const s of sources) {
    try {
      const d = await upload(s, o);
      results.push(d);
      const link = o.page ? d.direct : d.src;
      const line = o.markdown ? `![${(d.title || (s.kind === 'bytes' ? s.name : 'image')).replace(/[\[\]]/g, '')}](${link})` : link;
      out.push(line);
      if (!o.json) process.stdout.write(line + '\n');
      if (!o.json && d.delete_url && process.stderr.isTTY) process.stderr.write(`  delete link (keep it): ${d.delete_url}\n`);
      else if (!o.json && d.delete_url) process.stderr.write(`delete: ${d.delete_url}\n`);
      if (!o.json && d.duplicate) process.stderr.write('  (you uploaded this file before: same link)\n');
    } catch (e: any) {
      failed++;
      process.stderr.write(`yis: ${s.label}: ${e?.message || e}\n`);
    }
  }
  if (o.json) process.stdout.write(JSON.stringify(results.length === 1 ? results[0] : results, null, 2) + '\n');
  if (o.copy && out.length && copy(out.join('\n')) && process.stderr.isTTY) process.stderr.write(out.length === 1 ? 'Copied to the clipboard.\n' : `${out.length} links copied to the clipboard.\n`);
  if (failed) process.exit(failed === sources.length ? 1 : 2);
}

main(process.argv.slice(2)).catch((e) => fail(e?.message || String(e)));
