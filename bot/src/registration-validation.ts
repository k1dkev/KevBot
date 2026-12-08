type Definition = { name?: unknown; type?: unknown; options?: unknown };

function signature(item: Definition): string {
  const options = Array.isArray(item.options) ? item.options.map((value) => signature(value as Definition)).sort() : [];
  return JSON.stringify([item.name, item.type ?? 1, options]);
}

export function registrationMatches(expected: readonly Definition[], actual: unknown): boolean {
  if (!Array.isArray(actual) || actual.length !== expected.length) return false;
  if (actual.some((item) => !item || typeof item !== "object" || typeof item.name !== "string")) return false;
  const wanted = expected.map(signature).sort();
  const found = actual.map((item) => signature(item as Definition)).sort();
  return wanted.every((value, index) => value === found[index]);
}
