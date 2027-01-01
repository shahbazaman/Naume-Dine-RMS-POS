'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Palette } from 'lucide-react';
import api from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { tenantCan } from '@/lib/permissions';

export const BRANDING_UPDATED_EVENT = 'naume-branding-updated';
export const DEFAULT_SOFTWARE_NAME = 'Naume RMS and POS';

export interface ClientBranding {
  client_name: string;
  client_logo: string;
  software_name: string;
}

const DEFAULT_BRANDING: ClientBranding = {
  client_name: '',
  client_logo: '',
  software_name: DEFAULT_SOFTWARE_NAME,
};

let cachedTenantId: number | null = null;
let loadedTenantId: number | null = null;
let cachedBranding: ClientBranding = DEFAULT_BRANDING;
let inflightBranding: Promise<ClientBranding> | null = null;

function loadBranding(tenantId: number, force = false): Promise<ClientBranding> {
  if (!force && loadedTenantId === tenantId) return Promise.resolve(cachedBranding);
  if (!force && inflightBranding && cachedTenantId === tenantId) return inflightBranding;
  cachedTenantId = tenantId;
  const req = api
    .get('/suite/extras/branding')
    .then((res) => {
      if (cachedTenantId !== tenantId) return DEFAULT_BRANDING;
      cachedBranding = res.data
        ? {
            client_name: String(res.data.client_name || ''),
            client_logo: String(res.data.client_logo || ''),
            software_name: String(res.data.software_name || DEFAULT_SOFTWARE_NAME),
          }
        : DEFAULT_BRANDING;
      loadedTenantId = tenantId;
      return cachedBranding;
    })
    .catch(() => (loadedTenantId === tenantId ? cachedBranding : DEFAULT_BRANDING))
    .finally(() => {
      if (inflightBranding === req) inflightBranding = null;
    });
  inflightBranding = req;
  return req;
}

export function useClientBranding(): ClientBranding {
  const tenantId = useAuthStore((s) => s.currentTenant?.id ?? null);
  const [branding, setBranding] = useState<ClientBranding>(() =>
    tenantId !== null && loadedTenantId === tenantId ? cachedBranding : DEFAULT_BRANDING,
  );

  useEffect(() => {
    if (tenantId === null) return;
    let active = true;
    const sync = (force = false) => {
      void loadBranding(tenantId, force).then((next) => {
        if (active) setBranding(next);
      });
    };
    const onUpdated = () => sync(true);
    sync(false);
    window.addEventListener(BRANDING_UPDATED_EVENT, onUpdated);
    return () => {
      active = false;
      window.removeEventListener(BRANDING_UPDATED_EVENT, onUpdated);
    };
  }, [tenantId]);

  // Apply custom branding logo as browser favicon and desktop window/tray icon.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const logo = branding.client_logo?.startsWith('data:image/') ? branding.client_logo : '';
    if (logo) {
      let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }
      link.href = logo;
    }
    if (window.electronAPI?.setAppIcon) {
      void window.electronAPI.setAppIcon(logo);
    }
  }, [branding.client_logo]);

  return branding;
}

export function ClientBrandHeader({ showEditLink = true }: { showEditLink?: boolean }) {
  const currentTenant = useAuthStore((s) => s.currentTenant);
  const branding = useClientBranding();
  const canEdit = tenantCan(currentTenant, 'settings.manage');
  const displayName =
    branding.client_name || currentTenant?.business_name || branding.software_name;
  const initial = displayName.trim().charAt(0).toUpperCase() || 'N';

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-xs">
      <div className="flex min-w-0 items-center gap-3">
        {branding.client_logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={branding.client_logo}
            alt={displayName}
            className="size-11 shrink-0 rounded-xl border border-border bg-muted object-contain p-0.5"
          />
        ) : (
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-lg font-bold text-white">
            {initial}
          </div>
        )}
        <div className="min-w-0">
          <p className="truncate text-base font-semibold text-foreground">{displayName}</p>
          <p className="truncate text-xs text-muted-foreground">{branding.software_name}</p>
        </div>
      </div>
      {showEditLink && canEdit && (
        <Link
          href="/branding"
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-muted"
        >
          <Palette className="size-3.5 text-blue-600" />
          Edit Client Logo &amp; Name
        </Link>
      )}
    </div>
  );
}
