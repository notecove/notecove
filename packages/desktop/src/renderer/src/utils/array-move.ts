/**
 * Returns a new array with the element at `fromIndex` moved to `toIndex`.
 * Does not mutate the original array.
 */
export function arrayMove<T>(array: readonly T[], fromIndex: number, toIndex: number): T[] {
  const result = [...array];
  const [item] = result.splice(fromIndex, 1) as [T];
  result.splice(toIndex, 0, item);
  return result;
}
