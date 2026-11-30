# CLAUDE.md

澜桥发布工具（Electron + Vue 3 + better-sqlite3）。运行方式见 `README.md`。

## 源码打包

目标：生成一个源码 zip，别人拿到后只看 README 就能装好并启动。规则已定，按下面做即可，不需要再逐项确认。

```bash
python3 scripts/package-src.py --list   # 预览待打包文件 + 敏感内容扫描，不写 zip
python3 scripts/package-src.py          # 扫描通过后生成 ../lanqiao-publish-src.zip（覆盖旧包）
```

- 打包规则都在 `scripts/package-src.py` 顶部的配置区：`EXCLUDE_PATHS`（不打包）、`FORCE_INCLUDE`（被排除目录里必须带上的文件）、`REQUIRED`、`DENY`（个人信息 / 旧项目引用等敏感词）、`ALLOW`（已确认可外发的命中）。这个脚本本身不进包。
- 脚本用 Python `zipfile` 写包：中文文件名带 UTF-8 标记（Windows 解压不乱码），保留可执行权限。不要改用 macOS 自带的 `zip` 命令。
- **扫描命中会中止打包**。处理方式：
  - 能删就删，或改成中性说法；
  - 删不了的，先问用户；用户确认可以外发后，再加进 `ALLOW`，并写明原因。
  - 新冒出来的个人信息（本机路径、邮箱、账号、密钥）或旧项目引用，一律先告诉用户，由用户决定。
- 新增的文件和目录默认会被打包。如果是运行数据、产物、设计或交接文档，要补进 `EXCLUDE_PATHS`。
- 被排除的文档，不能在 README 或其他打包文件里留链接；删掉或排除文件后，同步清掉指向它的引用。
- 启动方式、依赖或端口有变化时，先更新 README 再打包。README 必须能独立指导安装和启动。

不打包（及原因）：
- `node_modules/`：按本机系统编译，对方需要自己 `npm install`
- `out/`、`release/`、`dist/`：构建产物和安装包
- `draft_*`：课程图表草稿
- `CLAUDE.md`：维护者说明
- 日志、`.DS_Store`、`.env`

### 打包后验证（每次都做）

在空的临时目录里解压，完全按 README 操作；验证完删掉临时目录，不要碰本机正在用的实例和数据：

1. `npm install`：postinstall 会按 Electron 版本重编 better-sqlite3。npm 11 的 `install-scripts` 警告只是提示，不影响安装。
2. `npm run typecheck && npm run build`，确认没有报错。
3. 用独立数据目录启动：`npx electron-vite dev -- --user-data-dir=/tmp/lqp-verify-data`。应用只允许同时运行一个，本机已开着时，不加这个参数第二份会直接退出。确认窗口起来、数据库已创建，然后关掉进程。

### 交付时告诉用户

- zip 路径、大小、文件数；
- 实际验证了哪些步骤，哪些没验证（如真实 API、Windows）；
- 包里仍含的个人信息、旧项目引用、第三方地址或素材（`ALLOW` 里的已知项可以一句带过，新出现的要单独列出）。
