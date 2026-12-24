/**
 * Shared state-name/ID resolution for the CLI server's task endpoints.
 */

export class StateNotFoundError extends Error {
  constructor(value: string, projectId: string, validNames: string[]) {
    super(
      `State not found: "${value}" for project ${projectId}. Valid states: ${validNames.join(', ')}`
    );
    this.name = 'StateNotFoundError';
  }
}

/**
 * Normalize a name for fuzzy matching: lowercase, strip non-alphanumeric, collapse spaces.
 */
export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Resolve a state value that could be an ID or a name to its canonical state ID.
 * Throws StateNotFoundError (listing the project's valid state names) if nothing matches.
 */
export async function resolveStateByNameOrId(
  projectId: string,
  value: string,
  projectRepo: { getStates(projectId: string): Promise<Array<{ id: string; name: string }>> }
): Promise<string> {
  const states = await projectRepo.getStates(projectId);

  // Try exact ID match first
  const byId = states.find((s) => s.id === value);
  if (byId) return byId.id;

  // Try exact name match (case-insensitive)
  const lowerValue = value.toLowerCase();
  const byExactName = states.find((s) => s.name.toLowerCase() === lowerValue);
  if (byExactName) return byExactName.id;

  // Try normalized name match
  const normalizedValue = normalizeName(value);
  const byNormalized = states.find((s) => normalizeName(s.name) === normalizedValue);
  if (byNormalized) return byNormalized.id;

  throw new StateNotFoundError(
    value,
    projectId,
    states.map((s) => s.name)
  );
}
