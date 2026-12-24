#!/usr/bin/env node

/**
 * Build the iOS editor bundle for WKWebView
 */

import * as esbuild from 'esbuild';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { writeFileSync, mkdirSync, copyFileSync, existsSync, readFileSync } from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = join(__dirname, '..');
const iosResourcesDir = join(rootDir, '..', 'ios', 'NoteCove', 'Editor', 'Resources');

async function build() {
  const outDir = join(rootDir, 'dist', 'ios');
  mkdirSync(outDir, { recursive: true });

  // Bundle the editor JavaScript
  const result = await esbuild.build({
    entryPoints: [join(rootDir, 'src', 'ios-editor', 'editor.ts')],
    bundle: true,
    minify: true,
    format: 'iife',
    globalName: 'NoteCoveEditorBundle',
    target: ['safari17'],
    outfile: join(outDir, 'ios-editor-bundle.js'),
    metafile: true,
  });

  // Get bundle size
  const bundleSize = Object.values(result.metafile.outputs)[0].bytes;
  console.log(`✅ iOS editor bundle built: ${(bundleSize / 1024).toFixed(1)} KB`);

  // Read KaTeX CSS and inline it for math rendering support
  const katexCssPath = join(rootDir, 'node_modules', 'katex', 'dist', 'katex.min.css');
  const katexCss = readFileSync(katexCssPath, 'utf8');

  // Create the HTML wrapper
  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self' 'unsafe-inline' 'unsafe-eval'; img-src 'self' notecove: data: blob:;">
  <title>NoteCove Editor</title>
  <style>
${katexCss}
  </style>
  <style>
    :root {
      color-scheme: light dark;
      --text-color: #1a1a1a;
      --bg-color: #ffffff;
      --placeholder-color: #767676;
      --border-color: #e0e0e0;
      --code-bg: #f5f5f5;
      --link-color: #0062cc;
      /* Accessibility (WCAG 2.2 AA): text >= 4.5:1, control edges/fills >= 3:1 */
      --control-border: #767676;
      --done-color: #1e7e34;
      --nope-color: #d70015;
      --danger-color: #d70015;
      --folder-link-color: #5856d6;
    }

    @media (prefers-color-scheme: dark) {
      :root {
        --text-color: #f0f0f0;
        --bg-color: #1c1c1e;
        --placeholder-color: #98989d;
        --border-color: #48484a;
        --code-bg: #2c2c2e;
        --link-color: #0a84ff;
        --control-border: #8e8e93;
        --done-color: #1e7e34;
        --nope-color: #d70015;
        --danger-color: #ff6961;
        --folder-link-color: #a8a6ff;
      }
    }

    * {
      box-sizing: border-box;
      -webkit-tap-highlight-color: transparent;
    }

    html, body {
      margin: 0;
      padding: 0;
      height: 100%;
      background-color: var(--bg-color);
      color: var(--text-color);
      /* Dynamic Type: body size follows the user's iOS text size setting */
      font: -apple-system-body;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      line-height: 1.6;
      -webkit-text-size-adjust: 100%;
    }

    #editor {
      padding: 16px 16px 16px 48px; /* Extra left padding for collapse buttons */
      min-height: 100%;
      outline: none;
    }

    #editor:focus {
      outline: none;
    }

    /* Remove focus outline from ProseMirror editor */
    .ProseMirror {
      outline: none;
    }

    .ProseMirror:focus {
      outline: none;
    }

    /* ProseMirror placeholder */
    .ProseMirror p.is-editor-empty:first-child::before {
      content: attr(data-placeholder);
      color: var(--placeholder-color);
      pointer-events: none;
      float: left;
      height: 0;
    }

    /* Typography */
    .ProseMirror h1 { font-size: 2em; margin: 0.67em 0; font-weight: 700; }
    .ProseMirror h2 { font-size: 1.5em; margin: 0.75em 0; font-weight: 600; }
    .ProseMirror h3 { font-size: 1.17em; margin: 0.83em 0; font-weight: 600; }
    .ProseMirror p { margin: 0 0 0.5em 0; }
    .ProseMirror p:last-child { margin-bottom: 0; }

    .ProseMirror a { color: var(--link-color); text-decoration: none; }
    .ProseMirror strong { font-weight: 600; }
    .ProseMirror em { font-style: italic; }
    .ProseMirror u { text-decoration: underline; }
    .ProseMirror s { text-decoration: line-through; }

    .ProseMirror code {
      font-family: 'SF Mono', Menlo, Monaco, monospace;
      font-size: 0.9em;
      background-color: var(--code-bg);
      padding: 0.2em 0.4em;
      border-radius: 4px;
    }

    .ProseMirror pre {
      background-color: var(--code-bg);
      padding: 12px 16px;
      border-radius: 8px;
      overflow-x: auto;
      margin: 1em 0;
    }

    .ProseMirror pre code {
      background: none;
      padding: 0;
      font-size: 0.85em;
    }

    .ProseMirror blockquote {
      margin: 1em 0;
      padding: 0.5em 0 0.5em 1em;
      border-left: 4px solid var(--border-color);
      opacity: 0.9;
    }

    .ProseMirror ul, .ProseMirror ol {
      margin: 1em 0;
      padding-left: 1.5em;
    }

    .ProseMirror li { margin: 0.25em 0; }

    /* Task items (inside bulletList, matching desktop schema) */
    .ProseMirror li[data-type="taskItem"] {
      display: flex;
      align-items: flex-start;
      gap: 12px; /* keeps the 44pt checkbox target from overlapping the text */
      list-style: none;
      margin-left: -1.5em;
    }

    .ProseMirror .task-checkbox-wrapper {
      /* 44pt touch target (WCAG 2.5.8) around the 18px box; negative margins keep layout unchanged */
      display: flex;
      align-items: flex-start;
      justify-content: center;
      min-width: 44px;
      min-height: 44px;
      margin: -13px 0 -13px -13px;
      padding-top: 13px;
      flex-shrink: 0;
      cursor: pointer;
      user-select: none;
      -webkit-user-select: none;
    }

    .ProseMirror .task-checkbox {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 18px;
      height: 18px;
      border: 2px solid var(--control-border);
      border-radius: 4px;
      margin-top: 3px;
      font-size: 0.75rem;
      font-weight: bold;
      color: white;
      box-sizing: border-box;
      background-color: transparent;
    }

    .ProseMirror .task-checkbox-checked {
      background-color: var(--done-color);
      border-color: var(--done-color);
    }

    .ProseMirror .task-checkbox-nope {
      background-color: var(--nope-color);
      border-color: var(--nope-color);
    }

    .ProseMirror .task-content {
      flex: 1;
      min-width: 0;
    }

    .ProseMirror .task-content p {
      margin: 0;
    }

    .ProseMirror li[data-type="taskItem"][data-checked="checked"] > .task-content,
    .ProseMirror li[data-type="taskItem"][data-checked="nope"] > .task-content {
      text-decoration: line-through;
      opacity: 0.7;
    }

    /* Horizontal rule */
    .ProseMirror hr {
      border: none;
      border-top: 1px solid var(--border-color);
      margin: 2em 0;
    }

    /* Images */
    .ProseMirror img {
      max-width: 100%;
      height: auto;
      border-radius: 8px;
    }

    /* Tables */
    .ProseMirror table {
      border-collapse: collapse;
      width: 100%;
      margin: 1em 0;
    }

    .ProseMirror th, .ProseMirror td {
      border: 1px solid var(--border-color);
      padding: 8px 12px;
      text-align: left;
      min-width: 80px;
    }

    .ProseMirror th {
      background-color: var(--code-bg);
      font-weight: 600;
    }

    /* Selection */
    .ProseMirror ::selection {
      background: rgba(0, 122, 255, 0.3);
    }

    /* Inter-note links */
    .ProseMirror .inter-note-link {
      color: var(--link-color);
      cursor: pointer;
      text-decoration: none;
      border-radius: 3px;
      padding: 1px 2px;
      margin: 0 -2px;
      transition: background-color 0.15s ease;
    }

    .ProseMirror .inter-note-link:hover {
      background-color: rgba(0, 122, 255, 0.1);
    }

    .ProseMirror .inter-note-link:active {
      background-color: rgba(0, 122, 255, 0.2);
    }

    .ProseMirror .inter-note-link-broken {
      color: var(--danger-color);
      text-decoration: line-through;
      cursor: default;
      opacity: 0.7;
    }

    .ProseMirror .inter-note-link-heading-broken {
      color: var(--link-color);
      cursor: pointer;
      text-decoration: none;
      border-radius: 3px;
      padding: 1px 2px;
      background-color: rgba(255, 149, 0, 0.15); /* Orange tint for warning */
    }

    .ProseMirror .inter-note-link-hidden {
      font-size: 0;
      opacity: 0;
      position: absolute;
      pointer-events: none;
    }

    /* Hashtags */
    .ProseMirror .hashtag {
      color: var(--link-color);
      background-color: rgba(0, 122, 255, 0.08);
      border-radius: 3px;
      padding: 1px 3px;
      margin: 0 -1px;
      font-weight: 500;
    }

    @media (prefers-color-scheme: dark) {
      .ProseMirror .hashtag {
        background-color: rgba(10, 132, 255, 0.15);
      }
    }

    /* Comment highlights */
    .ProseMirror .comment-highlight {
      background-color: rgba(255, 213, 79, 0.4);
      border-bottom: 2px solid #ffc107;
      cursor: pointer;
      transition: background-color 0.2s ease;
    }

    .ProseMirror .comment-highlight:active {
      background-color: rgba(255, 213, 79, 0.5);
    }

    /* Active/selected comment */
    .ProseMirror .comment-highlight.comment-active {
      background-color: rgba(255, 213, 79, 0.6);
    }

    /* Overlapping comments - nested highlights get progressively darker */
    .ProseMirror .comment-highlight .comment-highlight {
      background-color: rgba(255, 193, 7, 0.5);
    }

    .ProseMirror .comment-highlight .comment-highlight .comment-highlight {
      background-color: rgba(255, 160, 0, 0.6);
    }

    @media (prefers-color-scheme: dark) {
      .ProseMirror .comment-highlight {
        background-color: rgba(255, 213, 79, 0.25);
      }

      .ProseMirror .comment-highlight:active {
        background-color: rgba(255, 213, 79, 0.35);
      }

      .ProseMirror .comment-highlight.comment-active {
        background-color: rgba(255, 213, 79, 0.45);
      }

      .ProseMirror .comment-highlight .comment-highlight {
        background-color: rgba(255, 193, 7, 0.35);
      }

      .ProseMirror .comment-highlight .comment-highlight .comment-highlight {
        background-color: rgba(255, 160, 0, 0.45);
      }
    }

    /* Hidden web links: text-node spans are removed from flow entirely */
    .ProseMirror .web-link-hidden {
      font-size: 0;
      opacity: 0;
      position: absolute;
      pointer-events: none;
      width: 0;
      height: 0;
      overflow: hidden;
    }

    /* Suppress <a> element styling for chip/unfurl modes.
       Do NOT use opacity/overflow/height on the <a> itself — the .link-chip
       widget is placed inside the <a> by ProseMirror's Decoration.widget, so
       collapsing the <a> hides the chip too. */
    .ProseMirror a.web-link[data-display-mode="chip"],
    .ProseMirror a.web-link[data-display-mode="unfurl"] {
      text-decoration: none;
      color: transparent;
    }

    /* Link chips - compact inline badges */
    .link-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      background-color: var(--code-bg);
      border-radius: 4px;
      font-size: 0.875rem;
      color: var(--text-color);
      text-decoration: none;
      cursor: pointer;
      max-width: 250px;
      vertical-align: middle;
      border: 1px solid var(--border-color);
    }

    .link-chip:active {
      background-color: var(--border-color);
    }

    .link-chip-favicon {
      width: 14px;
      height: 14px;
      border-radius: 2px;
      flex-shrink: 0;
    }

    .link-chip-icon {
      width: 14px;
      height: 14px;
      flex-shrink: 0;
      opacity: 0.6;
    }

    .link-chip-title {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* Task link chips ([[T:id|Title]]) */
    .ProseMirror .task-link {
      display: inline-flex;
      align-items: center;
      padding: 2px 8px;
      border-radius: 4px;
      border: 1px solid;
      border-color: var(--task-state-color, var(--border-color, #e0e0e0));
      background-color: rgba(0, 122, 255, 0.08);
      font-size: 0.8125rem;
      line-height: 1.4;
      cursor: pointer;
      white-space: nowrap;
      vertical-align: baseline;
      margin: 0 1px;
    }
    .ProseMirror .task-link-slug {
      font-family: 'SF Mono', Menlo, Monaco, monospace;
      font-size: 0.6875rem;
      opacity: 0.7;
      margin-right: 4px;
    }
    .ProseMirror .task-link-state {
      font-size: 0.6875rem;
      opacity: 0.8;
      margin-right: 4px;
    }
    .ProseMirror .task-link-state-terminal {
      text-decoration: line-through;
      opacity: 0.6;
    }
    .ProseMirror .task-link-loading {
      opacity: 0.7;
      font-style: italic;
    }
    .ProseMirror .task-link-broken {
      border-color: var(--danger-color);
      color: var(--danger-color);
      background-color: rgba(255, 59, 48, 0.05);
      cursor: not-allowed;
    }
    .ProseMirror .task-link-hidden {
      font-size: 0;
      opacity: 0;
      position: absolute;
      pointer-events: none;
    }

    /* Folder link chips ([[F:id|path]]) */
    .ProseMirror .folder-link {
      display: inline-flex;
      align-items: center;
      padding: 2px 8px;
      border-radius: 4px;
      border: 1px solid var(--border-color, #e0e0e0);
      background-color: rgba(88, 86, 214, 0.08);
      color: var(--folder-link-color);
      font-size: 0.8125rem;
      line-height: 1.4;
      cursor: pointer;
      white-space: nowrap;
      vertical-align: baseline;
      margin: 0 1px;
    }
    @media (prefers-color-scheme: dark) {
      .ProseMirror .folder-link {
        background-color: rgba(88, 86, 214, 0.15);
        color: #af52de;
      }
    }
    .ProseMirror .folder-link:active {
      background-color: rgba(88, 86, 214, 0.2);
    }
    .ProseMirror .folder-link-icon {
      margin-right: 4px;
      font-size: 0.75rem;
      opacity: 0.8;
    }
    .ProseMirror .folder-link-loading {
      opacity: 0.7;
      font-style: italic;
    }
    .ProseMirror .folder-link--broken {
      border-color: var(--danger-color);
      color: var(--danger-color);
      background-color: rgba(255, 59, 48, 0.05);
      cursor: not-allowed;
    }
    .ProseMirror .folder-link-hidden {
      font-size: 0;
      opacity: 0;
      position: absolute;
      pointer-events: none;
    }

    /* oEmbed Unfurl Cards */
    .oembed-unfurl-wrapper {
      margin: 12px 0;
    }

    .unfurl-card {
      display: flex;
      flex-direction: column;
      border: 1px solid var(--border-color);
      border-radius: 12px;
      overflow: hidden;
      background-color: var(--bg-color);
      cursor: pointer;
      transition: border-color 0.2s ease;
    }

    .unfurl-card:active {
      border-color: var(--link-color);
    }

    .unfurl-thumbnail {
      width: 100%;
      max-height: 300px;
      object-fit: cover;
      display: block;
    }

    .unfurl-content {
      padding: 12px 16px;
    }

    .unfurl-title {
      font-weight: 600;
      font-size: 1rem;
      line-height: 1.3;
      margin-bottom: 4px;
      overflow: hidden;
      text-overflow: ellipsis;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
    }

    .unfurl-description {
      font-size: 0.875rem;
      color: var(--placeholder-color);
      line-height: 1.4;
      margin-bottom: 8px;
      overflow: hidden;
      text-overflow: ellipsis;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
    }

    .unfurl-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 0.75rem;
      color: var(--placeholder-color);
    }

    .unfurl-provider {
      opacity: 0.8;
    }

    .unfurl-actions {
      display: none; /* Hide action buttons on mobile - tap card to open */
    }

    /* Loading state */
    .unfurl-loading {
      padding: 16px;
    }

    .unfurl-skeleton {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .skeleton-title,
    .skeleton-desc,
    .skeleton-meta {
      background: linear-gradient(90deg, var(--border-color) 25%, var(--code-bg) 50%, var(--border-color) 75%);
      background-size: 200% 100%;
      animation: skeleton-shimmer 1.5s infinite;
      border-radius: 4px;
    }

    .skeleton-title {
      height: 20px;
      width: 70%;
    }

    .skeleton-desc {
      height: 16px;
      width: 100%;
    }

    .skeleton-meta {
      height: 14px;
      width: 40%;
    }

    @keyframes skeleton-shimmer {
      0% { background-position: 200% 0; }
      100% { background-position: -200% 0; }
    }

    /* Error state */
    .unfurl-error {
      padding: 16px;
    }

    .unfurl-error-content {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      text-align: center;
    }

    .unfurl-error-icon {
      font-size: 1.5rem;
      opacity: 0.5;
    }

    .unfurl-error-text {
      font-size: 0.875rem;
      color: var(--placeholder-color);
    }

    .unfurl-retry-btn,
    .unfurl-delete-btn {
      padding: 6px 12px;
      border: 1px solid var(--border-color);
      border-radius: 6px;
      background: var(--bg-color);
      color: var(--text-color);
      font-size: 0.8125rem;
      cursor: pointer;
    }

    .unfurl-retry-btn:active,
    .unfurl-delete-btn:active {
      background: var(--code-bg);
    }

    /* Collapsible Headings */
    .ProseMirror .heading-wrapper {
      position: relative;
      display: flex;
      align-items: center; /* Center button with heading text */
      margin: 0;
    }

    .ProseMirror .heading-collapse-toggle {
      /* Touch-optimized toggle button for iOS */
      position: absolute;
      left: -40px; /* Position in the left margin space */
      top: 50%;
      transform: translateY(-50%); /* Center vertically */
      flex-shrink: 0;
      width: 36px; /* 75% of original 48px */
      height: 36px;
      border: none;
      background: transparent;
      color: var(--placeholder-color);
      cursor: pointer;
      font-size: 2rem; /* 2x the original 16px */
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 0;
      -webkit-tap-highlight-color: transparent;
      transition: background-color 0.15s ease, color 0.15s ease;
      border-radius: 6px; /* Smaller radius for smaller button */
      line-height: 1; /* Prevent extra vertical spacing */
    }

    .ProseMirror .heading-collapse-toggle:active {
      background-color: rgba(0, 122, 255, 0.15);
      color: var(--link-color);
    }

    /* Collapsed content - hidden by decorations */
    .ProseMirror .collapsed-content {
      display: none !important;
    }

    /* Adjust heading margins to work with wrapper */
    .ProseMirror .heading-wrapper h1,
    .ProseMirror .heading-wrapper h2,
    .ProseMirror .heading-wrapper h3 {
      flex: 1;
      margin: 0.67em 0;
    }

    .ProseMirror .heading-wrapper h2 {
      margin: 0.75em 0;
    }

    .ProseMirror .heading-wrapper h3 {
      margin: 0.83em 0;
    }

    /* @Mention Suggestion Popup */
    .at-suggestion-popup {
      position: fixed;
      z-index: 10000;
      background-color: var(--bg-color);
      border: 1px solid var(--border-color);
      border-radius: 8px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
      max-height: 300px;
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
    }

    .at-suggestion-item {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 12px;
      cursor: pointer;
      transition: background-color 0.15s ease;
    }

    .at-suggestion-item:active {
      background-color: rgba(0, 122, 255, 0.1);
    }

    .at-suggestion-item.selected {
      background-color: rgba(0, 122, 255, 0.15);
    }

    .at-suggestion-icon {
      font-size: 1rem;
      width: 20px;
      text-align: center;
    }

    .at-suggestion-label {
      flex: 1;
      font-size: 0.9375rem;
      color: var(--text-color);
    }

    .at-suggestion-section {
      padding: 8px 12px 4px 12px;
      font-size: 0.75rem;
      font-weight: 600;
      color: var(--placeholder-color);
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }

    /* Date Chips */
    .date-chip {
      display: inline;
      background-color: rgba(0, 122, 255, 0.08);
      border-radius: 3px;
      padding: 1px 4px;
      color: var(--link-color);
      cursor: pointer;
      transition: background-color 0.15s ease;
    }

    .date-chip:active {
      background-color: rgba(0, 122, 255, 0.15);
    }

    @media (prefers-color-scheme: dark) {
      .date-chip {
        background-color: rgba(10, 132, 255, 0.15);
      }

      .date-chip:active {
        background-color: rgba(10, 132, 255, 0.25);
      }
    }

    /* Mention Chips */
    .mention-chip {
      display: inline;
      background-color: rgba(88, 86, 214, 0.1);
      border-radius: 3px;
      padding: 1px 4px;
      color: var(--folder-link-color);
      cursor: pointer;
      transition: background-color 0.15s ease;
    }

    .mention-chip:active {
      background-color: rgba(88, 86, 214, 0.2);
    }

    .mention-handle-hidden {
      font-size: 0;
      opacity: 0;
      position: absolute;
      pointer-events: none;
    }

    @media (prefers-color-scheme: dark) {
      .mention-chip {
        background-color: rgba(88, 86, 214, 0.2);
        color: #af52de;
      }

      .mention-chip:active {
        background-color: rgba(88, 86, 214, 0.3);
      }
    }

    /* Search highlight decorations */
    .ProseMirror .search-result {
      background-color: rgba(255, 213, 79, 0.5);
      border-radius: 2px;
    }

    .ProseMirror .search-result-current {
      background-color: rgba(255, 149, 0, 0.6);
      border-radius: 2px;
      outline: 2px solid #007aff;
      outline-offset: 1px;
    }

    /* Link chip search highlights — the raw [[T:...]] text is hidden (font-size:0),
       so we highlight the adjacent visible chip via sibling selector.
       Two selectors handle both ProseMirror decoration outcomes:
       merged (same element) and nested (link-search-result wraps hidden text). */
    .ProseMirror .task-link-hidden.link-search-result + .task-link,
    .ProseMirror .link-search-result + .task-link,
    .ProseMirror .inter-note-link-hidden.link-search-result + .inter-note-link,
    .ProseMirror .link-search-result + .inter-note-link {
      background-color: rgba(255, 213, 79, 0.5);
      border-radius: 3px;
    }

    .ProseMirror .task-link-hidden.link-search-result-current + .task-link,
    .ProseMirror .link-search-result-current + .task-link,
    .ProseMirror .inter-note-link-hidden.link-search-result-current + .inter-note-link,
    .ProseMirror .link-search-result-current + .inter-note-link {
      background-color: rgba(255, 149, 0, 0.6);
      border-radius: 3px;
      outline: 2px solid #007aff;
      outline-offset: 1px;
    }

    @media (prefers-color-scheme: dark) {
      .ProseMirror .search-result {
        background-color: rgba(255, 213, 79, 0.3);
      }

      .ProseMirror .search-result-current {
        background-color: rgba(255, 149, 0, 0.45);
        outline-color: #0a84ff;
      }

      .ProseMirror .task-link-hidden.link-search-result + .task-link,
      .ProseMirror .link-search-result + .task-link,
      .ProseMirror .inter-note-link-hidden.link-search-result + .inter-note-link,
      .ProseMirror .link-search-result + .inter-note-link {
        background-color: rgba(255, 213, 79, 0.3);
      }

      .ProseMirror .task-link-hidden.link-search-result-current + .task-link,
      .ProseMirror .link-search-result-current + .task-link,
      .ProseMirror .inter-note-link-hidden.link-search-result-current + .inter-note-link,
      .ProseMirror .link-search-result-current + .inter-note-link {
        background-color: rgba(255, 149, 0, 0.45);
        outline-color: #0a84ff;
      }
    }

    /* File attachment chip */
    .ProseMirror .notecove-file {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 14px;
      margin: 6px 0;
      background-color: var(--code-bg);
      border: 1px solid var(--border-color);
      border-radius: 10px;
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
      transition: background-color 0.15s ease;
    }

    .ProseMirror .notecove-file:active {
      background-color: var(--border-color);
    }

    .ProseMirror .notecove-file-icon {
      font-size: 1.75rem;
      line-height: 1;
      flex-shrink: 0;
    }

    .ProseMirror .notecove-file-info {
      flex: 1;
      min-width: 0;
    }

    .ProseMirror .notecove-file-filename {
      font-size: 0.9375rem;
      font-weight: 500;
      color: var(--text-color);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .ProseMirror .notecove-file-size {
      font-size: 0.8125rem;
      color: var(--placeholder-color);
      margin-top: 2px;
    }

    @media (prefers-color-scheme: dark) {
      .ProseMirror .notecove-file {
        background-color: rgba(255, 255, 255, 0.05);
        border-color: var(--border-color);
      }

      .ProseMirror .notecove-file:active {
        background-color: rgba(255, 255, 255, 0.1);
      }
    }
  </style>
</head>
<body>
  <div id="editor"></div>
  <script src="ios-editor-bundle.js"></script>
  <script>
    // Initialize editor when DOM is ready
    document.addEventListener('DOMContentLoaded', function() {
      if (window.NoteCoveEditor) {
        window.NoteCoveEditor.init('editor');
      }
    });
  </script>
</body>
</html>`;

  writeFileSync(join(outDir, 'ios-editor.html'), html);
  console.log(`✅ iOS editor HTML created`);

  // Comment composer (GH #53): standalone rich-text comment editor, no Yjs
  const composerResult = await esbuild.build({
    entryPoints: [join(rootDir, 'src', 'ios-editor', 'comment-composer.ts')],
    bundle: true,
    minify: true,
    format: 'iife',
    globalName: 'NoteCoveCommentComposerBundle',
    target: ['safari17'],
    outfile: join(outDir, 'ios-comment-composer-bundle.js'),
    metafile: true,
  });
  const composerSize = Object.values(composerResult.metafile.outputs)[0].bytes;
  console.log(`✅ iOS comment composer bundle built: ${(composerSize / 1024).toFixed(1)} KB`);

  const composerHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self' 'unsafe-inline'; img-src 'self' notecove: data: blob:;">
  <title>NoteCove Comment Composer</title>
  <style>
    :root {
      color-scheme: light dark;
      --text-color: #1a1a1a;
      --bg-color: #ffffff;
      --placeholder-color: #767676;
      --code-bg: #f5f5f5;
      --link-color: #0062cc;
      --border-color: #767676;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --text-color: #f0f0f0;
        --bg-color: #1c1c1e;
        --placeholder-color: #98989d;
        --code-bg: #2c2c2e;
        --link-color: #0a84ff;
        --border-color: #8e8e93;
      }
    }
    html, body { margin: 0; padding: 0; background: transparent; color: var(--text-color);
      font: -apple-system-body; -webkit-text-size-adjust: 100%; }
    .ProseMirror { outline: none; min-height: 2.5em; padding: 4px 0; overflow-wrap: anywhere; }
    .ProseMirror p { margin: 0 0 0.25em; }
    .ProseMirror p.is-editor-empty:first-child::before {
      content: attr(data-placeholder); color: var(--placeholder-color); float: left; height: 0; pointer-events: none; }
    .ProseMirror ul, .ProseMirror ol { margin: 0 0 0.25em; padding-left: 1.4em; }
    .ProseMirror ul[data-type="taskList"] { list-style: none; padding-left: 0; }
    .ProseMirror ul[data-type="taskList"] li { display: flex; gap: 0.5em; align-items: baseline; }
    .ProseMirror blockquote { margin: 0 0 0.25em; padding-left: 0.75em; border-left: 3px solid var(--border-color); color: var(--placeholder-color); }
    .ProseMirror code { font-family: ui-monospace, Menlo, monospace; background: var(--code-bg); padding: 0 0.25em; border-radius: 3px; }
    .ProseMirror pre { background: var(--code-bg); padding: 0.5em; border-radius: 6px; overflow-x: auto; }
    .ProseMirror pre code { background: none; padding: 0; }
    .ProseMirror a { color: var(--link-color); text-decoration: underline; }
    .ProseMirror table { border-collapse: collapse; }
    .ProseMirror td, .ProseMirror th { border: 1px solid var(--border-color); padding: 2px 6px; }
    .ProseMirror img { max-width: 100%; }
  </style>
</head>
<body>
  <div id="composer"></div>
  <script src="ios-comment-composer-bundle.js"></script>
</body>
</html>`;
  writeFileSync(join(outDir, 'ios-comment-composer.html'), composerHtml);
  console.log(`✅ iOS comment composer HTML created`);

  // Copy to iOS package if it exists
  if (existsSync(iosResourcesDir)) {
    copyFileSync(
      join(outDir, 'ios-editor-bundle.js'),
      join(iosResourcesDir, 'ios-editor-bundle.js')
    );
    copyFileSync(join(outDir, 'ios-editor.html'), join(iosResourcesDir, 'ios-editor.html'));
    copyFileSync(
      join(outDir, 'ios-comment-composer-bundle.js'),
      join(iosResourcesDir, 'ios-comment-composer-bundle.js')
    );
    copyFileSync(
      join(outDir, 'ios-comment-composer.html'),
      join(iosResourcesDir, 'ios-comment-composer.html')
    );
    console.log(`✅ Copied to iOS package: ${iosResourcesDir}`);
  }
}

build().catch((err) => {
  console.error('Build failed:', err);
  process.exit(1);
});
