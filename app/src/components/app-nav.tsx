import { usePathname, useRouter } from 'expo-router';

import { TabBar } from '@/components/tab-bar';

const ITEMS = [
  { id: '/', label: 'Dealrooms' },
  { id: '/account', label: 'Account' },
] as const;

export function AppNav() {
  const router = useRouter();
  const pathname = usePathname();
  const selected = pathname.startsWith('/account') ? '/account' : '/';

  return <TabBar items={ITEMS} selected={selected} onSelect={(id) => router.replace(id)} />;
}
