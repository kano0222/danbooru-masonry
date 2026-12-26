import { escapeAttr, escapeHtml } from '../utils/escape';

export type Language = 'zh-CN' | 'en';
const STORAGE_KEY = 'danbooru-masonry.language';
let language: Language = 'zh-CN';

export function getLanguage(): Language { return language; }

export function initializeLanguage(): void {
  let stored: unknown;
  try { stored = GM_getValue(STORAGE_KEY); } catch { /* Use Chinese when storage is unavailable. */ }
  language = stored === 'en' ? 'en' : 'zh-CN';
}

export function setLanguage(value: Language): void {
  language = value;
  try { GM_setValue(STORAGE_KEY, value); } catch { /* Keep the choice for this session. */ }
}

// Source messages are keys; only explicitly bound UI copy is localized.
export const english: Record<string, string> = {
  '尚无规则': 'No rules yet',
  '删除规则 {value}': 'Remove rule {value}',
  '退出瀑布流': 'Exit masonry',
  '页码': 'Page',
  '总页数': 'Total pages',
  '搜索标签': 'Search tags',
  '清空搜索': 'Clear search',
  '别名': 'Aliases',
  '关联标签': 'Related tags',
  '外部链接': 'External links',
  '作者账号': 'Artist accounts',
  '标签资料': 'Tag details',
  '暂无标签资料': 'No tag details available',
  '资料加载失败，重新打开可重试': 'Could not load details. Reopen to retry.',
  '查看完整 Wiki': 'View full wiki',
  '查看作者条目': 'View artist entry',
  '已停用': 'Inactive',
  '搜索': 'Search',
  '热门': 'Hot',
  '我的收藏': 'My favorites',
  '登录后可查看收藏': 'Sign in to view favorites',
  '已加载 {count} 张 / 加载中...': '{count} posts loaded / Loading...',
  '已加载 {count} 张': '{count} posts loaded',
  '设置': 'Settings',
  '正在加载瀑布流': 'Loading masonry',
  '瀑布流滚动位置': 'Masonry scroll position',
  '回到顶部': 'Back to top',
  '关闭设置': 'Close settings',
  '瀑布流': 'Masonry',
  '自动进入瀑布流': 'Enter masonry automatically',
  '打开原站图片列表页时自动使用瀑布流浏览': 'Use masonry when opening a post list on the original site',
  '图片列表布局': 'Post layout',
  '选择图片列表的排列方式': 'Choose how posts are arranged',
  '缩略图大小': 'Thumbnail size',
  '调整卡片宽度，等高排列时调整行高': 'Adjust card width, or row height in justified layout',
  '显示 NSFW': 'Show NSFW',
  '包含敏感、限制级内容': 'Include sensitive and explicit content',
  '显示缩略图操作按钮': 'Show thumbnail actions',
  '在图片卡片上显示收藏和下载按钮': 'Show favorite and download buttons on cards',
  '显示缩略图信息': 'Show thumbnail details',
  '在图片卡片上显示作品信息': 'Show post details on cards',
  '显示瀑布流滚动条': 'Show masonry scrollbar',
  '在页面右侧显示滚动条': 'Show a scrollbar on the right',
  '隐藏热门搜索': 'Hide popular searches',
  '隐藏后搜索历史默认显示 16 条': 'Show 16 history entries by default when hidden',
  '详情页': 'Viewer',
  '使用滚轮切换图片': 'Navigate with the mouse wheel',
  '在详情查看器中滚动切换上一张或下一张': 'Scroll to the previous or next post in the viewer',
  '加载原图': 'Load original images',
  '打开详情页时直接加载高质量原图': 'Load the full quality original when opening the viewer',
  '预加载数量': 'Preload count',
  '提前加载后续图片；设为 0 可关闭': 'Preload upcoming images; set to 0 to disable',
  '0（关闭）': '0 (off)',
  '标签点击行为': 'Tag click behavior',
  '选择点击详情标签后的搜索方式': 'Choose where viewer tags open a search',
  '当前页瀑布流搜索': 'Search in this tab',
  '新标签页瀑布流搜索': 'Search in a new tab',
  '其他': 'Other',
  'Danbooru 黑名单规则': 'Danbooru blacklist rules',
  '编辑用于过滤图片的原站规则': 'Edit the site rules used to filter posts',
  '下载文件名模板': 'Download filename templates',
  '按图片来源自定义下载文件名': 'Customize filenames by post source',
  '打开 GitHub 仓库': 'Open GitHub repository',
  '关闭Danbooru 黑名单规则': 'Close Danbooru blacklist rules',
  '添加单个标签或多个标签组合规则': 'Add a tag or a rule combining multiple tags',
  '添加规则': 'Add rule',
  '未能读取黑名单规则': 'Could not load blacklist rules',
  '批量编辑': 'Batch edit',
  '未能读取黑名单，请关闭此窗口后重新打开以重试': 'Could not load the blacklist. Close and reopen this dialog to retry',
  '登录 Danbooru 后可修改': 'Sign in to Danbooru to edit',
  '取消': 'Cancel',
  '保存': 'Save',
  '关闭下载文件名模板': 'Close download filename templates',
  '原文件名，不含后缀': 'Original filename without the extension',
  'Danbooru 作者标签': 'Danbooru artist tag',
  '来源 URL 可解析到的用户名，缺失时回退到作者标签': 'Username from the source URL, falling back to the artist tag',
  '来源 URL 可解析到的用户 ID': 'User ID from the source URL',
  '来源作品 ID，缺失时回退到 Danbooru ID': 'Source post ID, falling back to the Danbooru ID',
  '关闭窗口或取消会放弃未保存修改。': 'Closing or canceling discards unsaved changes.',
  '恢复默认': 'Restore defaults',
  '图片标签': 'Post tags',
  '显示标签': 'Show tags',
  '隐藏标签': 'Hide tags',
  '图片操作': 'Post actions',
  '来源': 'Source',
  '收藏': 'Favorite',
  '加入黑名单': 'Add to blacklist',
  '查看大图': 'Zoom image',
  '详情': 'Post details',
  '下载原图': 'Download original',
  '关闭': 'Close',
  '上一张': 'Previous post',
  '下一张': 'Next post',
  '正在加载图片': 'Loading image',
  '加载失败': 'Failed to load',
  '关闭加入黑名单': 'Close blacklist selection',
  '选择要屏蔽的标签或上传者。确认后保存到 Danbooru 账号，匹配图片将从当前瀑布流中隐藏。上传者是上传图片的账号，可能与作者不同。': 'Select tags or the uploader to block. Confirming saves the rules to your Danbooru account and hides matching posts from this masonry view. The uploader is the account that uploaded the image and may differ from the artist.',
  '当前图片标签与上传者': 'Current post tags and uploader',
  '确认加入': 'Confirm',
  '确认加入（{count}）': 'Confirm ({count})',
  '瀑布流模式': 'Masonry mode',
  '加载中...': 'Loading...',
  '启动失败，点击重试': 'Failed to start. Click to retry',
  '尚未保存': 'Unsaved changes',
  '已经到底了，没有更多图片。': 'No more posts.',
  '没有找到符合条件的图片。': 'No matching posts found.',
  '本页内容已被过滤或无法显示，可继续向下滚动加载下一页，或切换页码。': 'Posts on this page were filtered or cannot be displayed. Scroll down to load the next page, or choose another page.',
  ' 升级账号': ' Upgrade account',
  '黑名单正在保存，请稍后重试': 'The blacklist is being saved. Please try again shortly',
  '所选规则已在黑名单中': 'The selected rules are already blacklisted',
  '已将 {count} 条规则加入黑名单': 'Added {count} rules to the blacklist',
  '保存中...': 'Saving...',
  '已保存': 'Saved',
  '网络连接失败，请检查网络后重新保存。': 'Network connection failed. Check your connection and save again.',
  '保存失败，请稍后重试。': 'Save failed. Please try again later.',
  '草稿已恢复默认，保存后生效': 'Draft reset to defaults. Save to apply',
  '示例:{value}': 'Example: {value}',
  '模板不能为空': 'The template cannot be empty',
  '规则已存在': 'Rule already exists',
  '请输入规则': 'Enter a rule',
  '操作栏位置': 'Toolbar position',
  '选择底部时，上下翻转详情布局': 'Flip the viewer layout when the toolbar is at the bottom',
  '顶部': 'Top',
  '底部': 'Bottom',
  '切换到浅色模式': 'Switch to light mode',
  '切换到深色模式': 'Switch to dark mode',
  '正在加载标签联想…': 'Loading tag suggestions…',
  '没有匹配的标签': 'No matching tags',
  '标签联想暂时不可用': 'Tag suggestions are temporarily unavailable',
  '搜索历史': 'Search history',
  '取消固定': 'Unpin',
  '固定': 'Pin',
  '取消固定：{value}': 'Unpin: {value}',
  '固定：{value}': 'Pin: {value}',
  '调整固定顺序：{value}': 'Reorder pinned search: {value}',
  '按住拖动排序，或用方向键调整': 'Drag to reorder, or use arrow keys',
  '删除搜索：{value}': 'Remove search: {value}',
  '删除': 'Remove',
  '尚无搜索历史': 'No search history yet',
  '收起': 'Show less',
  '展开更多': 'Show more',
  '热门搜索': 'Popular searches',
  '{count} 次搜索': '{count} searches',
  '打开来源': 'Open source',
  '来源 {value}': 'Source {value}',
  '取消收藏中...': 'Removing favorite...',
  '收藏中...': 'Adding favorite...',
  '网络连接失败，请检查网络后重试。': 'Network connection failed. Check your connection and try again.',
  '请稍后重试。': 'Please try again later.',
  '下载失败': 'Download failed',
  '下载超时，请稍后重试。': 'Download timed out. Please try again later.',
  '退出原图模式': 'Exit original image mode',
  '取消收藏': 'Unfavorite',
  '作者': 'Artist',
  '版权': 'Copyright',
  '角色': 'Character',
  '上传者 ID：{value}': 'Uploader ID: {value}',
  '网格': 'Grid',
  '等高排列': 'Justified',
  '小': 'Small',
  '中': 'Medium',
  '大': 'Large',
  '未检测到登录状态': 'Not signed in',
  '未能读取当前账号的黑名单规则': 'Could not load the current account blacklist',
  'HTTP {value}: 黑名单保存失败': 'HTTP {value}: Could not save the blacklist',
  '搜索失败：当前账号每次最多搜索 {count} 个标签。请减少标签数量，或升级账号以搜索更多标签。': 'Search failed: your account can search at most {count} tags at once. Use fewer tags, or upgrade your account.',
  '搜索失败：搜索标签数量超过当前账号上限。请减少标签数量，或升级账号以搜索更多标签。': 'Search failed: too many tags for your account. Use fewer tags, or upgrade your account.',
  '网站未返回有效数据，可能需要登录或完成验证。请打开原站检查后重试。': 'The site returned invalid data. Open the original site to sign in or complete verification, then try again.',
  '搜索超时，请简化搜索条件后重试。': 'Search timed out. Simplify your query and try again.',
  '搜索参数无法解析，请检查标签和搜索语法。': 'Could not parse the query. Check your tags and search syntax.',
  '身份验证失败，请在 Danbooru 登录后重试。': 'Authentication failed. Sign in to Danbooru and try again.',
  '访问被拒绝，请检查账号权限或在原站完成验证。': 'Access denied. Check account permissions or complete verification on the original site.',
  '请求的内容不存在。': 'The requested content does not exist.',
  '页码超过可访问范围，请返回较前的页码或缩小搜索范围。': 'Page out of range. Go to an earlier page or narrow your search.',
  '搜索条件无效，请检查标签、括号和搜索语法。': 'Invalid query. Check your tags, parentheses, and search syntax.',
  '搜索参数无效，请检查搜索条件。': 'Invalid search parameters. Check your query.',
  '请求过于频繁，请稍等一分钟后重试。': 'Too many requests. Wait a minute and try again.',
  '服务器处理失败，请稍后重试；也可尝试简化搜索条件。': 'The server could not process the request. Try again later or simplify your query.',
  '服务器暂时无法响应，请稍后重试。': 'The server is temporarily unavailable. Please try again later.',
  '服务暂时不可用，请稍后重试。': 'Service temporarily unavailable. Please try again later.',
  '服务器响应超时，请稍后重试。': 'The server timed out. Please try again later.',
  '请求失败，请稍后重试。': 'Request failed. Please try again later.',
  '网站返回的数据格式无效，请稍后重试。': 'The site returned an invalid data format. Please try again later.',
  '登录已失效或权限不足，请刷新原站并确认登录后重试。': 'Your session has expired or you lack permission. Refresh the original site and sign in, then try again.',
  '图片不存在或已被删除。': 'The post does not exist or has been deleted.',
  '操作过于频繁，请稍等一分钟后重试。': 'Too many actions. Wait a minute and try again.',
  '服务器未能完成收藏操作，请稍后重试。（HTTP {value}）': 'The server could not update favorites. Try again later. (HTTP {value})',
  '请求失败（HTTP {status}，{value}）': 'Request failed (HTTP {status}, {value})',
  '切换语言': 'Switch language',
  '原文件名': 'original_filename',
  '作者名称': 'artist_name',
  '用户名': 'username',
  '演示': 'Demo',
  '演示预览': 'Preview',
  '当前为演示预览': 'This is a demo preview',
  '模拟已登录状态；标签、评分与分级为演示数据，操作仅影响本地预览。': 'Simulated signed-in account. Tags, scores, and ratings are sample data; actions only affect this local preview.',
  '读取下载记录或保存位置超时，请重试。': 'Reading the download history or destination timed out. Please try again.',
  '文件已保存，但下载历史未能写入：IndexedDB 写入超时': 'The file was saved, but writing the download history to IndexedDB timed out.',
  '下载失败：服务器返回了空文件。': 'Download failed. The server returned an empty file.',
  '下载失败：服务器返回的不是媒体文件。': 'Download failed. The server returned invalid media.',
  '下载管理': 'Download manager',
  '下载中 · {count}': 'Downloading · {count}',
  '下载任务': 'Download tasks',
  '下载设置': 'Download settings',
  '修改保存位置': 'Change download location',
  '修改': 'Change',
  '进行中 {active} · 等待 {waiting}': 'Active {active} · Queued {waiting}',
  '等待下载': 'Queued',
  '队列当前项': 'Batch',
  '正在取消…': 'Canceling…',
  '请在浏览器下载列表中取消': 'Cancel in your browser’s downloads list',
  '取消下载 #{id}': 'Cancel download #{id}',
  '另有 {count} 个任务': '{count} more',
  '点击图标查看下载管理': 'Click the icon to manage downloads',
  '已处理 {done}/{total}': 'Processed {done}/{total}',
  '下载管理功能': 'Download manager sections',
  '默认保存到浏览器下载目录，也可选择本地文件夹。': 'Saves to your browser download folder by default, or choose a local folder.',
  '忽略': 'Dismiss',
  '忽略下载失败': 'Dismiss failed download',
  '未找到该图片，可能已被删除。': 'Could not find this image. It may have been deleted.',
  '下载管理，{count} 张下载失败': 'Download manager · Failed downloads: {count}',
  '下载失败，点击重试': 'Download failed. Click to retry',
  '重试': 'Retry',
  '没有可重试的下载失败。': 'There is no failed download to retry.',
  '仅保留本页的失败记录。超时后，请先检查文件是否已保存。': 'This list resets on page reload. After a timeout, check whether the file was saved before retrying.',
  '关闭下载管理': 'Close download manager',
  '保存位置': 'Save location',
  '选择文件夹': 'Choose folder',
  '使用浏览器下载目录': 'Use browser download folder',
  '批量下载': 'Batch download',
  '已加载范围包含当前搜索中已显示的图片。已下载的图片会自动跳过。': 'The loaded scope includes posts shown in the current search. Downloaded posts are skipped automatically.',
  '下载已选': 'Download selected',
  '已下载 {saved} · 进行中 {running}': 'Saved {saved} · Active {running}',
  '已选 {total} 张 · 已下载 {saved} · 进行中 {running} · 等待 {queued} · 新增 {pending}': 'Selected {total} · Saved {saved} · Active {running} · Queued {queued} · New {pending}',
  '已加载 {total} 张 · 已下载 {saved} · 进行中 {running} · 等待 {queued} · 新增 {pending}': 'Loaded {total} · Saved {saved} · Active {running} · Queued {queued} · New {pending}',
  '下载 {count} 张': 'Download {count}',
  '下载已选（{count}）': 'Download selected ({count})',
  '下载已加载（{count}）': 'Download loaded ({count})',
  '准备中…': 'Preparing…',
  '队列运行中': 'Queue busy',
  '等待文件夹授权…': 'Waiting for folder permission…',
  '没有需要新增下载的文件。': 'No new files to download.',
  '浏览器可能要求重新授权。若无法选择系统下载目录，请在其中新建一个子文件夹。': 'Your browser may ask for permission again. If you cannot select Downloads, create a subfolder inside it.',
  '仅下载当前搜索中已加载的可用文件，自动跳过已下载和进行中的任务。': 'Only available files loaded in this search are included. Saved and active downloads are skipped.',
  '下载已加载的图片？': 'Download loaded posts?',
  '可下载总数': 'Eligible posts',
  '预计新增下载': 'New downloads',
  '开始下载': 'Start download',
  '开始前可能需要授权写入此文件夹。': 'You may need to allow write access to this folder.',
  '浏览器可能会询问是否允许下载多个文件。': 'Your browser may ask you to allow multiple downloads.',
  '多选图片': 'Select images',
  '反选': 'Invert',
  '预览': 'Preview',
  '预览（Alt + 点击图片）': 'Preview (Alt-click the image)',
  '全选已加载（Ctrl / ⌘ + A）': 'Select all loaded (Ctrl / ⌘ + A)',
  '反选已加载（I）': 'Invert selection (I)',
  '多选时按住 Shift 点击可连续选择或取消。Ctrl / ⌘ + A 全选，I 反选，Esc 退出。按住 Alt 点击图片，或聚焦勾选框后按 Enter 即可预览。': 'Shift-click to select or clear a range. Ctrl / ⌘ + A selects all, I inverts the selection, and Esc exits. Alt-click an image or press Enter on a checkbox to preview.',
  '已选 {count} 张': '{count} selected',
  '全选': 'Select all',
  '清空': 'Clear',
  '下载已加载': 'Download loaded',
  '停止队列': 'Stop queue',
  '下载进度': 'Download progress',
  '下载记录': 'Download history',
  '导出记录': 'Export records',
  '导入记录': 'Import records',
  '清空记录': 'Clear records',
  '搜索下载记录': 'Search download history',
  '图片 ID 或文件名': 'Post ID or filename',
  '显示更多': 'Show more',
  '浏览器默认下载目录': 'Browser download folder',
  '已下载': 'Downloaded',
  '已下载，点击重新下载': 'Downloaded. Click to download again',
  '下载中...': 'Downloading...',
  '正在下载': 'Downloading',
  '正在下载 {details}': 'Downloading {details}',
  '等待授权…': 'Waiting for permission…',
  '解析动图…': 'Reading animation…',
  '转换 {details}': 'Converting {details}',
  '封装 {format}…': 'Finalizing {format}…',
  '保存中…': 'Saving…',
  'MP4 编码长时间无进展，请重试。': 'MP4 encoding stalled. Please try again.',
  '队列已结束': 'Queue finished',
  '跳过': 'Skipped',
  '失败': 'Failed',
  '已取消': 'Canceled',
  '尚无下载任务': 'No download tasks yet',
  '暂无下载记录': 'No download history yet',
  '清空下载记录？已保存的文件会保留。': 'Clear download history? Saved files are kept.',
  '已选择 {count} 张 / 已加载 {total} 张': 'Selected {count} / {total} loaded',
  '共 {total} 条记录，匹配 {matched} 条': '{matched} of {total} records',
  '当前浏览器无法使用 IndexedDB，下载历史将无法保存。': 'IndexedDB is unavailable in this browser; download history cannot be saved.',
  '下载历史数据库被其他标签页占用，请关闭其他页面后重试。': 'The download history database is in use by another tab. Close other pages and try again.',
  '帖子缺少 ID，无法下载。': 'The post has no ID and cannot be downloaded.',
  '已有一个批量下载任务正在进行。': 'A batch download is already running.',
  '当前浏览器不支持选择本地文件夹（需要 File System Access API）。': 'This browser cannot choose a local folder (File System Access API required).',
  '选择下载文件夹失败：目录句柄无效。': 'Could not choose the download folder: the directory handle is invalid.',
  '尚未选择下载文件夹，请先选择本地文件夹。': 'No download folder selected. Choose a local folder first.',
  '该帖子没有可下载的文件地址。': 'This post has no downloadable file URL.',
  '当前脚本管理器不支持获取文件内容（缺少 GM_xmlhttpRequest）。': 'This userscript manager cannot fetch file contents (GM_xmlhttpRequest missing).',
  '下载失败：服务器没有返回文件内容。': 'Download failed: the server returned no file content.',
  '下载失败：网络错误。': 'Download failed: network error.',
  '当前脚本管理器不支持 GM_download。': 'This userscript manager does not support GM_download.',
  '下载失败，请稍后重试。': 'Download failed. Please try again later.',
  '未获得文件夹写入权限，请重新选择下载文件夹。': 'No permission to write to the folder. Choose the download folder again.',
  '无法为文件生成不重复的名称。': 'Could not generate a unique filename.',
  '下载已取消。': 'Download canceled.',
  '导入失败：文件不是有效的 JSON。': 'Import failed: the file is not valid JSON.',
  '导入失败：文件格式无效，应为下载记录数组。': 'Import failed: invalid file format; expected an array of download records.',
  '下载失败：服务器返回 HTTP {status}。': 'Download failed: the server returned HTTP {status}.',
  '选择下载文件夹失败：{detail}': 'Could not choose the download folder: {detail}',
  '写入文件失败：{detail}': 'Failed to write the file: {detail}',
  '文件已保存，但下载历史未能写入：{detail}': 'The file was saved, but download history could not be written: {detail}',
  '未能获得文件夹写入权限：{detail}': 'Could not get folder write permission: {detail}',
  '下载历史无法保存到浏览器 IndexedDB：{detail}': 'Download history cannot be saved to browser IndexedDB: {detail}',
  '清空下载历史失败：{detail}': 'Could not clear download history: {detail}',
  '导入的下载历史未能写入：{detail}': 'Imported download history could not be written: {detail}',
  '导入失败：第 {index} 条记录缺少必要字段。': 'Import failed: record {index} is missing required fields.',
  '下载失败：{detail}': 'Download failed: {detail}',
  '动图下载': 'Ugoira downloads',
  'WebM（站点视频，推荐）': 'WebM (site video, recommended)',
  '该动图没有可用的 WebM 视频，请选择其他格式。': 'No WebM video is available for this animation. Choose another format.',
  '动图帧清单与 ZIP 中的图片不匹配。': 'The frame list does not match the images in the ZIP.',
  '动图格式': 'Ugoira format',
  '仅适用于 Ugoira 动图': 'Applies only to Ugoira animations',
  'ZIP（原始文件）': 'ZIP (original file)',
  'MP4 码率（Mbps）': 'MP4 bitrate (Mbps)',
  'GIF 质量': 'GIF quality',
  '数值越低颜色越好，但处理速度显著减慢（1-20）': 'Lower values produce better colors but slow processing down (1–20)',
  'ZIP 和 WebM 直接从站点下载。MP4 和 GIF 由浏览器在本地转换。': 'ZIP and WebM download directly from the site. MP4 and GIF are converted locally in your browser.',
  '动图转换失败：{detail}': 'Ugoira conversion failed: {detail}',
  '该动图缺少帧延迟信息，无法转换。': 'This animation has no frame delay data and cannot be converted.',
  '无法读取动图帧信息：{detail}': 'Could not read ugoira frame data: {detail}',
  '无法读取动图 ZIP：找不到目录结尾。': 'Could not read the ugoira ZIP: end of directory not found.',
  '无法读取动图 ZIP：目录记录无效。': 'Could not read the ugoira ZIP: invalid directory record.',
  '无法读取动图 ZIP：本地文件头无效。': 'Could not read the ugoira ZIP: invalid local header.',
  '无法读取动图 ZIP：不支持的压缩方式 {detail}。': 'Could not read the ugoira ZIP: unsupported compression method {detail}.',
  '动图帧数量不一致：ZIP 中有 {actual} 帧，帧信息有 {expected} 帧。': 'Frame count mismatch: ZIP has {actual} frames, frame data has {expected}.',
  '当前浏览器不支持 WebCodecs，无法转换 MP4。': 'This browser does not support WebCodecs and cannot encode MP4.',
  '不支持的动图格式。': 'Unsupported ugoira format.',
  '未选择动图转换格式。': 'No ugoira conversion format selected.',
  '动图转换已取消。': 'Ugoira conversion canceled.',
  '选择图片': 'Select posts',
  '全选已加载': 'Select all loaded',
  '取消选择': 'Clear selection',
  '选择这张图片': 'Select this post',
  '退出多选': 'Exit selection',
  '正在停止': 'Stopping',
  '取值 1-99，默认 20': '1–99, default 20',
};

