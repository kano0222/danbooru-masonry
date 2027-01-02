# Danbooru Masonry — 浏览增强与标签翻译

为 Danbooru 提供多种图片布局、中文标签翻译、搜索历史和沉浸式图片与视频查看。

[English](https://github.com/kano0222/danbooru-masonry/blob/main/README.en.md) · [交互预览](https://kano0222.github.io/danbooru-masonry/)

![Danbooru Masonry 主界面：瀑布流图片列表与搜索工具栏](docs/images/masonry-layout-zh.png)

## 主要功能

### 图片浏览与布局

- 支持瀑布流、网格和等高排列。当前列表超过 200 张时，三种布局都会自动启用虚拟滚动，只渲染可视区域附近的卡片。
- 瀑布流中，高宽比超过 2:1 的长图仅预览顶部，高度限制为卡片宽度的两倍；点击可在查看器中查看完整图片。
- 滚动加载与页码跳转，可调整缩略图大小。
- 缩略图可打开来源、显示图片 ID 与尺寸，也可直接[下载图片](#下载管理)。
- 支持夜间模式，并按登录用户的 Danbooru 黑名单过滤图片。

### 标签搜索与翻译

输入标签时显示补全建议，点击建议填入标签；搜索条件保留原文。中文模式下，翻译表在后台加载，无需等待即可进入瀑布流。加载完成后，搜索建议、查看器和原站左侧等位置的标签会自动补上可用的中文译文。

点击搜索框右侧的「排序」，可选择综合热门、最高评分、最多收藏或最新发布（移除排序）。排序直接使用框内的标签和筛选条件，无需先提交。清空搜索框后选择综合热门即可查看全站热门。切换排序从第 1 页开始，可用浏览器后退返回上一次搜索。

搜索单个标签后，点击搜索框左侧的「标签资料」查看简介、别名、关联标签和外部链接。作者账号按平台分组，点击面板右上角的链接可查看完整条目。支持搭配 `order:`、`rating:` 使用。脚本优先使用原页面已有的资料，切换搜索后点击才会请求。按 Esc 收起面板。

### 搜索历史与热门搜索

点击空搜索框查看历史和热门搜索，选择词条即可从第 1 页执行完整搜索。常用搜索可以固定，按住固定项右侧的拖动手柄可调整顺序；也可聚焦手柄后使用方向键。其他记录可直接删除。

<img src="docs/images/search-history-zh.png" alt="搜索历史、固定词条与热门搜索" width="600">

- 提交搜索、选择历史或热门搜索、通过查看器标签搜索时自动记录。空搜索、切换排序、使用个人收藏快捷入口、翻页及刷新不新增记录。
- 普通历史最多保留 20 条，最近使用的排在前面。点击图钉可固定；固定项置顶且不计入上限，取消固定后才能删除。删除立即生效，不提供撤销。
- 历史默认显示 8 条，可展开查看更多。设置中开启「隐藏热门搜索」后默认显示 16 条，并停止请求热门搜索。
- 历史保存在本地脚本存储中，不同步到 Danbooru 账号。

热门搜索来自 Danbooru 的 [Popular Searches](https://danbooru.donmai.us/explore/posts/searches)，最多显示 10 条，是搜索词排行，与图片的综合热门排序不同。当日无数据时尝试前一天（按 UTC 日期）；无数据或请求失败时隐藏该区域，不影响历史使用。

### 图片与视频查看

沉浸式查看器支持图片和视频预览、切换、缩放、收藏、下载，以及将当前图片的标签或上传者加入黑名单。收藏和修改黑名单需要登录 Danbooru。

在触屏上，单指左滑查看下一张，右滑查看上一张。轻拖后松手会回弹，快速短滑也能切换。原图模式下拖动可平移图片。滑动视频时请避开底部播放控件。

默认显示作者、角色和版权标签，更多标签可展开查看。按住 Alt 拖选标签原文或译文，松开后用 Ctrl+C 或 ⌘+C 复制。

![沉浸式图片查看器](docs/images/media-viewer.png)

## 安装与使用

[从 Greasy Fork 安装](https://greasyfork.org/scripts/585986)（由于成人内容，需要登录才能安装）

[从 Sleazy Fork 安装](https://sleazyfork.org/scripts/585986)（不需要登录）

[从 GitHub Release 安装](https://github.com/kano0222/danbooru-masonry/releases/latest/download/danbooru-masonry.user.js)

先在浏览器中安装用户脚本管理器（如 Tampermonkey），再通过上述任一入口安装脚本。首次安装后，「自动进入瀑布流」默认开启，打开或刷新 Danbooru 首页或帖子列表即可进入。若在设置中关闭此选项，可通过原站页面入口手动打开：桌面入口位于右上角，窄屏和触屏设备的入口位于页面顶部。

进入后点击工具栏的齿轮按钮打开设置，可调整布局、显示内容和查看器行为。

工具栏的语言按钮可即时切换中文 / English，并记住选择，默认使用中文。英文模式关闭原站标签、查看器和搜索中的中文译文，且启动时不加载中文翻译资源；切回中文后恢复。切换保留当前浏览位置，不改写搜索词、黑名单规则或自定义文件名模板。

遇到 Cloudflare 安全验证时，完成验证并等待原站重新载入即可。

## 使用说明

### 设置

普通选项修改后立即保存；黑名单规则和下载文件名模板需点击保存后生效。可按 Esc 关闭设置。

- 瀑布流
  - 自动进入瀑布流（默认开启）
  - 图片列表布局：瀑布流（默认）、网格、等高排列。原「虚拟瀑布流」设置自动沿用瀑布流。
  - 缩略图大小：小 / 中 / 大（默认大）
  - 卡片按钮大小：来源和下载按钮默认跟随卡片，也可单独选择特小、小、中、大或特大。
  - 显示 NSFW（默认开启）
  - 显示缩略图操作按钮（默认开启，关闭后仍可单独显示已下载标记）
  - 显示缩略图信息（默认关闭）
  - 显示瀑布流滚动条（默认开启）
- 搜索
  - 隐藏热门搜索（默认关闭）
- 详情页
  - 操作栏位置：顶部（默认）或底部
  - 使用滚轮切换图片（默认开启）
  - 加载原图（默认关闭）
  - 预加载后续 0–5 张静态图片（默认 2 张；0 表示关闭）
  - 标签点击行为：新标签页瀑布流搜索（默认）、当前页瀑布流搜索

设置截图为示例配置，默认值以上文为准。

<img src="docs/images/settings-panel-zh.png" alt="双栏分组的设置面板" width="720">

### 下载管理

如果安装过独立的测试版，建议先在测试版中导出下载记录，再停用测试版，避免两个脚本同时运行。可在正式版的「下载管理」中导入记录。

- **下载图片**　点击缩略图或查看器中的下载按钮。再次点击可取消单张图片的排队或下载（需支持中止）。绿色对勾表示已有下载记录，仍可再次下载。取消重试会隐藏失败图标，原有失败记录保留在「下载任务」中。
- **批量下载**　点击工具栏的「多选图片」，选好后点击「下载」逐个保存，或点 ▾ 选择「打包为 ZIP」。
- **恢复队列**　单张下载、重试失败项或逐个批量下载时意外刷新，可在同一标签页的「下载管理 → 下载任务」中[继续下载](docs/downloads.md#刷新后恢复队列)。
- **管理下载**　在「下载管理」中查看进度、重试失败任务、搜索或备份记录、更改保存位置。原件不可用时不会用预览图代替。

![下载管理演示：切换批量下载方式和动图格式、编辑文件名模板、查看任务与搜索记录](docs/images/download-settings-zh.png)

[下载指南](docs/downloads.md) · [ZIP 限制与重试](docs/downloads.md#打包为-zip) · [文件名模板](docs/downloads.md#文件名模板)

### 黑名单

登录 Danbooru 后，可在设置中添加、删除或批量编辑规则并保存到账号，也可从查看器将当前图片的标签或上传者加入黑名单。上传者指上传图片的账号，可能与作者不同。编辑规则时支持标签补全，删除规则后需点击保存才会生效。规则读取失败时，重新打开编辑窗口可重试。

瀑布流黑名单支持正负标签、`*` 通配符及 `rating`、`score`、`status`、`uploaderid` 元标签；其他规则仍会保存到 Danbooru，但不会在瀑布流中生效。

整页内容被过滤或无法显示时会暂停加载；继续向下滚动或切换页码可加载下一页。

## 支持范围与限制

脚本支持 `danbooru.donmai.us`、`safebooru.donmai.us`、`sonohara.donmai.us`、`hijiribe.donmai.us`、`shima.donmai.us` 的 HTTPS 首页及 `/posts*` 页面，以及 `http://localhost:3000`、`http://127.0.0.1:3000` 上的本地 Danbooru 实例。Sonohara 和 Hijiribe 当前会跳转到 Shima，已安装的本地加载器需同步更新匹配范围。其他镜像不能仅通过添加用户匹配启用，开发适配说明见[开发指南](https://github.com/kano0222/danbooru-masonry/blob/main/docs/development.md#关键运行流程)。

对适配器已支持但不在脚本默认匹配范围内的网址，还需加入 _用户匹配_（脚本编辑 → 设置 → 包括/排除 → 用户匹配 → 添加）。

<img src="docs/images/userscript-user-matches.png" alt="脚本管理器的用户匹配设置" width="600">

## 关于预览

[交互预览](https://kano0222.github.io/danbooru-masonry/)可体验搜索、布局、查看器、收藏和黑名单过滤。预览使用本地示例图片和模拟账号数据，不访问 Danbooru 账号或在线翻译服务。

设置、历史和黑名单保存在预览站点的浏览器存储中，收藏在刷新后重置。下载仅保存示例图片，来源按钮会打开原始来源。自行运行和构建预览见[开发指南](https://github.com/kano0222/danbooru-masonry/blob/main/docs/development.md#本地演示与静态产物)。

## 开发与计划

[开发指南](https://github.com/kano0222/danbooru-masonry/blob/main/docs/development.md)包含环境搭建、本地预览、项目结构、验证与发布流程。

计划改进：

- 搜索排序。

## 数据来源与致谢

- [asadahimeka/yandere-masonry](https://github.com/asadahimeka/yandere-masonry)：Danbooru Masonry 所基于的原始项目。
- [ffdkj-Danbooru_Tag-Chinese-English-Translation-Table](https://github.com/ffdkj/ffdkj-Danbooru_Tag-Chinese-English-Translation-Table)：提供中文标签翻译数据。

本项目在原始项目基础上简化并适配 Danbooru。翻译有误时，可通过[标签纠错页面](https://tagsuggest.zeabur.app)提交反馈。

## 许可

本项目采用 [MIT License](https://github.com/kano0222/danbooru-masonry/blob/main/LICENSE) 开源。预览图片归各自创作者所有，不属于本项目 MIT 许可范围；可通过预览中的来源按钮访问原始作品。

Copyright © 2026 kano0222

<img src="https://count.getloli.com/@danbooru-masonry?theme=moebooru" alt="Moe Counter">
