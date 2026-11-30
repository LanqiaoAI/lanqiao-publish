# 实现架构草案

> 当前状态（2026-11-03）：骨架已落地，立即发布可用，定时发布仅界面预留（不执行预约）。真实平台填写与发布需要可登录账号验证。


## 1. 边界

`lanqiao-publish` 只负责「已有本地视频 → 多平台发布」这一段：

```text
用户选择本地视频
  → 选择平台与账号
  → 检查账号登录态
  → 公共内容 + 平台差异 + 封面
  → 在真实页面填写并暂停
  → 人工复核
  → 统一确认发布（立即 / 定时）
```

不做：视频拍摄、剪辑、数字人、字幕、TTS、ASR、转码、封面 AI 生成。

---

## 2. 进程与模块

```text
Renderer (Vue 3 + Pinia)
  PublishView / AccountsView / TasksView / SettingsView
        │  window.api (preload, contextBridge)
        ▼
Main (Electron)
  ├─ db.ts            PublishTask / PublishTarget / PublishAccount
  ├─ media.ts         本地视频选择、stat 校验、封面复制
  ├─ settings.ts      浏览器路径、工作空间、DeepSeek Key（safeStorage）
  └─ publish/
       ├─ accounts.ts   多账号 CRUD、逐账号登录
       ├─ browser.ts    Chrome/Edge 启动、按账号 profile
       ├─ login.ts      扫码/验证/登录态判定
       ├─ runner.ts     串行填写、暂停、确认、读取页面、结果
       ├─ selectors.ts  平台选择器
       └─ flows/        douyin / kuaishou / shipin / xiaohongshu / bilibili
```

渲染层只拿到任务数据、账号昵称/状态、事件进度和结果链接；**不拿到 cookie、profile 内容或密钥**。

---

## 3. 任务状态机

### 任务级

```text
draft ──> ready ──> filling ──> filled ──> publishing ──> done
  │         │           │           │            │
  │         │           │           └── 人工复核  └── partial（部分失败）
  │         │           └── 页面填写失败
  │         └── 登录检查/素材检查通过
  └── 用户选择视频并填写内容
```

### 账号级 PublishTarget

```text
idle → checking → idle
idle → filling → filled → publishing → published
                         ├──────────> scheduled
                         └──────────> failed
filled → manual（用户在真实页面自己点了发表）
```

- `filled` 是「页面已填写但未提交」，也是默认的安全状态。
- `manual` 由用户主动标记，不能自动推断。
- 一次任务可以有多个 target；`publishing` 时串行处理，避免多个浏览器窗口互相抢焦点。

---

## 4. 多账号与浏览器 profile

同一平台的主账号、子账号不能共用一个 profile，因此登录态按账号隔离：

```text
browser-data/accounts/<accountId>/   // 一个账号一个登录态
```

否则后登录的账号会覆盖前一个账号的 cookie。

### 登录

1. 用户在账号管理点击「扫码登录」。
2. 主进程用该账号的 profile 启动本机 Chrome/Edge。
3. 轮询登录态；遇到验证/短信会让用户在浏览器里手动完成。
4. 成功后写入 `PublishAccount.status = active`、`lastCheckedAt`。
5. 关闭窗口，profile 留在本机。

### 登录检查

- 「检查」只读取登录态，不发布。
- 建议每次恢复草稿后强制重新检查一次，因为 profile 可能已过期。
- 检查失败：该账号标红，不允许进入确认发布；用户重新扫码后恢复。
- 登录态检测采用「登录页 URL + 页面标记 + 验证弹窗优先」策略（见 `src/main/publish/login.ts`）。

---

## 5. 内容与封面

### 公共内容

```text
commonTitle / commonDescription / commonTags
```

每个平台的实际值：

```ts
title = overrideTitle?.trim() || commonTitle
description = overrideDescription?.trim() || commonDescription
tags = commonTags.slice(0, platform.tagLimit)
```

标题进入发布流程前先按平台规则清洗：

- 通用：按 code point 截断到 `titleLimit`。
- 视频号：清理不接受的标点（沿用 `sanitizeShipinTitle`）。
- 快手：话题最多 4 个。
- B站：标题最多 80 字、话题最多 10 个。

### 封面

```ts
cover43: 4:3 横版（1440×1080）
cover34: 3:4 竖版（1080×1440）
cover169: 16:9（1920×1080，B站播放页可选）
```

映射沿用 `PUBLISH_PLATFORMS[].coverRatios`：

