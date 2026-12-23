function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Finds an object in the tree whose `agent` field matches, e.g. "ACCESSIBILITY DETECTIVE". */
export function findAgentResult(root: unknown, agentName: string, depth = 0): Record<string, unknown> | null {
  if (depth > 12) return null;
  if (Array.isArray(root)) {
    for (const item of root) {
      const found = findAgentResult(item, agentName, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (!isRecord(root)) return null;
  if (root.agent === agentName) return root;
  for (const child of Object.values(root)) {
    const found = findAgentResult(child, agentName, depth + 1);
    if (found) return found;
  }
  return null;
}

export function findArrayByKey(root: unknown, key: string, depth = 0): unknown[] | null {
  if (depth > 12) return null;
  if (Array.isArray(root)) {
    for (const item of root) {
      const found = findArrayByKey(item, key, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (!isRecord(root)) return null;
  if (Array.isArray(root[key])) return root[key];
  for (const child of Object.values(root)) {
    const found = findArrayByKey(child, key, depth + 1);
    if (found) return found;
  }
  return null;
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
