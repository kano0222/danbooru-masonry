# Danbooru Masonry — Enhanced Browsing and Tag Translation

Browse Danbooru with multiple image layouts, Chinese tag translations, search history, and an immersive image and video viewer.

[中文说明](https://github.com/kano0222/danbooru-masonry/blob/main/README.md) · [Interactive preview](https://kano0222.github.io/danbooru-masonry/)

![Danbooru Masonry: masonry image list and search toolbar](docs/images/masonry-layout.png)

## Features

### Browsing and Layouts

- Choose masonry, grid, or justified layouts. Once the current list exceeds 200 posts, all three layouts automatically use virtual scrolling to render only cards near the viewport.
- In masonry, images taller than 2:1 show a top-aligned preview capped at twice the card width. Click to view the full image in the viewer.
- Load posts as you scroll or jump to a page, with adjustable thumbnail sizes.
- Open sources and download files from thumbnails, with optional post IDs and dimensions.
- Thumbnails and the viewer share download status on the same page. Clicking again while a post is downloading won’t start a second download.
- Switch to dark mode and filter posts using your signed-in Danbooru account’s blacklist.

### Tag Search and Translation

Typing a tag shows autocomplete suggestions. Selecting one inserts the original tag into the query. In Chinese mode, the translation table loads in the background so you can enter masonry view immediately. Available translations appear automatically in suggestions, the viewer, and the original site’s left sidebar. The search bar includes Hot and personal favorites shortcuts.

After searching for a single tag, click **Tag details** to the left of the search field to see a summary, aliases, related tags and external links. Artist accounts are grouped by platform. The link at the top right opens the full entry. You can include `order:` and `rating:` filters. Details come from the original page when available and otherwise load on demand. Press Esc to close.

### Search History and Popular Searches

Click an empty search field to view history and popular searches. Select an entry to run its complete query from page 1. Pin searches you use often, then drag the handle on the right to reorder them, or focus the handle and use arrow keys. Delete ordinary entries you no longer need.

<img src="docs/images/search-history.png" alt="Search history, pinned queries, and popular searches" width="600">

- Submitting a search, selecting history or popular searches, or searching through viewer tags records the query. Empty searches, Hot and personal favorites shortcuts, page navigation, and refreshes do not add entries.
- Up to 20 ordinary entries are kept, with recently used queries first. Use the pin to keep an entry at the top without counting toward the limit. Unpin it before deleting it. Deletion is immediate and cannot be undone.
- History initially shows eight entries and can be expanded. Enabling “Hide popular searches” in Settings shows 16 entries by default and stops requesting popular searches.
- History is stored locally in userscript storage and does not sync to your Danbooru account.

Popular searches come from Danbooru's [Popular Searches](https://danbooru.donmai.us/explore/posts/searches), with up to 10 entries. They rank search queries, unlike Hot images. If today's data is empty, the previous day is tried using UTC dates. Missing data or a failed request hides this section without affecting history.

### Image and Video Viewer

The immersive viewer supports image and video previews, navigation, zooming, favorites, downloads, and adding tags or the uploader from the current post to the blacklist. Favorites and blacklist changes require a Danbooru login.

Artist, character, and copyright tags are shown by default, with more tags available on expansion.

![Immersive image viewer](docs/images/media-viewer.png)

## Installation and Usage

[Install from Greasy Fork](https://greasyfork.org/scripts/585986) (login is required because the script is marked as adult content)

[Install from Sleazy Fork](https://sleazyfork.org/scripts/585986) (login is not required)

[Install from GitHub Release](https://github.com/kano0222/danbooru-masonry/releases/latest/download/danbooru-masonry.user.js)

Install a userscript manager (such as Tampermonkey) in your browser, then install the script from one of the links above. Automatic entry is enabled by default on first installation. Open or refresh the Danbooru home page or post list to enter masonry mode. If you disable this option in Settings, use the entry button on the original page: at the upper right on desktop, or at the top of the page on narrow screens and touch devices.

Use the language button in the toolbar to switch between Chinese and English instantly. The choice is remembered, with Chinese as the default. English mode hides Chinese translations on the original site, in the viewer, and in search, and does not load the Chinese translation resource on startup. Switching back to Chinese restores translations. Your browsing position, queries, blacklist rules, and custom filename templates are preserved.

Once inside, click the gear button in the toolbar to adjust layouts, visible information, and viewer behavior.

If Cloudflare verification appears, complete it and wait for the original site to reload.

## Usage Guide

### Settings

General options save immediately; blacklist rules and download filename templates take effect after clicking Save. Press Esc to close Settings.

- Masonry
  - Automatically enter masonry mode (enabled by default)
  - Image list layout: masonry (default), grid, or justified. Saved virtual masonry preferences now use masonry.
  - Thumbnail size: small / medium / large (default: large)
  - Show NSFW (enabled by default)
  - Show thumbnail actions (enabled by default, independent of downloaded badges)
  - Show thumbnail information (disabled by default)
  - Show masonry scrollbar (enabled by default)
- Search
  - Hide popular searches (disabled by default)
- Viewer
  - Toolbar position: top (default) or bottom
  - Use the mouse wheel to navigate images (enabled by default)
  - Load original files (disabled by default)
  - Preload 0–5 following still images (default: 2; 0 disables preloading)
  - Tag click behavior: new-tab masonry (default) or current-tab masonry

The screenshot shows an example configuration; defaults are listed above.

<img src="docs/images/settings-panel.png" alt="Settings panel with two grouped columns" width="720">

### Batch ZIP Downloads

A green check mark on a thumbnail indicates a history entry, including in selection mode. Repeat downloads show a notice without an extra confirmation. In **Download settings**, turn off **Show downloaded badges** or enable **Skip downloaded images**. Skipping applies only to batches and is off by default. If every individual download is skipped, the selection stays intact and a notice shows the count without requesting folder access. A failed repeat download shows a failure icon and preserves the earlier history entry. When using a custom folder, the completion notice shows the folder name.

Hover over a thumbnail or focus its controls for single-image actions. In selection mode, click images to select them, use Shift to select a range or Ctrl / ⌘ + A for all loaded images. Use the main button to download individually by default. Set **Download settings → Batch format** to ZIP or use ▾ for a one-time choice. Edit the archive name or choose whether to include previously downloaded posts in the confirmation dialog. Files follow grid order and use your filename templates and ugoira format. Duplicate names receive numeric suffixes.

Browser downloads are limited to 256 MiB per ZIP. A custom folder supports streaming archives smaller than 4 GiB with up to 65,534 files. Split larger selections into batches. When packing locally converted GIF or MP4 files, each ugoira source is limited to 512 MiB. The converted output must fit the remaining ZIP space. Without transfer progress, the size check may need to wait for the entire file.

Cards and the viewer show queued, active and pending-save states. Failed transfers and conversions can be retried individually. Other files continue packing. Cancel the entire task before final saving. Only a successful save adds entries to history. A canceled or failed write may leave an empty file in a custom folder.

If saving the entire archive fails, choose **Retry ZIP** in Download tasks. The script fetches the files again using the original filenames and ugoira settings and saves to the current destination. Retry information is kept only for the latest archive on this page and is lost on reload.

### Download History

The same userscript in one browser profile shares post IDs, filenames, ZIP names and download badges across all four hosts, including Safebooru. History is independent of the signed-in account. Clearing it affects all four hosts and leaves saved files intact. Queues stay on the current page and folder permissions remain site-specific.

Open **Download manager → Download history** to search by post ID, filename, or ZIP name. The default is 50 records per page. Choose 20, 50, or 100 and the script remembers your preference. For multiple pages, use the buttons below the list or enter a page number and press Enter. Changing the search brings you back to the first page.

Click a post ID to preview it. Choose **Back to download history**, close the viewer, press Esc, or use the browser’s Back button to return to your search results and position. If the post cannot be retrieved, the list stays open and shows the reason. Ctrl/⌘-click or middle-click to open the post in a new tab.

Use the previous and next buttons, arrow keys, or wheel navigation (when enabled) to browse across pages in the current search order. The counter shows your position in the results. Closing the viewer takes you to the last post you viewed and briefly highlights it. If a post has been deleted, move in the same direction again to skip it.

New downloads appear immediately at the top of the first page. While you scroll down, browse later pages, or preview a post, the list keeps its order. Click the update notice or **First page** to refresh and return to the first page. Closing and reopening the download manager also applies pending updates. Returning from a preview preserves your browsing order.

### Download Settings

Open **Download manager** from the toolbar and select **Download settings** to choose a folder or restore the browser’s default location. You can also click **Change** next to the destination in **Download tasks**. The destination is locked during individual and batch downloads.

If the browser blocks the Downloads folder, try a dedicated subfolder inside it. Opening settings only checks permission. Click **Grant write access** if prompted. Canceling the picker keeps the previous location. If the browser cannot remember the folder, check the destination after refreshing. You can use the browser download folder when folder selection is unavailable.

Choose the Ugoira format on the same tab. ZIP and WebM download directly. Select MP4 to adjust the bitrate or GIF to adjust the quality.

### Download Filenames

Open **Download filename templates** from **Download manager → Download settings**. Select a source field and click a placeholder to insert it at the cursor or replace selected text. **Reset** restores one source, while **Reset all** restores all defaults. Click **Save** or press Ctrl / ⌘ + Enter to apply changes. Canceling or closing discards the draft.

Download filename templates support the following placeholders:

- `{original}`: original filename without extension
- `{artist}`: Danbooru artist tag
- `{username}`: username parsed from the source URL, falling back to the artist tag
- `{userid}`: user ID parsed from the source URL
- `{id}`: source work/post ID, falling back to the Danbooru ID
- `{postid}`: Danbooru ID

Templates use data from Danbooru and source URLs to generate filenames. Click **Save** after editing or restoring defaults.

For example, `{artist}_{postid}` combines the artist tag and Danbooru post ID. The file extension is added automatically.

### Blacklist

Sign in to Danbooru to add, remove, or batch-edit rules in Settings and save them to your account. You can also blacklist tags or the uploader of the current post through the viewer. The uploader is the account that uploaded the image and may differ from the artist. Rule editing supports tag autocomplete, and rule removals take effect after clicking Save. If rules fail to load, reopen the editor to retry.

Masonry blacklist filtering supports positive and negative tags, `*` wildcards, and `rating`, `score`, `status`, and `uploaderid` metatags; other rules are saved to Danbooru but do not apply in masonry mode.

Loading pauses when an entire page is filtered out or cannot be displayed. Scroll down again or change the page number to load the next page.

## Supported Sites and Limitations

The script supports the HTTPS home and `/posts*` pages on `danbooru.donmai.us`, `safebooru.donmai.us`, `sonohara.donmai.us`, and `hijiribe.donmai.us`, plus local Danbooru instances at `http://localhost:3000` and `http://127.0.0.1:3000`. Adding user matches alone cannot enable other mirrors. See the [development guide (Chinese)](https://github.com/kano0222/danbooru-masonry/blob/main/docs/development.md#关键运行流程) for adapter details.

For URLs supported by the adapter but absent from the default script matches, also add the URL to _User matches_: script editor - Settings - Includes/Excludes - User matches - Add.

<img src="docs/images/userscript-user-matches.png" alt="User matches in the script manager" width="600">

## About the Preview

Try search, layouts, the viewer, favorites, and blacklist filtering in the [interactive preview](https://kano0222.github.io/danbooru-masonry/). It uses local sample images and simulated account data without accessing a Danbooru account or the online translation service.

Settings, history, and blacklist rules use the preview site's browser storage; favorites reset on reload. Downloads save sample images, while source buttons open their original sources. To run or build the preview yourself, see the [development guide (Chinese)](https://github.com/kano0222/danbooru-masonry/blob/main/docs/development.md#本地演示与静态产物).

## Development and Plans

The [development guide (Chinese)](https://github.com/kano0222/danbooru-masonry/blob/main/docs/development.md) covers setup, local preview, project structure, validation, and the release process.

Planned improvements:

- Search sorting.

## Data Sources and Credits

- [asadahimeka/yandere-masonry](https://github.com/asadahimeka/yandere-masonry), the original project on which Danbooru Masonry is based.
- [ffdkj-Danbooru_Tag-Chinese-English-Translation-Table](https://github.com/ffdkj/ffdkj-Danbooru_Tag-Chinese-English-Translation-Table), for providing the Chinese tag translations.

This project simplifies and adapts the original project for Danbooru. Report translation errors through the [tag correction page](https://tagsuggest.zeabur.app).

## License

This project is open source under the [MIT License](https://github.com/kano0222/danbooru-masonry/blob/main/LICENSE). Preview images remain the property of their creators and are not covered by the project's MIT license; the preview's source buttons link to the original posts.

Copyright © 2026 kano0222

<img src="https://count.getloli.com/@danbooru-masonry?theme=moebooru" alt="Moe Counter">
