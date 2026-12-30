# yourimageshare

[![npm version](https://img.shields.io/npm/v/yourimageshare.svg)](https://www.npmjs.com/package/yourimageshare)
[![npm downloads](https://img.shields.io/npm/dm/yourimageshare.svg)](https://www.npmjs.com/package/yourimageshare)
[![license](https://img.shields.io/npm/l/yourimageshare.svg)](https://github.com/yourimageshare/yourimageshare/blob/main/js/LICENSE)

Official JavaScript/TypeScript SDK for the [YourImageShare](https://yourimageshare.com)
upload API. Works in Node.js (18+) and in browsers - zero runtime dependencies,
built on native `fetch`/`FormData`/`Blob`.

- **Get an API key:** sign in and open the **API** tab at
  [yourimageshare.com/my-account](https://yourimageshare.com/my-account).
- **Full HTTP reference:** [yourimageshare.com/about/api](https://yourimageshare.com/about/api)
  or [API.md in the yourimageshare-api repo](https://github.com/yourimageshare/yourimageshare/blob/main/API.md).

## Install

```bash
npm install yourimageshare
```

## Command line: `yis`

The package includes a small uploader. Upload a file, get the link, and it is copied to your clipboard:

```bash
npx yourimageshare shot.png          # no install
npm install -g yourimageshare        # then just: yis shot.png
```

```bash
yis shot.png                          # prints https://yourimageshare.com/ib/AbC123xYz9.png
yis a.png b.jpg clip.mp4              # one link per line
cat shot.png | yis                    # from stdin (macOS: pngpaste - | yis)
yis https://example.com/photo.jpg     # re-host a file from a link
yis -m shot.png                       # Markdown: ![shot.png](https://...)
yis -p shot.png                       # the page link instead of the file link
yis -e 2h shot.png                    # auto-delete after 2 hours (10m, 7d, up to 30d)
yis --json shot.png                   # full API answer
```

**No account needed.** Without a key, uploads are unlisted, have lower limits, and `yis` prints a delete link: keep it
if you may want to remove the file. With a free key from **My account > API**, uploads go into your account,
can be `--private` or `--public`, can be over 90 MB (sent in pieces automatically), and `yis delete <id>` works:

```bash
yis login YOUR_KEY                    # saved in ~/.config/yourimageshare/config.json (mode 600)
YIS_API_KEY=YOUR_KEY yis shot.png     # or per run
```

Links go to stdout and notes to stderr, so `yis shot.png > link.txt` stays clean. Clipboard: `pbcopy` (macOS),
`clip` (Windows), `wl-copy` / `xclip` / `xsel` (Linux); `--no-copy` turns it off.

**Typora:** Preferences > Image > Image Uploader > Custom Command: `npx yourimageshare --no-copy`.
**Flameshot / Spectacle / any tool that runs a command on a file:** `yis --no-copy %f` (or the tool's file placeholder).

## Usage

```ts
import { YourImageShare } from 'yourimageshare';

const client = new YourImageShare({ apiKey: process.env.YIS_API_KEY! });

// Upload (browser: a File from an <input type="file">, or any Blob)
const upload = await client.upload(fileOrBlob);
console.log(upload.direct); // https://yourimageshare.com/ib/aB3xY9qRz1

// Upload with auto-delete after 1 hour
await client.upload(fileOrBlob, { expiresIn: 3600 });

// List your uploads (paginated, 50 per page)
const { data, meta } = await client.list();

// Delete an upload
await client.delete(upload.id);
```

### Uploading a local file in Node.js

The main entry point stays dependency-free and browser-safe, so it doesn't
import `fs`. For Node, use the `yourimageshare/node` helper to turn a file
path into a `Blob`:

```ts
import { YourImageShare } from 'yourimageshare';
import { blobFromFile } from 'yourimageshare/node';

const client = new YourImageShare({ apiKey: process.env.YIS_API_KEY! });
const blob = await blobFromFile('./screenshot.png', 'image/png');
const upload = await client.upload(blob, { filename: 'screenshot.png' });
console.log(upload.direct);
```

### Large files, duplicates, links and thumbnails

Files up to 200 MB are supported. Anything over 90 MB is sent in 5 MB pieces automatically (one request can carry at most 100 MB). If your account already uploaded the exact same file, the existing upload is returned with `duplicate` set - opt out with the allow-duplicate option. Results also carry `thumb` (a 280 px WebP thumbnail), `width`, `height`, `size` and `locked`. Store `src`, not `path`: `path` can change shortly after upload when the file is converted (WebP/MP4).

```ts
const result = await client.upload(await blobFromFile('video.mp4'), {
  filename: 'video.mp4',
  onProgress: (sent, total) => console.log(`${Math.round((sent / total) * 100)}%`),
});
console.log(result.src, result.thumb, result.width, result.height, result.duplicate);

// a fresh copy even if this exact file is already on your account
await client.upload(bytes, { filename: 'photo.jpg', allowDuplicate: true });

// re-host a file that is already online: the server downloads the link itself (up to 200 MB)
await client.uploadFromUrl('https://example.com/photo.jpg', { title: 'Moved from an old host', tags: ['archive'] });
```

### Visibility, titles and changing an upload

Each upload has a `visibility`: `unlisted` (the default - file and page work for anyone with the link, not listed anywhere), `private` (file only - the page link sends everyone but you to the file) or `public` (listed on the site). Uploads can carry a `title` (90 characters) and `description` (500). New uploads return a one-time `delete_url` that deletes the upload without an API key. `get`/`update` need the full API key.

```ts
const result = await client.upload(bytes, { filename: 'photo.jpg', visibility: 'private', title: 'Sunset' });
console.log(result.delete_url); // shown once - keep it if you need it

const one = await client.get(result.id);
await client.update(result.id, { visibility: 'public', description: 'Lake at dusk' });
```

### Tags

Uploads can carry up to 10 tags, 2-30 characters each, as an array or one comma list. Names are stored lowercase with hyphens (`bug report` becomes `bug-report`). Adult and spam words, bad lengths and tags over 10 are not added: they come back in `tags_refused` (name => reason). Every upload result has `tags`; `update` with `tags` replaces all tags, and `tags: []` clears them. Tags need an API key.

```ts
const r = await client.upload(bytes, { filename: 'bug.png', tags: ['bug report', 'checkout'] });
console.log(r.tags, r.tags_refused); // ['bug-report', 'checkout'] undefined

await client.update(r.id, { tags: ['bug-report', 'fixed'] });
```

From the command line: `yis bug.png --tags "bug report,checkout"`.

### Error handling

Failed requests throw `YourImageShareError` (message + HTTP `status`):

```ts
import { YourImageShare, YourImageShareError } from 'yourimageshare';

try {
  await client.upload(blob);
} catch (err) {
  if (err instanceof YourImageShareError) {
    console.error(err.status, err.message);
  }
}
```

## API

### `new YourImageShare({ apiKey, baseUrl? })`

`baseUrl` defaults to `https://yourimageshare.com/api` - override only for
testing against a different environment.

### `client.upload(file, options?)`

`file` is a `Blob`/`File`, or a raw `Buffer`/`Uint8Array`/`ArrayBuffer` (pass
`options.filename` in that case). `options.expiresIn` is seconds, 60 to
2,592,000 (30 days) - omit for a permanent upload. Resolves to:

```ts
{ id, type, path, src, direct, thumb, width, height, size, locked, expires_at, duplicate }
```

### `client.list(page?)`

Resolves to `{ data: [...], meta: { current_page, last_page, total } }`.

### `client.delete(id)`

Resolves once the upload is deleted; throws on a 404/401.

## Rate limits

20 requests/minute and 500/day per key by default (2,000/day per IP as a
backstop). Every response carries `X-RateLimit-Limit`/`X-RateLimit-Remaining`
headers - not currently exposed by this SDK's return values; read them from
`fetch` directly if you need them, or open an issue if you'd like them
surfaced on the client.

## License

MIT

## Support

[yourimageshare.com/contact](https://yourimageshare.com/contact)
