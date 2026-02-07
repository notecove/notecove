/**
 * ProseMirror to Markdown Conversion
 *
 * Converts ProseMirror/TipTap JSON to Markdown format.
 * Simplified version for CLI output - handles core formatting only.
 */

export interface JSONContent {
  type: string;
  attrs?: Record<string, unknown>;
  content?: JSONContent[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

/**
 * Convert ProseMirror JSON content to Markdown string
 */
export function prosemirrorToMarkdown(content: JSONContent): string {
  if (!content.content || content.content.length === 0) {
    return '';
  }

  const lines: string[] = [];

  for (const node of content.content) {
    const line = convertNode(node, 0);
    if (line !== null) {
      lines.push(line);
    }
  }

  return lines.join('\n\n');
}

/**
 * Convert a single node to markdown
 */
function convertNode(node: JSONContent, listDepth: number): string | null {
  switch (node.type) {
    case 'paragraph':
      return convertParagraph(node);

    case 'heading':
      return convertHeading(node);

    case 'bulletList':
      return convertBulletList(node, listDepth);

    case 'orderedList':
      return convertOrderedList(node, listDepth);

    case 'listItem':
      return convertListItem(node, listDepth);

    case 'taskItem':
      return convertTaskItem(node, listDepth);

    case 'taskList':
      return convertTaskList(node, listDepth);

    case 'blockquote':
      return convertBlockquote(node);

    case 'codeBlock':
      return convertCodeBlock(node);

    case 'horizontalRule':
      return '---';

    case 'text':
      return convertTextNode(node);

    case 'hardBreak':
      return '\n';

    default:
      // For unknown nodes, try to extract text content
      if (node.content) {
        return node.content
          .map((n) => convertNode(n, listDepth))
          .filter((s) => s !== null)
          .join('');
      }
      return null;
  }
}

function convertParagraph(node: JSONContent): string {
  if (!node.content || node.content.length === 0) {
    return '';
  }

  return node.content
    .map((n) => convertNode(n, 0))
    .filter((s) => s !== null)
    .join('');
}

function convertHeading(node: JSONContent): string {
  const level = (node.attrs?.['level'] as number) || 1;
  const prefix = '#'.repeat(level) + ' ';

  if (!node.content || node.content.length === 0) {
    return prefix;
  }

  const text = node.content
    .map((n) => convertNode(n, 0))
    .filter((s) => s !== null)
    .join('');

  return prefix + text;
}

function convertBulletList(node: JSONContent, listDepth: number): string {
  if (!node.content) return '';

  return node.content
    .map((item) => {
      const indent = '  '.repeat(listDepth);

      if (item.type === 'taskItem') {
        const taskPrefix = getTaskPrefix(item);
        const itemContent = convertTaskItem(item, listDepth + 1);
        return `${indent}- ${taskPrefix} ${itemContent}`;
      }

      const itemContent = convertListItem(item, listDepth + 1);
      return `${indent}- ${itemContent}`;
    })
    .join('\n');
}

function convertOrderedList(node: JSONContent, listDepth: number): string {
  if (!node.content) return '';

  return node.content
    .map((item, index) => {
      const indent = '  '.repeat(listDepth);

      if (item.type === 'taskItem') {
        const taskPrefix = getTaskPrefix(item);
        const itemContent = convertTaskItem(item, listDepth + 1);
        return `${indent}${index + 1}. ${taskPrefix} ${itemContent}`;
      }

      const itemContent = convertListItem(item, listDepth + 1);
      return `${indent}${index + 1}. ${itemContent}`;
    })
    .join('\n');
}

function convertTaskList(node: JSONContent, listDepth: number): string {
  if (!node.content) return '';

  return node.content
    .map((item) => {
      const indent = '  '.repeat(listDepth);
      const taskPrefix = getTaskPrefix(item);
      const itemContent = convertTaskItem(item, listDepth + 1);
      return `${indent}- ${taskPrefix} ${itemContent}`;
    })
    .join('\n');
}

function convertListItem(node: JSONContent, listDepth: number): string {
  if (!node.content) return '';

  const parts: string[] = [];

  for (const child of node.content) {
    if (child.type === 'paragraph') {
      const text = convertParagraph(child);
      parts.push(text);
    } else if (child.type === 'bulletList' || child.type === 'orderedList') {
      const nestedList = convertNode(child, listDepth);
      if (nestedList) {
        parts.push('\n' + nestedList);
      }
    } else {
      const text = convertNode(child, listDepth);
      if (text !== null) {
        parts.push(text);
      }
    }
  }

  return parts.join('');
}

function getTaskPrefix(node: JSONContent): string {
  const checked = node.attrs?.['checked'];

  if (checked === true || checked === 'checked') {
    return '[x]';
  } else if (checked === 'nope') {
    return '[-]';
  }
  return '[ ]';
}

function convertTaskItem(node: JSONContent, listDepth: number): string {
  if (!node.content) return '';

  const parts: string[] = [];

  for (const child of node.content) {
    if (child.type === 'paragraph') {
      const text = convertParagraph(child);
      parts.push(text);
    } else if (
      child.type === 'bulletList' ||
      child.type === 'orderedList' ||
      child.type === 'taskList'
    ) {
      const nestedList = convertNode(child, listDepth);
      if (nestedList) {
        parts.push('\n' + nestedList);
      }
    } else {
      const text = convertNode(child, listDepth);
      if (text !== null) {
        parts.push(text);
      }
    }
  }

  return parts.join('');
}

function convertBlockquote(node: JSONContent): string {
  if (!node.content) return '>';

  const content = node.content
    .map((n) => convertNode(n, 0))
    .filter((s) => s !== null)
    .join('\n');

  return content
    .split('\n')
    .map((line) => '> ' + line)
    .join('\n');
}

function convertCodeBlock(node: JSONContent): string {
  const language = (node.attrs?.['language'] as string | undefined) ?? '';
  const code = node.content?.map((n) => n.text ?? '').join('') ?? '';

  return '```' + language + '\n' + code + '\n```';
}

function convertTextNode(node: JSONContent): string {
  let text = node.text ?? '';

  // Apply marks
  if (node.marks && node.marks.length > 0) {
    for (const mark of node.marks) {
      text = applyMark(text, mark);
    }
  }

  return text;
}

function applyMark(text: string, mark: { type: string; attrs?: Record<string, unknown> }): string {
  switch (mark.type) {
    case 'bold':
      return `**${text}**`;

    case 'italic':
      return `*${text}*`;

    case 'underline':
      return `<u>${text}</u>`;

    case 'strike':
      return `~~${text}~~`;

    case 'code':
      return `\`${text}\``;

    case 'link': {
      const href = mark.attrs?.['href'] as string;
      if (!href) return text;
      return `[${text}](${href})`;
    }

    default:
      return text;
  }
}
