# picgo-plugin-yourimageshare

Upload images and videos from **PicGo** or **PicList** to [YourImageShare](https://yourimageshare.com/) - free image and video
hosting with direct links for Markdown (Typora, VS Code, Obsidian, Joplin, any editor that uses PicGo).

- **No account needed.** Without a key, uploads are unlisted (only people with the link see them) and limited per person per day.
- **Your own account and limits:** paste your free **upload-only key** (yourimageshare.com > My account > API). It can only upload -
  it cannot list or delete anything, so it is safe in an editor config.
- Images up to 95 MB per upload through PicGo (bigger files on the website); JPG, PNG, GIF, WebP, AVIF, HEIC, BMP, TIFF, MP4, WebM, MOV.
- The returned link (`https://yourimageshare.com/ib/<id>.<ext>`) keeps working when large images are later optimized to WebP.

## Install

PicGo / PicList app: **Plugins** > search `yourimageshare` > Install. Then choose **YourImageShare** as the uploader.

PicGo-Core (command line):

```bash
picgo install yourimageshare
picgo set uploader yourimageshare
picgo use uploader yourimageshare
picgo upload ./screenshot.png
```

## Settings

| Setting | Values | Default |
|---|---|---|
| Upload-only key | your key, or empty for anonymous uploads | empty |
| Visibility | `unlisted`, `private`, `public` (public needs a key) | `unlisted` |
| Link to return | `direct` (the image itself, for Markdown) or `page` (the YourImageShare page) | `direct` |

Every upload also gets a private delete link (`deleteUrl` in PicGo's output). Uploads follow the
[terms](https://yourimageshare.com/about/terms-and-conditions); API docs: <https://yourimageshare.com/about/api>.

---

## 中文说明

将图片和视频从 **PicGo** 或 **PicList** 上传到 [YourImageShare](https://yourimageshare.com/zh-hans)：免费的图片和视频托管，
为 Markdown（Typora、VS Code、Obsidian 等）提供直链。

- **无需账号**：不填密钥时，上传为“不公开列出”（只有拿到链接的人能看到），每人每天有上传上限。
- **使用自己的账号和额度**：填写免费的**仅上传密钥**（yourimageshare.com > 我的账号 > API）。该密钥只能上传，不能列出或删除文件，放在编辑器配置里也安全。
- 通过 PicGo 单个文件最大 95 MB（更大的文件请在网站上传）。
- 返回的链接（`https://yourimageshare.com/ib/<id>.<扩展名>`）在大图片之后被优化为 WebP 时依然有效。

**安装**：PicGo / PicList 应用 > 插件设置 > 搜索 `yourimageshare` > 安装，然后把图床切换为 **YourImageShare**。
命令行：`picgo install yourimageshare`，再执行 `picgo use uploader yourimageshare`。

**设置**：仅上传密钥（可留空）、可见性（`unlisted` / `private` / `public`，公开需要密钥）、返回链接（`direct` 图片直链或 `page` 页面链接）。

License: MIT
