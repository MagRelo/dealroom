import * as SecureStore from 'expo-secure-store';

const STORE_KEY = 'dr.admin.groups';
const STORE_OPTIONS = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

type AdminGroups = Record<string, string[]>;

/** Groups this wallet created. GET /rooms does not return admin. */
export async function rememberAdminGroup(wallet: string, groupId: string): Promise<void> {
  const key = wallet.toLowerCase();
  const stored = await readAll();
  const existing = stored[key] ?? [];
  if (existing.includes(groupId)) return;
  stored[key] = [...existing, groupId];
  await SecureStore.setItemAsync(STORE_KEY, JSON.stringify(stored), STORE_OPTIONS);
}

export async function adminGroupIds(wallet: string): Promise<string[]> {
  const stored = await readAll();
  return stored[wallet.toLowerCase()] ?? [];
}

async function readAll(): Promise<AdminGroups> {
  const raw = await SecureStore.getItemAsync(STORE_KEY);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    const out: AdminGroups = {};
    for (const [wallet, ids] of Object.entries(parsed)) {
      if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) continue;
      out[wallet.toLowerCase()] = ids;
    }
    return out;
  } catch {
    return {};
  }
}
