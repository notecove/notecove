/**
 * SlideContentRenderer
 *
 * Converts an array of TipTap JSONContent nodes to styled React elements
 * suitable for the presentation fullscreen view.
 */

import React from 'react';
import type { JSONContent } from '@tiptap/core';
import { all, createLowlight } from 'lowlight';
import {
  TASK_LINK_PATTERN,
  LINK_WITH_HEADING_PATTERN,
  mergeSplitTaskLinkNodes,
  splitInlineCode,
} from '@notecove/shared';
import { hastToHtml } from '../../utils/hast-to-html';

const lowlight = createLowlight(all);

/**
 * Dark-mode hljs CSS for presentation slides.
 * Colors chosen for readability on a dark background.
 */
const HLJS_DARK_CSS = `
.hljs-comment, .hljs-quote { color: #8b949e; font-style: italic; }
.hljs-keyword, .hljs-selector-tag, .hljs-built_in, .hljs-name, .hljs-tag { color: #ff7b72; }
.hljs-string, .hljs-title, .hljs-section, .hljs-attribute, .hljs-literal,
.hljs-template-tag, .hljs-template-variable, .hljs-type, .hljs-addition { color: #a5d6ff; }
.hljs-deletion, .hljs-selector-attr, .hljs-selector-pseudo, .hljs-meta { color: #ffa657; }
.hljs-doctag, .hljs-strong { font-weight: bold; }
.hljs-emphasis { font-style: italic; }
.hljs-variable, .hljs-bullet, .hljs-link, .hljs-regexp, .hljs-symbol,
.hljs-class, .hljs-attr { color: #79c0ff; }
.hljs-number { color: #d2a8ff; }
.hljs-selector-id, .hljs-selector-class, .hljs-selector-pseudo { color: #f2cc60; }
`;

export interface TaskLinkData {
  title: string;
  stateColor: string;
}

interface Props {
  nodes: JSONContent[];
  imageDataUrls?: Map<string, string>;
  /** Live task data keyed by taskId. Falls back to embedded title if absent. */
  taskData?: Map<string, TaskLinkData>;
  /** Live note titles keyed by noteId. Falls back to embedded title if absent. */
  noteTitles?: Map<string, string>;
  /** oEmbed page titles keyed by URL. Used for link chip display. */
  linkTitles?: Map<string, string>;
  /** Site favicons keyed by domain (e.g. "github.com"). Used for link chip display. */
  linkFavicons?: Map<string, string>;
}

// ─── Link tokenizer ──────────────────────────────────────────────────────────

type TextToken =
  | { type: 'text'; text: string }
  | { type: 'taskLink'; id: string; title: string }
  | { type: 'noteLink'; id: string; title: string };

/**
 * Split a raw text string into alternating plain-text and link-chip segments.
 * Task links ([[T:id|title]]) are matched before note links ([[id|title]]).
 */
function tokenizeLinks(text: string): TextToken[] {
  const tokens: TextToken[] = [];
  let pos = 0;

  // Fresh instances so lastIndex can be managed per-iteration
  const taskRe = new RegExp(TASK_LINK_PATTERN.source, 'gi');
  const noteRe = new RegExp(LINK_WITH_HEADING_PATTERN.source, 'gi');

  while (pos < text.length) {
    taskRe.lastIndex = pos;
    noteRe.lastIndex = pos;
    const tm = taskRe.exec(text);
    const nm = noteRe.exec(text);

    const taskStart = tm !== null ? tm.index : text.length;
    const noteStart = nm !== null ? nm.index : text.length;

    if (taskStart === text.length && noteStart === text.length) {
      // No more links — push remaining text
      tokens.push({ type: 'text', text: text.slice(pos) });
      break;
    }

    if (taskStart <= noteStart && tm) {
      if (tm.index > pos) {
        tokens.push({ type: 'text', text: text.slice(pos, tm.index) });
      }
      tokens.push({ type: 'taskLink', id: tm[1] ?? '', title: tm[2] ?? '' });
      pos = tm.index + tm[0].length;
    } else if (nm) {
      if (nm.index > pos) {
        tokens.push({ type: 'text', text: text.slice(pos, nm.index) });
      }
      // LINK_WITH_HEADING_PATTERN groups: (1) noteId, (2) headingId, (3) title
      tokens.push({ type: 'noteLink', id: nm[1] ?? '', title: nm[3] ?? '' });
      pos = nm.index + nm[0].length;
    } else {
      break;
    }
  }

  return tokens;
}

// ─── Mark application ────────────────────────────────────────────────────────

