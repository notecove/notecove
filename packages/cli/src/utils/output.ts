import chalk from 'chalk';

/**
 * Render a colored dot using a hex color
 */
export function coloredDot(hexColor?: string): string {
  if (!hexColor) {
    return chalk.gray('●');
  }
  return chalk.hex(hexColor)('●');
}

/**
 * Render priority as bars (■■■□□ style)
 */
export function priorityBars(priority?: number): string {
  if (!priority) {
    return chalk.dim('□□□□□');
  }
  const filled = '■'.repeat(priority);
  const empty = '□'.repeat(5 - priority);
  return chalk.yellow(filled) + chalk.dim(empty);
}

/**
 * Format a timestamp as a relative time or date
 */
export function formatDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 1) return 'just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}

/**
 * Render a state name with its color
 */
export function coloredState(name: string, hexColor?: string): string {
  if (!hexColor) {
    return name;
  }
  return chalk.hex(hexColor)(name);
}

/**
 * Group an array of items by a key function
 */
export function groupBy<T>(
  items: T[],
  key: (item: T) => string | number
): Record<string | number, T[]> {
  return items.reduce(
    (acc, item) => {
      const k = key(item);
      if (!acc[k]) acc[k] = [];
      acc[k].push(item);
      return acc;
    },
    {} as Record<string | number, T[]>
  );
}

/**
 * Display priority as a label (P1, P2, etc.)
 */
export function priorityLabel(priority?: number): string {
  if (!priority) {
    return '';
  }
  const colors = [
    chalk.red, // P1 - highest
    chalk.yellow, // P2
    chalk.blue, // P3
    chalk.gray, // P4
    chalk.dim, // P5 - lowest
  ];
  const colorFn = colors[priority - 1] || chalk.white;
  return colorFn(`P${priority}`);
}
