"use client";

import { usePathname } from "next/navigation";
import { SlidingTabs } from "./sliding-tabs";

export function RouteTabs({ items }: { items: Array<{ href: string; label: string }> }) {
  const path = usePathname();
  return <SlidingTabs items={items.map((t) => ({ ...t, active: path === t.href || path.startsWith(t.href + "/") }))} />;
}