| 平台 | 需要的比例 |
|---|---|
| 抖音 | 3:4 |
| 快手 | 3:4 |
| 小红书 | 3:4 |
| 视频号 | 3:4 + 4:3 |
| B站 | 4:3 + 16:9 |

原则：

- **保持原图，不裁剪**。缺比例就明确提示，让平台回退到视频首帧。
- 封面图由用户选择，不调用 Seedream/sharp。
- 发布前复制到任务目录，锁定本次上传的文件，避免用户在浏览器窗口填写期间替换原图。

---

## 6. 发布执行

### 6.1 填写并暂停（默认）

```text
校验：账号已检查 + 视频存在 + 标题/封面齐全
for each selected account (串行):
  open account profile
  goto platform publish page
  upload video
  fill title / description / tags / cover
  set platform-specific options
  read back page state  → PublishTarget.pageReadbackJson
  keep window open
  target.status = filled
```

结束后保留窗口，用户逐个「查看真实页面」；确认无误后：

- 自动点击发布：点击平台发布按钮，读取成功状态；
- 手动发表：用户自己在浏览器点发表，再回来点「已在网页手动发表」。

### 6.2 统一确认发布

确认弹窗是最后一道人工闸门：

1. 勾选本次账号（支持只补发子账号）。
2. 立即发布 / 定时发布。
3. 必须勾选「我已检查所选账号的真实页面内容」。
4. 串行提交：
   - 视频号主账号 / 其他平台的所有账号：立即，或按所选时间；
   - 视频号子账号：第一轮基准时间 + 60 分钟，使用视频号原生预约。**该规则只适用于视频号**。

定时发布只对支持平台原生预约的平台开放。平台不支持时禁用「定时发布」并在 UI 中标注，不做「本地等待后自动提交」。

> 本轮只实现「立即发布」。确认弹窗中的立即 / 定时切换、子账号 +60 分钟说明均已展示，但选择定时不会执行预约；主进程会拒绝 `mode !== 'now'` 的提交。


### 6.3 页面读取结果

填写完成后从真实 DOM 读取并保存：

```json
{
  "title": "自动化短视频多平台发布",
  "descriptionLength": 48,
  "tagCount": 4,
  "coverRatio": "3:4",
  "account": "何耀澎说AI",
  "readAt": 1760000000000
}
```

用于：
- 让用户在不开浏览器的情况下快速核对；
- 失败时定位是「填写没生效」还是「提交失败」；
- 与确认弹窗中的账号/数量做一致性校验。

---

## 7. 失败与恢复

| 场景 | 处理 |
|---|---|
| 视频源文件被移动/删除 | 发布前 `stat` 校验，阻断并提示重新选择 |
| 登录过期 | 停止该账号，标记 `failed/expired`，其余账号继续执行 |
| 平台 DOM 改版 | 保存截图到 `userData/logs/publish/<task>-<account>-<time>.png`，保留窗口 |
| 遇到安全验证 | 不绕过，停止自动操作，提示用户在浏览器完成 |
| 部分成功 | 任务标记 `partial`，保留每个账号的结果，支持只补发失败账号；默认继续其余账号，不整体停止 |
| 应用退出 | 任务停留在 `filled`；下次打开提示重新检查页面/登录态 |

所有失败都保留：
- 账号、平台、阶段、错误信息；
- 页面截图；
- 页面读取结果；
- 已成功的账号结果。

---

## 8. 安全约束

- 密钥只存在主进程，使用 `safeStorage`；不写日志、不写任务 JSON。
- 不读取或导出 cookie；profile 目录不暴露给渲染层。
- 不伪造 UA、不注入反检测脚本；只使用用户本机真实浏览器。
- 打开外部作品页使用系统默认浏览器，不在发布 profile 里继续操作。
- 所有发布动作必须由用户点击触发；填写阶段不自动提交。

---

## 10. 已确认策略（2026-11-03）

1. **视频号子账号 +60 分钟是视频号专属规则**。其他平台即使一个平台绑定多个账号，也按用户选择的同一时间发布，不自动延后。
2. **定时发布只使用平台原生预约**。不支持原生预约的平台禁用定时并标注；不做本地等待后自动提交。
3. **封面复制到任务目录**（`tasks/<taskId>/covers/`）。发布时使用复制后的文件，避免原图被替换或移动。
4. **多账号失败默认继续**。某个账号失败不阻断其余账号；任务标记 `partial`，支持只补发失败账号。

### 仍待验证

- 视频号主账号/子账号是否真的需要各自独立的扫码登录，还是同一管理员账号下切换发布身份。这决定 profile 是否必须按账号隔离；当前按「必须隔离」设计，需用真实账号验证一次。
