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
