# lanqiao-publish

澜桥发布工作台。只做**本地视频的多平台发布管理**：选择一条已经剪好的视频，检查账号、补齐公共内容与平台差异化信息，打开真实页面复核，再确认发布。

不负责视频制作、数字人生成、剪辑、字幕或转码。

技术栈：Electron 37 + electron-vite 5 + Vue 3 + Pinia + TypeScript + better-sqlite3 + playwright-core。发布浏览器使用本机 Chrome / Edge，字体使用本机字体，运行时不依赖外网资源。

## 快速开始

### 1. 环境要求

| 依赖 | 要求 | 检查命令 |
|---|---|---|
| 操作系统 | macOS（主要开发环境）/ Windows；Linux 可运行但未重点测试 | — |
| Node.js | **22.12+**（electron-vite 5 / Vite 7 要求 `^20.19 \|\| >=22.12`，推荐 22 或 24） | `node -v` |
| npm | 随 Node 安装即可（已在 npm 11 上验证） | `npm -v` |
| 浏览器 | 本机安装 **Google Chrome**、Microsoft Edge、Chromium 或 Brave 之一，用于登录与发布 | — |
| 编译工具（仅在原生模块需要源码编译时） | macOS：`xcode-select --install`；Windows：VS Build Tools（C++ 桌面开发） | — |

> 无需执行 `npx playwright install`：项目用的是 `playwright-core`，直接驱动本机已安装的浏览器。

### 2. 安装依赖

```bash
cd lanqiao-publish
npm install
```

`npm install` 会自动执行 `postinstall`（`electron-builder install-app-deps`），把 `better-sqlite3` 重新编译为匹配 Electron 的版本。看到这一步成功就说明原生模块就绪。

国内网络下载 Electron 很慢或失败时，先设置镜像再安装：

```bash
export ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
npm install
```

### 3. 启动

```bash
npm run dev
```

几秒后会弹出「澜桥发布工作台」窗口（1440×940）。终端会持续输出主进程与渲染层日志，按 `Ctrl+C` 停止。

其他命令：

| 命令 | 作用 |
|---|---|
| `npm run dev` | 开发模式，渲染层热更新（日常使用这个） |
| `npm run build` | 构建到 `out/` |
| `npm run start` | 预览构建产物（需先 `npm run build`） |
| `npm run typecheck` | 主进程 + 渲染层 TypeScript 类型检查 |
| `npm run build:mac` | 打包 macOS arm64 `.dmg` 到 `release/` |
| `npm run build:win` | 打包 Windows x64 安装包到 `release/` |

### 4. 验证是否启动成功

- **有图形界面**：窗口出现，左侧黑色侧栏有「新建发布 / 账号管理 / 任务记录 / 设置与环境检查」入口；打开「设置与环境检查」页，「发布浏览器」一栏应显示检测到的本机浏览器（若显示「未检测到可用浏览器」，见常见问题）。
- **无图形界面（CI / 智能体）**：这是桌面 GUI 应用，无法在纯终端里交互。用下面两条确认代码可编译，两者都应无报错退出：

  ```bash
  npm run typecheck
  npm run build
  ```

### 5. 首次使用流程

1. 「账号管理」页添加账号，应用会用本机 Chrome 打开对应平台，**由你手动扫码登录**（短信、滑块等安全验证也由人工完成）。
2. 「新建发布」页按四步走：平台与账号 → 登录检查 → 发布内容（选本地视频、文稿、封面）→ 检查与发布。
3. 先「填写并暂停」，在弹出的浏览器里复核真实页面，再在统一确认弹窗里提交。

真实填写和发布需要各平台可登录的账号；没有账号时只能走到界面与登录检查这一步。

### 6. 打包 Windows 安装包

Windows 安装包在 GitHub Actions 的 Windows runner 上构建，本机不需要 Windows 或 Wine：

1. 打开仓库的 Actions 页，选择「Build Windows Installer」→「Run workflow」；推送 `v*` 标签也会自动触发。
2. 构建约 5–10 分钟。完成后在该次运行页面底部下载 `lanqiao-publish-win-x64` 产物。
3. 解压产物得到 `lanqiao-publish-<版本>-x64-setup.exe`，即 Windows 安装包。

