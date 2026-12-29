'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  TrendingUp,
  ShieldAlert,
  FileSpreadsheet,
  Tag,
  Truck,
  Banknote,
  BookOpen,
  SlidersHorizontal,
  Bookmark,
  Palette,
  Building2,
  Upload,
  Sparkles,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { tenantCan } from '@/lib/permissions';
import type { PermissionId } from '@shared/permissions';
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar';

const SUITE_ITEMS: Array<{
  href: string;
  label: string;
  icon: typeof TrendingUp;
  permission: PermissionId;
}> = [
  { href: '/insights', label: 'Sales Insights', icon: TrendingUp, permission: 'reports.view' },
  { href: '/risk-analysis', label: 'Leakage Watch', icon: ShieldAlert, permission: 'reports.view' },
  { href: '/reports-hub', label: 'Report Hub', icon: FileSpreadsheet, permission: 'reports.view' },
  { href: '/discounts', label: 'Discounts & Coupons', icon: Tag, permission: 'catalog.manage' },
  { href: '/procurement', label: 'Procurement & Stock', icon: Truck, permission: 'inventory.view' },
  { href: '/finance-ops', label: 'Due & Cash Ops', icon: Banknote, permission: 'expenses.view' },
  { href: '/accounting', label: 'Accounting & Tally', icon: BookOpen, permission: 'reports.view' },
  { href: '/branches', label: 'Multi-Branch Reports', icon: Building2, permission: 'reports.view' },
  {
    href: '/menu-extras',
    label: 'Menu & Guest Extras',
    icon: SlidersHorizontal,
    permission: 'catalog.manage',
  },
  { href: '/branding', label: 'Client Branding', icon: Palette, permission: 'settings.manage' },
  {
    href: '/import-data',
    label: 'Import Data',
    icon: Upload,
    permission: 'settings.manage',
  },
  {
    href: '/modern-ops',
    label: 'Modern Ops Hub',
    icon: Sparkles,
    permission: 'settings.view',
  },
];

export function PetpoojaSuiteNav({ onNavigate }: { onNavigate: () => void }) {
  const pathname = usePathname();
  const currentTenant = useAuthStore((s) => s.currentTenant);
  const tenantId = currentTenant?.id ?? null;
  const [quickLinks, setQuickLinks] = useState<Array<{ id: string; label: string; href: string }>>(
    [],
  );

  useEffect(() => {
    if (tenantId === null) return;
    let active = true;
    const fetchLinks = () => {
      api
        .get('/suite/extras/quick-links')
        .then((res) => {
          if (active) setQuickLinks(Array.isArray(res.data) ? res.data : []);
        })
        .catch(() => {
          if (active) setQuickLinks([]);
        });
    };
    fetchLinks();
    window.addEventListener('naume-quick-links-updated', fetchLinks);
    return () => {
      active = false;
      window.removeEventListener('naume-quick-links-updated', fetchLinks);
    };
  }, [tenantId]);

  const visible = SUITE_ITEMS.filter((item) => tenantCan(currentTenant, item.permission));
  if (visible.length === 0) return null;

  return (
    <>
      {quickLinks.length > 0 && (
        <SidebarGroup>
          <SidebarGroupLabel>Quick Links</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {quickLinks.map((q) => (
                <SidebarMenuItem key={q.id}>
                  <SidebarMenuButton asChild isActive={pathname === q.href} tooltip={q.label}>
                    <Link href={q.href} prefetch={false} onClick={onNavigate}>
                      <Bookmark className="size-4 shrink-0" />
                      <span>{q.label}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      )}
      <SidebarGroup>
        <SidebarGroupLabel>Extended Suite</SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu>
            {visible.map((item) => {
              const isActive = pathname === item.href || pathname?.startsWith(`${item.href}/`);
              return (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton asChild isActive={isActive} tooltip={item.label}>
                    <Link href={item.href} prefetch={false} onClick={onNavigate}>
                      <item.icon className="size-4 shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              );
            })}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </>
  );
}
