'use client';

import { useSelectedLayoutSegment } from 'next/navigation';
import type { ReactNode } from 'react';

export default function SiteOnly({ children }: { children: ReactNode }) {
  const segment = useSelectedLayoutSegment();
  return segment === 'webinar' ? null : children;
}