安装包说明：

- 安装到当前用户目录（`%LOCALAPPDATA%\Programs`），不需要管理员权限。
- 未做代码签名，首次运行时 SmartScreen 会拦截，点「更多信息 → 仍要运行」即可。
- 运行需要本机有 Chrome、Edge、Chromium 或 Brave 之一；Windows 10/11 自带 Edge。

macOS 本地打包仍可用 `npm run build:mac`。

### 可选：全局启动命令

作者本机有一个 `~/.local/bin/lanqiao-publish` 脚本（**不在本仓库内**），作用是在任意目录执行 `npm run dev`，并在 `Ctrl+C` 时顺带杀掉残留的 Electron 进程。如需同样效果，可自行创建：

```sh
#!/bin/sh
APP_DIR="${LANQIAO_PUBLISH_DIR:-/path/to/lanqiao-publish}"
cd "$APP_DIR" || exit 1
trap 'pkill -f "$APP_DIR/node_modules/electron/dist"; exit 130' INT TERM
npm run dev & wait $!
pkill -f "$APP_DIR/node_modules/electron/dist"
```

保存后 `chmod +x`，并确保所在目录在 `PATH` 中。

## 本地数据位置

所有数据都在 Electron 的 `userData` 目录，不在项目目录里：

| 系统 | 路径 |
|---|---|
| macOS | `~/Library/Application Support/lanqiao-publish/` |
| Windows | `%APPDATA%\lanqiao-publish\` |
| Linux | `~/.config/lanqiao-publish/` |

| 子目录 | 内容 |
|---|---|
| `data/` | SQLite 数据库（账号、任务、草稿、设置） |
| `browser-data/accounts/<accountId>/` | 每个账号独立的浏览器 profile（登录态） |
| `tasks/<taskId>/covers/` | 发布时复制的封面 |
| `logs/publish/` | 发布日志与失败截图 |

想完全重置：退出应用后删除整个目录（会丢失所有账号登录态和任务记录）。

## 常见问题

| 现象 | 原因与处理 |
|---|---|
| 启动时报 `NODE_MODULE_VERSION` 不匹配 / `better_sqlite3.node` 加载失败 | 原生模块是按系统 Node 编译的。执行 `npx electron-builder install-app-deps` 重新编译；仍失败就 `rm -rf node_modules && npm install` |
| `npm install` 卡在下载 Electron | 设置 `ELECTRON_MIRROR`，见上文「安装依赖」 |
| `npm install` 末尾出现 `npm warn install-scripts ... not yet covered by allowScripts` | npm 11 的提示，当前版本下脚本仍会执行，可忽略。若之后启动报 `Electron failed to install correctly`（脚本被拦截），执行 `npm install-scripts approve electron better-sqlite3 esbuild` 后重新 `npm install` |
| 执行 `npm run dev` 后没有窗口，终端提示「已有实例在运行，本次启动直接退出」 | 应用是单实例的，已经有一个实例在运行（可能是另一份项目副本，或上次没退干净）。关掉它：macOS / Linux `pkill -f lanqiao-publish/node_modules/electron`，Windows 在任务管理器结束 `electron.exe`。如需两份同时运行，用独立数据目录启动：`npx electron-vite dev -- --user-data-dir=/tmp/lanqiao-test` |
| 提示「未找到 Chrome / Edge」 | 安装 Chrome 或 Edge；或在「设置与环境检查」页的「发布浏览器」里指定浏览器可执行文件的**绝对路径**（如 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`） |
| 登录检查一直显示未登录 | 点重新登录，在弹出的浏览器里完成扫码 / 验证后再检查；不同账号的登录态互相隔离 |
| 发布前检查提示视频不存在 | 视频只引用原路径，不复制；源文件被移动或删除后需重新选择 |
| `npm run start` 打开白屏或报错 | 先执行 `npm run build` |

## 项目结构