function applyOneMark(
  content: React.ReactNode,
  mark: { type: string; attrs?: Record<string, unknown> },
  key: string,
  linkTitles?: Map<string, string>,
  linkFavicons?: Map<string, string>
): React.ReactNode {
  switch (mark.type) {
    case 'bold':
      return <strong key={key}>{content}</strong>;
    case 'italic':
      return <em key={key}>{content}</em>;
    case 'strike':
      return <s key={key}>{content}</s>;
    case 'underline':
      return <u key={key}>{content}</u>;
    case 'code':
      return (
        <code
          key={key}
          style={{
            background: 'rgba(255,255,255,0.15)',
            borderRadius: 4,
            padding: '0.1em 0.3em',
            fontFamily: 'monospace',
          }}
        >
          {content}
        </code>
      );
    case 'link': {
      const href = mark.attrs?.['href'] as string | undefined;
      const displayMode = (mark.attrs?.['displayMode'] as string | undefined) ?? 'auto';
      if (!href) return content;
      if (displayMode === 'link') {
        return (
          <a
            key={key}
            href={href}
            style={{ color: '#79c0ff', textDecoration: 'underline' }}
            target="_blank"
            rel="noreferrer"
          >
            {content}
          </a>
        );
      }
      // chip or auto: styled chip showing oEmbed title > custom text > domain
      let domain = href;
      try {
        domain = new URL(href).hostname.replace(/^www\./, '');
      } catch {
        // keep href as fallback
      }
      // If the visible text IS the URL (auto-linked pasted URL), prefer oEmbed title or domain
      const contentStr = typeof content === 'string' ? content : null;
      const isAutoLinked =
        contentStr !== null && (contentStr === href || /^https?:\/\//.test(contentStr));
      const oembedTitle = linkTitles?.get(href);
      const faviconDataUrl = linkFavicons?.get(domain);
      const chipLabel: React.ReactNode = oembedTitle
        ? oembedTitle
        : isAutoLinked
          ? domain
          : content;
      const showDomain = chipLabel !== domain;
      return (
        <a
          key={key}
          href={href}
          target="_blank"
          rel="noreferrer"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.3em',
            background: 'rgba(255,255,255,0.12)',
            borderRadius: 6,
            padding: '0.1em 0.5em',
            textDecoration: 'none',
            color: '#79c0ff',
            fontSize: '0.9em',
          }}
        >
          {faviconDataUrl && (
            <img
              src={faviconDataUrl}
              alt=""
              style={{ width: '1em', height: '1em', objectFit: 'contain', borderRadius: 2 }}
            />
          )}
          {chipLabel}
          {showDomain && (
            <span style={{ color: 'rgba(255,255,255,0.5)', fontSize: '0.8em' }}>{domain}</span>
          )}
        </a>
      );
    }
    default:
      return content;
  }
}

function applyMarks(
  content: React.ReactNode,
  marks: { type: string; attrs?: Record<string, unknown> }[],
  key: string,
  linkTitles?: Map<string, string>,
  linkFavicons?: Map<string, string>
): React.ReactNode {
  let result = content;
  for (const mark of marks) {
    result = applyOneMark(result, mark, key, linkTitles, linkFavicons);
  }
  return result;
}

// ─── Text / inline rendering ─────────────────────────────────────────────────

function renderText(
  node: JSONContent,
  key: string,
  taskData: Map<string, TaskLinkData>,
  noteTitles: Map<string, string>,
  linkTitles: Map<string, string>,
  linkFavicons: Map<string, string>
): React.ReactNode {
  if (node.type !== 'text') return null;

  const rawText = node.text ?? '';
  const marks = node.marks ?? [];

  // Try to tokenize for task/note links
  const tokens = tokenizeLinks(rawText);
  const hasLinks = tokens.some((t) => t.type === 'taskLink' || t.type === 'noteLink');

  if (!hasLinks) {
    // No links — apply marks to the whole text as before
    return applyMarks(rawText, marks, key, linkTitles, linkFavicons);
  }

  // Has links — render as fragment with per-segment marks on text tokens
  return (
    <React.Fragment key={key}>
      {tokens.map((token, i) => {
        const segKey = `${key}-s${i}`;
        if (token.type === 'text') {
          if (!token.text) return null;
          return applyMarks(token.text, marks, segKey, linkTitles, linkFavicons);
        }
        if (token.type === 'taskLink') {
          const liveData = taskData.get(token.id);
          const title = liveData?.title ?? token.title;
          const stateColor = liveData?.stateColor ?? '#6b7280';
          return (
            <span
              key={segKey}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3em',
                background: 'rgba(255,255,255,0.1)',
                borderRadius: 4,
                padding: '0.1em 0.5em',
                fontSize: '0.9em',
              }}
            >
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: stateColor,
                  flexShrink: 0,
                  display: 'inline-block',
                }}
              />
              {splitInlineCode(title).map((part, pi) =>
                part.code ? <code key={pi}>{part.text}</code> : <span key={pi}>{part.text}</span>
              )}
            </span>
          );
        }
        if (token.type === 'noteLink') {
          const title = noteTitles.get(token.id) ?? token.title;
          return (
            <span
              key={segKey}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3em',
                background: 'rgba(255,255,255,0.1)',
                borderRadius: 4,
                padding: '0.1em 0.5em',
                fontSize: '0.9em',
                color: 'rgba(255,255,255,0.85)',
              }}
            >
              {'📄 '}
              {title}
            </span>
          );
        }
        return null;
      })}
    </React.Fragment>
  );
}

