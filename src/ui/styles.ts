import { CARD_WIDTH } from '../core/masonry';

export function installStyles(): void {
  if (document.getElementById('dmh-style')) return;
  const style = document.createElement('style');
  style.id = 'dmh-style';
  style.textContent = `
    html {
      --dmh-bg: #f6f7f9;
      --dmh-surface: #fff;
      --dmh-surface-translucent: rgba(255,255,255,.94);
      --dmh-surface-muted: #f6f8fa;
      --dmh-surface-hover: #eaeef2;
      --dmh-accent-soft: #eef6ff;
      --dmh-text: #1f2328;
      --dmh-text-strong: #24292f;
      --dmh-text-muted: #57606a;
      --dmh-border: #d0d7de;
      --dmh-border-strong: #afb8c1;
      --dmh-border-subtle: #d8dee4;
      --dmh-accent: #0969da;
      --dmh-accent-hover: #075bbd;
      --dmh-accent-active: #054da2;
      --dmh-accent-muted: rgba(9,105,218,.18);
      --dmh-focus-shadow: rgba(9,105,218,.12);
      --dmh-focus-glow: rgba(9,105,218,.18);
      --dmh-focus-ring: rgba(9,105,218,.38);
      --dmh-accent-control: #cfe8ff;
      --dmh-accent-control-hover: #8ecbff;
      --dmh-accent-control-text: #034f9f;
      --dmh-danger: #cf222e;
      --dmh-card-placeholder: #d8dee4;
      --dmh-switch-thumb: #fff;
      --dmh-scroll-track: rgba(87,96,106,.18);
      --dmh-scroll-track-hover: rgba(87,96,106,.28);
      --dmh-scroll-thumb: rgba(87,96,106,.68);
      --dmh-scroll-thumb-hover: #57606a;
      --dmh-favorite: rgb(255, 64, 96);
      --dmh-favorite-bg: #ffe5ea;
      --dmh-favorite-shadow: rgba(255,64,96,.18);
      --dmh-snackbar-bg: #323232;
      --dmh-snackbar-border: transparent;
      --dmh-tag-artist: rgb(201, 112, 0);
      --dmh-tag-copyright: rgb(174, 63, 193);
      --dmh-tag-character: rgb(12, 147, 18);
      --dmh-tag-artist-bg: rgb(255, 220, 176);
      --dmh-tag-copyright-bg: rgb(249, 213, 255);
      --dmh-tag-character-bg: rgb(196, 255, 199);
      --dmh-overlay: rgba(31,35,40,.32);
      --dmh-dialog-overlay: rgba(31,35,40,.4);
      --dmh-tag-general-selected: #0969da;
      --dmh-tag-artist-selected: #9a4d00;
      --dmh-tag-copyright-selected: #8250df;
      --dmh-tag-character-selected: #1a7f37;
      --dmh-tag-selected-text: #fff;
      --dmh-shadow: rgba(27,31,36,.18);
      --dmh-shadow-strong: rgba(27,31,36,.24);
      color-scheme: light;
    }
    html[data-dmh-theme="dark"] {
      --dmh-bg: #0d1117;
      --dmh-surface: #161b22;
      --dmh-surface-translucent: rgba(22,27,34,.94);
      --dmh-surface-muted: #21262d;
      --dmh-surface-hover: #30363d;
      --dmh-accent-soft: rgba(56,139,253,.16);
      --dmh-text: #e6edf3;
      --dmh-text-strong: #f0f6fc;
      --dmh-text-muted: #8b949e;
      --dmh-border: #3d444d;
      --dmh-border-strong: #484f58;
      --dmh-border-subtle: #30363d;
      --dmh-accent: #58a6ff;
      --dmh-accent-hover: #79c0ff;
      --dmh-accent-active: #388bfd;
      --dmh-accent-muted: rgba(88,166,255,.24);
      --dmh-focus-shadow: rgba(88,166,255,.24);
      --dmh-focus-glow: rgba(88,166,255,.32);
      --dmh-focus-ring: rgba(88,166,255,.65);
      --dmh-accent-control: #1f3a5a;
      --dmh-accent-control-hover: #234f7d;
      --dmh-accent-control-text: #79c0ff;
      --dmh-danger: #ff7b72;
      --dmh-card-placeholder: #30363d;
      --dmh-switch-thumb: #f0f6fc;
      --dmh-scroll-track: rgba(139,148,158,.22);
      --dmh-scroll-track-hover: rgba(139,148,158,.36);
      --dmh-scroll-thumb: rgba(139,148,158,.72);
      --dmh-scroll-thumb-hover: #b1bac4;
      --dmh-favorite: #ff7b9c;
      --dmh-favorite-bg: rgba(255,123,156,.18);
      --dmh-favorite-shadow: rgba(255,123,156,.28);
      --dmh-snackbar-bg: #30363d;
      --dmh-snackbar-border: #484f58;
      --dmh-tag-artist: #d29922;
      --dmh-tag-copyright: #d2a8ff;
      --dmh-tag-character: #3fb950;
      --dmh-tag-artist-bg: rgba(210,153,34,.18);
      --dmh-tag-copyright-bg: rgba(210,168,255,.18);
      --dmh-tag-character-bg: rgba(63,185,80,.18);
      --dmh-overlay: rgba(1,4,9,.6);
      --dmh-dialog-overlay: rgba(1,4,9,.72);
      --dmh-tag-general-selected: #79c0ff;
      --dmh-tag-artist-selected: #e3b341;
      --dmh-tag-copyright-selected: #d2a8ff;
      --dmh-tag-character-selected: #56d364;
      --dmh-tag-selected-text: #0d1117;
      --dmh-shadow: rgba(1,4,9,.55);
      --dmh-shadow-strong: rgba(1,4,9,.7);
      color-scheme: dark;
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; min-height: 100%; scrollbar-width: none; background: var(--dmh-bg); color: var(--dmh-text); font-family: Arial, "Helvetica Neue", sans-serif; }
    html { overflow-x: hidden; }
    body { overflow-x: clip; }
    html::-webkit-scrollbar, body::-webkit-scrollbar { display: none; width: 0; height: 0; }
    html.dmh-no-scroll { overflow: hidden; }
    #dmh-app { min-height: 100vh; }
    .dmh-topbar { position: fixed; top: 0; left: 0; right: 0; z-index: 10; min-height: 56px; background: var(--dmh-surface-translucent); border-bottom: 1px solid var(--dmh-border-subtle); backdrop-filter: blur(10px); overflow: visible; }
    .dmh-loading-progress { position: absolute; right: 0; bottom: -1px; left: 0; height: 3px; overflow: hidden; background: var(--dmh-accent-muted); pointer-events: none; }
    .dmh-loading-progress[hidden] { display: none; }
    .dmh-loading-progress-bar { width: 42%; height: 100%; background: var(--dmh-accent); transform: translateX(-110%); animation: dmh-loading-progress 1.15s ease-in-out infinite; }
    @keyframes dmh-loading-progress { 0% { transform: translateX(-110%); } 55% { transform: translateX(135%); } 100% { transform: translateX(265%); } }
    .dmh-toolbar-content { display: grid; grid-template-columns: minmax(max-content, 1fr) minmax(0, 634px) minmax(max-content, 1fr); align-items: center; gap: 12px; width: 100%; min-width: 0; min-height: 56px; padding: 10px 16px; overflow: visible; white-space: nowrap; }
    .dmh-brand { display: flex; align-items: center; justify-self: start; gap: 25px; min-width: 0; }
    #dmh-app .dmh-title, #dmh-app .dmh-title:hover, #dmh-app .dmh-title:active, #dmh-app .dmh-title:focus, #dmh-app .dmh-title:focus-visible { margin: -11px -12px; padding: 11px 12px; border: 0; border-radius: 0; outline: 0; background: transparent; color: inherit; box-shadow: none; font: inherit; font-size: 22px; font-weight: 700; line-height: 1; white-space: nowrap; cursor: pointer; appearance: none; -webkit-tap-highlight-color: transparent; user-select: none; }
    .dmh-search { position: relative; display: grid; grid-template-columns: 38px minmax(0, 1fr) repeat(2, 38px); align-items: center; gap: 8px; justify-self: center; width: 100%; min-width: 0; }
    #dmh-app #dmh-tag-details-toggle:disabled { visibility: hidden; }
    #dmh-app #dmh-tag-details-toggle svg { stroke-width: 2; }
    #dmh-app #dmh-tags::-webkit-search-cancel-button { display: none; }
    #dmh-app #dmh-tags:placeholder-shown ~ #dmh-search-clear { display: none; }
    #dmh-app #dmh-search-clear { width: 28px; min-width: 28px; height: 28px; }
    #dmh-app #dmh-search-clear svg { width: 19px; height: 19px; fill: currentColor; stroke: none; }
    #dmh-app #dmh-tag-details-toggle::after { left: 0; transform: translateY(-4px); }
    #dmh-app #dmh-tag-details-toggle:is(:hover, :focus-visible)::after { transform: none; }
    #dmh-app #dmh-tag-details-toggle[aria-expanded="true"] { background: var(--dmh-accent-soft); color: var(--dmh-accent); }
    #dmh-app .dmh-search-form { display: flex; align-items: center; width: 100%; min-width: 0; border: 1px solid var(--dmh-border); border-radius: 8px; background: var(--dmh-surface-muted); }
    #dmh-app .dmh-search-form:focus-within { border-color: var(--dmh-border-strong); }
    #dmh-app .dmh-search input { flex: 1; min-width: 0; height: 36px; padding: 0 4px 0 12px; border: 0; border-radius: 8px; background: transparent; color: inherit; outline: none; box-shadow: none; }
    #dmh-app .dmh-page-group { display: flex; align-items: center; gap: 6px; min-width: 0; color: var(--dmh-text-muted); font-size: 12px; font-weight: 700; line-height: 18px; }
    #dmh-app .dmh-page-label { margin: 0; font: inherit; user-select: none; }
    #dmh-app .dmh-page-total { margin: 0; font: inherit; white-space: nowrap; user-select: none; }
    #dmh-app .dmh-page-control { display: flex; flex: none; align-items: center; justify-content: center; height: 26px; margin: 0; padding: 0; border: 1px solid var(--dmh-border); border-radius: 999px; background: var(--dmh-surface-muted); color: var(--dmh-text-muted); font: inherit; }
    #dmh-app .dmh-page-control:focus-within { border-color: var(--dmh-accent); background: var(--dmh-surface); box-shadow: 0 0 0 3px var(--dmh-focus-shadow); }
    #dmh-app .dmh-page-input { width: 36px; min-width: 36px; height: 24px; min-height: 0; margin: 0; padding: 0; border: 0; border-radius: 0; background: transparent; color: var(--dmh-text-strong); text-align: center; font: inherit; outline: 0; box-shadow: none; appearance: textfield; }
    .dmh-page-input::-webkit-inner-spin-button, .dmh-page-input::-webkit-outer-spin-button { margin: 0; appearance: none; }
    #dmh-app .dmh-search > button, #dmh-app .dmh-search-form > button, #dmh-app .dmh-theme-button, #dmh-app .dmh-language-button, #dmh-app .dmh-settings-button, #dmh-app .dmh-exit-button { height: 36px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--dmh-text-muted); cursor: pointer; box-shadow: none; }
    #dmh-app .dmh-icon-button { display: inline-flex; align-items: center; justify-content: center; width: 38px; min-width: 38px; padding: 0; }
    .dmh-icon-button svg { width: 22px; height: 22px; fill: none; stroke: currentColor; }
    #dmh-app #dmh-sort-toggle:hover { background: var(--dmh-surface-hover); color: var(--dmh-text-muted); }
    #dmh-app #dmh-sort-toggle.dmh-sorted { color: var(--dmh-accent); }
    #dmh-app #dmh-sort-toggle[aria-expanded="true"]::after { display: none; }
    .dmh-settings-button svg { fill: currentColor; stroke: none; }
    #dmh-app [data-dmh-tooltip] { position: relative; }
    #dmh-app [data-dmh-tooltip]::after { content: attr(data-dmh-tooltip); position: absolute; top: calc(100% + 8px); left: 50%; z-index: 200; max-width: min(520px, 90vw); padding: 6px 10px; border-radius: 4px; background: rgba(33,33,33,.95); color: #fff; font-size: 12px; font-weight: 500; line-height: 1.35; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; opacity: 0; pointer-events: none; transform: translate(-50%, -4px); transition: opacity .14s ease, transform .14s ease; }
    #dmh-app [data-dmh-tooltip]:hover::after, #dmh-app [data-dmh-tooltip]:focus-visible::after { opacity: 1; transform: translate(-50%, 0); }
    #dmh-app .dmh-search > button:hover, #dmh-app .dmh-search-form > button:hover, #dmh-app .dmh-theme-button:hover, #dmh-app .dmh-language-button:hover, #dmh-app .dmh-settings-button:hover, #dmh-app .dmh-exit-button:hover { background: var(--dmh-accent-soft); color: var(--dmh-accent); }
    #dmh-app .dmh-search > button:focus-visible, #dmh-app .dmh-search-form > button:focus-visible, #dmh-app .dmh-theme-button:focus-visible, #dmh-app .dmh-language-button:focus-visible, #dmh-app .dmh-settings-button:focus-visible, #dmh-app .dmh-exit-button:focus-visible { outline: 2px solid var(--dmh-focus-ring); outline-offset: 2px; }
    #dmh-app .dmh-search > button:disabled, #dmh-app .dmh-search-form > button:disabled { color: var(--dmh-border-strong); cursor: not-allowed; }
    #dmh-app .dmh-search > button:disabled:hover, #dmh-app .dmh-search-form > button:disabled:hover { background: transparent; color: var(--dmh-border-strong); }
    .dmh-exit-button { flex: 0 0 auto; }
    .dmh-toolbar-actions { display: flex; align-items: center; justify-self: end; gap: 8px; min-width: 0; }
    @media (min-width: 761px) {
      /* Keep page counts and loading text from resizing the center column. */
      #dmh-total-pages { display: inline-block; min-width: 6ch; }
      .dmh-toolbar-actions { justify-self: stretch; }
      .dmh-status { flex: 1; contain: inline-size; }
    }
    .dmh-status { min-width: 76px; overflow: hidden; color: var(--dmh-text-muted); font-size: 13px; text-align: right; text-overflow: ellipsis; white-space: nowrap; }
    .dmh-grid { position: relative; width: calc(100% - 32px); margin: 68px 16px 12px; overflow: hidden; }
    .dmh-layout { display: block; }
    .dmh-sidebar { display: none; }
    .dmh-scrollbar { position: fixed; right: 0; bottom: 8px; z-index: 8; width: 16px; min-height: 48px; border-radius: 999px; background: transparent; cursor: pointer; touch-action: none; user-select: none; }
    .dmh-scrollbar::before { content: ''; position: absolute; inset: 0 4px; border-radius: 999px; background: var(--dmh-scroll-track); transition: background .16s ease; }
    .dmh-scrollbar:hover::before, .dmh-scrollbar.dmh-dragging::before { background: var(--dmh-scroll-track-hover); }
    .dmh-scrollbar[hidden] { display: none; }
    .dmh-scrollbar:focus-visible { outline: 2px solid var(--dmh-focus-ring); outline-offset: 2px; }
    .dmh-scrollbar-thumb { position: absolute; top: 0; left: 0; width: 16px; min-height: 36px; border-radius: 999px; background: transparent; will-change: transform; }
    .dmh-scrollbar-thumb::before { content: ''; position: absolute; inset: 0 4px; border-radius: 999px; background: var(--dmh-scroll-thumb); box-shadow: 0 1px 2px rgba(27,31,36,.15); transition: background .16s ease; }
    .dmh-scrollbar:hover .dmh-scrollbar-thumb::before, .dmh-scrollbar.dmh-dragging .dmh-scrollbar-thumb::before { background: var(--dmh-scroll-thumb-hover); }
    #dmh-app .dmh-back-to-top { position: fixed; right: 22px; bottom: 20px; z-index: 9; display: inline-flex; align-items: center; justify-content: center; width: 42px; height: 42px; padding: 0; border: 1px solid var(--dmh-border); border-radius: 50%; background: var(--dmh-surface-translucent); color: var(--dmh-text-muted); cursor: pointer; box-shadow: 0 3px 12px var(--dmh-shadow); opacity: 0; visibility: hidden; pointer-events: none; transform: translateY(8px); transition: opacity .18s ease, visibility 0s linear .18s, transform .18s ease, background .16s ease, color .16s ease, border-color .16s ease; }
    #dmh-app .dmh-back-to-top[hidden] { display: none; }
    #dmh-app .dmh-back-to-top.dmh-visible { opacity: 1; visibility: visible; pointer-events: auto; transform: translateY(0); transition-delay: 0s; }
    #dmh-app .dmh-back-to-top:hover { border-color: var(--dmh-accent); background: var(--dmh-accent-soft); color: var(--dmh-accent); }
    #dmh-app .dmh-back-to-top:focus-visible { outline: 2px solid var(--dmh-focus-ring); outline-offset: 2px; }
    .dmh-back-to-top svg { width: 23px; height: 23px; }
    .dmh-card { position: absolute; width: ${CARD_WIDTH}px; overflow: hidden; border-radius: 6px; background: var(--dmh-card-placeholder); box-shadow: 0 1px 2px var(--dmh-shadow); transition: left .18s ease, top .18s ease, width .18s ease; }
    #dmh-grid[data-virtualized="true"] .dmh-card { transition: none; }
    .dmh-card img { display: block; width: 100%; height: 100%; object-fit: cover; background: var(--dmh-card-placeholder); pointer-events: none; }
    .dmh-card.dmh-long-image img { object-position: center top; }
    .dmh-card-error { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 12px; background: var(--dmh-surface-muted); color: var(--dmh-text-muted); text-align: center; }
    .dmh-card-error[hidden] { display: none; }
    .dmh-card-error svg { width: 42px; height: 42px; fill: currentColor; }
    .dmh-card-error span { font-size: 13px; font-weight: 700; color: var(--dmh-text-strong); }
    .dmh-card-meta { position: absolute; left: 0; right: 0; top: 0; display: flex; justify-content: space-between; gap: 8px; padding: 5px 7px; color: #fff; font-size: 12px; background: linear-gradient(rgba(0,0,0,.68), transparent); opacity: 0; transform: translateY(-100%); transition: opacity .16s ease, transform .16s ease; }
    .dmh-card:hover .dmh-card-meta { opacity: 1; transform: translateY(0); }
    #dmh-app[data-show-thumbnail-info="true"] .dmh-card-meta { opacity: 1; transform: translateY(0); }
    .dmh-card-actions { position: absolute; left: 0; right: 0; bottom: 0; z-index: 2; display: flex; justify-content: space-between; opacity: 1; pointer-events: none; }
    @media (hover: hover) and (pointer: fine) {
      #dmh-app .dmh-card:not(:hover):not(:focus-within) .dmh-card-actions .dmh-card-action:not([data-download-phase], .dmh-downloaded, .dmh-download-failed),
      #dmh-app[data-show-downloaded="false"] .dmh-card:not(:hover):not(:focus-within) .dmh-card-actions .dmh-downloaded { opacity: 0; pointer-events: none; }
    }
    #dmh-app .dmh-card-actions .dmh-downloaded svg:first-child { color: #00b344; }
    #dmh-app .dmh-downloaded .lucide-download-icon { display: none; }
    @media not all and (hover: hover) and (pointer: fine) {
      #dmh-app[data-show-downloaded="false"] .dmh-card-actions .dmh-downloaded svg:first-child { display: none; }
      #dmh-app[data-show-downloaded="false"] .dmh-card-actions .dmh-downloaded .lucide-download-icon { display: block; }
    }
    #dmh-app .dmh-card-actions[inert] .dmh-card-action { pointer-events: none; }
    #dmh-app .dmh-card-actions[inert] .dmh-card-action:not([data-download-phase], .dmh-downloaded, .dmh-download-failed),
    #dmh-app[data-show-downloaded="false"] .dmh-card-actions[inert] .dmh-downloaded { visibility: hidden; }
    #dmh-app[data-card-action-size="tiny"] { --dmh-action: 26px; --dmh-icon: 20px; }
    #dmh-app[data-card-action-size="small"], #dmh-app[data-card-action-size="auto"][data-card-size="small"] { --dmh-action: 30px; --dmh-icon: 24px; }
    #dmh-app[data-card-action-size="big"], #dmh-app[data-card-action-size="auto"][data-card-size="big"] { --dmh-action: 40px; --dmh-icon: 30px; }
    #dmh-app[data-card-action-size="huge"] { --dmh-action: 48px; --dmh-icon: 36px; }
    #dmh-app .dmh-card-actions .dmh-card-action {
      position: relative; display: inline-flex; align-items: center; justify-content: center;
      width: min(var(--dmh-action, 35px), 50cqw); height: min(var(--dmh-action, 35px), 50cqw); padding: 0; border: 0; border-radius: 50%;
      background: transparent !important; color: #27272a; cursor: pointer; pointer-events: auto;
      box-shadow: none !important; filter: none; transform: none !important; transition: none !important;
    }
    .dmh-card-actions .dmh-card-action svg { width: min(var(--dmh-icon, 26px), 42cqw); height: min(var(--dmh-icon, 26px), 42cqw); fill: none; color: #27272a; }
    .dmh-card-actions .dmh-card-action:hover svg circle { fill-opacity: 1; }
    #dmh-app .dmh-card-actions .dmh-card-action.dmh-favorited { color: var(--dmh-favorite); }
    #dmh-app .dmh-card-actions { container-type: inline-size; }
    #dmh-app .dmh-card-download-button[data-dmh-tooltip]::after {
      top: auto; bottom: calc(100% + 4px); right: 4px; left: auto; transform: none;
      box-sizing: border-box; width: max-content; max-width: calc(100cqw - 8px); white-space: normal; text-wrap: balance; padding: 4px 7px;
      font-size: 11px; text-align: right; font-variant-numeric: tabular-nums;
    }
    #dmh-app .dmh-card-actions .dmh-card-action:focus-visible { outline: 2px solid white; outline-offset: -3px; }
    #dmh-app :is(.dmh-card-actions, .dmh-viewer-actions) [data-download-icon-state].dmh-download-failed {
      background: var(--dmh-surface-translucent) !important;
    }
    #dmh-app [data-download-icon-state].dmh-download-failed svg {
      width: 54%; height: 54%; stroke-width: 1.9;
      color: color-mix(in srgb, var(--dmh-danger) 62%, var(--dmh-text-muted));
    }
    #dmh-app [data-download-icon-state].dmh-download-failed:is(:hover,:focus-visible) svg { color: var(--dmh-danger); }
    #dmh-app .dmh-card-actions .dmh-card-download-button[data-download-phase] {
      background: var(--dmh-accent-control) !important; color: var(--dmh-accent); cursor: progress;
    }
    #dmh-app :is(.dmh-card-actions,.dmh-viewer-actions) [data-download-phase].dmh-download-loading svg {
      position: absolute; width: 82%; height: 82%; color: inherit; fill: none; pointer-events: none;
    }
    .dmh-progress-arc { transform-origin: center; transform: rotate(-90deg); stroke-dasharray: 100; stroke-dashoffset: var(--dmh-remaining, 73); }
    [data-download-caption] .dmh-progress-arc { transition: stroke-dashoffset .12s linear; }
    .dmh-download-loading:not([data-download-caption]) .dmh-progress-arc { transform: none; animation: dmh-download-spin .85s linear infinite; }
    .dmh-progress-convert, [data-download-phase]:is([data-download-phase="converting"],[data-download-phase="finalizing"],[data-download-phase="extracting"]) .dmh-progress-arrow { display: none; }
    :is([data-download-phase="converting"],[data-download-phase="finalizing"],[data-download-phase="extracting"]) .dmh-progress-convert { display: block; }
    #dmh-app :is(.dmh-card-actions,.dmh-viewer-actions) .dmh-progress-cancel { display: none; color: var(--dmh-danger); }
    #dmh-app :is(.dmh-card-actions,.dmh-viewer-actions) [data-download-phase].dmh-download-loading[data-download-cancelable="true"]:is(:hover,:focus-visible) { cursor: pointer; }
    #dmh-app :is(.dmh-card-actions,.dmh-viewer-actions) [data-download-phase].dmh-download-loading[data-download-cancelable="true"]:is(:hover,:focus-visible) :is(.dmh-progress-arrow,.dmh-progress-convert) { display: none; }
    #dmh-app :is(.dmh-card-actions,.dmh-viewer-actions) [data-download-phase].dmh-download-loading[data-download-cancelable="true"]:is(:hover,:focus-visible) .dmh-progress-cancel { display: block; }
    @media (prefers-reduced-motion: reduce) {
      #dmh-app .dmh-download-loading .dmh-progress-arc { animation: none; transition: none; }
    }
    #dmh-download-manager-open[data-recovery]::before {
      content: ''; position: absolute; top: 1px; right: 0; width: 9px; height: 9px;
      border-radius: 50%; background: var(--dmh-accent); box-shadow: 0 0 0 2px var(--dmh-surface);
    }
    #dmh-download-manager-open[data-recovery="with-failures"]::before { left: 0; right: auto; }
    #dmh-recovery[hidden] { display: none; }
    #dmh-recovery {
      flex-flow: row wrap; align-items: center; justify-content: space-between;
      background: var(--dmh-accent-soft); border-color: var(--dmh-accent-muted);
    }
    #dmh-recovery .dmh-recovery-info { display: grid; gap: 5px; min-width: 0; }
    #dmh-recovery p { margin: 0; }
    #dmh-download-failure-badge { position: absolute; top: -3px; right: -4px; min-width: 18px; padding: 0 4px; box-sizing: border-box; border-radius: 10px; color: white; background: #b4232e; font-size: 11px; font-weight: 700; line-height: 18px; pointer-events: none; }
    #dmh-download-failure-badge[hidden], #dmh-download-failures[hidden], #dmh-archive-failure[hidden] { display: none; }
    #dmh-download-manager-open .dmh-manager-ring,
    #dmh-download-manager-open.dmh-transferring::after,
    #dmh-download-active-count[hidden], #dmh-download-summary[hidden] { display: none; }
    #dmh-app #dmh-download-manager-open.dmh-transferring { color: var(--dmh-accent); }
    #dmh-download-manager-open.dmh-transferring .dmh-manager-icon { width: 17px; height: 17px; }
    #dmh-download-manager-open.dmh-transferring .dmh-manager-ring {
      display: block; position: absolute; width: min(34px, 100%); height: min(34px, 100%); pointer-events: none;
    }
    #dmh-download-manager-open.dmh-indeterminate .dmh-progress-arc { transform: none; animation: dmh-download-spin .9s linear infinite; }
    #dmh-download-manager-open:has(#dmh-download-active-count:not([hidden])) .dmh-manager-icon { display: none; }
    #dmh-download-active-count { font: 700 12px/1 system-ui,sans-serif; font-variant-numeric: tabular-nums; }
    #dmh-download-summary {
      position: absolute; top: calc(100% + 6px); right: 12px; z-index: 201; box-sizing: border-box;
      width: min(310px, calc(100vw - 24px)); max-height: calc(100dvh - 126px); overflow: auto;
      padding: 14px 16px 11px; border: 1px solid var(--dmh-border); border-radius: 12px;
      color: var(--dmh-text-muted); background: var(--dmh-surface); box-shadow: 0 6px 24px var(--dmh-shadow);
      font: 12px/1.5 system-ui,sans-serif; font-variant-numeric: tabular-nums;
    }
    .dmh-summary-heading { color: var(--dmh-text-strong); font-size: 14px; font-weight: 650; }
    .dmh-summary-task, .dmh-summary-queue { margin: 12px 0; }
    .dmh-summary-task > div, .dmh-summary-queue > div {
      display: flex; justify-content: space-between; align-items: baseline; gap: 8px; text-align: right; overflow-wrap: anywhere;
    }
    .dmh-summary-task strong { color: var(--dmh-text); font-size: 13px; font-weight: 600; }
    .dmh-summary-queue { background: var(--dmh-accent-soft); color: var(--dmh-accent); padding: 8px 10px; border-radius: 7px; }
    :is(#dmh-download-summary, #dmh-download-manager) progress {
      display: block; width: 100%; height: 5px; margin: 6px 0 0; padding: 0; border: none; border-radius: 5px;
      overflow: hidden; appearance: none; background: var(--dmh-accent-muted); accent-color: var(--dmh-accent);
    }
    :is(#dmh-download-summary, #dmh-download-manager) progress::-webkit-progress-bar { background: transparent; }
    :is(#dmh-download-summary, #dmh-download-manager) progress::-webkit-progress-value { background: var(--dmh-accent); border-radius: 5px; }
    :is(#dmh-download-summary, #dmh-download-manager) progress::-moz-progress-bar { background: var(--dmh-accent); border-radius: 5px; }
    :is(#dmh-download-summary, #dmh-download-manager) progress:indeterminate {
      background: linear-gradient(90deg,var(--dmh-accent-muted) 30%,var(--dmh-accent) 50%,var(--dmh-accent-muted) 70%) 0 0 / 250% 100%;
      animation: dmh-summary-pulse 1.5s ease-in-out infinite alternate;
    }
    @keyframes dmh-summary-pulse { to { background-position: 100% 0; } }
    .dmh-summary-footer { margin-top: 10px; border-top: 1px solid var(--dmh-border-subtle); padding-top: 9px; }
    @media (prefers-reduced-motion: reduce) {
      #dmh-app #dmh-download-manager-open .dmh-progress-arc, #dmh-app :is(#dmh-download-summary, #dmh-download-manager) progress { animation: none; }
    }
    #dmh-app .dmh-download-select { display: none; }
    #dmh-app .dmh-selection-preview { display: none; }
    #dmh-app.dmh-selecting-downloads .dmh-card { user-select: none; }
    #dmh-app.dmh-selecting-downloads .dmh-card :is(input, button) { scroll-margin-block: 116px 140px; }
    #dmh-app.dmh-selecting-downloads { --dmh-preview-size: 24px; }
    #dmh-app.dmh-selecting-downloads .dmh-selection-preview {
      position: absolute; top: 8px; right: 8px; z-index: 3;
      display: grid; place-items: center; box-sizing: border-box; width: var(--dmh-preview-size); height: var(--dmh-preview-size);
      min-width: 0; min-height: 0; margin: 0; padding: 0; border-radius: 6px;
      opacity: 0; pointer-events: none; transition: opacity .14s ease;
      background: rgba(15,23,36,.74); border: 1px solid rgba(255,255,255,.4); color: white; cursor: pointer;
    }
    #dmh-app.dmh-selecting-downloads .dmh-card:hover .dmh-selection-preview,
    #dmh-app.dmh-selecting-downloads .dmh-selection-preview:focus-visible { opacity: 1; pointer-events: auto; }
    @media (any-hover: none) and (pointer: coarse) {
      #dmh-app.dmh-selecting-downloads { --dmh-preview-size: 28px; }
      #dmh-app.dmh-selecting-downloads .dmh-selection-preview { opacity: 1; pointer-events: auto; }
      #dmh-app.dmh-selecting-downloads .dmh-selection-preview::after { content: ""; position: absolute; inset: -9px; }
    }
    #dmh-app.dmh-selecting-downloads .dmh-selection-preview:hover { background: #0969da; }
    #dmh-app .dmh-selection-preview:focus-visible { outline: 2px solid white; outline-offset: 1px; }
    #dmh-app .dmh-selection-preview svg { width: 16px; height: 16px; pointer-events: none; }
    #dmh-app.dmh-selecting-downloads #dmh-selection-toggle { background: var(--dmh-accent-control); color: var(--dmh-accent-control-text); }
    #dmh-app.dmh-selecting-downloads .dmh-grid { margin-bottom: 92px; }
    #dmh-app.dmh-selecting-downloads .dmh-card-meta { padding: 5px 44px; flex-wrap: wrap; gap: 0 8px; }
    #dmh-app.dmh-selecting-downloads .dmh-video-badge { top: 8px; right: 46px; z-index: 2; }
    #dmh-app.dmh-selecting-downloads .dmh-video-badge + .dmh-card-meta { padding: 44px 7px 5px; }
    #dmh-app.dmh-selecting-downloads .dmh-download-select {
      appearance: none; display: grid; place-items: center; position: absolute; top: 8px; left: 8px; z-index: 3;
      width: 21px; height: 21px; margin: 0; padding: 0; box-sizing: border-box; border: 2px solid white;
      border-radius: 50%; background: rgba(15,23,36,.45); box-shadow: 0 1px 5px rgba(0,0,0,.35); cursor: pointer;
    }
    #dmh-app.dmh-selecting-downloads .dmh-download-select:disabled { display: none; }
    #dmh-app .dmh-download-select:checked { background: #0969da; }
    #dmh-app .dmh-download-select:checked::before {
      content: ''; width: 10px; height: 5px; border: solid white; border-width: 0 0 2px 2px; transform: translateY(-1px) rotate(-45deg);
    }
    #dmh-app .dmh-download-select:focus-visible { outline: 2px solid var(--dmh-accent); outline-offset: 2px; }
    #dmh-app.dmh-selecting-downloads .dmh-download-selected::after {
      content: ''; position: absolute; inset: 0; border: 2px solid var(--dmh-accent); border-radius: inherit;
      background: color-mix(in srgb, var(--dmh-accent) 6%, transparent); pointer-events: none;
    }
    #dmh-selection-bar[hidden], #dmh-selection-bar #dmh-selection-clear[hidden], #dmh-app #dmh-selection-submit[hidden] { display: none; }
    #dmh-selection-bar #dmh-selection-exit { grid-column: -2; }
    #dmh-selection-bar {
      position: fixed; bottom: max(20px, env(safe-area-inset-bottom)); left: 50%; transform: translateX(-50%); z-index: 9;
      display: flex; align-items: center; gap: 5px; width: max-content; max-width: calc(100vw - 24px); box-sizing: border-box;
      padding: 6px; border-radius: 12px; background: var(--dmh-surface); border: 1px solid var(--dmh-border);
      box-shadow: 0 3px 14px var(--dmh-shadow-strong); color: var(--dmh-text-strong); font-size: 14px; font-weight: 600;
    }
    .dmh-selection-stats { display: grid; gap: 2px; padding: 0 14px 0 8px; border-right: 1px solid var(--dmh-border); font-variant-numeric: tabular-nums; }
    #dmh-selection-bar button {
      display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-height: 32px; padding: 0 8px;
      border: none; border-radius: 9px; background: transparent; box-shadow: none; color: var(--dmh-text); cursor: pointer; font: inherit;
    }
    #dmh-selection-bar > button { font-weight: 500; }
    #dmh-selection-bar button:hover:enabled { background: var(--dmh-surface-muted); }
    #dmh-selection-bar button:disabled { cursor: default; opacity: .5; }
    #dmh-selection-bar button:focus-visible { outline: 2px solid var(--dmh-accent); outline-offset: 1px; }
    #dmh-selection-bar svg { width: 18px; height: 18px; fill: none; stroke: currentColor; }
    #dmh-app .dmh-split { display: inline-flex; min-width: 0; align-items: stretch; gap: 1px; }
    #dmh-app .dmh-split > button:first-child { border-radius: 9px 0 0 9px; min-width: 0; flex: 1; }
    #dmh-app .dmh-split > button:last-child { border-radius: 0 9px 9px 0; min-width: 30px; padding-inline: 6px; }
    #dmh-app #dmh-selection-options { color: white; background: #0969da; }
    #dmh-app #dmh-download-options { position: fixed; margin: 0; padding: 5px; width: max-content; border: 1px solid var(--dmh-border); border-radius: 10px; background: var(--dmh-surface); }
    #dmh-download-options::backdrop { background: transparent; }
    #dmh-app #dmh-download-options button { display: block; width: 100%; text-align: left; border: none; background: transparent; }
    #dmh-app #dmh-download-options button:hover { background: var(--dmh-surface-muted); }
    #dmh-zip-fields:not([hidden]) { display: grid; gap: 10px; margin-bottom: 10px; }
    #dmh-zip-fields label { display: flex; gap: 6px; align-items: center; }
    #dmh-app #dmh-zip-name { min-width: 0; flex: 1; color: inherit; padding: 6px; border: 1px solid var(--dmh-border); background: var(--dmh-surface-muted); border-radius: 6px; }
    #dmh-selection-bar #dmh-selection-download { color: white; background: #0969da; }
    #dmh-selection-bar #dmh-selection-download:hover:enabled { background: #075bbd; }
    #dmh-selection-bar #dmh-selection-exit { padding: 0 8px; color: var(--dmh-text-muted); }
    #dmh-selection-exit svg { stroke: none; fill: currentColor; }
    @media (min-width: 381px) and (max-width: 430px) {
      #dmh-app .dmh-toolbar-actions { gap: 4px; }
      #dmh-app .dmh-toolbar-actions .dmh-icon-button { width: 34px; min-width: 34px; }
    }
    @media (max-width: 680px) {
      #dmh-app.dmh-selecting-downloads .dmh-download-select { width: 30px; height: 30px; }
      #dmh-selection-bar {
        display: grid; grid-template-columns: repeat(3, minmax(0,1fr)) minmax(0,2.25fr) 34px;
        width: min(460px, calc(100vw - 16px)); max-width: none; padding: 6px; gap: 2px; font-size: 13px;
        bottom: calc(8px + env(safe-area-inset-bottom));
      }
      #dmh-selection-bar .dmh-selection-stats {
        grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap;
        padding: 4px 8px 7px; border: 0; border-bottom: 1px solid var(--dmh-border);
      }
      #dmh-app.dmh-selecting-downloads .dmh-grid { margin-bottom: calc(144px + env(safe-area-inset-bottom)); }
      #dmh-app.dmh-selecting-downloads .dmh-back-to-top { bottom: calc(132px + env(safe-area-inset-bottom)); }
      #dmh-selection-bar button { padding: 0 3px; min-height: 42px; overflow-wrap: anywhere; line-height: 1.2; }
      #dmh-selection-bar span { text-align: center; }
      #dmh-selection-download svg { display: none; }
    }
    #dmh-app .dmh-settings-editor.dmh-download-manager { width: min(760px, calc(100vw - 24px)); max-height: calc(100dvh - 32px); }
    #dmh-download-manager > .dmh-settings-header { border-bottom: 0; }
    .dmh-download-tabs { display: flex; flex: none; gap: 4px; padding: 0 16px 12px; border-bottom: 1px solid var(--dmh-border-subtle); }
    #dmh-app .dmh-download-tab {
      min-height: 34px; padding: 5px 14px; border: 0; border-radius: 8px; box-shadow: none;
      background: transparent; color: var(--dmh-text-muted); font: 600 13px/1.3 system-ui, sans-serif; cursor: pointer;
    }
    #dmh-app .dmh-download-tab:hover { color: var(--dmh-text-strong); background: var(--dmh-surface-muted); }
    #dmh-app .dmh-download-tab[aria-selected="true"] { color: var(--dmh-accent); background: var(--dmh-accent-soft); }
    #dmh-app .dmh-download-tab:focus-visible { outline: 2px solid var(--dmh-focus-ring); outline-offset: -2px; }
    @media (max-width: 480px) {
      .dmh-download-tabs { padding: 0 10px 10px; }
      #dmh-app .dmh-download-tab { flex: 1 1 0; min-width: 0; padding: 4px 2px; white-space: normal; }
    }
    @media (prefers-reduced-motion: no-preference) {
      #dmh-app #dmh-download-manager, #dmh-download-manager::backdrop {
        transition: transform .22s ease, opacity .22s ease, display .22s allow-discrete, overlay .22s allow-discrete;
      }
      #dmh-app #dmh-download-manager[data-preview-transition], #dmh-download-manager[data-preview-transition]::backdrop { transition: none; }
      #dmh-app #dmh-download-manager:not([open]) { transform: translateX(calc(50vw + 50%)); opacity: 0; pointer-events: none; }
      #dmh-download-manager:not([open])::backdrop { opacity: 0; pointer-events: none; }
      @starting-style {
        #dmh-app #dmh-download-manager[open] { transform: translateX(calc(50vw + 50%)); opacity: 0; }
        #dmh-download-manager[open]::backdrop { opacity: 0; }
      }
    }
    .dmh-download-content { display: flex; flex-direction: column; gap: 14px; }
    .dmh-download-pane { display: flex; flex-direction: column; gap: 14px; }
    .dmh-download-pane[hidden] { display: none; }
    .dmh-download-pane:focus-visible { outline: 2px solid var(--dmh-focus-ring); outline-offset: -2px; }
    .dmh-download-manager p { margin: 0; overflow-wrap: anywhere; }
    .dmh-download-directory { color: var(--dmh-text-strong); font-size: 13px; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
    #dmh-directory-warning:not(.dmh-directory-locked) { color: var(--dmh-danger); }
    #dmh-directory-warning:empty, #dmh-grant-directory[hidden] { display: none; }
    .dmh-settings-group.dmh-destination-summary { flex-direction: row; align-items: center; justify-content: space-between; padding-block: 10px; }
    .dmh-destination-summary > svg { flex: none; color: var(--dmh-accent); }
    .dmh-destination-summary > div { min-width: 0; flex: 1; }
    .dmh-destination-summary button { flex: none; }
    #dmh-directory-summary { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .dmh-download-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
    #dmh-empty-tasks:not([hidden]) { display: grid; justify-items: center; text-align: center; padding: 32px 0; gap: 10px; }
    #dmh-empty-tasks svg { width: 32px; height: 32px; color: var(--dmh-text-muted); }
    #dmh-app #dmh-download-manager [hidden] { display: none; }
    .dmh-queue-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    #dmh-batch-stop { flex: none; }
    #dmh-download-manager #dmh-batch-progress { height: 6px; }
    #dmh-batch-status { margin: 0; }
    #dmh-download-pane-settings .dmh-settings-group, #dmh-download-pane-history > .dmh-settings-group { border: 0; padding: 0; }
    @media (min-width: 700px) {
      #dmh-download-pane-settings .dmh-folder-settings { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 16px; }
      .dmh-folder-settings .dmh-download-controls { grid-column: 2; grid-row: 1 / 4; align-self: center; justify-content: flex-end; max-width: 340px; }
      #dmh-directory-warning, #dmh-directory-hint { grid-column: 1 / -1; }
    }
    #dmh-download-pane-settings #dmh-download-ugoira { border-radius: 0; padding-top: 16px; border-top: 1px solid var(--dmh-border-subtle); }
    .dmh-download-choices {
      display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 2px;
      box-sizing: border-box; width: 288px; flex: none; padding: 3px; border-radius: 9px;
      background: var(--dmh-surface-muted); border: 1px solid var(--dmh-border-subtle);
    }
    #dmh-app .dmh-download-choices label { position: relative; display: grid; margin: 0; cursor: pointer; }
    #dmh-app .dmh-download-choices input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
    .dmh-download-choices label > span {
      display: grid; place-items: center; min-height: 32px; border-radius: 6px;
      font: 600 13px/1.3 system-ui, sans-serif; text-align: center; color: var(--dmh-text-muted);
    }
    .dmh-download-choices label:hover > span { color: var(--dmh-text-strong); background: var(--dmh-surface-hover); }
    .dmh-download-choices input:checked + span { color: var(--dmh-accent); background: var(--dmh-surface); box-shadow: 0 1px 4px var(--dmh-shadow); }
    .dmh-download-choices input:focus-visible + span { outline: 2px solid var(--dmh-accent); outline-offset: -2px; }
    #dmh-download-ugoira .dmh-ugoira-settings { gap: 10px; }
    #dmh-app #dmh-download-options, #dmh-app #dmh-history-menu { padding: 5px; border-radius: 10px; box-shadow: 0 6px 20px var(--dmh-shadow); }
    #dmh-app :is(#dmh-download-options, #dmh-history-menu) button { border-radius: 6px; padding: 8px 12px; }
    #dmh-app :is(#dmh-download-options, #dmh-history-menu) button:is(:hover,:focus-visible) { background: var(--dmh-accent-soft); color: var(--dmh-accent); }
    #dmh-download-manager #dmh-download-settings-templates { background: none; padding: 12px 0; border: 0; border-top: 1px solid var(--dmh-border-subtle); border-radius: 0; }
    #dmh-download-manager #dmh-download-settings-templates:hover { color: var(--dmh-accent); }
    .dmh-history-tools { display: flex; gap: 8px; }
    .dmh-history-search { flex: 1; min-width: 0; }
    #dmh-history-actions { anchor-name: --dmh-actions; }
    #dmh-history-menu { position: fixed; position-anchor: --dmh-actions; inset: calc(anchor(bottom) + 4px) anchor(right) auto auto; margin: 0; padding: 4px; background: var(--dmh-surface); border: 1px solid var(--dmh-border); border-radius: 8px; box-shadow: 0 4px 16px var(--dmh-shadow-strong); }
    @supports not (top: anchor(bottom)) { #dmh-history-menu { margin: auto; inset: 0; } }
    #dmh-app #dmh-history-menu button { display: block; text-align: left; width: 100%; border: none; background: transparent; }
    #dmh-app #dmh-history-menu button:hover, #dmh-download-history li:hover { background: var(--dmh-surface-muted); }
    .dmh-history-head, #dmh-app #dmh-download-history li:not(.dmh-history-empty) { display: grid; grid-template-columns: 90px minmax(0,1fr) 156px; gap: 10px; padding: 10px 8px; }
    .dmh-history-head { overflow-y: auto; scrollbar-gutter: stable; background: var(--dmh-surface-muted); color: var(--dmh-text-muted); border-radius: 6px; font-size: 12px; }
    #dmh-download-history li span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    @media (max-width: 580px) {
      .dmh-history-head { display: none; }
      #dmh-app #dmh-download-history li:not(.dmh-history-empty) { grid-template-columns: max-content minmax(0,1fr); gap: 3px 8px; }
      #dmh-download-ugoira .dmh-setting-row:has(.dmh-download-choices) { flex-direction: column; align-items: stretch; gap: 6px; }
      #dmh-download-ugoira .dmh-setting-row:has(.dmh-download-choices) .dmh-setting-copy { flex-basis: auto; }
      #dmh-download-ugoira .dmh-download-choices { width: 100%; }
    }
    #dmh-app #dmh-batch-confirm { width: min(392px, calc(100vw - 24px)); }
    #dmh-batch-confirm h2 { margin: 0; color: var(--dmh-text-strong); font-size: 17px; }
    #dmh-batch-confirm dl { margin: 16px 0; padding: 12px; display: grid; grid-template-columns: auto 1fr; gap: 10px; background: var(--dmh-surface-muted); border-radius: 8px; font-size: 14px; }
    #dmh-batch-confirm dt, #dmh-batch-confirm dd { margin: 0; padding: 0; color: var(--dmh-text-muted); }
    #dmh-batch-confirm dd { text-align: right; color: var(--dmh-text-strong); overflow-wrap: anywhere; font-weight: 600; font-variant-numeric: tabular-nums; }
    #dmh-batch-confirm #dmh-confirm-pending { color: var(--dmh-accent); }
    #dmh-batch-confirm .dmh-download-controls { justify-content: flex-end; margin-top: 18px; }
    .dmh-download-progress { display: flex; flex-direction: column; gap: 6px; }
    #dmh-download-manager progress { margin: 0; background-color: var(--dmh-border-subtle); }
    #dmh-download-tasks[hidden], #dmh-download-tasks [hidden] { display: none; }
    #dmh-download-task-count { margin-left: 8px; color: var(--dmh-text-muted); font-weight: 400; }
    #dmh-download-task-list { list-style: none; padding: 0; margin: 0; max-height: min(330px, 42dvh); overflow: auto; }
    #dmh-download-task-list li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; padding: 9px 3px; font-size: 13px; }
    #dmh-download-task-list li + li { border-top: 1px solid var(--dmh-border-subtle); }
    #dmh-download-task-list div { display: flex; gap: 8px; align-items: center; }
    #dmh-download-task-list a { color: var(--dmh-accent); font-weight: 600; }
    #dmh-download-task-list strong { flex: none; background: var(--dmh-accent-soft); color: var(--dmh-accent); padding: 1px 5px; border-radius: 4px; font-size: 11px; }
    #dmh-download-task-list span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #dmh-download-task-list small { grid-column: 1; font-size: 12px; color: var(--dmh-text-muted); overflow-wrap: anywhere; }
    #dmh-download-task-list progress { grid-column: 1; height: 4px; }
    #dmh-download-task-list button { grid-column: 2; grid-row: 1 / 4; align-self: center; }
    .dmh-download-failure-actions { display: flex; align-items: center; justify-content: flex-end; gap: 6px; flex-wrap: nowrap; }
    .dmh-download-status { color: var(--dmh-text-muted); font-size: 12px; line-height: 1.45; overflow-wrap: anywhere; }
    #dmh-app .dmh-download-manager .dmh-template-reset:disabled, #dmh-app .dmh-download-manager .dmh-template-reset:disabled:hover { border-color: var(--dmh-border); background: var(--dmh-surface-muted); color: var(--dmh-text-strong); opacity: .55; cursor: not-allowed; }
    #dmh-app .dmh-download-manager .dmh-template-reset.dmh-download-danger, #dmh-app .dmh-download-manager .dmh-template-reset.dmh-download-danger:hover { color: var(--dmh-danger); }
    .dmh-history-search { display: flex; flex-direction: column; gap: 5px; }
    .dmh-history-search input[type=search] { box-sizing: border-box; width: 100%; height: 34px; padding: 0 10px; border: 1px solid var(--dmh-border); border-radius: 6px; background: var(--dmh-surface); color: var(--dmh-text-strong); font: inherit; font-size: 13px; outline: 0; }
    .dmh-history-search input[type=search]:focus { border-color: var(--dmh-accent); box-shadow: 0 0 0 3px var(--dmh-focus-shadow); }
    #dmh-download-history, #dmh-download-failure-list { list-style: none; margin: 0; padding: 0; overflow-y: auto; }
    #dmh-download-pane-history { min-height: 0; }
    #dmh-download-pane-history > .dmh-settings-group { min-height: 0; height: min(70dvh, 840px); }
    #dmh-download-pane-history .dmh-settings-group > :not(#dmh-download-history) { flex: none; }
    #dmh-download-history { flex: 1 1 auto; min-height: 96px; overscroll-behavior: contain; scrollbar-gutter: stable; }
    .dmh-history-summary, .dmh-history-summary label, #dmh-history-pager {
      display: flex; align-items: center; gap: 6px; color: var(--dmh-text-muted); font-size: 13px; font-variant-numeric: tabular-nums;
    }
    .dmh-history-summary { justify-content: space-between; flex-wrap: wrap; padding-top: 8px; border-top: 1px solid var(--dmh-border-subtle); }
    .dmh-history-summary label { margin-left: auto; white-space: nowrap; }
    #dmh-history-pager { justify-content: center; margin-left: auto; }
    #dmh-history-pager[hidden] { display: none; }
    #dmh-app #dmh-history-pager button { width: 34px; padding: 0; font: 20px/1 system-ui, sans-serif; }
    #dmh-history-page, #dmh-history-size {
      box-sizing: border-box; height: 32px; padding: 0 5px; border: 1px solid var(--dmh-border); border-radius: 6px;
      background: var(--dmh-surface); color: var(--dmh-text-strong); font: inherit;
    }
    #dmh-history-page { width: 5ch; min-width: 42px; text-align: center; }
    #dmh-history-page:focus-visible, #dmh-history-size:focus-visible { outline: 2px solid var(--dmh-focus-ring); }
    @media (max-width: 480px), (max-height: 680px) {
      #dmh-download-content:has(#dmh-download-pane-history:not([hidden])) { padding: 8px; }
      #dmh-download-pane-history > .dmh-settings-group { gap: 6px; height: 85dvh; }
      #dmh-history-pager { gap: 4px; }
      #dmh-app #dmh-history-pager button { width: 30px; }
    }
    @media (max-height: 580px) {
      #dmh-download-pane-history > .dmh-settings-group { gap: 4px; padding-block: 6px; }
      #dmh-download-history { min-height: 64px; }
      #dmh-history-pager { padding-top: 4px; }
    }
    @media (max-height: 460px) {
      #dmh-download-pane-history, #dmh-download-pane-history > .dmh-settings-group { height: auto; flex: none; }
      #dmh-download-history { max-height: 55dvh; }
      #dmh-history-pager { position: sticky; bottom: 0; background: var(--dmh-surface); }
    }
    #dmh-download-failure-list { max-height: min(260px, 36dvh); }
    #dmh-download-history li, #dmh-download-failure-list li { display: grid; grid-template-columns: max-content minmax(0, 1fr) max-content; gap: 10px; align-items: center; padding: 9px 2px; border-bottom: 1px solid var(--dmh-border-subtle); font-size: 13px; }
    #dmh-download-history li.dmh-history-empty { display: block; padding: 24px 0; text-align: center; color: var(--dmh-text-muted); }
    #dmh-download-history li span { overflow-wrap: anywhere; }
    #dmh-download-history time { font-size: 12px; color: var(--dmh-text-muted); }
    #dmh-download-history a, #dmh-download-failure-list a { color: var(--dmh-accent); font-weight: 600; }
    #dmh-download-failure-list div { display: grid; gap: 3px; overflow-wrap: anywhere; line-height: 1.4; }
    #dmh-download-failure-list small { color: var(--dmh-danger); font-size: 12px; }
    #dmh-download-failure-list .dmh-download-retry { min-width: 56px; }
    #dmh-download-failure-list .dmh-download-dismiss { min-width: 48px; }
    .dmh-ugoira-settings [hidden] { display: none; }
    .dmh-ugoira-settings { display: flex; flex-direction: column; gap: 0; }
    @media (max-width: 480px) {
      #dmh-download-failure-list li { grid-template-columns: minmax(0, 1fr) max-content; gap: 4px 8px; }
      #dmh-download-failure-list div { grid-column: 1; }
      #dmh-download-failure-list .dmh-download-failure-actions { grid-column: 2; grid-row: 1 / 3; flex-direction: column; align-items: stretch; }
    }
    @media (max-width: 580px) {
      #dmh-download-history li { grid-template-columns: max-content minmax(0, 1fr); }
      #dmh-download-history time { grid-column: 2; }
    }
    @keyframes dmh-download-spin { to { transform: rotate(360deg); } }
    .dmh-video-badge { position: absolute; top: 6px; right: 6px; padding: 2px 6px; color: #fff; font-size: 12px; border-radius: 4px; background: rgba(0,0,0,.62); }
    .dmh-message { padding: 24px; text-align: center; color: var(--dmh-text-muted); }
    .dmh-settings-overlay { position: fixed; inset: 0; z-index: 300; background: var(--dmh-overlay); opacity: 0; pointer-events: none; transition: opacity .22s ease; }
    .dmh-settings-overlay.dmh-open { opacity: 1; pointer-events: auto; }
    .dmh-settings-panel { position: fixed; top: 50%; right: 12px; bottom: auto; z-index: 301; display: flex; flex-direction: column; height: fit-content; max-height: calc(100dvh - 24px); width: min(880px, calc(100vw - 24px)); padding: 0; border: 1px solid var(--dmh-border-subtle); border-radius: 12px; background: var(--dmh-surface); box-shadow: -8px 0 24px var(--dmh-shadow); opacity: 0; pointer-events: none; transform: translate(100%, -50%); transition: transform .22s ease, opacity .22s ease; }
    .dmh-settings-panel.dmh-open { opacity: 1; pointer-events: auto; transform: translate(0, -50%); }
    .dmh-settings-header { display: flex; align-items: center; justify-content: space-between; min-height: 56px; flex: 0 0 auto; padding: 0 16px; border-bottom: 1px solid var(--dmh-border-subtle); }
    .dmh-settings-header h2 { margin: 0; font-size: 18px; font-weight: 700; line-height: 1; color: var(--dmh-text-strong); }
    .dmh-settings-close { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--dmh-text-muted); cursor: pointer; }
    .dmh-settings-close:hover { background: var(--dmh-accent-soft); color: var(--dmh-accent); }
    .dmh-settings-close:focus-visible { outline: 2px solid var(--dmh-focus-ring); outline-offset: 2px; }
    .dmh-settings-close svg { width: 22px; height: 22px; fill: currentColor; stroke: none; }
    .dmh-settings-content { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; gap: 14px; min-height: 0; padding: 16px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
    .dmh-settings-group { display: flex; flex-direction: column; gap: 10px; min-width: 0; padding: 14px; border: 1px solid var(--dmh-border-subtle); border-radius: 8px; }
    .dmh-settings-group-masonry { grid-row: span 3; }
    .dmh-settings-group .dmh-setting-section + .dmh-setting-section { padding-top: 10px; border-top: 1px solid var(--dmh-border-subtle); }
    .dmh-settings-group .dmh-setting-row { gap: 12px; }
    .dmh-settings-group .dmh-setting-row:has(select) { flex-wrap: wrap; }
    .dmh-settings-group .dmh-setting-row:has(select) .dmh-setting-copy { flex-basis: 150px; }
    .dmh-settings-group .dmh-setting-select { flex: 0 0 auto; width: auto; min-width: 136px; max-width: 100%; }
    .dmh-settings-footer { display: flex; flex: 0 0 auto; justify-content: center; padding: 10px 18px; border-top: 1px solid var(--dmh-border-subtle); }
    #dmh-app .dmh-settings-github { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; border-radius: 50%; color: var(--dmh-text-muted); text-decoration: none; }
    #dmh-app .dmh-settings-github:hover { background: var(--dmh-accent-soft); color: var(--dmh-accent); }
    #dmh-app .dmh-settings-github:focus-visible { outline: 2px solid var(--dmh-focus-ring); outline-offset: 2px; }
    .dmh-settings-github svg { width: 22px; height: 22px; fill: currentColor; }
    #dmh-app .dmh-settings-editor { position: fixed; inset: 0; width: min(580px, calc(100vw - 32px)); max-width: none; height: fit-content; max-height: calc(100dvh - 32px); margin: auto; padding: 0; border: 1px solid var(--dmh-border-subtle); border-radius: 12px; background: var(--dmh-surface); color: var(--dmh-text-strong); box-shadow: 0 16px 48px var(--dmh-shadow-strong); overflow: hidden; }
    #dmh-app .dmh-settings-editor:not([open]) { display: none; }
    #dmh-app .dmh-settings-editor[open] { display: flex; flex-direction: column; }
    .dmh-settings-editor::backdrop { background: var(--dmh-dialog-overlay); }
    #dmh-app .dmh-viewer-blacklist-dialog { position: fixed; inset: 0; width: min(620px, calc(100vw - 32px)); max-width: none; max-height: calc(100dvh - 32px); margin: auto; padding: 0; border: 1px solid var(--dmh-border-subtle); border-radius: 8px; background: var(--dmh-surface); color: var(--dmh-text-strong); box-shadow: 0 16px 48px var(--dmh-shadow-strong); overflow: hidden; }
    .dmh-viewer-blacklist-dialog::backdrop { background: var(--dmh-dialog-overlay); }
    .dmh-viewer-blacklist-content { display: flex; flex-direction: column; gap: 14px; padding: 18px; }
    .dmh-viewer-blacklist-content > p { margin: 0; color: var(--dmh-text-muted); font-size: 13px; line-height: 1.5; }
    .dmh-viewer-blacklist-choices { display: flex; flex-wrap: wrap; align-content: flex-start; gap: 7px; max-height: min(50vh, 420px); overflow-y: auto; overscroll-behavior: contain; }
    #dmh-app .dmh-viewer-blacklist-choice { max-width: 100%; min-height: 30px; padding: 5px 10px; overflow-wrap: anywhere; border: 1px solid transparent; border-radius: 999px; font: 600 12px/1.35 Arial, sans-serif; text-align: left; cursor: pointer; transition: background-color .14s ease, border-color .14s ease, color .14s ease, filter .14s ease; }
    #dmh-app .dmh-viewer-blacklist-choice:hover { filter: brightness(.96); }
    #dmh-app .dmh-viewer-blacklist-choice[aria-pressed="true"] { color: var(--dmh-tag-selected-text); filter: none; }
    #dmh-app .dmh-viewer-blacklist-choice.dmh-pill-id[aria-pressed="true"] { border-color: var(--dmh-tag-general-selected); background: var(--dmh-tag-general-selected); }
    #dmh-app .dmh-viewer-blacklist-choice.dmh-pill-artist[aria-pressed="true"] { border-color: var(--dmh-tag-artist-selected); background: var(--dmh-tag-artist-selected); }
    #dmh-app .dmh-viewer-blacklist-choice.dmh-pill-copyright[aria-pressed="true"] { border-color: var(--dmh-tag-copyright-selected); background: var(--dmh-tag-copyright-selected); }
    #dmh-app .dmh-viewer-blacklist-choice.dmh-pill-character[aria-pressed="true"] { border-color: var(--dmh-tag-character-selected); background: var(--dmh-tag-character-selected); }
    #dmh-app .dmh-viewer-blacklist-choice:focus-visible { outline: 0; box-shadow: inset 0 0 0 2px var(--dmh-focus-ring); }
    .dmh-viewer-blacklist-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 32px; }
    #dmh-viewer-blacklist-status { min-width: 0; color: var(--dmh-text-muted); font-size: 12px; line-height: 1.35; }
    .dmh-settings-editor .dmh-settings-header { flex: 0 0 auto; }
    .dmh-settings-editor-content { min-height: 0; padding: 20px; overflow-y: auto; overscroll-behavior: contain; }
    #dmh-app .dmh-setting-editor-button { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; min-height: 42px; padding: 10px 12px; border: 1px solid var(--dmh-border); border-radius: 6px; background: var(--dmh-surface-muted); color: var(--dmh-text-strong); font: 700 13px Arial, sans-serif; cursor: pointer; box-shadow: none; }
    #dmh-app .dmh-setting-editor-button:hover { background: var(--dmh-surface-hover); }
    #dmh-app .dmh-setting-editor-button:focus-visible { outline: 2px solid var(--dmh-accent); outline-offset: 2px; }
    .dmh-settings-group-title { margin: 0; color: var(--dmh-text-strong); font-size: 14px; font-weight: 700; line-height: 1.4; }
    .dmh-blacklist-rules { box-sizing: border-box; width: 100%; min-height: 132px; resize: vertical; padding: 9px 10px; border: 1px solid var(--dmh-border-strong); border-radius: 6px; background: var(--dmh-surface); color: var(--dmh-text-strong); font: 13px/1.45 ui-monospace, SFMono-Regular, Consolas, monospace; }
    .dmh-blacklist-rules:focus { border-color: var(--dmh-accent); outline: 2px solid var(--dmh-focus-glow); }
    .dmh-blacklist-rules[readonly] { background: var(--dmh-surface-muted); color: var(--dmh-text-muted); }
    .dmh-blacklist-composer { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) 36px; gap: 8px; }
    .dmh-blacklist-composer input { width: 100%; height: 36px; padding: 0 11px; border: 1px solid var(--dmh-border-strong); border-radius: 6px; background: var(--dmh-surface); color: var(--dmh-text-strong); font: 13px/1.4 ui-monospace, SFMono-Regular, Consolas, monospace; outline: 0; }
    .dmh-blacklist-composer input:focus { border-color: var(--dmh-accent); box-shadow: 0 0 0 3px var(--dmh-focus-shadow); }
    #dmh-app .dmh-blacklist-composer > button { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; padding: 0; border: 1px solid var(--dmh-accent); border-radius: 6px; background: var(--dmh-accent); color: #fff; cursor: pointer; }
    #dmh-app .dmh-blacklist-composer > button:disabled { opacity: .55; cursor: default; }
    .dmh-blacklist-composer > button svg { width: 18px; height: 18px; }
    .dmh-blacklist-rule-list { display: flex; flex-wrap: wrap; align-content: flex-start; gap: 7px; max-height: 280px; padding: 2px; overflow-y: auto; overscroll-behavior: contain; }
    .dmh-blacklist-rule { display: inline-flex; flex: 0 1 auto; align-items: center; gap: 3px; max-width: 100%; min-height: 32px; padding: 3px 3px 3px 10px; border: 1px solid var(--dmh-border); border-radius: 999px; background: var(--dmh-accent-control); color: var(--dmh-accent); }
    .dmh-blacklist-rule code { min-width: 0; overflow-wrap: anywhere; color: inherit; font: 600 12px/1.4 ui-monospace, SFMono-Regular, Consolas, monospace; }
    #dmh-app .dmh-blacklist-rule button { display: inline-flex; flex: 0 0 auto; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: currentColor; cursor: pointer; opacity: .62; }
    #dmh-app .dmh-blacklist-rule button:hover, #dmh-app .dmh-blacklist-rule button:focus-visible { background: var(--dmh-surface-hover); color: var(--dmh-danger); opacity: 1; }
    .dmh-blacklist-rule button svg { width: 14px; height: 14px; }
    .dmh-blacklist-empty { padding: 24px 12px; border: 1px dashed var(--dmh-border); border-radius: 6px; color: var(--dmh-text-muted); font-size: 13px; text-align: center; }
    .dmh-blacklist-raw { border-top: 1px solid var(--dmh-border-subtle); padding-top: 8px; }
    .dmh-blacklist-raw summary { color: var(--dmh-text-muted); font-size: 12px; font-weight: 700; cursor: pointer; user-select: none; }
    .dmh-blacklist-raw[open] summary { margin-bottom: 8px; }


    .dmh-setting-help { color: var(--dmh-text-muted); font-size: 12px; line-height: 1.45; }

    .dmh-blacklist-status { min-width: 0; color: var(--dmh-text-muted); font-size: 12px; line-height: 1.35; }
    .dmh-blacklist-status.dmh-error { color: var(--dmh-danger); }
    #dmh-app .dmh-blacklist-save { flex: 0 0 auto; min-height: 32px; padding: 0 12px; border: 1px solid var(--dmh-accent); border-radius: 6px; background: var(--dmh-accent); color: #fff; font-size: 13px; font-weight: 600; cursor: pointer; box-shadow: none; transition: background .16s ease, border-color .16s ease; }
    #dmh-app .dmh-blacklist-save:hover { border-color: var(--dmh-accent-hover); background: var(--dmh-accent-hover); color: #fff; }
    #dmh-app .dmh-blacklist-save:active { border-color: var(--dmh-accent-active); background: var(--dmh-accent-active); }
    #dmh-app .dmh-blacklist-save:focus-visible { outline: 2px solid var(--dmh-focus-ring); outline-offset: 2px; }
    #dmh-app .dmh-blacklist-save:disabled, #dmh-app .dmh-blacklist-save:disabled:hover { border-color: var(--dmh-accent); background: var(--dmh-accent); color: #fff; opacity: .6; cursor: default; }
    .dmh-setting-section { display: flex; flex-direction: column; gap: 10px; }
    .dmh-setting-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 36px; }
    .dmh-setting-copy { display: flex; flex: 1 1 auto; min-width: 0; flex-direction: column; gap: 3px; text-align: left; }
    .dmh-setting-copy .dmh-setting-help { overflow-wrap: anywhere; }
    .dmh-setting-stack { display: flex; flex-direction: column; gap: 10px; }
    .dmh-setting-label { color: var(--dmh-text-strong); font-size: 13px; font-weight: 700; line-height: 1.3; }
    .dmh-setting-select { width: 148px; height: 34px; padding: 0 30px 0 10px; border: 1px solid var(--dmh-border); border-radius: 6px; background: var(--dmh-surface); color: var(--dmh-text-strong); font: 700 13px Arial, "Helvetica Neue", sans-serif; outline: 0; cursor: pointer; }
    .dmh-setting-select option { font: 700 13px Arial, "Helvetica Neue", sans-serif; }
    .dmh-setting-select:focus-visible { border-color: var(--dmh-accent); box-shadow: 0 0 0 3px var(--dmh-focus-shadow); }
    .dmh-setting-select-full { width: 100%; }
    .dmh-setting-number { width: 96px; height: 34px; padding: 0 10px; border: 1px solid var(--dmh-border); border-radius: 6px; background: var(--dmh-surface); color: var(--dmh-text-strong); font: 700 13px Arial, "Helvetica Neue", sans-serif; outline: 0; }
    .dmh-setting-number:focus-visible { border-color: var(--dmh-accent); box-shadow: 0 0 0 3px var(--dmh-focus-shadow); }
    .dmh-tag-click-select { width: 210px; }
    .dmh-setting-switch { display: inline-flex; flex: 0 0 auto; align-items: center; width: 48px; height: 28px; cursor: pointer; }
    .dmh-setting-switch input { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
    .dmh-setting-switch-track { position: relative; width: 48px; height: 28px; border-radius: 999px; background: var(--dmh-border); transition: background .18s ease, box-shadow .18s ease; }
    .dmh-setting-switch-track::after { content: ''; position: absolute; top: 3px; left: 3px; width: 22px; height: 22px; border-radius: 50%; background: var(--dmh-switch-thumb); box-shadow: 0 1px 3px var(--dmh-shadow); transition: transform .18s ease; }
    .dmh-setting-switch input:checked + .dmh-setting-switch-track { background: var(--dmh-accent); }
    .dmh-setting-switch input:checked + .dmh-setting-switch-track::after { transform: translateX(20px); }
    .dmh-setting-switch input:focus-visible + .dmh-setting-switch-track { box-shadow: 0 0 0 3px var(--dmh-focus-glow); }
    #dmh-app #dmh-download-editor { width: min(640px, calc(100vw - 32px)); }
    .dmh-template-workspace { position: relative; display: flex; flex-direction: column; min-height: 0; }
    .dmh-template-tools { grid-column: 1 / -1; margin-block: 4px; padding: 6px; border: 1px solid var(--dmh-border); border-radius: 10px; background: var(--dmh-surface); box-shadow: 0 3px 12px var(--dmh-shadow); }
    @media (min-width: 600px) and (max-width: 939px), (min-width: 600px) and (max-height: 399px) {
      .dmh-template-tokens { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @media (min-width: 940px) and (min-height: 400px) {
      /* Keep the dialog centered until the floating tools need the right margin. */
      #dmh-app #dmh-download-editor { right: max(0px, 1200px - 100vw); overflow: visible; }
      .dmh-template-tools { position: absolute; left: calc(100% + 14px); width: 250px; margin: 0; }
      .dmh-template-tools:not(.dmh-target-offscreen)::before { content: ""; position: absolute; top: var(--dmh-arrow-y); left: 0; width: 12px; height: 12px; transform: translate(-55%, -50%) rotate(45deg); background: var(--dmh-surface); border: solid var(--dmh-border); border-width: 0 0 1px 1px; }
    }
    .dmh-template-tokens { display: grid; }
    #dmh-app .dmh-template-tokens button { display: grid; grid-template-columns: auto 1fr; gap: 10px; align-items: baseline; width: 100%; min-height: 32px; padding: 6px; border: 0; border-radius: 6px; background: transparent; color: var(--dmh-text-muted); font: 12px/1.45 system-ui, sans-serif; text-align: left; white-space: normal; cursor: pointer; box-shadow: none; }
    #dmh-app .dmh-template-tokens code { min-width: 10ch; color: var(--dmh-accent); font: 700 12px Consolas, monospace; }
    #dmh-app .dmh-template-tokens button:is(:hover,:focus-visible) { background: var(--dmh-surface-muted); color: var(--dmh-text-strong); }
    #dmh-app .dmh-reset-source[hidden] { display: none; }
    #dmh-app .dmh-reset-source { grid-area: 1 / 2; justify-self: end; z-index: 1; display: grid; place-items: center; width: 28px; height: 28px; margin-right: 3px; padding: 0; border: 0; border-radius: 5px; background: transparent; color: var(--dmh-text-muted); cursor: pointer; box-shadow: none; }
    #dmh-app .dmh-reset-source:is(:hover,:focus-visible) { background: var(--dmh-surface-muted); color: var(--dmh-accent); }
    #dmh-app .dmh-reset-source:focus-visible { outline: 2px solid var(--dmh-focus-ring); }
    #dmh-template-content { padding-block: 12px 16px; scroll-padding-block: 32px 58px; }
    .dmh-download-template-row:has(.dmh-template-tools) .dmh-download-template-label { color: var(--dmh-accent); }
    .dmh-download-template-row:has(.dmh-template-tools) .dmh-download-template-input:valid:not(:focus) { border-color: var(--dmh-focus-ring); }
    .dmh-download-template-list { display: grid; gap: 10px; }
    .dmh-download-template-row { display: grid; grid-template-columns: 66px minmax(0, 1fr); gap: 3px 8px; align-items: center; }
    .dmh-download-template-input:has(+ .dmh-reset-source:not([hidden])) { padding-right: 34px; }
    .dmh-download-preview { margin: 4px 4px 0; padding: 9px 4px 4px; border-top: 1px solid var(--dmh-border-subtle); max-height: 6em; overflow-y: auto; scrollbar-width: thin; overflow-wrap: anywhere; color: var(--dmh-text-strong); font: 12px/1.45 Consolas, monospace; }
    .dmh-download-template-row:has(input:invalid) .dmh-download-preview { color: var(--dmh-danger); }
    .dmh-download-template-label { color: var(--dmh-text-muted); font-size: 12px; font-weight: 700; line-height: 1.2; }
    .dmh-download-template-input { grid-area: 1 / 2; min-width: 0; width: 100%; height: 34px; padding: 0 10px; border: 1px solid var(--dmh-border); border-radius: 6px; background: var(--dmh-surface); color: var(--dmh-text-strong); font: 600 12px Consolas, "Courier New", monospace; outline: 0; }
    .dmh-download-template-input:focus { border-color: var(--dmh-accent); box-shadow: 0 0 0 3px var(--dmh-focus-shadow); }
    .dmh-download-template-input:invalid { border-color: var(--dmh-danger); }
    .dmh-download-template-actions, .dmh-blacklist-actions { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 12px; }
    .dmh-download-template-actions > [role="status"], .dmh-blacklist-actions > [role="status"] { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .dmh-download-template-actions:has(.dmh-download-template-status:not(:empty)) .dmh-setting-help { display: none; }
    .dmh-download-template-status:empty { display: none; }
    .dmh-download-template-status { min-width: 0; color: var(--dmh-text-muted); font-size: 12px; line-height: 1.35; }
    .dmh-download-template-buttons, .dmh-blacklist-buttons { display: flex; flex-shrink: 0; justify-content: flex-end; align-items: center; gap: 8px; }
    .dmh-download-template-actions { flex: none; flex-wrap: wrap; border-top: 1px solid var(--dmh-border-subtle); padding: 12px 20px; }
    .dmh-download-template-buttons { margin-left: auto; }
    @media (max-width: 510px) {
      #dmh-template-content, .dmh-template-tools, .dmh-download-template-actions { padding-inline: 12px; }
      .dmh-download-template-actions { gap: 6px; }
      .dmh-download-template-actions > [role="status"] { flex-basis: 100%; }
      #dmh-app .dmh-download-template-buttons button { padding-inline: 8px; }
    }
    @media (max-height: 399px) {
      #dmh-app #dmh-download-editor { overflow-y: auto; }
      #dmh-template-content { flex: none; overflow: visible; }
    }


    #dmh-app .dmh-template-reset { min-height: 32px; padding: 0 12px; border-radius: 6px; font-size: 13px; font-weight: 600; cursor: pointer; box-shadow: none; }
    #dmh-app .dmh-template-reset { border: 1px solid var(--dmh-border); background: var(--dmh-surface-muted); color: var(--dmh-text-strong); }
    #dmh-app .dmh-template-reset:hover { border-color: var(--dmh-border-strong); background: var(--dmh-surface-hover); color: var(--dmh-text-strong); }
    #dmh-app .dmh-template-reset:focus-visible { outline: 2px solid var(--dmh-focus-ring); outline-offset: 2px; }
    #dmh-download-notice {
      position: fixed; inset: 76px 16px auto auto; margin: 0; z-index: 225; box-sizing: border-box;
      width: max-content; max-width: calc(100vw - 32px); padding: 12px 14px; border: 1px solid var(--dmh-border);
      border-radius: 12px; color: var(--dmh-text); background: var(--dmh-surface); box-shadow: 0 5px 20px var(--dmh-shadow);
      font-size: 14px; line-height: 1.5;
    }
    #dmh-download-notice:not([hidden]) { display: flex; gap: 12px; align-items: center; }
    #dmh-download-notice [hidden], #dmh-download-notice[hidden] { display: none; }
    #dmh-download-notice div { min-width: 0; max-width: 340px; overflow-wrap: anywhere; }
    #dmh-download-notice small { display: block; color: var(--dmh-text-muted); font-size: 12px; }
    #dmh-download-notice button { flex: none; }
    #dmh-app #dmh-download-notice .dmh-icon-button { width: 26px; min-width: 26px; height: 26px; background: transparent; color: var(--dmh-text-muted); border: 0; cursor: pointer; }
    #dmh-download-notice svg { width: 16px; height: 16px; }
    .dmh-snackbar { position: fixed; top: 72px; left: 50%; z-index: 220; max-width: min(520px, calc(100vw - 32px)); padding: 10px 18px; border: 1px solid var(--dmh-snackbar-border); border-radius: 4px; background: var(--dmh-snackbar-bg); color: #fff; font-size: 14px; line-height: 1.45; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; box-shadow: 0 6px 18px var(--dmh-shadow-strong); opacity: 0; pointer-events: none; transform: translate(-50%, -12px); transition: opacity .18s ease, transform .18s ease; }
    .dmh-snackbar.dmh-open { opacity: 1; transform: translate(-50%, 0); }
    #dmh-app .dmh-search-panel { position: absolute; grid-column: 2 / -1; top: 42px; left: 0; z-index: 20; width: min(496px, 100%); max-height: min(720px, calc(100dvh - 150px)); overflow: auto; scrollbar-width: none; padding: 14px; border: 1px solid var(--dmh-border); border-radius: 8px; background: var(--dmh-surface); box-shadow: 0 8px 24px var(--dmh-shadow); white-space: normal; }
    #dmh-app #dmh-sort-panel { grid-column: 1 / 4; top: calc(50% + 26px); left: auto; right: 0; width: max-content; min-width: min(120px, 100%); max-width: 100%; padding: 4px; scrollbar-width: thin; overscroll-behavior: contain; }
    #dmh-app #dmh-sort-panel button { display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; min-height: 36px; padding: 6px 10px; border: 0; border-radius: 5px; background: transparent; text-align: left; }
    #dmh-app #dmh-sort-panel button:hover { background: var(--dmh-surface-hover); }
    #dmh-app #dmh-sort-panel button[aria-current], #dmh-app #dmh-sort-toggle[aria-expanded="true"] { color: var(--dmh-accent); background: var(--dmh-accent-soft); }
    #dmh-app #dmh-sort-panel button svg { flex: none; }
    #dmh-app #dmh-sort-panel button:not([aria-current]) svg { visibility: hidden; }
    #dmh-app #dmh-sort-panel.dmh-pointer-open button:focus { outline: none; }
    @media (pointer: coarse) { #dmh-app #dmh-sort-panel button { min-height: 44px; } }
    #dmh-app .dmh-search-panel::-webkit-scrollbar { display: none; }
    #dmh-app .dmh-search-panel[hidden], #dmh-app #dmh-search-library[hidden], #dmh-app #dmh-search-popular[hidden], #dmh-app #dmh-ac[hidden] { display: none; }
    #dmh-app .dmh-search-panel h3 { margin: 0 0 12px; color: var(--dmh-text); font-size: 14px; font-weight: 500; }
    #dmh-app #dmh-tag-details-toggle[aria-expanded="true"]::after { display: none; }
    #dmh-app #dmh-tag-details-panel { max-height: min(380px, 45dvh); scrollbar-width: thin; overscroll-behavior: contain; overflow-wrap: anywhere; font-size: 13px; line-height: 1.7; color: var(--dmh-text-muted); }
    #dmh-app #dmh-tag-details-panel::-webkit-scrollbar { display: initial; }
    #dmh-app #dmh-tag-details-panel h3 { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin: 0; }
    #dmh-app #dmh-tag-details-panel h3 > span { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 8px; min-width: 0; }
    #dmh-app #dmh-tag-details-panel small { color: var(--dmh-text-muted); font-size: 12px; font-weight: 400; }
    #dmh-app #dmh-tag-details-panel p { margin: 8px 0 0; white-space: pre-line; text-wrap: pretty; }
    #dmh-app #dmh-tag-details-panel section { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 16px; margin-top: 16px; font-size: 12px; line-height: 1.75; }
    #dmh-app #dmh-tag-details-panel h4 { flex-basis: 100%; margin: 0; font-size: 13px; font-weight: 500; color: var(--dmh-text); }
    #dmh-app #dmh-tag-details-panel a { max-width: 100%; min-height: 24px; line-height: 2; font-size: 12px; font-weight: 400; color: color-mix(in srgb, var(--dmh-accent) 65%, var(--dmh-text-muted)); text-decoration: underline; text-decoration-color: var(--dmh-border); text-underline-offset: 3px; }
    #dmh-app #dmh-tag-details-panel h3 a { flex: none; }
    #dmh-app #dmh-tag-details-panel a:is(:hover, :focus-visible) { color: var(--dmh-accent); text-decoration-color: currentColor; }
    #dmh-app #dmh-tag-details-panel a:focus-visible { outline: 2px solid var(--dmh-accent); outline-offset: 2px; }
    #dmh-app #dmh-tag-details-panel .dmh-account-group { display: grid; grid-template-columns: min(33%, 9em) minmax(0, 1fr); column-gap: 14px; width: 100%; line-height: 2; }
    #dmh-app #dmh-tag-details-panel .dmh-account-group > div { display: flex; flex-wrap: wrap; gap: 2px 16px; }
    #dmh-app #dmh-tag-details-panel .dmh-account-group small { display: inline-block; white-space: nowrap; }
    #dmh-app .dmh-search-panel button { color: inherit; cursor: pointer; font: inherit; }
    #dmh-app .dmh-search-history-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 12px; }
    #dmh-app .dmh-search-history-heading h3 { margin: 0; }
    #dmh-app #dmh-search-history-toggle { display: flex; align-items: center; justify-content: center; gap: 4px; min-height: 28px; margin: 8px auto 0; padding: 2px 8px; border: 0; border-radius: 4px; background: transparent; color: var(--dmh-text-muted); font-size: 12px; }
    #dmh-app #dmh-search-history-toggle:hover { background: var(--dmh-accent-soft); color: var(--dmh-accent); }
    #dmh-app #dmh-search-history-toggle svg { width: 12px; height: 12px; flex-shrink: 0; }
    #dmh-app #dmh-search-history-toggle[aria-expanded="true"] svg { transform: rotate(180deg); }
    #dmh-app .dmh-search-chips { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    #dmh-app .dmh-search-entry { position: relative; min-width: 0; border-radius: 4px; background: var(--dmh-surface-muted); }
    #dmh-app .dmh-search-entry:hover { background: var(--dmh-surface-hover); }
    #dmh-app .dmh-search-entry button { border: 0; border-radius: 4px; background: transparent; }
    #dmh-app .dmh-search-entry .dmh-search-query { display: flex; align-items: center; width: 100%; min-width: 0; height: 44px; padding: 4px 28px 4px 30px; text-align: left; font-size: 12px; }
    #dmh-app .dmh-search-label { display: flex; flex-direction: column; width: 100%; min-width: 0; gap: 2px; }
    #dmh-app .dmh-search-label-inline { flex-direction: row; align-items: baseline; gap: 6px; }
    #dmh-app .dmh-search-query-original, #dmh-app .dmh-search-query-cn { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.4; }
    #dmh-app .dmh-search-query-cn { color: var(--dmh-text-muted); font-size: 12px; }
    #dmh-app .dmh-search-label-inline .dmh-search-query-original, #dmh-app .dmh-search-label-inline .dmh-search-query-cn { flex: 0 1 auto; }
    #dmh-app .dmh-search-entry .dmh-search-pin, #dmh-app .dmh-search-entry .dmh-search-remove { position: absolute; top: 3px; display: grid; place-items: center; width: 24px; height: 24px; padding: 4px; border-radius: 4px; background: transparent; color: var(--dmh-text-muted); }
    #dmh-app .dmh-search-entry .dmh-search-pin { left: 3px; }
    #dmh-app .dmh-search-entry .dmh-search-remove { right: 3px; opacity: 0; pointer-events: none; }
    #dmh-app .dmh-search-entry-pinned .dmh-search-pin { color: var(--dmh-accent); }
    #dmh-app .dmh-search-entry-pinned .dmh-search-pin svg { fill: currentColor; }
    #dmh-app .dmh-search-entry .dmh-search-drag, #dmh-app .dmh-search-entry .dmh-search-drag:hover, #dmh-app .dmh-search-entry .dmh-search-drag:focus, #dmh-app .dmh-search-entry .dmh-search-drag:active { position: absolute; top: calc(50% - 14px); right: 2px; display: grid; place-items: center; width: 28px; min-width: 0; height: 28px; min-height: 0; margin: 0; padding: 5px; border: 0; border-radius: 4px; outline: 0; background: transparent; color: var(--dmh-text-muted); box-shadow: none; filter: none; transform: none; appearance: none; cursor: grab; touch-action: none; user-select: none; -webkit-tap-highlight-color: transparent; opacity: .6; transition: color .12s ease, opacity .12s ease; }
    #dmh-app .dmh-search-entry:hover .dmh-search-drag, #dmh-app .dmh-search-entry .dmh-search-drag:hover, #dmh-app .dmh-search-entry .dmh-search-drag:focus-visible { color: var(--dmh-accent); opacity: 1; }
    #dmh-app .dmh-search-entry .dmh-search-drag:focus-visible { outline: 2px solid var(--dmh-focus-ring); outline-offset: -2px; }
    #dmh-app .dmh-search-entry .dmh-search-drag svg { width: 16px; height: 16px; }
    #dmh-app .dmh-search-entry.dmh-search-dragging, #dmh-app .dmh-search-entry.dmh-search-dragging:hover { background: var(--dmh-accent-soft); outline: 1px dashed var(--dmh-accent-muted); outline-offset: -1px; }
    #dmh-app .dmh-search-entry.dmh-search-dragging > * { opacity: 0 !important; }
    #dmh-app .dmh-search-entry.dmh-search-drag-preview { position: fixed; z-index: 1000; margin: 0; pointer-events: none; background: var(--dmh-surface); outline: 1px solid var(--dmh-border); box-shadow: 0 8px 24px var(--dmh-shadow); opacity: .98; will-change: transform; }
    #dmh-app .dmh-search-drag-preview button { font: inherit; box-shadow: none; }
    #dmh-app .dmh-search-drag-preview .dmh-search-query { color: var(--dmh-text); }
    #dmh-app .dmh-search-drag-preview .dmh-search-drag { color: var(--dmh-accent); opacity: 1; }
    #dmh-app.dmh-search-sorting, #dmh-app.dmh-search-sorting * { cursor: grabbing !important; user-select: none; }
    #dmh-app .dmh-search-entry svg { width: 14px; height: 14px; }
    #dmh-app .dmh-search-entry .dmh-search-pin svg { width: 16px; height: 16px; }
    #dmh-app .dmh-search-remove svg { fill: currentColor; }
    #dmh-app .dmh-search-pin:hover, #dmh-app .dmh-search-remove:hover { background: var(--dmh-accent-soft); color: var(--dmh-accent); }
    #dmh-app .dmh-search-entry:hover .dmh-search-remove, #dmh-app .dmh-search-entry:focus-within .dmh-search-remove { opacity: 1; pointer-events: auto; }
    @media (hover: none) { #dmh-app .dmh-search-entry .dmh-search-remove { opacity: 1; pointer-events: auto; } }
    #dmh-app .dmh-search-empty { grid-column: 1 / -1; margin: 4px 0; padding: 8px 0; color: var(--dmh-text-muted); font-size: 13px; }
    #dmh-app #dmh-search-popular { margin-top: 20px; }
    #dmh-app .dmh-search-popular-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 16px; }
    @media (max-width: 420px) { #dmh-app .dmh-search-popular-grid { grid-template-columns: minmax(0, 1fr); } }
    #dmh-app .dmh-search-popular-grid button { display: flex; align-items: baseline; gap: 8px; min-width: 0; min-height: 34px; padding: 6px 10px; border: 0; border-radius: 4px; background: transparent; text-align: left; font-size: 13px; }
    #dmh-app .dmh-search-popular-grid button:hover { background: var(--dmh-surface-muted); }
    #dmh-app .dmh-search-popular-query { flex: 1; min-width: 0; }
    #dmh-app .dmh-search-rank { flex: 0 0 16px; line-height: 1.5; text-align: right; color: var(--dmh-text-muted); }
    #dmh-app .dmh-search-popular-grid button:nth-child(-n+3) .dmh-search-rank { color: var(--dmh-accent); }
    #dmh-app .dmh-search-panel button:focus-visible { outline: 2px solid var(--dmh-focus-ring); outline-offset: -2px; }
    #dmh-app .dmh-search-panel .dmh-ac { padding: 0; }
    .dmh-ac-item { display: flex; align-items: center; width: 100%; min-height: 32px; padding: 0 12px; border: 0; border-radius: 4px; background: transparent; color: inherit; text-align: left; cursor: pointer; }
    .dmh-ac-item:hover { background: var(--dmh-surface-muted); box-shadow: none; }
    .dmh-ac-item.dmh-selected, .dmh-ac-item.dmh-selected:hover { background: var(--dmh-accent-soft); box-shadow: inset 3px 0 0 var(--dmh-accent); }
    .dmh-ac-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
    .dmh-ac-artist { color: var(--dmh-tag-artist); }
    .dmh-ac-copyright { color: var(--dmh-tag-copyright); }
    .dmh-ac-character { color: var(--dmh-tag-character); }
    .dmh-ac-general { color: var(--dmh-accent); }
    .dmh-ac-meta { color: var(--dmh-text-muted); }
    .dmh-ac-cn { color: inherit; font-size: 12px; white-space: nowrap; }
    #dmh-app .dmh-blacklist-ac { position: absolute; top: 40px; right: 44px; left: 0; z-index: 20; display: none; width: auto; max-height: 320px; overflow: auto; scrollbar-width: none; padding: 4px; border: 1px solid var(--dmh-border); border-radius: 8px; background: var(--dmh-surface); box-shadow: 0 8px 24px var(--dmh-shadow); }
    #dmh-app .dmh-blacklist-ac.dmh-open { display: block; }
    #dmh-app .dmh-blacklist-ac::-webkit-scrollbar { display: none; }
    .dmh-viewer { position: fixed; inset: 0; z-index: 100; display: none; align-items: center; justify-content: center; background: var(--dmh-surface); }
    .dmh-viewer.dmh-open { display: flex; }
    .dmh-viewer img, .dmh-viewer video { display: block; max-width: 100vw; max-height: 100vh; object-fit: contain; }
    .dmh-viewer img[hidden], .dmh-viewer video[hidden] { display: none; }
    .dmh-viewer video { background: #000; }
    .dmh-viewer .dmh-swipe-preview { position: absolute; inset: 0; margin: auto; pointer-events: none; }
    .dmh-viewer.dmh-zoom-mode #dmh-viewer-img { touch-action: none; }
    .img_detail_loading { position: absolute; top: 0; left: 0; z-index: 1; display: flex; justify-content: center; align-items: center; width: 100%; height: 100%; margin: 0; pointer-events: none; }
    .img_detail_loading[hidden] { display: none; }
    #dmh-viewer-progress { position: absolute; top: 50%; left: 50%; z-index: 10; transform: translate(-50%, -50%); }
    .img_detail_loading .v-progress-circular { width: 100px; height: 100px; border: 6px solid var(--dmh-accent-muted); border-top-color: var(--dmh-accent); border-radius: 50%; color: var(--dmh-accent) !important; caret-color: var(--dmh-accent) !important; animation: dmh-progress-circular .82s linear infinite; }
    @keyframes dmh-progress-circular { to { transform: translate(-50%, -50%) rotate(360deg); } }
    .dmh-viewer-error { position: absolute; z-index: 10; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; color: var(--dmh-text-muted); }
    .dmh-viewer-error[hidden] { display: none; }
    .dmh-viewer-error h1 { margin: 0; font-size: 24px; line-height: 1.2; font-weight: 700; color: var(--dmh-text-strong); }
    .fieitW { stroke: none; fill: currentcolor; width: 72px; height: 72px; line-height: 0; font-size: 0; vertical-align: middle; }
    .img_detail_loading img { object-fit: cover; }
    .dmh-viewer.dmh-zoom-mode img { max-width: none; max-height: none; cursor: grab; user-select: none; }
    .dmh-viewer.dmh-zoom-mode img.dmh-dragging { cursor: grabbing; }
    .dmh-viewer-actions { position: absolute; top: 14px; right: 14px; z-index: 3; display: flex; gap: 8px; opacity: 1; transition: opacity .18s ease; }
    .dmh-viewer-button { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; padding: 0; border: 0; border-radius: 50%; background: var(--dmh-accent-control); color: var(--dmh-accent); cursor: pointer; box-shadow: 0 2px 8px var(--dmh-accent-muted); transition: background .16s ease, color .16s ease, transform .16s ease, box-shadow .16s ease; }
    .dmh-viewer-button:hover { background: var(--dmh-accent-control-hover); color: var(--dmh-accent-control-text); transform: translateY(-1px); box-shadow: 0 4px 12px var(--dmh-focus-glow); }
    .dmh-viewer-button[disabled] { opacity: .45; cursor: not-allowed; }
    .dmh-viewer-button svg, .dmh-viewer-nav svg { width: 22px; height: 22px; fill: currentColor; }
    .dmh-viewer-button svg[fill="none"], .dmh-viewer-nav svg[fill="none"] { fill: none; }
    .dmh-viewer-button.dmh-favorited { background: var(--dmh-favorite-bg); color: var(--dmh-favorite); box-shadow: 0 4px 12px var(--dmh-favorite-shadow); }
    .dmh-viewer-button.dmh-active { background: var(--dmh-accent-control-hover); color: var(--dmh-accent-control-text); }
    .dmh-viewer-button.dmh-download-loading, .dmh-viewer-button.dmh-download-loading:hover {
      background: var(--dmh-accent-control); color: var(--dmh-accent); transform: none; cursor: progress;
    }
    #dmh-download.dmh-download-loading[data-download-phase]:not(:hover):not(:focus-visible)::before {
      content: attr(aria-label); position: absolute; top: calc(100% + 8px); left: 50%; transform: translateX(-50%);
      white-space: nowrap; padding: 3px 7px; border-radius: 5px; background: rgba(15,23,36,.88);
      color: white; font: 600 12px/1.35 system-ui, sans-serif; font-variant-numeric: tabular-nums; pointer-events: none;
    }
    #dmh-download.dmh-download-loading[aria-description]:not(:hover):not(:focus-visible)::before { content: attr(aria-description); }
    #dmh-app #dmh-download.dmh-download-loading[data-download-caption]:not(:hover):not(:focus-visible)::before { content: attr(data-download-caption); }
    #dmh-app .dmh-viewer[data-toolbar-position="bottom"] #dmh-download.dmh-download-loading::before { top: auto; bottom: calc(100% + 8px); }
    #dmh-app #dmh-download[data-dmh-tooltip]::after { max-width: min(246px, 75vw); white-space: normal; width: max-content; font-variant-numeric: tabular-nums; }
    #dmh-app #dmh-download.dmh-download-loading[data-dmh-tooltip]::after { left: auto; right: 0; transform: none; }
    .dmh-viewer-nav { position: absolute; top: 50%; z-index: 3; display: inline-flex; align-items: center; justify-content: center; width: 48px; height: 48px; padding: 0; border: 0; border-radius: 50%; background: var(--dmh-accent-control); color: var(--dmh-accent); cursor: pointer; opacity: 1; transform: translateY(-50%); box-shadow: 0 2px 8px var(--dmh-accent-muted); transition: background .16s ease, color .16s ease, opacity .18s ease, transform .16s ease, box-shadow .16s ease; }
    .dmh-viewer-nav:hover { background: var(--dmh-accent-control-hover); color: var(--dmh-accent-control-text); transform: translateY(-50%) scale(1.06); box-shadow: 0 4px 12px var(--dmh-focus-glow); }
    .dmh-viewer-prev { left: 22px; }
    .dmh-viewer-next { right: 22px; }
    .dmh-viewer-info { position: absolute; top: 14px; left: 14px; z-index: 3; display: flex; flex-direction: column; align-items: flex-start; gap: 7px; max-width: min(360px, 36vw); max-height: calc(100vh - 96px); overflow-x: hidden; overflow-y: auto; scrollbar-width: none; opacity: 1; transform: translateY(0); transition: opacity .18s ease, transform .18s ease; pointer-events: none; }
    .dmh-viewer-info::-webkit-scrollbar { display: none; width: 0; height: 0; }
    .dmh-viewer.dmh-history-preview .dmh-viewer-nav:disabled { opacity: .35; cursor: default; transform: translateY(-50%); }
    .dmh-viewer.dmh-history-preview.dmh-chrome-hidden .dmh-viewer-nav { opacity: 0; }
    #dmh-history-position { font-variant-numeric: tabular-nums; pointer-events: none; }
    #dmh-history-position:empty, #dmh-history-new[hidden] { display: none; }
    #dmh-history-new { color: var(--dmh-accent); }
    #dmh-download-history .dmh-history-current { background: var(--dmh-accent-muted); border-radius: 5px; }
    #dmh-history-return { cursor: pointer; height: auto; min-height: 30px; line-height: 1.3; padding: 5px 10px; white-space: normal; }
    #dmh-history-message:empty { display: none; }
    #dmh-history-message { flex: none; color: var(--dmh-text-muted); font-size: 13px; }
    .dmh-viewer.dmh-chrome-hidden .dmh-viewer-info { opacity: 0; transform: translateY(-6px); pointer-events: none; }
    .dmh-viewer.dmh-chrome-hidden .dmh-viewer-info .dmh-info-pill { pointer-events: none; }
    .dmh-viewer.dmh-chrome-hidden .dmh-viewer-actions, .dmh-viewer.dmh-chrome-hidden .dmh-viewer-nav { opacity: 0; pointer-events: none; }
    .dmh-info-pill { display: block; flex: 0 0 auto; max-width: 100%; height: 24px; padding: 0 10px; overflow: hidden; border: 1px solid transparent; border-radius: 999px; font-size: 12px; font-weight: bold; line-height: 24px; text-decoration: none; text-overflow: ellipsis; white-space: nowrap; pointer-events: auto; user-select: none; }
    .dmh-info-pill:hover { text-decoration: none; }
    .dmh-viewer.dmh-select-tags a[data-viewer-tag] { -webkit-user-drag: none; cursor: text; }
    /* Keep the native selection copyable after Alt is released. */
    .dmh-info-pill[data-viewer-tag] { user-select: text; transition: box-shadow .14s ease; }
    .dmh-info-pill[data-viewer-tag]:hover { box-shadow: 0 1px 4px rgba(31,35,40,.14); }
    .dmh-pill-id, .dmh-pill-id:visited { background: var(--dmh-accent-control); color: var(--dmh-accent); }
    .dmh-pill-artist, .dmh-pill-artist:visited { color: var(--dmh-tag-artist); background-color: var(--dmh-tag-artist-bg); border-color: var(--dmh-tag-artist-bg); }
    .dmh-pill-copyright, .dmh-pill-copyright:visited { color: var(--dmh-tag-copyright); background-color: var(--dmh-tag-copyright-bg); border-color: var(--dmh-tag-copyright-bg); }
    .dmh-pill-character, .dmh-pill-character:visited { color: var(--dmh-tag-character); background-color: var(--dmh-tag-character-bg); border-color: var(--dmh-tag-character-bg); }
    #dmh-app .dmh-pill-artist[data-viewer-tag]:hover { color: var(--dmh-tag-artist); background-color: var(--dmh-tag-artist-bg); border-color: var(--dmh-tag-artist-bg); }
    #dmh-app .dmh-pill-copyright[data-viewer-tag]:hover { color: var(--dmh-tag-copyright); background-color: var(--dmh-tag-copyright-bg); border-color: var(--dmh-tag-copyright-bg); }
    #dmh-app .dmh-pill-character[data-viewer-tag]:hover { color: var(--dmh-tag-character); background-color: var(--dmh-tag-character-bg); border-color: var(--dmh-tag-character-bg); }
    .dmh-viewer-tags { position: absolute; left: 28px; bottom: 36px; z-index: 4; max-width: calc(100vw - 56px); }
    .dmh-viewer-tags[hidden], .dmh-viewer-tags-panel[hidden] { display: none; }
    .dmh-viewer.dmh-chrome-hidden .dmh-viewer-tags { visibility: hidden; pointer-events: none; }
    .dmh-viewer-tags-panel { position: absolute; left: calc(100% + 6px); bottom: calc(100% + 4px); display: flex; flex-direction: column; width: 360px; max-width: calc(100vw - 150px); max-height: 35vh; padding: 8px; border: 1px solid rgba(255,255,255,.22); border-radius: 10px; background: rgba(255,255,255,.1); box-shadow: 0 2px 10px rgba(31,35,40,.1); backdrop-filter: blur(8px) saturate(1.1); }
    .dmh-viewer-tags-list { display: flex; flex-wrap: wrap; align-content: flex-start; gap: 5px; overflow-y: auto; min-height: 0; overscroll-behavior: contain; scrollbar-width: none; }
    .dmh-viewer-tags-list::-webkit-scrollbar { display: none; width: 0; height: 0; }
    .dmh-viewer-tags-list .dmh-info-pill, .dmh-viewer-tags-list .dmh-info-pill:visited { height: auto; padding: 0 8px; border-color: rgba(94,119,138,.12); border-radius: 10px; background: rgba(190,207,219,.7); color: #30485a; font-weight: 600; line-height: 22px; white-space: normal; overflow-wrap: anywhere; }
    #dmh-app .dmh-viewer-tags-list .dmh-info-pill:hover { border-color: rgba(94,119,138,.12); background: rgba(190,207,219,.7); color: #30485a; }
    #dmh-viewer-tags-toggle { min-width: 88px; height: 40px; padding: 0 14px; border-color: rgba(255,255,255,.28); background: rgba(190,207,219,.72); color: #30485a; font-size: 13px; line-height: 40px; cursor: pointer; box-shadow: 0 2px 8px rgba(31,35,40,.1); backdrop-filter: blur(6px); transition: background .14s ease, border-color .14s ease, color .14s ease, box-shadow .14s ease; }
    #dmh-viewer-tags-toggle:hover { border-color: rgba(255,255,255,.36); background: rgba(190,207,219,.84); color: #263f50; box-shadow: 0 2px 8px rgba(31,35,40,.12); }
    html[data-dmh-theme="dark"] .dmh-viewer-tags-panel { border-color: var(--dmh-border-strong); background: rgba(33,38,45,.94); box-shadow: 0 8px 24px var(--dmh-shadow-strong); }
    html[data-dmh-theme="dark"] .dmh-viewer-tags-list .dmh-info-pill,
    html[data-dmh-theme="dark"] .dmh-viewer-tags-list .dmh-info-pill:visited { border-color: var(--dmh-border-strong); background: var(--dmh-surface-hover); color: var(--dmh-text); }
    html[data-dmh-theme="dark"] #dmh-app .dmh-viewer-tags-list .dmh-info-pill:hover { border-color: var(--dmh-border-strong); background: var(--dmh-border); color: var(--dmh-text-strong); }
    html[data-dmh-theme="dark"] #dmh-viewer-tags-toggle { border-color: var(--dmh-border-strong); background: rgba(33,38,45,.94); color: var(--dmh-text); box-shadow: 0 2px 8px var(--dmh-shadow); }
    html[data-dmh-theme="dark"] #dmh-viewer-tags-toggle:hover { border-color: var(--dmh-accent); background: var(--dmh-surface-hover); color: var(--dmh-text-strong); box-shadow: 0 2px 8px var(--dmh-shadow-strong); }
    .dmh-viewer[data-toolbar-position="bottom"] .dmh-viewer-actions { top: auto; bottom: 14px; }
    .dmh-viewer[data-toolbar-position="bottom"] .dmh-viewer-info { top: auto; bottom: 14px; flex-direction: column-reverse; }
    .dmh-viewer[data-toolbar-position="bottom"] .dmh-viewer-tags { top: 36px; bottom: auto; }
    .dmh-viewer[data-toolbar-position="bottom"] .dmh-viewer-tags-panel { top: calc(100% + 4px); bottom: auto; max-height: min(35vh, calc(50dvh - 100px)); }
    #dmh-app .dmh-viewer[data-toolbar-position="bottom"] .dmh-viewer-button[data-dmh-tooltip]::after { top: auto; bottom: calc(100% + 8px); }
    .dmh-viewer[data-toolbar-position="bottom"]:has(video:not([hidden])) .dmh-viewer-actions,
    .dmh-viewer[data-toolbar-position="bottom"]:has(video:not([hidden])) .dmh-viewer-info { bottom: 64px; }
    .dmh-tag-chip { display: inline-flex; max-width: 100%; padding: 2px 7px; border-radius: 999px; color: #fff; text-decoration: none; background: rgba(143, 119, 181, .9); }
    .dmh-tag-chip:hover { text-decoration: none; }
    .dmh-tag-artist { background: rgba(251, 140, 0, .9); }
    .dmh-tag-copyright { background: rgba(171, 71, 188, .9); }
    .dmh-tag-character { background: rgba(102, 187, 106, .9); }
    .dmh-tag-meta { background: rgba(84, 110, 122, .9); }
    html, body, .dmh-topbar { transition: background-color .16s ease, border-color .16s ease; }
    @media (max-width: 980px) { .dmh-title { display: none; } .dmh-brand { gap: 0; } }
    @media (max-width: 760px) { .dmh-settings-panel { width: min(480px, calc(100vw - 24px)); } .dmh-settings-content { grid-template-columns: minmax(0, 1fr); gap: 12px; padding: 12px; } .dmh-settings-group-masonry { grid-row: auto; } }
    @media (max-width: 380px) { #dmh-app .dmh-brand .dmh-page-label { display: none; } #dmh-app .dmh-toolbar-actions { gap: 4px; } #dmh-app .dmh-toolbar-actions .dmh-icon-button { width: 30px; min-width: 30px; height: 32px; } .dmh-settings-group { padding: 10px; } .dmh-settings-group .dmh-setting-row:has(select) { flex-direction: column; align-items: stretch; gap: 8px; } .dmh-settings-group .dmh-setting-row:has(select) .dmh-setting-copy { flex-basis: auto; } .dmh-settings-group .dmh-setting-select { width: 100%; } }
    @media (min-width: 761px) and (max-width: 1100px) {
      /* 下载管理入口加入工具栏后压低按钮尺寸，避免中等宽度挤压搜索框。 */
      #dmh-app .dmh-toolbar-actions { gap: 4px; }
      #dmh-app .dmh-toolbar-actions .dmh-icon-button { width: 32px; min-width: 32px; }
      #dmh-app .dmh-toolbar-actions .dmh-status { min-width: 0; max-width: 72px; }
    }
    @media (max-width: 760px) { .dmh-toolbar-content { grid-template-columns: minmax(0, 1fr) max-content; gap: 8px; padding: 8px 10px; } .dmh-search { grid-column: 1 / -1; grid-row: 2; justify-self: stretch; } .dmh-status { display: none; } .dmh-grid { margin-top: 108px; } #dmh-app .dmh-back-to-top { right: 16px; bottom: 16px; width: 40px; height: 40px; } .dmh-viewer-info { max-width: calc(100vw - 96px); max-height: calc(100vh - 104px); font-size: 12px; } .dmh-viewer-actions { flex-wrap: wrap; max-width: calc(100vw - 120px); } .dmh-viewer-button { width: 34px; height: 34px; } .dmh-viewer-button svg { width: 19px; height: 19px; } .dmh-viewer-nav { width: 50px; height: 50px; font-size: 26px; } .dmh-viewer-prev { left: 12px; } .dmh-viewer-next { right: 12px; } }
    @media (max-width: 760px) {
      .dmh-viewer[data-toolbar-position="bottom"] { --dmh-info-width: min(360px, calc(100vw - 124px)); }
      .dmh-viewer[data-toolbar-position="bottom"] .dmh-viewer-info { max-width: var(--dmh-info-width); max-height: calc(50dvh - 64px); }
      .dmh-viewer[data-toolbar-position="bottom"] .dmh-viewer-actions { max-width: calc(100vw - var(--dmh-info-width) - 42px); }
    }
    @media (min-width: 400px) and (max-width: 760px) and (max-height: 500px) {
      /* Reserve 286px for seven 34px actions and their six 8px gaps. */
      .dmh-viewer[data-toolbar-position="bottom"] { --dmh-info-width: min(360px, calc(100vw - 328px)); }
    }
    @media (prefers-reduced-motion: reduce) { html, body, .dmh-topbar, #dmh-app .dmh-back-to-top { transition: none; } .dmh-loading-progress-bar { width: 100%; animation: none; transform: none; } }
  `;
  document.head.appendChild(style);
}