```text
src/
  main/            # Electron 主进程：index.ts 入口、db.ts、ipc.ts、media.ts
    publish/       # 浏览器启动、登录检测、runner、选择器、flows/（五个平台）
  preload/         # contextBridge 暴露 window.api
  renderer/        # Vue 3 界面
  shared/          # 平台注册表、类型、常量（别名 @shared）
prototype/         # 纯静态交互原型，浏览器直接打开
docs/              # architecture.md 实现架构
out/               # 构建产物（git 忽略）
release/           # 打包产物（git 忽略）
```

## 当前实现（骨架，2026-11-03）

| 模块 | 状态 |
|---|---|
| 四步流程与界面 | 已完成：平台与账号 → 登录检查 → 发布内容 → 检查与发布 |
| 账号与独立 profile | 已完成：`browser-data/accounts/<accountId>/`，支持同平台多账号 |
| 扫码登录 / 登录检查 | 已完成：调用真实浏览器，识别未登录、安全验证、登录成功 |
| 本地视频 / 文稿 / 封面选择 | 已完成：视频只引用路径；封面在填写时复制到 `tasks/<taskId>/covers/` |
| 填写并暂停、真实页面复核 | 已完成：五个平台的 Playwright 流程已移植，逐账号串行填写，失败不阻断其余账号 |
| 立即发布 | 已完成：确认后复用已填页面提交，读取结果并写入任务记录 |
| 任务记录、失败截图、草稿保存 | 已完成：草稿内容存在任务表 `content_json`，可多份草稿并存、分别继续编辑 |
| 定时发布 | **仅界面**：确认弹窗已预留立即/定时切换与子账号 +60 分钟说明，实际预约不执行，后续版本再接 |

说明：真实填写与发布需要各平台可登录的账号，无法在无登录态环境下端到端验证；遇到扫码、短信或安全验证时，一律由用户在浏览器中手动完成。


## 原型

```bash
open prototype/index.html
```

纯静态 HTML，无需安装依赖。所有数据、登录、页面读取、发布均为模拟；不会打开浏览器、请求 API 或发布任何内容。

原型参考了团队内部已有工具的交互与视觉：浅色工作区、黑色侧栏、信号黄强调色、四步发布流程。

## 原型里可以操作什么

| 步骤 | 可操作 |
|---|---|
| 01 平台与账号 | 一个平台绑定多个账号；平台卡片整组勾选；添加账号会走扫码登录模拟；全选账号 |
| 02 登录检查 | 逐个账号检查登录态；失败账号会标红并提示重新扫码；模拟扫码成功后可恢复 |
| 03 发布内容 | 选择本地视频（真实读取文件并把时长/大小写入原型状态）；更换 `.md` 文稿并自动填充标题、简介；提取简介；话题增删与批量粘贴 |
| 封面素材 | 横版 4:3、竖版 3:4 各一张；选择 B站时自动要求 16:9；支持替换、移除、放大预览；保持原图不裁剪 |
| 平台专属设置 | 每个平台单独覆盖标题/简介；补充原创声明、位置、合集、B站分区等；标题按平台上限计数 |
| 04 检查与发布 | 素材位置、检查清单、逐账号状态；「填写并暂停」→「查看真实页面」→「已在网页手动发表」 |
| 统一确认发布 | 勾选本次账号；立即发布 / 定时发布；子账号按第一轮基准时间 +60 分钟预约；必须勾选人工复核 |
| 账号管理 | 查看各平台账号、登录状态、最近检查时间；重新登录/添加账号 |
| 任务记录 | 搜索、筛选、查看本次发布结果；发布后任务会更新并出现在列表 |
| 设置与环境检查 | 本地工作空间、发布浏览器、视频引用方式；环境检查项 |

工作台默认恢复「视频号主账号 + 子账号」两个账号，对应参考图里的「已选 2 个账号」和统一确认弹窗。

## 设计要点