function renderInline(
  nodes: JSONContent[] | undefined,
  baseKey: string,
  taskData: Map<string, TaskLinkData>,
  noteTitles: Map<string, string>,
  linkTitles: Map<string, string>,
  linkFavicons: Map<string, string>
): React.ReactNode[] {
  return mergeSplitTaskLinkNodes(nodes ?? []).map((n, i) =>
    renderText(n, `${baseKey}-t${i}`, taskData, noteTitles, linkTitles, linkFavicons)
  );
}

// ─── Block node rendering ────────────────────────────────────────────────────

function renderNode(
  node: JSONContent,
  key: string,
  imageDataUrls: Map<string, string>,
  taskData: Map<string, TaskLinkData>,
  noteTitles: Map<string, string>,
  linkTitles: Map<string, string>,
  linkFavicons: Map<string, string>
): React.ReactNode {
  switch (node.type) {
    case 'paragraph':
      return (
        <p
          key={key}
          style={{ margin: '0.5em 0', fontSize: 'clamp(1rem, 2.5vw, 1.8rem)', lineHeight: 1.5 }}
        >
          {renderInline(node.content, key, taskData, noteTitles, linkTitles, linkFavicons)}
        </p>
      );

    case 'heading': {
      const level = Number(node.attrs?.['level'] ?? 2);
      const sizes: Record<number, string> = {
        2: 'clamp(1.4rem, 3vw, 2.5rem)',
        3: 'clamp(1.2rem, 2.5vw, 2rem)',
        4: 'clamp(1rem, 2vw, 1.6rem)',
        5: 'clamp(0.9rem, 1.8vw, 1.4rem)',
        6: 'clamp(0.85rem, 1.6vw, 1.2rem)',
      };
      const Tag = `h${level}` as keyof React.JSX.IntrinsicElements;
      return (
        <Tag
          key={key}
          style={{ margin: '0.75em 0 0.25em', fontWeight: 700, fontSize: sizes[level] ?? sizes[2] }}
        >
          {renderInline(node.content, key, taskData, noteTitles, linkTitles, linkFavicons)}
        </Tag>
      );
    }

    case 'bulletList':
      return (
        <ul
          key={key}
          style={{
            margin: '0.5em 0',
            paddingLeft: '1.5em',
            fontSize: 'clamp(1rem, 2.5vw, 1.8rem)',
          }}
        >
          {(node.content ?? []).map((child, i) =>
            renderNode(
              child,
              `${key}-li${i}`,
              imageDataUrls,
              taskData,
              noteTitles,
              linkTitles,
              linkFavicons
            )
          )}
        </ul>
      );

    case 'orderedList':
      return (
        <ol
          key={key}
          style={{
            margin: '0.5em 0',
            paddingLeft: '1.5em',
            fontSize: 'clamp(1rem, 2.5vw, 1.8rem)',
          }}
        >
          {(node.content ?? []).map((child, i) =>
            renderNode(
              child,
              `${key}-li${i}`,
              imageDataUrls,
              taskData,
              noteTitles,
              linkTitles,
              linkFavicons
            )
          )}
        </ol>
      );

    case 'listItem':
      return (
        <li key={key} style={{ margin: '0.25em 0' }}>
          {(node.content ?? []).map((child, i) =>
            renderNode(
              child,
              `${key}-c${i}`,
              imageDataUrls,
              taskData,
              noteTitles,
              linkTitles,
              linkFavicons
            )
          )}
        </li>
      );

    case 'taskItem': {
      const checked = node.attrs?.['checked'] as string | undefined;
      const isDone = checked === 'checked';
      const isNope = checked === 'nope';
      const checkboxSymbol = isDone ? '☑' : isNope ? '☒' : '☐';
      return (
        <li
          key={key}
          style={{
            margin: '0.25em 0',
            listStyle: 'none',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '0.5em',
          }}
        >
          <span style={{ flexShrink: 0, fontSize: '1.1em' }}>{checkboxSymbol}</span>
          <span
            style={{
              textDecoration: isDone || isNope ? 'line-through' : 'none',
              opacity: isDone || isNope ? 0.6 : 1,
            }}
          >
            {(node.content ?? []).map((child, i) =>
              renderNode(
                child,
                `${key}-c${i}`,
                imageDataUrls,
                taskData,
                noteTitles,
                linkTitles,
                linkFavicons
              )
            )}
          </span>
        </li>
      );
    }

    case 'codeBlock': {
      const language = node.attrs?.['language'] as string | undefined;
      const codeText = (node.content ?? []).map((n) => n.text ?? '').join('');
      let highlightedHtml: string | null = null;
      if (language && language !== 'plaintext') {
        try {
          const result = lowlight.highlight(language, codeText);
          highlightedHtml = hastToHtml(result);
        } catch {
          try {
            const result = lowlight.highlightAuto(codeText);
            highlightedHtml = hastToHtml(result);
          } catch {
            // fall through to plain text
          }
        }
      }
      return (
        <pre
          key={key}
          style={{
            background: 'rgba(255,255,255,0.1)',
            borderRadius: 8,
            padding: '1em',
            fontFamily: 'monospace',
            fontSize: 'clamp(0.8rem, 1.8vw, 1.2rem)',
            overflow: 'auto',
            margin: '0.75em 0',
          }}
        >
          {highlightedHtml !== null ? (
            <code dangerouslySetInnerHTML={{ __html: highlightedHtml }} />
          ) : (
            <code>{codeText}</code>
          )}
        </pre>
      );
    }

    case 'table':
      return (
        <table
          key={key}
          style={{
            borderCollapse: 'collapse',
            margin: '0.75em 0',
            fontSize: 'clamp(0.9rem, 2vw, 1.5rem)',
            width: '100%',
          }}
        >
          <tbody>
            {(node.content ?? []).map((child, i) =>
              renderNode(
                child,
                `${key}-tr${i}`,
                imageDataUrls,
                taskData,
                noteTitles,
                linkTitles,
                linkFavicons
              )
            )}
          </tbody>
        </table>
      );

    case 'tableRow':
      return (
        <tr key={key}>
          {(node.content ?? []).map((child, i) =>
            renderNode(
              child,
              `${key}-tc${i}`,
              imageDataUrls,
              taskData,
              noteTitles,
              linkTitles,
              linkFavicons
            )
          )}
        </tr>
      );

    case 'tableHeader': {
      const thColspan = node.attrs?.['colspan'] as number | undefined;
      const thRowspan = node.attrs?.['rowspan'] as number | undefined;
      return (
        <th
          key={key}
          colSpan={thColspan && thColspan > 1 ? thColspan : undefined}
          rowSpan={thRowspan && thRowspan > 1 ? thRowspan : undefined}
          style={{
            border: '1px solid rgba(255,255,255,0.3)',
            padding: '0.4em 0.8em',
            fontWeight: 700,
            textAlign: 'left',
            background: 'rgba(255,255,255,0.1)',
          }}
        >
          {(node.content ?? []).map((child, i) =>
            renderNode(
              child,
              `${key}-c${i}`,
              imageDataUrls,
              taskData,
              noteTitles,
              linkTitles,
              linkFavicons
            )
          )}
        </th>
      );
    }

    case 'tableCell': {
      const tdColspan = node.attrs?.['colspan'] as number | undefined;
      const tdRowspan = node.attrs?.['rowspan'] as number | undefined;
      return (
        <td
          key={key}
          colSpan={tdColspan && tdColspan > 1 ? tdColspan : undefined}
          rowSpan={tdRowspan && tdRowspan > 1 ? tdRowspan : undefined}
          style={{
            border: '1px solid rgba(255,255,255,0.3)',
            padding: '0.4em 0.8em',
            verticalAlign: 'top',
          }}
        >
          {(node.content ?? []).map((child, i) =>
            renderNode(
              child,
              `${key}-c${i}`,
              imageDataUrls,
              taskData,
              noteTitles,
              linkTitles,
              linkFavicons
            )
          )}
        </td>
      );
    }

    case 'blockquote':
      return (
        <blockquote
          key={key}
          style={{
            borderLeft: '4px solid rgba(255,255,255,0.4)',
            paddingLeft: '1em',
            margin: '0.75em 0',
            color: 'rgba(255,255,255,0.75)',
            fontStyle: 'italic',
          }}
        >
          {(node.content ?? []).map((child, i) =>
            renderNode(
              child,
              `${key}-c${i}`,
              imageDataUrls,
              taskData,
              noteTitles,
              linkTitles,
              linkFavicons
            )
          )}
        </blockquote>
      );

    case 'notecoveImage': {
      const imageId = node.attrs?.['imageId'] as string | undefined;
      const alt = (node.attrs?.['alt'] as string | undefined) ?? '';
      const caption = (node.attrs?.['caption'] as string | undefined) ?? '';
      const width = node.attrs?.['width'] as string | undefined;
      const dataUrl = imageId ? imageDataUrls.get(imageId) : undefined;
      if (!dataUrl) return null;
      return (
        <figure key={key} style={{ margin: '1em 0', textAlign: 'center', display: 'block' }}>
          <img
            src={dataUrl}
            alt={alt}
            style={{
              maxWidth: '100%',
              width: width ?? 'auto',
              height: 'auto',
              borderRadius: 4,
            }}
          />
          {caption && (
            <figcaption
              style={{
                color: 'rgba(255,255,255,0.6)',
                fontSize: 'clamp(0.75rem, 1.5vw, 1rem)',
                marginTop: '0.4em',
              }}
            >
              {caption}
            </figcaption>
          )}
        </figure>
      );
    }

    case 'oembedUnfurl': {
      const url = node.attrs?.['url'] as string | undefined;
      const title = node.attrs?.['title'] as string | undefined;
      const description = node.attrs?.['description'] as string | undefined;
      const thumbnailUrl = node.attrs?.['thumbnailUrl'] as string | undefined;
      const providerName = node.attrs?.['providerName'] as string | undefined;
      const isLoading = node.attrs?.['isLoading'] as boolean | undefined;
      const error = node.attrs?.['error'] as string | undefined;

      if (!url) return null;

      // Show as plain link if loading, error, or no title data
      if (isLoading || error || !title) {
        return (
          <p key={key} style={{ margin: '0.5em 0' }}>
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              style={{ color: '#79c0ff', textDecoration: 'underline' }}
            >
              {url}
            </a>
          </p>
        );
      }

      return (
        <div
          key={key}
          style={{
            display: 'flex',
            gap: '1em',
            background: 'rgba(255,255,255,0.08)',
            borderRadius: 8,
            padding: '0.75em 1em',
            margin: '0.75em 0',
            border: '1px solid rgba(255,255,255,0.15)',
          }}
        >
          {thumbnailUrl && (
            <img
              src={thumbnailUrl}
              alt=""
              style={{
                width: 'clamp(80px,12vw,120px)',
                height: 'auto',
                borderRadius: 4,
                objectFit: 'cover',
                flexShrink: 0,
              }}
            />
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            {providerName && (
              <p
                style={{
                  margin: '0 0 0.2em',
                  fontSize: 'clamp(0.7rem, 1.4vw, 1rem)',
                  color: 'rgba(255,255,255,0.5)',
                }}
              >
                {providerName}
              </p>
            )}
            <p
              style={{
                margin: '0 0 0.3em',
                fontWeight: 600,
                fontSize: 'clamp(0.9rem, 2vw, 1.4rem)',
              }}
            >
              {title}
            </p>
            {description && (
              <p
                style={{
                  margin: 0,
                  fontSize: 'clamp(0.8rem, 1.6vw, 1.1rem)',
                  color: 'rgba(255,255,255,0.7)',
                }}
              >
                {description}
              </p>
            )}
          </div>
        </div>
      );
    }

    default:
      return null;
  }
}

export function SlideContentRenderer({
  nodes,
  imageDataUrls = new Map(),
  taskData = new Map(),
  noteTitles = new Map(),
  linkTitles = new Map(),
  linkFavicons = new Map(),
}: Props): React.ReactElement {
  return (
    <>
      <style>{HLJS_DARK_CSS}</style>
      <div style={{ color: 'white' }}>
        {nodes.map((node, i) =>
          renderNode(
            node,
            `node-${i}`,
            imageDataUrls,
            taskData,
            noteTitles,
            linkTitles,
            linkFavicons
          )
        )}
      </div>
    </>
  );
}
