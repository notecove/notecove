/**
 * hast-to-html
 *
 * Converts a hast (Hypertext Abstract Syntax Tree) node to an HTML string.
 * Used by both the print service and the presentation renderer for syntax highlighting.
 */

export interface HastNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

/**
 * Convert a hast tree node to an HTML string.
 * Handles text nodes, element nodes, and root nodes.
 */
export function hastToHtml(node: HastNode): string {
  if (node.type === 'text') {
    return escapeHtml(node.value ?? '');
  }
  if (node.type === 'element' && node.tagName) {
    const props = node.properties ?? {};
    const className = props['className'] as string[] | undefined;
    const classAttr = className ? ` class="${className.join(' ')}"` : '';
    const children = (node.children ?? []).map(hastToHtml).join('');
    return `<${node.tagName}${classAttr}>${children}</${node.tagName}>`;
  }
  if (node.type === 'root' && node.children) {
    return node.children.map(hastToHtml).join('');
  }
  return '';
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
