'use client';

import { useEffect, useRef, useState } from 'react';
import { Palette, Upload, Trash2, CheckCircle2 } from 'lucide-react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  BRANDING_UPDATED_EVENT,
  DEFAULT_SOFTWARE_NAME,
} from '@/components/suite/ClientBrandHeader';

export default function BrandingPage() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [clientName, setClientName] = useState('');
  const [clientLogo, setClientLogo] = useState('');
  const [softwareName, setSoftwareName] = useState(DEFAULT_SOFTWARE_NAME);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api
      .get('/suite/extras/branding')
      .then((res) => {
        if (!active || !res.data) return;
        setClientName(String(res.data.client_name || ''));
        setClientLogo(String(res.data.client_logo || ''));
        setSoftwareName(String(res.data.software_name || DEFAULT_SOFTWARE_NAME));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError('');
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type)) {
      setError('Please upload a PNG, JPG, or WebP logo image.');
      return;
    }
    if (file.size > 1_500_000) {
      setError('Logo must be smaller than 1.5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setClientLogo(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async () => {
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await api.put('/suite/extras/branding', {
        client_name: clientName.trim(),
        client_logo: clientLogo.trim(),
        software_name: softwareName.trim() || DEFAULT_SOFTWARE_NAME,
      });
      window.dispatchEvent(new CustomEvent(BRANDING_UPDATED_EVENT));
      setMessage(
        'Branding saved! Your logo and client name now appear in the sidebar, dashboards, browser tab, and desktop app window/tray icon.',
      );
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setError(msg || 'Failed to save branding.');
    } finally {
      setSaving(false);
    }
  };

  const previewName = clientName.trim() || softwareName.trim() || DEFAULT_SOFTWARE_NAME;

  return (
    <div className="space-y-4 p-1 sm:space-y-5 sm:p-3 md:p-5">
      <div>
        <h1 className="flex items-center gap-2 text-lg font-semibold sm:text-xl">
          <Palette className="size-5 shrink-0 text-blue-600" />
          Client Logo &amp; Branding
        </h1>
        <p className="text-sm text-muted-foreground">
          Set your client restaurant&apos;s logo and name to display across the sidebar, Dashboard,
          and Sales Insights.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Brand Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label className="text-xs font-medium text-foreground">
                Client / Restaurant Name
              </label>
              <Input
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="e.g. Royal Spice Restaurant"
                className="mt-1"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-foreground">Software Name</label>
              <Input
                value={softwareName}
                onChange={(e) => setSoftwareName(e.target.value)}
                placeholder={DEFAULT_SOFTWARE_NAME}
                className="mt-1"
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-foreground">
                Client Logo (PNG / JPG / WebP, max 1.5 MB)
              </label>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={handleFile}
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileRef.current?.click()}
                >
                  <Upload className="size-4" />
                  Upload Logo
                </Button>
                {clientLogo && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setClientLogo('')}
                  >
                    <Trash2 className="size-4 text-red-600" />
                    Remove Logo
                  </Button>
                )}
              </div>
              <Input
                value={clientLogo.startsWith('data:') ? '' : clientLogo}
                onChange={(e) => setClientLogo(e.target.value)}
                placeholder="Or paste an https:// logo image URL"
                className="mt-1"
              />
            </div>

            {error && (
              <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                {error}
              </p>
            )}
            {message && (
              <p className="flex items-center gap-1.5 rounded-lg bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="size-4 shrink-0" />
                {message}
              </p>
            )}

            <Button
              className="w-full bg-blue-600 text-white hover:bg-blue-700"
              onClick={() => void handleSave()}
              disabled={saving}
            >
              {saving ? 'Saving...' : 'Save Client Branding'}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Live Dashboard Preview</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-3 rounded-2xl border border-border bg-muted/30 p-4">
              {clientLogo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={clientLogo}
                  alt={previewName}
                  className="size-14 rounded-xl border border-border bg-card object-contain p-1"
                />
              ) : (
                <div className="flex size-14 items-center justify-center rounded-xl bg-blue-600 text-xl font-bold text-white">
                  {previewName.charAt(0).toUpperCase()}
                </div>
              )}
              <div>
                <p className="text-lg font-semibold text-foreground">{previewName}</p>
                <p className="text-xs text-muted-foreground">
                  {softwareName || DEFAULT_SOFTWARE_NAME}
                </p>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              The sidebar logo and title update immediately after saving. To show your logo on
              printed 80mm GST bills too, also upload it inside{' '}
              <strong>Settings → Printers / Templates</strong>.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
