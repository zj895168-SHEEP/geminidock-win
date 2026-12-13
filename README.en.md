[简体中文](README.md) | **English**

# 🚀 GeminiDock-Win

### **Double Your AI Quota on Windows — Turn Gemini Web (Pro / Ultra) Into a Silent Background MCP Subagent!**

[![Platform: Windows 10/11](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D4?logo=windows)](README.en.md)
[![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B%20(Zero%20Deps)-339933?logo=node.js)](package.json)
[![MCP Ready](https://img.shields.io/badge/MCP-Stdio%20Server-10B981)](#quick-start-3-steps)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

> **Burning through Antigravity, Claude Code, Cursor, or Codex quota while your paid Gemini Pro / Ultra web subscription sits idle?**
> macOS got `GeminiDock`, and now **Windows 10/11 users finally have a zero-dependency, background-native MCP bridge!**

**GeminiDock-Win** is a single-file, **zero-dependency** Windows **MCP (Model Context Protocol) server** powered by local Chrome DevTools Protocol (`127.0.0.1:9229`). It turns your logged-in **Gemini Web (`gemini.google.com/app` — Pro / Ultra / Neon / Deep Think / Web Search / Image Generation)** into an always-ready background AI worker for **Antigravity, Claude Code, Cursor, and Codex**:

- 🔥 **Offload Heavy Work, Save 80%+ Host Quota**: Delegate deep web research, batch prompt/copy generation, long-form analysis, and second-opinion reviews to your separate Gemini Web quota pool.
- 🎨 **Native Gemini Web Image Generation + Auto Full-Res Export**: Trigger Gemini image generation silently in the background and automatically export full-resolution images (tested up to `1752×2336`) straight to disk via offscreen `<canvas>` — bypassing revoked `blob:` URLs and CORS.
- 👻 **100% Silent Background Execution**: Runs inside an isolated, minimized Chrome/Edge profile. **No window popups, no focus stealing, no mouse/keyboard hijacking, and no clipboard clobbering.**
- 🛡️ **Zero-Friction Architecture**: **Zero `npm` dependencies** (native Node 22+ `fetch` & `WebSocket`), **zero public tunnels** (no `ngrok` or `cloudflared`), and **zero cookie decryption**.

---

## Key Features

- **Zero Third-Party Dependencies**: Single-file [`server.mjs`](server.mjs) powered solely by native Node.js 22+ `fetch` and `WebSocket` (`npm install` not required).
- **Truly Background & Non-Intrusive**: Runs an isolated Chrome/Edge `--user-data-dir` profile on `127.0.0.1:9229`, completely separate from your everyday browser. Works reliably even while minimized.
- **Markdown + Full-Res Image Export**:
  - Converts Gemini's response DOM into clean **Markdown** (headings, tables, fenced code blocks, lists, links) with optional auto-save (`save_path`).
  - Supports multi-turn context (`gemini_followup`) and isolated fresh chats (`new_chat: true`).
  - Automatically detects generated images and exports full-resolution output via offscreen `<canvas>` (bypassing revoked `blob:` URLs and browser CORS).
- **Local-Only Loopback**: No public HTTPS tunnel exposed to the internet; no reverse-engineered private API or cookie database extraction.

---

## Requirements

- **OS**: Windows 10 / 11
- **Node.js**: `v22.0.0+`
- **Browser**: Google Chrome or Microsoft Edge installed locally

---

## Quick Start (3 Steps)

### 1. Clone

```powershell
git clone https://github.com/zj895168-SHEEP/geminidock-win.git
cd geminidock-win
```

### 2. Launch & Sign In Once

Double-click [`start-geminidock.bat`](start-geminidock.bat) or run:

```powershell
node server.mjs --launch
```

1. Sign in to your Google account inside the dedicated **Google Gemini** window (`gemini.google.com/app`).
2. Minimize the window — your session persists in `./chrome-profile/`.

Verify readiness:

```powershell
node server.mjs --status
```

Expect `"cdp_connected": true` and `"ready": true`.

### 3. Connect Your AI Client

#### Antigravity (`~/.gemini/config/mcp_config.json`)

```json
{
  "mcpServers": {
    "geminidock": {
      "command": "node",
      "args": [
        "C:\\path\\to\\geminidock-win\\server.mjs"
      ]
    }
  }
}
```

#### Claude Code

```powershell
claude mcp add --transport stdio --scope user geminidock -- node "C:\path\to\geminidock-win\server.mjs"
```

---

## MCP Tools

| Tool | Parameters | Description |
| :--- | :--- | :--- |
| `gemini_status` | none | Check `127.0.0.1:9229` CDP connectivity, login state, and active conversation |
| `gemini_launch` | `minimized?: boolean` | Launch the dedicated Chrome/Edge CDP window (`--remote-debugging-port=9229`) |
| `gemini_ask` | `prompt`, `new_chat?`, `timeout_sec?`, `save_path?`, `save_image_dir?` | Send a prompt silently in the background and return clean Markdown + exported images |
| `gemini_followup` | `prompt`, `timeout_sec?`, `save_path?`, `save_image_dir?` | Continue the current Gemini conversation without opening a new chat |

---

## Scope & Disclaimer

- **Scope**: Built for offloading research, long-form writing, batch prompts, reviews, and image generation. It does **not** give Gemini Web write access to local code repositories.
- **Privacy**: Never commit or share `./chrome-profile/`, which holds your browser session. It is ignored by default in `.gitignore`.
- **Disclaimer**: Independent open-source project, not affiliated with or endorsed by Google. Use responsibly within your normal personal subscription limits.

## Credits & License

- Inspired by the macOS project [hejingzhouai/geminidock](https://github.com/hejingzhouai/geminidock); independently built from scratch for Windows using local Chrome CDP and zero-dependency Node.js.
- Released under the [MIT License](LICENSE).
