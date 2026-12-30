/*!
 * YourImageShare Forum Upload Widget
 * https://yourimageshare.com/about/api
 *
 * Adds an "Upload Image" button next to post-editor textareas. On upload,
 * inserts [img]direct-url[/img] BBCode at the cursor position. Images that
 * have a page (visibility "unlisted" or "public") link to that page:
 * [url=page][img]direct-url[/img][/url].
 *
 * Setup: set your Upload-only key (My account > API tab - the second key
 * on that page, separate from your main API key) before this script loads:
 *   <script>window.YIS_API_KEY = "YOUR_UPLOAD_ONLY_KEY";</script>
 *   <script src="https://yourimageshare.com/assets/js/forum-upload.js"></script>
 *
 * Use the upload-only key here, never your main API key - this script's
 * output (including whatever key you set) sits in the page source of
 * every visitor, and the upload-only key can only upload on your behalf,
 * while your main key can also list and delete your uploads.
 *
 * Visibility (optional, default "private"): "private" uploads are the file
 * only - YourImageShare gives them no page of their own (no comments,
 * reactions or ads), which is all a forum post needs. "unlisted" also gives
 * each image a page for anyone with its link:
 *   <script>window.YIS_VISIBILITY = "unlisted";</script>
 *
 * Rich-text editors: if the text box belongs to SCEditor (MyBB, SMF), TinyMCE,
 * CKEditor or Froala (XenForo), the image goes into that editor. Editors
 * without a text box (Quill, ProseMirror, CKEditor 5) get a button only with
 *   <script>window.YIS_RICH_EDITORS = true;</script>
 *
 * Format (optional): window.YIS_FORMAT = "bbcode" (default), "markdown" or
 * "html". Discourse and NodeBB are recognised and get Markdown.
 *
 * Advanced: call YISForumUpload.init({ apiKey, bbcode, format, richEditors, selector, visibility }) manually
 * instead of relying on window.YIS_API_KEY / the automatic textarea scan.
 * Either key type works with apiKey/YIS_API_KEY - the server enforces the
 * scope, not this script.
 */