const patterns = Object.entries(english).filter(([key]) => key.includes('{')).map(([key, value]) => {
  const names: string[] = [];
  const expression = key.split(/(\{\w+\})/).map((part) => {
    if (/^\{\w+\}$/.test(part)) { names.push(part); return '([\\s\\S]*?)'; }
    return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('');
  return { expression: new RegExp(`^${expression}$`), names, value };
});

export function t(source: string): string {
  if (language !== 'en') return source;
  if (Object.hasOwn(english, source)) return english[source];
  // Composed errors retain server-provided details verbatim.
  for (const [prefix, translated] of [['加载失败：', 'Failed to load: '], ['收藏操作失败：', 'Could not update favorites: ']]) {
    if (source.startsWith(prefix)) return translated + t(source.slice(prefix.length));
  }
  const separator = ' 服务器说明：';
  const serverSeparator = source.indexOf(separator);
  if (serverSeparator >= 0) return t(source.slice(0, serverSeparator)) + ' Server message: ' + source.slice(serverSeparator + separator.length);
  for (const { expression, names, value } of patterns) {
    const match = expression.exec(source);
    if (match) return value.replace(/\{\w+\}/g, (name) => match[names.indexOf(name) + 1]);
  }
  const http = source.match(/^(.*)（HTTP (\d+)）$/s);
  if (http) return `${t(http[1])} (HTTP ${http[2]})`;
  return source;
}

export function localizeText(element: HTMLElement, source: string): void {
  element.dataset.i18n = source;
  element.textContent = t(source);
}

export function localizeAttribute(element: HTMLElement, attribute: string, source: string): void {
  element.setAttribute(`data-i18n-${attribute}`, source);
  element.setAttribute(attribute, t(source));
}

export function textMarkup(source: string): string {
  return `<span data-i18n="${escapeAttr(source)}">${escapeHtml(t(source))}</span>`;
}

export function attributeMarkup(attribute: string, source: string): string {
  return `data-i18n-${attribute}="${escapeAttr(source)}" ${attribute}="${escapeAttr(t(source))}"`;
}

export function refreshLocalizedDom(root: HTMLElement): void {
  const elements = [root, ...root.querySelectorAll<HTMLElement>(
    '[data-i18n], [data-i18n-aria-label], [data-i18n-title], [data-i18n-placeholder], [data-i18n-data-dmh-tooltip]',
  )];
  for (const element of elements) {
    if (element.dataset.i18n !== undefined) {
      // Keep child controls such as an upgrade link when updating a status message.
      const text = t(element.dataset.i18n);
      const first = element.firstChild;
      if (first?.nodeType === 3) first.textContent = text;
      else element.textContent = text;
    }
    for (const attribute of ['aria-label', 'title', 'placeholder', 'data-dmh-tooltip']) {
      const source = element.getAttribute(`data-i18n-${attribute}`);
      if (source !== null) element.setAttribute(attribute, t(source));
    }
  }
  root.lang = language;
}
