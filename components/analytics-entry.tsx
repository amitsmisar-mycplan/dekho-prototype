'use client';

import { useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { track } from '@/lib/analytics';

/** Mounted for every entry route, including public voter and results pages. */
export function AnalyticsEntry() {
  const pathname = usePathname();
  const search = useSearchParams();
  useEffect(() => { track('app_open'); }, [pathname, search]);
  return null;
}