(function () {
    'use strict';

    var API_URL = 'https://yourimageshare.com/api';
    var DEFAULT_SELECTOR = 'textarea';
    var RESCAN_INTERVAL_MS = 1500;
    var uploadVisibility = 'private';
    var format = 'bbcode';
    var richEditors = false;
    var lastRange = null;

    function init(options) {
        options = options || {};
        var apiKey = options.apiKey || window.YIS_API_KEY;
        var selector = options.selector || DEFAULT_SELECTOR;
        var bbcode = options.bbcode !== false;
        var visibility = options.visibility || window.YIS_VISIBILITY || 'private';
        if (['private', 'unlisted', 'public'].indexOf(visibility) === -1) {
            visibility = 'private';
        }
        uploadVisibility = visibility;
        format = options.format || window.YIS_FORMAT || detectFormat();
        if (!bbcode) format = 'url';
        richEditors = options.richEditors !== undefined ? !!options.richEditors : !!window.YIS_RICH_EDITORS;
        document.addEventListener('selectionchange', rememberRange);

        if (!apiKey) {
            console.error('YourImageShare upload widget: no API key configured (window.YIS_API_KEY is not set).');
            return;
        }

        attachAll(selector, apiKey);
        // Forums frequently load the reply/quick-reply editor after the
        // initial page render (AJAX quick-reply, quote-loading, etc.), so
        // keep scanning for newly-added textareas rather than running once.
        setInterval(function () {
            attachAll(selector, apiKey);
        }, RESCAN_INTERVAL_MS);
    }

    function attachAll(selector, apiKey) {
        var textareas = document.querySelectorAll(selector);
        for (var i = 0; i < textareas.length; i++) {
            var textarea = textareas[i];
            if (textarea.dataset.yisAttached) continue;
            // the editors' own helper text boxes (source view, clipboard): their button belongs to the real text box
            if (textarea.closest('.sceditor-container, .tox, .cke, .fr-box, .ck-editor, .ql-container')) continue;
            textarea.dataset.yisAttached = '1';
            attachButton(textarea, apiKey);
        }
        if (!richEditors) return;
        var boxes = document.querySelectorAll('[contenteditable="true"]');
        for (var j = 0; j < boxes.length; j++) {
            var box = boxes[j];
            // only real editors: large enough, not inside another one, and without a text box that has a button already
            if (box.dataset.yisAttached || box.offsetWidth < 200 || box.offsetHeight < 20) continue;
            if (box.parentElement && box.parentElement.closest('[contenteditable="true"]')) continue;
            if (textareaOf(box)) continue;
            box.dataset.yisAttached = '1';
            attachButton(box, apiKey);
        }
    }

    function attachButton(target, apiKey) {
        var wrapper = document.createElement('div');
        wrapper.className = 'yis-upload-wrapper';
        wrapper.style.cssText = 'margin:4px 0;';

        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'yis-upload-btn';
        button.textContent = 'Upload Image (YourImageShare)';
        button.style.cssText = 'padding:4px 10px;cursor:pointer;';

        var input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm';
        input.style.display = 'none';

        button.addEventListener('click', function () {
            input.click();
        });

        input.addEventListener('change', function () {
            var file = input.files && input.files[0];
            if (!file) return;
            uploadFile(file, apiKey, target, button);
            input.value = '';
        });

        wrapper.appendChild(button);
        wrapper.appendChild(input);
        // an editor's own markup must stay as it is: the button goes in front of the whole editor
        var before = target;
        if (target.tagName !== 'TEXTAREA') {
            before = target.closest('.ck-editor, .ql-container, .fr-box, .ProseMirror-menubar-wrapper') || target;
        }
        before.parentNode.insertBefore(wrapper, before);
    }

    function uploadFile(file, apiKey, target, button) {
        var originalText = button.textContent;
        button.textContent = 'Uploading...';
        button.disabled = true;

        var formData = new FormData();
        formData.append('uploads', file);
        formData.append('visibility', uploadVisibility);

        fetch(API_URL, {
            method: 'POST',
            headers: { 'X-API-Key': apiKey },
            body: formData,
        })
            .then(function (res) {
                return res.json().then(function (json) {
                    return { ok: res.ok, json: json };
                });
            })
            .then(function (result) {
                if (!result.ok || result.json.type === 'error') {
                    throw new Error((result.json && result.json.errors) || 'Upload failed.');
                }
                insert(target, result.json.data);
            })
            .catch(function (err) {
                alert('YourImageShare upload failed: ' + err.message);
            })
            .finally(function () {
                button.textContent = originalText;
                button.disabled = false;
            });
    }

    function detectFormat() {
        var meta = document.querySelector('meta[name="generator"]');
        if (meta && /discourse/i.test(meta.content || '')) return 'markdown';
        if (window.config && window.app && window.ajaxify) return 'markdown'; // NodeBB
        return 'bbcode';
    }

    // The page link, or '' for a private upload: it has no page of its own.
    function pageOf(data) {
        return uploadVisibility !== 'private' && data.direct ? data.direct : '';
    }

    function escapeHtml(s) {
        return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    // A video cannot be shown by an image tag, so it becomes a link.
    function formatLink(data, as) {
        var page = pageOf(data), video = data.type === 'video', link = page || data.src;
        if (as === 'url') return data.src;
        if (as === 'html') {
            if (video) return '<a href="' + escapeHtml(link) + '">' + escapeHtml(link) + '</a>';
            var tag = '<img src="' + escapeHtml(data.src) + '" alt="">';
            return page ? '<a href="' + escapeHtml(page) + '">' + tag + '</a>' : tag;
        }
        if (as === 'markdown') {
            if (video) return link;
            return page ? '[![](' + data.src + ')](' + page + ')' : '![](' + data.src + ')';
        }
        if (video) return '[url]' + link + '[/url]';
        return page ? '[url=' + page + '][img]' + data.src + '[/img][/url]' : '[img]' + data.src + '[/img]';
    }

    // ---- rich-text editors ----

    function each(list, fn) {
        for (var i = 0; list && i < list.length; i++) { if (fn(list[i])) return true; }
        return false;
    }

    /** Puts the upload into the editor that belongs to this text box. False = no such editor. */
    function insertInEditor(textarea, data) {
        var w = window, $ = w.jQuery, ed = null, html = formatLink(data, 'html');

        // SCEditor (MyBB, SMF): insert() takes BBCode in both of its modes
        try { ed = w.sceditor && w.sceditor.instance && w.sceditor.instance(textarea); } catch (e) { ed = null; }
        if (!ed && $ && $.fn && $.fn.sceditor) { try { ed = $(textarea).sceditor('instance'); } catch (e) { ed = null; } }
        if (ed && typeof ed.insert === 'function') { ed.insert(formatLink(data, 'bbcode')); return true; }

        // TinyMCE
        if (w.tinymce && each(w.tinymce.get ? [].concat(w.tinymce.get() || []) : w.tinymce.editors, function (x) {
            if (x.getElement() !== textarea || x.isHidden()) return false;
            x.focus(); x.insertContent(html); return true;
        })) return true;

        // CKEditor 4
        if (w.CKEDITOR && w.CKEDITOR.instances) {
            for (var k in w.CKEDITOR.instances) {
                var c = w.CKEDITOR.instances[k];
                if (!c.element || c.element.$ !== textarea) continue;
                if (c.mode !== 'wysiwyg') return false;
                c.focus(); c.insertHtml(html); return true;
            }
        }

        // Froala: 2.x keeps itself in jQuery data (XenForo), 3+ in FroalaEditor.INSTANCES
        ed = $ && $(textarea).data ? $(textarea).data('froala.editor') : null;
        if (!ed && w.FroalaEditor) {
            each(w.FroalaEditor.INSTANCES, function (x) { if (x.$oel && x.$oel[0] === textarea) { ed = x; return true; } return false; });
        }
        if (ed && ed.html && ed.html.insert) {
            if (ed.codeView && ed.codeView.isActive && ed.codeView.isActive()) return false;
            ed.events.focus(true); ed.html.insert(html); if (ed.undo) ed.undo.saveStep(); return true;
        }

        // any other editor that hides its text box and shows an editable area beside it
        if (!visible(textarea)) {
            var box = editableBeside(textarea);
            if (box) return insertInEditable(box, data);
        }
        return false;
    }

    function visible(el) {
        return !!(el.offsetWidth || el.offsetHeight) && getComputedStyle(el).visibility !== 'hidden';
    }

    function editableBeside(textarea) {
        for (var p = textarea.parentElement, n = 0; p && p !== document.body && n < 4; p = p.parentElement, n++) {
            var found = p.querySelectorAll('[contenteditable="true"]');
            if (found.length === 1) return found[0];
            if (found.length) return null; // more than one: do not guess
        }
        return null;
    }

    function textareaOf(box) {
        return each(document.querySelectorAll('textarea[data-yis-attached]'), function (t) {
            return !box.contains(t) && !visible(t) && editableBeside(t) === box;
        });
    }

    function rememberRange() {
        var s = window.getSelection && window.getSelection();
        if (!s || !s.rangeCount) return;
        var n = s.getRangeAt(0).commonAncestorContainer, el = n.nodeType === 1 ? n : n.parentElement;
        if (el && el.closest && el.closest('[contenteditable="true"]')) lastRange = s.getRangeAt(0).cloneRange();
    }

    /** Editors built on an editable area: hand the link over as a paste, which they turn into their own content. */
    function insertInEditable(box, data) {
        var html = formatLink(data, 'html');
        var sel = window.getSelection();
        var range = lastRange && box.contains(lastRange.commonAncestorContainer) ? lastRange : null;
        box.focus();
        if (!range) { range = document.createRange(); range.selectNodeContents(box); range.collapse(false); }
        sel.removeAllRanges();
        sel.addRange(range);
        var handled = false;
        try {
            var dt = new DataTransfer();
            dt.setData('text/html', html);
            dt.setData('text/plain', pageOf(data) || data.src);
            handled = !box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
        } catch (e) { handled = false; }
        return handled || document.execCommand('insertHTML', false, html);
    }

    function insert(target, data) {
        if (target.tagName !== 'TEXTAREA') {
            if (!insertInEditable(target, data)) prompt('Copy this link into your post:', pageOf(data) || data.src);
            return;
        }
        if (format !== 'url' && insertInEditor(target, data)) return;
        insertAtCursor(target, formatLink(data, format));
    }

    function insertAtCursor(textarea, text) {
        var start = typeof textarea.selectionStart === 'number' ? textarea.selectionStart : textarea.value.length;
        var end = typeof textarea.selectionEnd === 'number' ? textarea.selectionEnd : textarea.value.length;
        textarea.focus();
        textarea.setRangeText(text, start, end, 'end');
        textarea.dispatchEvent(new Event('input', { bubbles: true })); // tells the forum's own script about the change
    }

    window.YISForumUpload = { init: init };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () {
            init();
        });
    } else {
        init();
    }
})();
