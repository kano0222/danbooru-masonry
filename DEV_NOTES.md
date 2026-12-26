# 开发笔记

进度见[路线图](ROADMAP.md)，检查范围见[协作规范](AGENTS.md#日常开发流程)。这里仅记录可复用的操作和容易遗忘的决策。

## 本地开发与测试版

以下命令从含 `package.json` 的仓库根目录运行。本工作区中该目录为 `local/`。环境准备见[开发指南](docs/development.md)。

- 修复下载逻辑时可执行 `pnpm exec vitest run src/core/downloads.test.ts`。多选相关用例在 `src/core/downloadScope.test.ts`、`src/ui/downloadSelection.test.ts`。设置交互还涉及 `src/main.test.ts`、`src/ui/downloadFailures.test.ts`。
- 功能代码变动后运行 `pnpm build`。[构建后脚本](scripts/postbuild.mjs)检测到相邻的 `../build/danbooru-masonry-local.user.js` 时，才会同步 `../build/danbooru-masonry.js`。检查输出中的 `Updated` 和时间戳。只出现 `Built` 表示仅确认生成了 dist 产物。
- 已安装通用加载器时刷新目标页面即可，控制台可查看本地构建时间。若新增权限或匹配范围，先检查加载器元数据。不要依赖旧 PR 专用加载器。只运行 `pnpm dev` 不会触发同步。
- 本机的 `../build/` 和 `../test-tools/` 不属于仓库。换机时需重新准备相应环境，避免提交绝对路径、个人设置或测试媒体。

## 离线浏览器测试

[测试入口](scripts/browser-test.mjs)默认读取现有 `dist/danbooru-masonry.user.js`。运行前确认产物对应要测的源码。脚本不构建、不发布，不连接已打开的浏览器。

需要 Chrome 和可解析的 `playwright-core`。脚本优先从项目查找，再查找相邻的 `../test-tools/node_modules/`。本机已有依赖。新环境可按需在独立的工具目录安装，例如 `npm install --prefix ../test-tools playwright-core`。无需修改项目依赖或锁文件。

```sh
node scripts/browser-test.mjs --help
node scripts/browser-test.mjs directory restore
node scripts/browser-test.mjs
```

无参数执行全部组。每组使用独立临时浏览器上下文。任一组失败或名称无效时退出码非零。默认使用系统 Chrome，可用环境变量 `DMH_CHROME` 指向浏览器可执行文件。`DMH_BUILD` 可指定其他可信本地构建，便于复现旧版问题。相对路径以运行命令的目录为准。

| 组名 | 适用改动 | 主要断言 |
| --- | --- | --- |
| `settings` | 选项卡、动图设置 | 窄屏宽度、键盘切换、四种格式、WebM 设置生效 |
| `templates` | 模板编辑器 | 替换选区、撤销、单项重置、取消后重开 |
| `directory` | 文件夹权限 | 选择后焦点、被拒绝时不发起下载、授权后清理错误、窗口重新聚焦时刷新 |
| `restore` | 保存位置恢复 | 损坏的记录阻止下载，明确恢复浏览器目录后允许下载 |
| `batch` | 多选与队列 | 全选、移除等待项、串行执行、停止队列、成功历史与取消分类 |

### 扩展和排错

- 在 `cases` 注册场景函数，共用 `installMocks` 和 `mount`。构建入口发生变化时，先检查内存中的启动替换是否仍唯一匹配。脚本不改写构建文件。
- 通过页面按钮触发交互。例如用「全选已加载」触发选择和面板刷新。直接调用内部选择方法可能留下旧的按钮状态。等待控件可用、任务完成或焦点到位，避免固定延时。
- 测试使用合成帖子、本地拦截页面、模拟 GM 接口和目录句柄，真实下载不会落盘。没有覆盖脚本管理器注入、真实站点 CSP、系统权限弹窗、账号操作和编码质量。涉及这些边界时单独实测并说明结果。

## 下载与转换约定

- 手动重新下载不弹确认。批量下载跳过已保存项。取消不进入失败列表，写入成功后才记录历史。移除等待项和停止整条队列应分别验证。
- 无目录记录时默认使用浏览器目录。已保存目录无法恢复时，先要求重新选择或明确切回默认目录，避免误保存。打开设置只查询权限，授权交给用户动作。进度更新不应反复查询权限。
- ZIP 下载原件，WebM 使用站点播放资源，GIF 和 MP4 在本地转换。历史样例 [#12820062](https://danbooru.donmai.us/posts/12820062) 和 [#12753740](https://danbooru.donmai.us/posts/12753740) 用于复核额外的 ZIP 元数据文件。[#12771265](https://danbooru.donmai.us/posts/12771265) 曾触发 GIF Worker 限制。帖子可用性可能变化，优先使用已有离线样本。
- 性能专项先固定构建、输入、设置和浏览器环境，再分阶段测量。媒体转换同时检查帧序、末帧时长、解码结果与内存。界面测试区分列表规模、交互耗时和权限查询次数。预热后多轮交替运行，报告中位数和波动，避免同时跑其他重任务。具体陷阱见[油猴沙箱兼容性与性能](AGENTS.md#油猴沙箱兼容性与性能)。
