# Download Guide

[Back to README](../README.en.md#download-manager) · [中文](downloads.md)

Open **Download manager** in the toolbar. Its three tabs are **Download tasks**, **Download history**, and **Download settings**. Use **Download tasks** to check progress, cancel tasks, or retry failures.

Click the download button again on a thumbnail or in the viewer to remove that image from the queue or cancel its download. Other images continue downloading. When cancellation is available, hovering or focusing the button with the keyboard shows a red × inside the progress ring. You can’t cancel during the final save. If your userscript manager can’t abort the request, use the browser’s downloads list. Cancel ZIP jobs as a whole in **Download tasks**.

![Offline demo of download settings, filename templates, task progress, and history search](images/download-settings-en.png)

## Single and batch downloads

Hover over a thumbnail or focus its controls with the keyboard to download one image. The viewer and thumbnail share progress. Clicking again on the same page won’t start a duplicate transfer.

Choose **Select images** in the toolbar and click images to select them. Files download individually by default. Use ▾ next to the download button for a one-time choice, or change the default in **Download settings → Batch format**.

| Selection action | Shortcut |
| --- | --- |
| Select or clear a range | Shift-click |
| Select all loaded images | Ctrl + A or ⌘ + A |
| Invert selection | I |
| Preview | Alt-click or press Enter on a focused checkbox |
| Exit selection mode | Esc |

If a single file finishes transferring and the userscript manager reports an interruption without a reason, the script treats it as a canceled save and adds no history entry. If you didn’t cancel and the file is missing, check your browser’s downloads list.

A green check means the post is in your history. It stays visible in selection mode. Turn off **Show downloaded badges** in **Download settings** to hide it. Repeat downloads show a notice without asking for confirmation. If a retry fails, the failure icon appears and the earlier record stays intact. Canceling a retry hides the failure icon on the image. You can still retry or dismiss the original failure in **Download tasks**.

**Skip downloaded images** is off by default and applies only to batches. If every file in an individual-download batch is skipped, the selection stays active and a notice shows the count. No folder permission is requested.

## Resume after a refresh

If you refresh the tab while saving single images, retrying a failed download or saving a batch as individual files, reopen masonry view in that tab. A blue dot on **Download manager** means you can resume your previous downloads. Open **Download tasks**, check the destination, then choose **Resume downloads** or **Dismiss**. Nothing downloads automatically.

- Individual-file batches resume in order, including the file that was in progress. Single-image downloads resume together, and each can still be canceled on its own. Files with a new download record since the download started are skipped. If every image in one pending group already has a newer download record or is downloading, that group is cleared and later tasks continue; preparation failures keep the records for retry. If the browser saved a file without notifying the script, it may download again.
- Each task keeps the filename templates, animation settings and skip preference it started with. Downloads started after a refresh are recorded separately and do not overwrite pending tasks; dismissing old tasks does not clear new downloads still in progress. The script may need to load posts again or request folder access. You can retry if preparation fails.
- The current tab’s site session stores post IDs, progress and settings, plus previous filenames and download times to identify repeat downloads. Canceling, dismissing or finishing downloads clears the corresponding entries. Recovery is not guaranteed after closing the tab, navigating away or disabling session storage. ZIP archives are excluded.

## ZIP archives

Choose **Download as ZIP** to edit the archive name and the **Include downloaded posts** option. Files follow grid order and use your filename templates and animation format. Duplicate names receive numeric suffixes.

| Destination | Limit per ZIP |
| --- | --- |
| Browser download folder | Up to 256 MiB |
| Custom folder | Under 4 GiB and up to 65,534 files |

Split larger selections into batches. For GIF or MP4 conversion during packing, each Ugoira source must be at most 512 MiB. The output must fit the remaining ZIP space. If the userscript manager provides no transfer progress, the size check may have to wait until the file finishes downloading.

- **Cancel** before the final save. Posts enter history only when the archive is saved successfully. A canceled or failed write may leave an empty file in a custom folder.
- **One file fails** — The other files continue packing. Retry the failed item separately in the failure list.
- **The archive fails to save** — Choose **Retry ZIP** in **Download tasks**. The script fetches the files again with the original filenames and animation settings and saves to the current destination. If a file in the ZIP is downloading separately, wait for it to finish before retrying. Only the latest archive on this page can be retried. Retry before reloading.

## Destination and animations

Choose a folder or restore the browser default in **Download settings**. You can also click **Change** next to the destination in **Download tasks**. The destination is locked during downloads. For a custom folder, the completion notice in the upper right shows its name.

- If the browser blocks the Downloads folder, create a dedicated subfolder. Use the browser default if folder selection is unavailable.
- Opening settings only checks permission. Click **Grant write access** when prompted. Canceling the picker keeps the previous location. If the browser forgets the folder, confirm it again after reloading.
- Download Ugoira animations directly as ZIP or WebM, or convert them in the browser to MP4 with adjustable bitrate or GIF with adjustable quality.

## Filename templates

Open **Download settings → Download filename templates**. Hover over a source to move the placeholder panel on the right. The bottom of the panel previews the filename as you edit. Hover over a username or post ID placeholder to see its fallback rule. Focus a field to keep that source selected. When space is limited, the panel appears below the selected field. The reset icon appears inside the field only when its value differs from the default. Click a placeholder or its description to insert it at the cursor or replace selected text. For example, `{artist}_{postid}` combines the artist tag and post ID. The extension is added automatically.

| Placeholder | Value |
| --- | --- |
| `{original}` | Original filename without the extension |
| `{artist}` | Danbooru artist tag |
| `{username}` | Username from the source URL, falling back to the artist tag |
| `{userid}` | User ID from the source URL |
| `{id}` | Source work ID, falling back to the Danbooru post ID |
| `{postid}` | Danbooru post ID |

**Reset** restores one source and **Reset all** restores all defaults. After editing or resetting, click **Save** or press Ctrl / ⌘ + Enter. Canceling or closing discards the draft.

## Download history

**Clearing history affects all five sites and leaves saved files intact.** The same userscript in one browser profile shares records and badges by post ID across Danbooru, Safebooru, Sonohara, Hijiribe, and Shima. Switching accounts does not switch histories. Queues belong to the current tab and folder permissions are site-specific.

- **Back up and restore** — Export a JSON file from the **Download history** menu. Import adds missing post IDs. Exporting and skipping downloaded posts both wait for history to load. If some records could not be saved, export a backup before reloading.
- **Interrupted operations** — You can select the same file again after an interrupted import. Clearing history cancels pending imports. If removal of old data failed, back up any new records before clearing again.
- **Search** by post ID, filename, or ZIP name. The default is 50 records per page. Choose 20 or 100 to change the saved preference. Enter a page number and press Enter to jump. A new search starts on the first page.
- **Preview** by clicking a post ID. Ctrl / ⌘-click or middle-click to open the post in a new tab. If a post is unavailable, the list shows the reason.
- **Browse and return** — Use the previous and next buttons, arrow keys, or wheel navigation when enabled to move across pages in search order. Move in the same direction again to skip a deleted post. Press Esc, close the viewer, or go back to return to the list with the last post highlighted.
- **Refresh** — New records appear immediately at the top of the first page. While scrolling, paging, or previewing, the list keeps its order. Click the update notice, go to the first page, or reopen the manager to see updates.
