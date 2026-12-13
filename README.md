**简体中文** | [English](README.en.md)

# 🚀 GeminiDock-Win

### **让 Windows 上的 Antigravity / Claude Code / Cursor / Codex 额度直接翻倍（2× Quota）！**

[![Platform: Windows 10/11](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D4?logo=windows)](README.md)
[![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B%20(Zero%20Deps)-339933?logo=node.js)](package.json)
[![MCP Ready](https://img.shields.io/badge/MCP-Stdio%20Server-10B981)](#接入你的-ai-客户端)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

> **Antigravity / Claude Code / Cursor 额度总是不够用，花钱订阅的 Gemini Pro / Ultra 网页版却天天放着吃灰？**
> Mac 版 `GeminiDock` 爆火却写死了“不支持 Windows”——现在，**Windows 用户终于有了自己的纯后台零依赖方案！**

**GeminiDock-Win** 是一个单文件、**零第三方依赖**的 Windows 后台 **MCP (Model Context Protocol) 子代理服务器**。它通过本机回环 Chrome DevTools Protocol (`127.0.0.1:9229`)，把你已登录的 **Gemini 网页版（Pro / Ultra / Neon / Deep Think / 联网搜索 / 网页端作图）** 变成静默待命的“第二算力引擎”，供 **Antigravity、Claude Code、Cursor、Codex** 等所有 MCP 客户端随时后台派活：

- 🔥 **榨干闲置网页额度，大幅省下主力额度**：把联网深度调研、50–100 组提示词批量扩写、长文案、代码/方案双模型盲审，全部后台卸载给 Gemini 网页版独立配额池。
- 🎨 **不止写字，还能后台自动作图 + 无损导出高清原图**：直接调用 Gemini 网页端生图能力，通过离屏 `<canvas>` 绕过 `blob:` 失效与 CORS 限制，**全分辨率原图（实测 `1752×2336`）自动保存到本地文件夹**！
- 👻 **真后台、零打扰**：独立 Chrome Profile 最小化挂在后台，发题、等待、回收全程 DOM 静默执行——**不抬升窗口、不抢鼠标键盘、不覆盖系统剪贴板**，你在前台照常打字聊天做设计。
- 🛡️ **四零极简架构**：**零 `npm install` 依赖**（纯 Node 22+ 原生 `fetch` + `WebSocket`）、**零公网隧道**（无需 `ngrok` / `cloudflared`）、**零 Cookie 逆向解密**（不碰浏览器密码库）、**零账号切换折腾**（一次登录永久复用）。

---

## 核心特性

- **真正零第三方依赖**：单文件 [`server.mjs`](server.mjs)，仅使用 Node.js 22+ 原生 `fetch` 与 `WebSocket`，无需 `npm install`、无需 Python、无需编译。
- **纯后台零打断**：使用独立 `--user-data-dir` 的 Chrome/Edge 实例（默认端口 `9229`），与你日常浏览器完全隔离；发题、等待、提取全程走本机 CDP DOM 操作，**窗口最小化照常工作**。
- **文本 + 网页作图全链路**：
  - 自动将回复 DOM 无损还原为干净 **Markdown**（保留标题、表格、代码块、列表与链接），支持直接落盘到指定 `save_path`；
  - 支持 **多轮上下文追问**（`gemini_followup`）与 **新对话隔离**（`new_chat: true`）；
  - **支持 Gemini 网页端生图自动导出**：自动检测生成图片，通过离屏 `<canvas>` 无损导出全分辨率原图到本地目录（规避 `blob:` URL 失效与浏览器 CORS 限制）。
- **零公网暴露 / 零 Cookie 逆向**：仅监听本机回环 `127.0.0.1:9229`，不搭建公网 HTTPS 隧道，不读取或解密系统浏览器数据库。

---

## 环境要求

- **操作系统**：Windows 10 / 11
- **Node.js**：`v22.0.0` 及以上（原生内置 `WebSocket` 与 `fetch`）
- **浏览器**：本机已安装 Google Chrome 或 Microsoft Edge（自动探测路径）

---

## 3 步快速上手

### 第 1 步：下载仓库

```powershell
git clone https://github.com/zj895168-SHEEP/geminidock-win.git
cd geminidock-win
```

*(无需 `npm install`)*

### 第 2 步：启动专属后台浏览器并首次登录

双击 [`start-geminidock.bat`](start-geminidock.bat)，或在终端运行：

```powershell
node server.mjs --launch
```

1. 首次运行会弹出一个独立的 **Google Gemini** 窗口（数据保存在本目录 `chrome-profile/`，与日常 Chrome 隔离）。
2. 在该窗口中登录你的 Google 账号（进入 `gemini.google.com/app` 对话界面）。
3. 登录后**直接最小化该窗口**即可（登录态会持久保留，后续重启无需重复登录）。

验证状态：

```powershell
node server.mjs --status
```

看到 `"cdp_connected": true` 且 `"ready": true` 即表示就绪。

### 第 3 步：接入你的 AI 客户端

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

#### Cursor / Codex / 其他标准 Stdio MCP 客户端

在对应的 `mcpServers` 配置中加入相同的 `command: "node"` 与 `args: ["C:\\path\\to\\geminidock-win\\server.mjs"]` 即可。

---

## 暴露的 MCP 工具

| 工具名 | 参数 | 说明 |
| :--- | :--- | :--- |
| `gemini_status` | 无 | 检查 `127.0.0.1:9229` CDP 连通性、登录态、当前会话 URL 与生成状态 |
| `gemini_launch` | `minimized?: boolean` | 启动独立的 GeminiDock-Win Chrome 窗口（`--remote-debugging-port=9229`） |
| `gemini_ask` | `prompt`, `new_chat?`, `timeout_sec?`, `save_path?`, `save_image_dir?` | 后台发送提示词，等待生成稳定后返回干净 Markdown；若生成了图片则自动导出原图至 `save_image_dir` |
| `gemini_followup` | `prompt`, `timeout_sec?`, `save_path?`, `save_image_dir?` | 在当前会话中继续多轮追问（不新建对话） |

### 命令行快捷自测（CLI 模式）

```powershell
# 查看状态
node server.mjs --status

# 新建对话提问并保存 Markdown
node server.mjs --ask "用 Markdown 表格总结 3 个要点" --save "C:\temp\out.md"

# 在当前对话继续追问
node server.mjs --ask "把第 2 条展开成执行清单" --followup

# 后台调用网页端作图并自动保存原图
node server.mjs --ask "请生成一张极简咖啡杯商业棚拍图，3:4 竖版" --save-image-dir "C:\temp\images"

# 手动抓取当前回复中已生成的图片
node server.mjs --grab-images "C:\temp\images"
```

---

## 可选环境变量

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `GEMINIDOCK_PORT` | `9229` | 本机 CDP 调试端口 |
| `GEMINIDOCK_PROFILE` | `./chrome-profile` | 独立浏览器配置目录（存放登录态） |
| `GEMINIDOCK_BROWSER` | 自动探测 Chrome / Edge | 手动指定 Chromium 系浏览器 `.exe` 路径 |

---

## 能力边界与合规说明

- **能力定位**：适合将**联网深度调研、长文案/批量提示词、双视角盲审、网页端生图**卸载到 Gemini 网页端；**不包含**像 Mac 版 Ultra Task 模式或 `GemLatch` 那样的“让 Gemini 网页端直接修改本地代码仓库”能力（如需改代码请结合官方 Developer Mode MCP 方案）。
- **隐私与安全**：`chrome-profile/` 目录包含你的 Google 登录态，已在 `.gitignore` 中默认排除，**切勿将其同步到公开仓库或分享给他人**。
- **非官方项目与风控免责**：本项目为独立开源工具，与 Google 无任何关联、未经 Google 认可或赞助。仅通过本机浏览器官方界面自动化用户本人已登录的会话，**不做反代、不解密提取 Cookie、不绕过官方限流**。请仅在个人合规订阅额度内理性使用，作者不对第三方平台政策变动或账号风控承担责任。

---

## 致谢与许可

- 设计思路受 macOS 项目 [hejingzhouai/geminidock](https://github.com/hejingzhouai/geminidock) 启发，针对 Windows 平台完全独立重写为基于 Chrome CDP 的零依赖 Node.js 实现。
- 基于 [MIT License](LICENSE) 开源。
