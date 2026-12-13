#!/usr/bin/env node
/**
 * GeminiDock-Win: Zero-dependency Windows background MCP server for Gemini Web (Pro/Ultra)
 * Uses native Node 24 fetch + WebSocket over local Chrome CDP (127.0.0.1:9229).
 * No mouse/keyboard hijacking, no clipboard clobbering, no public tunnel, no cookie decryption.
 */

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CDP_PORT = Number(process.env.GEMINIDOCK_PORT || 9229);
const CDP_HOST = "127.0.0.1";
const MIN_COOLDOWN_MS = Number(process.env.GEMINIDOCK_COOLDOWN_MS || 5000);
const PROFILE_DIR = process.env.GEMINIDOCK_PROFILE || path.join(__dirname, "chrome-profile");
const GEMINI_URL = "https://gemini.google.com/app";
const CHROME_CANDIDATES = [
  process.env.GEMINIDOCK_BROWSER,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  path.join(process.env.LOCALAPPDATA || "", "Google\\Chrome\\Application\\chrome.exe"),
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
].filter(Boolean);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const humanPause = (min, max) => sleep(randInt(min, max));

function findBrowser() {
  for (const p of CHROME_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("No Chrome or Edge executable found.");
}

async function cdpFetchJson(endpoint) {
  const res = await fetch(`http://${CDP_HOST}:${CDP_PORT}${endpoint}`, {
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) throw new Error(`CDP HTTP ${res.status}`);
  return res.json();
}

async function launchBrowser({ minimized = false } = {}) {
  try {
    await cdpFetchJson("/json/version");
    return { already_running: true, port: CDP_PORT };
  } catch {
    // not running yet
  }
  const browser = findBrowser();
  fs.mkdirSync(PROFILE_DIR, { recursive: true });
  const args = [
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${PROFILE_DIR}`,
    "--no-first-run",
    "--no-default-browser-check",
    `--app=${GEMINI_URL}`,
  ];
  if (minimized) args.push("--start-minimized");

  const child = spawn(browser, args, {
    detached: true,
    stdio: "ignore",
    windowsHide: false,
  });
  child.unref();

  for (let i = 0; i < 25; i++) {
    await sleep(300);
    try {
      await cdpFetchJson("/json/version");
      return { already_running: false, launched: true, browser, port: CDP_PORT, profile: PROFILE_DIR };
    } catch {
      // retry
    }
  }
  throw new Error(`Browser launched (${browser}) but CDP port ${CDP_PORT} did not become ready.`);
}

async function getGeminiTarget() {
  const targets = await cdpFetchJson("/json/list");
  let target = targets.find(
    (t) => t.type === "page" && t.url && t.url.includes("gemini.google.com") && t.webSocketDebuggerUrl
  );
  if (!target) {
    target = targets.find(
      (t) => t.type === "page" && t.url && t.url.includes("accounts.google.com") && t.webSocketDebuggerUrl
    );
  }
  if (!target) {
    target = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
  }
  if (!target) throw new Error("No active page target found in CDP browser.");
  return target;
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
  }

  async connect() {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener("open", () => resolve());
      ws.addEventListener("error", (err) => reject(new Error(`CDP WebSocket error: ${err.message || err}`)));
      ws.addEventListener("message", (ev) => {
        try {
          const msg = JSON.parse(String(ev.data));
          if (msg.id && this.pending.has(msg.id)) {
            const { resolve: res, reject: rej } = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            if (msg.error) rej(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
            else res(msg.result);
          }
        } catch {
          // ignore
        }
      });
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression, awaitPromise = true) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise,
    });
    if (res.exceptionDetails) {
      const msg = res.exceptionDetails.exception?.description || res.exceptionDetails.text || "JS exception";
      throw new Error(`Page eval error: ${msg}`);
    }
    return res.result?.value;
  }

  close() {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
    }
  }
}

async function withGeminiPage(fn) {
  const target = await getGeminiTarget();
  const cdp = new CDPClient(target.webSocketDebuggerUrl);
  await cdp.connect();
  try {
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
    return await fn(cdp, target);
  } finally {
    await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: false }).catch(() => {});
    cdp.close();
  }
}

async function getStatus() {
  try {
    const ver = await cdpFetchJson("/json/version");
    const info = await withGeminiPage(async (cdp, target) => {
      const state = await cdp.eval(`(() => {
        const url = location.href;
        const title = document.title;
        const editor = document.querySelector('div.ql-editor[contenteditable="true"], rich-textarea [contenteditable="true"], [role="textbox"][contenteditable="true"]');
        const stopBtn = document.querySelector('button[aria-label*="Stop"], button[aria-label*="停止"], .stop-icon');
        const responses = document.querySelectorAll('model-response, message-content.model-response-text, .model-response-text').length;
        const loginNeeded = url.includes('accounts.google.com') || !!document.querySelector('a[href*="accounts.google.com/ServiceLogin"]');
        return { url, title, ready: Boolean(editor) && !loginNeeded, loginNeeded, generating: Boolean(stopBtn), responses };
      })()`);
      return { target_url: target.url, ...state };
    });
    return { cdp_connected: true, browser: ver.Browser, port: CDP_PORT, ...info };
  } catch (err) {
    return {
      cdp_connected: false,
      port: CDP_PORT,
      error: err.message,
      hint: "Call gemini_launch (or run start-geminidock.bat) to start the dedicated background Chrome window.",
    };
  }
}

// Serialize single-task execution + enforce human-like cooldown between requests
let taskQueue = Promise.resolve();
let lastRequestFinishedAt = 0;
function enqueue(fn) {
  const run = taskQueue.then(fn, fn);
  taskQueue = run.catch(() => {});
  return run;
}

async function askGemini({ prompt, new_chat = true, timeout_sec = 180, save_path = "", save_image_dir = "" }) {
  return enqueue(async () => {
    if (lastRequestFinishedAt > 0 && MIN_COOLDOWN_MS > 0) {
      const elapsed = Date.now() - lastRequestFinishedAt;
      const targetCooldown = MIN_COOLDOWN_MS + randInt(0, 1800);
      if (elapsed < targetCooldown) {
        await sleep(targetCooldown - elapsed);
      }
    }

    const st = await getStatus();
    if (!st.cdp_connected) {
      throw new Error(`CDP not connected on 127.0.0.1:${CDP_PORT}. Call gemini_launch first.`);
    }
    if (st.loginNeeded || !st.ready) {
      if (!st.url?.includes("gemini.google.com")) {
        await withGeminiPage(async (cdp) => {
          await cdp.send("Page.navigate", { url: GEMINI_URL });
        });
        await sleep(3000);
      }
      const st2 = await getStatus();
      if (st2.loginNeeded || !st2.ready) {
        throw new Error(
          `NEEDS_LOGIN: Gemini page is not signed in yet (current URL: ${st2.url}). Please sign in once in the dedicated GeminiDock Chrome window, then retry.`
        );
      }
    }

    return withGeminiPage(async (cdp) => {
      if (new_chat) {
        const navigated = await cdp.eval(`(() => {
          const newBtn = document.querySelector('a[href="/app"], button[aria-label*="New chat"], button[aria-label*="发起新对话"], a[aria-label*="New chat"], a[aria-label*="发起新对话"]');
          if (newBtn) { newBtn.click(); return 'clicked'; }
          return 'navigate';
        })()`);
        if (navigated === "navigate") {
          await cdp.send("Page.navigate", { url: GEMINI_URL });
        }
        // Wait for editor ready
        for (let i = 0; i < 30; i++) {
          await sleep(randInt(280, 460));
          const ok = await cdp.eval(`Boolean(document.querySelector('div.ql-editor[contenteditable="true"], rich-textarea [contenteditable="true"], [role="textbox"][contenteditable="true"]'))`);
          if (ok) break;
        }
        await humanPause(700, 1400);
      }

      // Count existing responses before sending (same selector as polling!)
      const beforeCount = await cdp.eval(`(() => {
        const mr = document.querySelectorAll('model-response');
        return mr.length ? mr.length : document.querySelectorAll('message-content').length;
      })()`);

      // Focus editor naturally and insert text via browser-native execCommand('insertText')
      // (triggers full Quill/input event pipeline & works reliably even when Chrome is minimized)
      const insertRes = await cdp.eval(`((text) => {
        const editor = document.querySelector('div.ql-editor[contenteditable="true"], rich-textarea [contenteditable="true"], [role="textbox"][contenteditable="true"]');
        if (!editor) return { ok: false, error: 'Editor not found' };
        editor.focus();
        let ok = false;
        try {
          document.execCommand('selectAll', false, null);
          ok = document.execCommand('insertText', false, text);
          if (ok) {
            editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
            editor.dispatchEvent(new Event('change', { bubbles: true }));
          }
        } catch {
          ok = false;
        }
        if (!ok || editor.innerText.trim().length === 0) {
          editor.textContent = '';
          const lines = text.split('\\n');
          for (const line of lines) {
            const p = document.createElement('p');
            p.textContent = line || '\\u200B';
            editor.appendChild(p);
          }
          editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
          editor.dispatchEvent(new Event('change', { bubbles: true }));
        }
        return { ok: true, len: editor.innerText.trim().length, method: ok ? 'execCommand' : 'dom_fallback' };
      })(${JSON.stringify(prompt)})`);

      if (!insertRes?.ok || insertRes.len === 0) {
        throw new Error(`Failed to insert prompt: ${insertRes?.error || "empty editor"}`);
      }

      // Human-like pause before sending
      await humanPause(700, 1500);

      // Click Send button natively (proven reliable in minimized background Chrome); fallback to Enter key
      const sendResult = await cdp.eval(`(() => {
        const selectors = [
          'button.send-button:not([disabled])',
          'button[aria-label*="Send"]:not([disabled])',
          'button[aria-label*="发送"]:not([disabled])',
          'button[mattooltip*="Send"]:not([disabled])',
          'button[mattooltip*="发送"]:not([disabled])',
          '.send-button-container button:not([disabled])'
        ];
        for (const sel of selectors) {
          const btn = document.querySelector(sel);
          if (btn) {
            btn.click();
            return { ok: true, selector: sel };
          }
        }
        return { ok: false };
      })()`);

      if (!sendResult?.ok) {
        await cdp.eval(`(() => {
          const editor = document.querySelector('div.ql-editor[contenteditable="true"], rich-textarea [contenteditable="true"], [role="textbox"][contenteditable="true"]');
          if (editor) {
            editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
          }
        })()`);
      }

      // Poll with randomized human-like jitter until generation finishes and stabilizes
      const deadline = Date.now() + Math.max(15, timeout_sec) * 1000;
      let lastSignature = "";
      let lastText = "";
      let stableTicks = 0;
      let sawGenerating = false;
      const startTime = Date.now();

      while (Date.now() < deadline) {
        await sleep(randInt(900, 1550));
        const snap = await cdp.eval(`(() => {
          const responses = Array.from(document.querySelectorAll('model-response'));
          const fallbackNodes = responses.length ? responses : Array.from(document.querySelectorAll('message-content'));
          const count = fallbackNodes.length;
          const last = count > 0 ? fallbackNodes[count - 1] : null;
          const stopBtn = document.querySelector('button[aria-label*="Stop"], button[aria-label*="停止"], mat-icon[fonticon="stop"], .stop-icon');
          const generating = Boolean(stopBtn && stopBtn.offsetParent !== null);

          function nodeToMd(el) {
            if (!el) return '';
            if (el.nodeType === 3) return el.nodeValue || '';
            if (el.nodeType !== 1) return '';
            const tag = el.tagName.toLowerCase();
            if (['button', 'svg', 'style', 'script', 'mat-icon', 'source-footnote'].includes(tag)) return '';
            if (el.getAttribute('aria-hidden') === 'true') return '';
            if (el.classList?.contains('thoughts-container') || el.classList?.contains('thinking-block')) return '';

            const children = () => Array.from(el.childNodes).map(nodeToMd).join('');
            if (tag === 'br') return '\\n';
            if (tag === 'hr') return '\\n---\\n';
            if (tag === 'h1') return '\\n# ' + children().trim() + '\\n\\n';
            if (tag === 'h2') return '\\n## ' + children().trim() + '\\n\\n';
            if (tag === 'h3') return '\\n### ' + children().trim() + '\\n\\n';
            if (tag === 'h4') return '\\n#### ' + children().trim() + '\\n\\n';
            if (tag === 'strong' || tag === 'b') {
              const t = children().trim();
              return t ? '**' + t + '**' : '';
            }
            if (tag === 'em' || tag === 'i') {
              const t = children().trim();
              return t ? '*' + t + '*' : '';
            }
            if (tag === 'code') {
              if (el.parentElement && el.parentElement.tagName.toLowerCase() === 'pre') {
                return el.textContent || '';
              }
              return '\`' + (el.textContent || '') + '\`';
            }
            if (tag === 'pre') {
              const codeEl = el.querySelector('code');
              const lang = (codeEl?.className.match(/language-([\\w+-]+)/) || [])[1] || '';
              const body = (codeEl ? codeEl.textContent : el.textContent) || '';
              return '\\n\`\`\`' + lang + '\\n' + body.trimEnd() + '\\n\`\`\`\\n\\n';
            }
            if (tag === 'table') {
              const rows = Array.from(el.querySelectorAll('tr')).map(tr =>
                Array.from(tr.querySelectorAll('th,td')).map(td => nodeToMd(td).replace(/\\s+/g, ' ').trim())
              ).filter(r => r.length > 0);
              if (!rows.length) return '';
              const head = '| ' + rows[0].join(' | ') + ' |';
              const sep = '| ' + rows[0].map(() => '---').join(' | ') + ' |';
              const body = rows.slice(1).map(r => '| ' + r.join(' | ') + ' |').join('\\n');
              return '\\n' + head + '\\n' + sep + (body ? '\\n' + body : '') + '\\n\\n';
            }
            if (tag === 'li') return '- ' + children().trim() + '\\n';
            if (tag === 'ul' || tag === 'ol') return '\\n' + children() + '\\n';
            if (tag === 'p') {
              const t = children().trim();
              return t ? t + '\\n\\n' : '';
            }
            if (tag === 'a') {
              const href = el.getAttribute('href') || '';
              const t = children().trim();
              return href && t ? '[' + t + '](' + href + ')' : t;
            }
            return children();
          }

          let md = '';
          let images = [];
          let imgLoading = false;
          if (last) {
            const contentRoot = last.querySelector('.markdown, message-content, .model-response-text') || last;
            md = nodeToMd(contentRoot).replace(/\\n{3,}/g, '\\n\\n').trim();
            const imgs = Array.from(last.querySelectorAll('img')).filter(im => {
              const src = im.currentSrc || im.src || '';
              if (!src || src.startsWith('data:image/svg') || src.includes('/a/')) return false;
              const w = im.naturalWidth || im.width || 0;
              const h = im.naturalHeight || im.height || 0;
              return (w >= 200 && h >= 200) || im.closest('generated-image, single-image, .generated-image');
            });
            for (const im of imgs) {
              if (!im.complete || (im.naturalWidth || 0) < 100) imgLoading = true;
              else images.push({ src: im.currentSrc || im.src, width: im.naturalWidth, height: im.naturalHeight });
            }
          }
          const copyBtnVisible = Boolean(last && last.querySelector('button[aria-label*="Copy"], button[aria-label*="复制"], copy-button'));
          return { count, generating, imgLoading, md, images, copyBtnVisible, url: location.href, title: document.title };
        })()`);

        if (snap.generating) sawGenerating = true;

        const hasNewTurn = new_chat
          ? (snap.md.length > 0 || snap.images.length > 0)
          : (snap.count > beforeCount && (snap.md.length > 0 || snap.images.length > 0));

        const sig = snap.md + "|IMGS:" + snap.images.map((i) => `${i.src}:${i.width}x${i.height}`).join(",");

        if (hasNewTurn) {
          lastText = snap.md;
          if (sig === lastSignature && !snap.generating && !snap.imgLoading) {
            stableTicks++;
            if (stableTicks >= 3 || (snap.copyBtnVisible && stableTicks >= 2)) {
              const elapsedSec = Number(((Date.now() - startTime) / 1000).toFixed(1));
              let savedTo = null;
              if (save_path) {
                fs.mkdirSync(path.dirname(save_path), { recursive: true });
                fs.writeFileSync(save_path, snap.md, "utf8");
                savedTo = save_path;
              }
              const savedImages = [];
              if (snap.images.length > 0) {
                const imgDir = save_image_dir || path.join(__dirname, "images");
                fs.mkdirSync(imgDir, { recursive: true });
                const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
                for (let idx = 0; idx < snap.images.length; idx++) {
                  const im = snap.images[idx];
                  const saved = await downloadImageViaCdp(cdp, im, imgDir, `gemini_${ts}_${idx + 1}`);
                  if (saved) savedImages.push(saved);
                }
              }
              lastRequestFinishedAt = Date.now();
              return {
                ok: true,
                elapsed_sec: elapsedSec,
                chars: snap.md.length,
                conversation_url: snap.url,
                saved_path: savedTo,
                saved_images: savedImages,
                response: snap.md,
              };
            }
          } else {
            lastSignature = sig;
            stableTicks = 0;
          }
        } else if (!sawGenerating && Date.now() - startTime > 15000 && (snap.md.length > 0 || snap.images.length > 0) && !snap.generating && !snap.imgLoading) {
          lastSignature = sig;
          stableTicks++;
        }
      }

      throw new Error(`Timed out after ${timeout_sec}s waiting for Gemini response. Partial length: ${lastText.length}`);
    });
  });
}

async function downloadImageViaCdp(cdp, im, imgDir, baseName) {
  // 1) curl.exe with CDP cookies (inherits system/Clash proxy & bypasses browser CORS, full-res original bytes)
  if (im.src.startsWith("http://") || im.src.startsWith("https://")) {
    try {
      const ck = await cdp.send("Network.getCookies", { urls: [im.src, "https://gemini.google.com/"] });
      const cookieHeader = (ck.cookies || []).map((c) => `${c.name}=${c.value}`).join("; ");
      const tmpOut = path.join(imgDir, `${baseName}.tmp`);
      const curlArgs = [
        "-sL",
        "--max-time", "25",
        "-H", `Cookie: ${cookieHeader}`,
        "-H", "Referer: https://gemini.google.com/",
        "-H", "User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36",
        "-w", "%{content_type}",
        "-o", tmpOut,
        im.src,
      ];
      const ct = await new Promise((resolve) => {
        const p = spawn("curl.exe", curlArgs, { windowsHide: true });
        let out = "";
        p.stdout.on("data", (d) => (out += d.toString()));
        p.on("close", (code) => resolve(code === 0 ? out.trim() : ""));
        p.on("error", () => resolve(""));
      });
      if (fs.existsSync(tmpOut)) {
        const stat = fs.statSync(tmpOut);
        if (stat.size > 5000 && ct.startsWith("image/")) {
          const ext = ct.includes("jpeg") ? "jpg" : ct.includes("webp") ? "webp" : "png";
          const outFile = path.join(imgDir, `${baseName}.${ext}`);
          fs.renameSync(tmpOut, outFile);
          return { path: outFile, width: im.width, height: im.height, bytes: stat.size, method: "cdp_cookie_curl" };
        }
        fs.unlinkSync(tmpOut);
      }
    } catch {
      // fall through
    }
  }

  // 2) Offscreen canvas export from live DOM <img> (works for revoked blob: URLs, zero network/CORS, full naturalWidth x naturalHeight!)
  try {
    const b64 = await cdp.eval(`((url) => {
      try {
        const im = Array.from(document.querySelectorAll('model-response img')).find(x => (x.currentSrc || x.src) === url);
        if (!im || !im.naturalWidth) return { ok: false, err: 'img not found' };
        const c = document.createElement('canvas');
        c.width = im.naturalWidth;
        c.height = im.naturalHeight;
        const ctx = c.getContext('2d');
        ctx.drawImage(im, 0, 0);
        return { ok: true, dataUrl: c.toDataURL('image/jpeg', 0.95) };
      } catch (e) { return { ok: false, err: String(e) }; }
    })(${JSON.stringify(im.src)})`, false);
    if (b64?.ok && b64.dataUrl) {
      const m = b64.dataUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
      const ext = m ? (m[1] === "jpeg" ? "jpg" : m[1]) : "png";
      const buf = Buffer.from(m ? m[2] : b64.dataUrl.split(",")[1], "base64");
      const outFile = path.join(imgDir, `${baseName}.${ext}`);
      fs.writeFileSync(outFile, buf);
      return { path: outFile, width: im.width, height: im.height, bytes: buf.length, method: "dom_canvas_export" };
    }
  } catch {
    // fall through
  }

  // 3) Fallback: CDP element clip screenshot
  try {
    const rect = await cdp.eval(`((src) => {
      const im = Array.from(document.querySelectorAll('model-response img')).find(x => (x.currentSrc || x.src) === src);
      if (!im) return null;
      im.scrollIntoView({ block: 'center' });
      const r = im.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    })(${JSON.stringify(im.src)})`);
    if (rect && rect.width > 50 && rect.height > 50) {
      const shot = await cdp.send("Page.captureScreenshot", {
        format: "png",
        clip: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, scale: 2 },
      });
      const buf = Buffer.from(shot.data, "base64");
      const outFile = path.join(imgDir, `${baseName}.png`);
      fs.writeFileSync(outFile, buf);
      return { path: outFile, width: Math.round(rect.width * 2), height: Math.round(rect.height * 2), bytes: buf.length, method: "cdp_clip_screenshot" };
    }
  } catch {
    // ignore
  }
  return null;
}

async function grabLatestImages(imgDir) {
  return withGeminiPage(async (cdp) => {
    const imgs = await cdp.eval(`(() => {
      const responses = Array.from(document.querySelectorAll('model-response'));
      const last = responses[responses.length - 1];
      if (!last) return [];
      return Array.from(last.querySelectorAll('img')).filter(im => {
        const src = im.currentSrc || im.src || '';
        return src && !src.startsWith('data:image/svg') && !src.includes('/a/') && (im.naturalWidth || 0) >= 200;
      }).map(im => ({ src: im.currentSrc || im.src, width: im.naturalWidth, height: im.naturalHeight }));
    })()`);
    const outDir = imgDir || path.join(__dirname, "images");
    fs.mkdirSync(outDir, { recursive: true });
    const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const saved = [];
    for (let i = 0; i < imgs.length; i++) {
      const r = await downloadImageViaCdp(cdp, imgs[i], outDir, `gemini_${ts}_${i + 1}`);
      if (r) saved.push(r);
    }
    return { found: imgs.length, saved_images: saved };
  });
}

// ---- MCP Stdio JSON-RPC 2.0 Server ----
const TOOLS = [
  {
    name: "gemini_status",
    description: "Check GeminiDock-Win background browser CDP status, login state, and current Gemini conversation.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "gemini_launch",
    description: "Launch the dedicated GeminiDock-Win background Chrome window (port 9229, isolated profile) pointing to gemini.google.com/app.",
    inputSchema: {
      type: "object",
      properties: {
        minimized: { type: "boolean", description: "Start minimized (default false for first-time login, true for background).", default: false },
      },
    },
  },
  {
    name: "gemini_ask",
    description: "Send a prompt to your logged-in Gemini Pro/Ultra web account completely in the background via local CDP (zero focus steal, zero mouse/clipboard use, zero tunnel) and return clean Markdown.",
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "The full prompt to send to Gemini." },
        new_chat: { type: "boolean", description: "Start a fresh conversation before sending (default true).", default: true },
        timeout_sec: { type: "integer", description: "Max wait seconds for response completion (default 180).", default: 180 },
        save_path: { type: "string", description: "Optional absolute file path to save the Markdown output." },
        save_image_dir: { type: "string", description: "Optional directory to save generated images (defaults to geminidock-win/images)." },
      },
      required: ["prompt"],
    },
  },
  {
    name: "gemini_followup",
    description: "Send a follow-up prompt in the current Gemini conversation without opening a new chat.",
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "The follow-up message." },
        timeout_sec: { type: "integer", default: 180 },
        save_path: { type: "string", description: "Optional absolute file path to save the Markdown output." },
        save_image_dir: { type: "string", description: "Optional directory to save generated images (defaults to geminidock-win/images)." },
      },
      required: ["prompt"],
    },
  },
];

async function handleToolCall(name, args = {}) {
  if (name === "gemini_status") return getStatus();
  if (name === "gemini_launch") return launchBrowser({ minimized: Boolean(args.minimized) });
  if (name === "gemini_ask") return askGemini(args);
  if (name === "gemini_followup") return askGemini({ ...args, new_chat: false });
  throw new Error(`Unknown tool: ${name}`);
}

function sendJson(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

function startMcpStdio() {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let req;
    try {
      req = JSON.parse(trimmed);
    } catch {
      return;
    }
    const { id, method, params } = req;
    if (method === "notifications/initialized") return;

    try {
      if (method === "initialize") {
        sendJson({
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: "2024-11-05",
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: "GeminiDock-Win", version: "0.2.1" },
            instructions:
              "Background Windows CDP bridge to the user's logged-in Gemini Pro/Ultra web account. Call gemini_status first; if not connected, call gemini_launch; then use gemini_ask or gemini_followup to offload research, batch prompts, or second-opinion reviews silently without touching mouse or clipboard.",
          },
        });
      } else if (method === "tools/list") {
        sendJson({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
      } else if (method === "tools/call") {
        const data = await handleToolCall(params?.name, params?.arguments || {});
        sendJson({
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] },
        });
      } else if (id !== undefined) {
        sendJson({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
      }
    } catch (err) {
      if (id !== undefined) {
        sendJson({
          jsonrpc: "2.0",
          id,
          result: { isError: true, content: [{ type: "text", text: `Error: ${err.message}` }] },
        });
      }
    }
  });
}

// ---- CLI mode for quick verification ----
const cliArgs = process.argv.slice(2);
if (cliArgs.includes("--status")) {
  getStatus().then((r) => console.log(JSON.stringify(r, null, 2)));
} else if (cliArgs.includes("--launch")) {
  launchBrowser({ minimized: cliArgs.includes("--minimized") }).then((r) => console.log(JSON.stringify(r, null, 2)));
} else if (cliArgs.includes("--grab-images")) {
  const idx = cliArgs.indexOf("--grab-images");
  grabLatestImages(cliArgs[idx + 1] || "").then((r) => console.log(JSON.stringify(r, null, 2)));
} else if (cliArgs.includes("--ask")) {
  const idx = cliArgs.indexOf("--ask");
  const prompt = cliArgs[idx + 1];
  const newChat = !cliArgs.includes("--followup");
  const saveIdx = cliArgs.indexOf("--save");
  const savePath = saveIdx >= 0 ? cliArgs[saveIdx + 1] : "";
  const imgIdx = cliArgs.indexOf("--save-image-dir");
  const saveImageDir = imgIdx >= 0 ? cliArgs[imgIdx + 1] : "";
  const timeoutIdx = cliArgs.indexOf("--timeout");
  const timeoutSec = timeoutIdx >= 0 ? Number(cliArgs[timeoutIdx + 1]) : 180;
  askGemini({ prompt, new_chat: newChat, timeout_sec: timeoutSec, save_path: savePath, save_image_dir: saveImageDir })
    .then((r) => console.log(JSON.stringify(r, null, 2)))
    .catch((e) => {
      console.error(e.message);
      process.exit(1);
    });
} else {
  startMcpStdio();
}
