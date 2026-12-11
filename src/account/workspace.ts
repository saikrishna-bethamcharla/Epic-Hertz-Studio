let accountId: string | null = null;

export function initializeWorkspace(id: string | null) {
  accountId = id;
}

export function workspaceKey(key: string): string {
  return accountId ? `${key}:account:${accountId}` : key;
}