- **公共内容只填一次**：标题、简介、话题自动同步；平台专属设置只处理差异，默认继承公共值。
- **封面按比例映射**：抖音/快手/小红书/视频号用 3:4；视频号分享卡和 B站主页用 4:3；B站播放页用 16:9。缺封面时明确提示「平台会改用视频首帧」，不偷偷裁剪。
- **发布前必须看真实页面**：填写与提交是两个阶段。默认「填写并暂停」，由用户在浏览器里复核；确认弹窗是最后一道人工闸门。
- **视频号子账号延后 60 分钟**：对应参考图的发布策略，且只适用于视频号。视频号主账号立即提交，同一视频号下的子账号使用平台原生预约，设为第一轮基准时间 + 60 分钟，避免同一内容在相近时间集中发布。其他平台的多账号不做延后。
- **视频引用源文件**：不复制、不转码。移动或删除源文件后，发布前检查会失败并提示重新选择。
- **本机优先**：浏览器、登录态、视频都在本机；界面明确告知不会绕过扫码/短信/安全验证。

## 数据模型草案

```ts
interface PublishAccount {
  id: string
  platform: PublishPlatform
  nickname: string
  role: 'main' | 'sub'        // 主账号 / 子账号
  profileDir: string          // browser-data/accounts/<id>
  status: 'active' | 'logged_out' | 'expired'
  lastCheckedAt: number | null
}

interface PublishTask {
  id: string
  title: string
  videoPath: string           // 用户选择的本地绝对路径，引用不复制
  scriptPath: string | null   // 可选，用于提取标题/简介
  cover43: string | null      // 横版 4:3
  cover34: string | null      // 竖版 3:4
  cover169: string | null     // B站播放页
  commonTitle: string
  commonDescription: string
  commonTags: string[]
  status: 'draft' | 'ready' | 'filling' | 'filled' | 'publishing' | 'partial' | 'done'
  createdAt: number
  updatedAt: number
}

interface PublishTarget {
  taskId: string
  accountId: string
  platform: PublishPlatform
  overrideTitle: string | null
  overrideDescription: string | null
  optionsJson: string         // 原创声明、分区、位置、合集等
  status: 'idle' | 'checking' | 'filled' | 'publishing' | 'published' | 'scheduled' | 'manual' | 'failed'
  pageReadbackJson: string | null
  scheduledAt: number | null
  resultUrl: string | null
  error: string | null
}
```

### 媒体策略

- **视频**：只保存绝对路径，不复制。发布前做 `stat` 校验；文件不存在就阻断并提示重新选择。
- **封面**：复制到任务目录（`tasks/<taskId>/covers/`），锁定本次上传的文件，避免用户在浏览器窗口填写期间替换/移动原图导致上传错图；复制的是用户选中的原图，不裁剪。
- **文稿**：读取用于提取标题/简介，不强制复制。
- **登录态**：只保存在本机账号 profile 中，不导出 cookie、不写入数据库、不进入渲染层。

## 建议目录

```text
lanqiao-publish/
  prototype/                 # 当前原型（静态 HTML）
  src/
    main/
      db.ts                  # PublishTask / PublishTarget / PublishAccount
      ipc.ts
      media.ts               # 本地文件选择、视频/封面校验、封面复制
      settings.ts
      publish/
        accounts.ts          # 多账号、按账号 profile 登录
        browser.ts           # 本机 Chrome / Edge
        login.ts
        helpers.ts
        selectors.ts
        flows/               # douyin / kuaishou / shipin / xiaohongshu / bilibili
        runner.ts            # 串行填写、暂停、确认提交、页面读取
    preload/
    renderer/src/
      views/PublishView.vue
      views/AccountsView.vue
      views/TasksView.vue
      views/SettingsView.vue
      components/...
    shared/
      platforms.ts
      types.ts
  docs/architecture.md
```

## 下一步

1. 用真实登录账号跑通视频号多账号填写 / 立即发布，再逐个验证其余平台。
2. 根据真实页面变化维护选择器，补充失败原因归类与重试入口。
3. 接入定时发布的平台原生预约，并实现视频号子账号 +60 分钟策略。
4. 打包签名与自动更新。

更多实现细节见 [`docs/architecture.md`](docs/architecture.md)。
