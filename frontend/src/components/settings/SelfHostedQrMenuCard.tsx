'use client';

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Copy, Download, ExternalLink, FileCode2, Printer, QrCode } from 'lucide-react';
import api from '@/lib/api';
import { QrMenuSpecialsCard } from './QrMenuSpecialsCard';
import { useAuthStore } from '@/store/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { buildQrTableCardHtml, printMenuInBrowser } from '@/lib/printer/menu-web-print';
import { SettingsSectionCard, SettingsSectionHeader } from './SettingsSectionCard';

export function SelfHostedQrMenuCard() {
  const tenant = useAuthStore((state) => state.currentTenant);
  const [baseUrl, setBaseUrl] = useState('');
  const [tableLabel, setTableLabel] = useState('');
  const [qrPng, setQrPng] = useState('');
  const [loadingQr, setLoadingQr] = useState(false);

  useEffect(() => {
    let active = true;
    const initial = `${window.location.origin}/qr-menu/`;
    const timer = window.setTimeout(() => {
      if (!active) return;
      setBaseUrl(initial);
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  const finalUrl = (() => {
    const clean = baseUrl.trim();
    if (!clean) return '';
    try {
      const u = new URL(clean);
      if (tableLabel.trim()) u.searchParams.set('table', tableLabel.trim());
      return u.toString();
    } catch {
      return clean;
    }
  })();

  const isLocalOnlyUrl = (() => {
    try {
      const h = new URL(baseUrl.trim()).hostname.toLowerCase();
      return (
        h === 'localhost' ||
        h === '127.0.0.1' ||
        h === '::1' ||
        /^192\.168\./.test(h) ||
        /^10\./.test(h) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(h)
      );
    } catch {
      return true;
    }
  })();

  const saveAsPublicEbillBase = async () => {
    try {
      const origin = new URL(baseUrl.trim()).origin;
      await api.put('/settings/ebill_public_base_url', { value: origin });
      toast.success(`Saved ${origin} as this device's E-Bill base URL`);
    } catch {
      toast.error('Enter a valid public https:// URL first');
    }
  };

  const generateQr = async (target = finalUrl) => {
    if (!target) return;
    setLoadingQr(true);
    try {
      const res = await api.get<{ pngDataUrl: string }>(
        `/qr-menu/qr?url=${encodeURIComponent(target)}`,
      );
      setQrPng(res.data.pngDataUrl || '');
    } catch {
      toast.error('Enter a valid http:// or https:// menu URL.');
    } finally {
      setLoadingQr(false);
    }
  };

  useEffect(() => {
    if (!baseUrl) return;
    let active = true;
    api
      .get<{ pngDataUrl: string }>(`/qr-menu/qr?url=${encodeURIComponent(baseUrl)}`)
      .then((res) => {
        if (active) setQrPng(res.data.pngDataUrl || '');
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [baseUrl]);

  const downloadPng = () => {
    if (!qrPng) return;
    const a = document.createElement('a');
    a.href = qrPng;
    a.download = tableLabel.trim() ? `qr-menu-${tableLabel.trim()}.png` : 'qr-menu.png';
    a.click();
  };

  const printTableCard = () => {
    if (!qrPng) return;
    printMenuInBrowser(
      buildQrTableCardHtml({
        businessName: tenant?.business_name || 'Store',
        logoDataUrl: null,
        qrDataUrl: qrPng,
        scanPrompt: tableLabel.trim()
          ? `Scan to view menu · Table ${tableLabel.trim()}`
          : 'Scan to view our digital menu',
      }),
    );
  };

  const downloadStaticHtml = async () => {
    try {
      const res = await api.get('/qr-menu/export.html', { responseType: 'blob' });
      const url = URL.createObjectURL(res.data as Blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'digital-menu.html';
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Downloaded static menu HTML (upload free to GitHub/Cloudflare Pages)');
    } catch {
      toast.error('Could not export static HTML menu');
    }
  };

  return (
    <SettingsSectionCard data-setting-section="qr-menu-self-hosted">
      <SettingsSectionHeader
        title="Self-Hosted QR Menu (No Google Drive Required · Free)"
        description="Serve a live mobile menu directly from this POS server via your Tailscale Funnel or LAN HTTPS URL — ₹0/mo, no Google account needed."
      />
      <div className="mt-4 flex flex-col gap-5 md:flex-row">
        <div className="flex size-48 shrink-0 items-center justify-center rounded-xl border border-border bg-white p-2">
          {qrPng ? (
            <img src={qrPng} alt="Digital QR Menu" className="h-full w-full object-contain" />
          ) : (
            <QrCode className="size-10 text-muted-foreground" />
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          <div className="grid gap-2 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="text-xs font-medium text-muted-foreground">
                Public Menu URL (Tailscale Funnel or LAN HTTPS)
              </label>
              <Input
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://chaayaco.tailxxxx.ts.net/qr-menu/"
                className="mt-1"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Table (Optional)</label>
              <Input
                value={tableLabel}
                onChange={(e) => setTableLabel(e.target.value)}
                placeholder="e.g. T1"
                className="mt-1"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void generateQr()} disabled={loadingQr}>
              <QrCode className="size-4" /> Refresh QR
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                void navigator.clipboard.writeText(finalUrl);
                toast.success('Menu link copied');
              }}
              disabled={!finalUrl}
            >
              <Copy className="size-4" /> Copy Link
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => window.open(finalUrl, '_blank', 'noopener,noreferrer')}
              disabled={!finalUrl}
            >
              <ExternalLink className="size-4" /> Open Menu
            </Button>
            <Button size="sm" variant="outline" onClick={downloadPng} disabled={!qrPng}>
              <Download className="size-4" /> Download QR PNG
            </Button>
            <Button size="sm" variant="outline" onClick={printTableCard} disabled={!qrPng}>
              <Printer className="size-4" /> Print Table Card
            </Button>
            <Button size="sm" variant="outline" onClick={() => void downloadStaticHtml()}>
              <FileCode2 className="size-4" /> Export 24×7 Static HTML
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void saveAsPublicEbillBase()}
              disabled={!finalUrl || isLocalOnlyUrl}
            >
              Save as E-Bill URL
            </Button>
          </div>
          {isLocalOnlyUrl ? (
            <p className="rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              This URL only works on this device or shop Wi-Fi. Each shop/branch must set its own
              public domain/tunnel URL (e.g. <code>branch1.yourdomain.com</code>) so customer QR
              menus and E-Bills stay unique per branch and work off-WiFi.
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              Unique per device: E-Bill tokens are signed with this device&apos;s own secret key.
              Give every branch its own public URL so two branches never share the same menu link.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Works live whenever this store PC is on. For 24×7 viewing when the PC is off, click{' '}
            <strong>Export 24×7 Static HTML</strong> and drop the file onto free GitHub Pages or
            Cloudflare Pages.
          </p>
        </div>
      </div>
      <div className="mt-4">
        <QrMenuSpecialsCard />
      </div>
    </SettingsSectionCard>
  );
}
