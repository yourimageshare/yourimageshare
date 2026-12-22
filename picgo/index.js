/**
 * picgo-plugin-yourimageshare - upload from PicGo / PicList (Typora, VS Code, Obsidian, Markdown editors) to YourImageShare.
 * https://yourimageshare.com/about/api#picgo
 *
 * Works without an account: uploads are unlisted, with a per-person daily limit. Add your free upload-only key
 * (yourimageshare.com > My account > API) and uploads go into your account under your own limits.
 */
const UPLOAD_URL = 'https://yourimageshare.com/api/widget'
const NAME = 'yourimageshare'
const VERSION = require('./package.json').version

const MIME = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp',
  '.avif': 'image/avif', '.bmp': 'image/bmp', '.tif': 'image/tiff', '.tiff': 'image/tiff', '.heic': 'image/heic',
  '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime'
}

function message (body) {
  try {
    const j = typeof body === 'string' ? JSON.parse(body) : body
    if (j && j.errors) return typeof j.errors === 'string' ? j.errors : Object.values(j.errors).join(' ')
  } catch (e) {}
  return null
}

module.exports = (ctx) => {
  const config = (ctx) => {
    const c = ctx.getConfig('picBed.' + NAME) || {}
    return [
      {
        name: 'apiKey',
        type: 'password',
        alias: 'Upload-only key (optional)',
        message: 'Optional: your upload-only key from yourimageshare.com > My account > API. Empty = anonymous, unlisted uploads',
        default: c.apiKey || '',
        required: false
      },
      {
        name: 'visibility',
        type: 'list',
        alias: 'Visibility',
        message: 'Who can find the upload (the link always works)',
        choices: ['unlisted', 'private', 'public'],
        default: c.visibility || 'unlisted',
        required: false
      },
      {
        name: 'linkType',
        type: 'list',
        alias: 'Link to return',
        message: 'direct = the image itself (for Markdown); page = the YourImageShare page',
        choices: ['direct', 'page'],
        default: c.linkType || 'direct',
        required: false
      }
    ]
  }

  const handle = async (ctx) => {
    const c = ctx.getConfig('picBed.' + NAME) || {}
    for (const img of ctx.output) {
      let buf = img.buffer
      if (!buf && img.base64Image) buf = Buffer.from(img.base64Image, 'base64')
      if (!buf) continue
      const ext = (img.extname || '').toLowerCase()
      const fileName = img.fileName || ('image' + (ext || '.png'))
      const headers = { 'User-Agent': 'picgo-plugin-yourimageshare/' + VERSION, contentType: 'multipart/form-data' }
      if (c.apiKey) headers['X-API-Key'] = String(c.apiKey).trim()
      // anonymous uploads may not be public (the server turns "public" into "unlisted" without a key)
      const formData = {
        client: 'picgo',   // PicList runs the same plugins
        visibility: c.visibility || 'unlisted',
        uploads: { value: buf, options: { filename: fileName, contentType: MIME[ext] || 'application/octet-stream' } }
      }
      let body
      try {
        body = await ctx.request({ method: 'POST', url: UPLOAD_URL, headers, formData })
      } catch (err) {
        const res = err && (err.response || {})
        const msg = message(res.body !== undefined ? res.body : res.data) || (err && err.message) || 'Upload failed'
        ctx.emit('notification', { title: 'YourImageShare: upload failed', body: msg })
        ctx.log.error('[yourimageshare] ' + msg)
        throw new Error(msg)
      }
      const json = typeof body === 'string' ? JSON.parse(body) : body
      if (!json || json.type !== 'success' || !json.data) {
        const msg = message(json) || 'Unexpected response from yourimageshare.com'
        ctx.emit('notification', { title: 'YourImageShare: upload failed', body: msg })
        throw new Error(msg)
      }
      // `src` (yourimageshare.com/ib/ID.ext) stays valid when large images are later converted to WebP; `direct` is the page
      img.imgUrl = c.linkType === 'page' ? json.data.direct : json.data.src
      img.url = json.data.direct
      if (json.data.delete_url) img.deleteUrl = json.data.delete_url
      delete img.base64Image
      delete img.buffer
    }
    return ctx
  }

  const register = () => {
    ctx.helper.uploader.register(NAME, { handle, name: 'YourImageShare', config })
  }
  return { uploader: NAME, register }
}
