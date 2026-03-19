/**
 * SlideContentRenderer
 *
 * Converts an array of TipTap JSONContent nodes to styled React elements
 * suitable for the presentation fullscreen view.
 */

import React from 'react';
import type { JSONContent } from '@tiptap/core';

interface Props {
  nodes: JSONContent[];
  imageDataUrls?: Map<string, string>;
}

function renderText(node: JSONContent, key: string): React.ReactNode {
  if (node.type !== 'text') return null;

  let content: React.ReactNode = node.text ?? '';
  const marks = node.marks ?? [];

  for (const mark of marks) {
    switch (mark.type) {
      case 'bold':
        content = <strong key={key}>{content}</strong>;
        break;
      case 'italic':
        content = <em key={key}>{content}</em>;
        break;
      case 'strike':
        content = <s key={key}>{content}</s>;
        break;
      case 'code':
        content = (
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
        break;
    }
  }

  return content;
}

function renderInline(nodes: JSONContent[] | undefined, baseKey: string): React.ReactNode[] {
  return (nodes ?? []).map((n, i) => renderText(n, `${baseKey}-t${i}`));
}

function renderNode(
  node: JSONContent,
  key: string,
  imageDataUrls: Map<string, string>
): React.ReactNode {
  switch (node.type) {
    case 'paragraph':
      return (
        <p
          key={key}
          style={{ margin: '0.5em 0', fontSize: 'clamp(1rem, 2.5vw, 1.8rem)', lineHeight: 1.5 }}
        >
          {renderInline(node.content, key)}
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
      return (
        <p
          key={key}
          style={{ margin: '0.75em 0 0.25em', fontWeight: 700, fontSize: sizes[level] ?? sizes[2] }}
        >
          {renderInline(node.content, key)}
        </p>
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
            renderNode(child, `${key}-li${i}`, imageDataUrls)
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
            renderNode(child, `${key}-li${i}`, imageDataUrls)
          )}
        </ol>
      );

    case 'listItem':
      return (
        <li key={key} style={{ margin: '0.25em 0' }}>
          {(node.content ?? []).map((child, i) => renderNode(child, `${key}-c${i}`, imageDataUrls))}
        </li>
      );

    case 'codeBlock':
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
          <code>{renderInline(node.content, key)}</code>
        </pre>
      );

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
          {(node.content ?? []).map((child, i) => renderNode(child, `${key}-c${i}`, imageDataUrls))}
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

    default:
      return null;
  }
}

export function SlideContentRenderer({
  nodes,
  imageDataUrls = new Map(),
}: Props): React.ReactElement {
  return (
    <div style={{ color: 'white' }}>
      {nodes.map((node, i) => renderNode(node, `node-${i}`, imageDataUrls))}
    </div>
  );
}
