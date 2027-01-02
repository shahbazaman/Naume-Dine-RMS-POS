'use client';

import { useCallback, useEffect, useState } from 'react';
import { Cloud, Copy, PlugZap, Save, Server } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';

interface AggregatorRow {
  provider: string;
  display_name: string;
  mode: 'middleware' | 'direct';
  middleware_preset: string;
  api_base_url: string;
  store_id: string;
  has_api_key: boolean;
  has_webhook_secret: boolean;
  menu_sync_enabled: boolean;
  enabled: boolean;
  status: string;
  webhook_path: string;
}

export function CloudAndAggregatorsCard() {
  const [expanded, setExpanded] = useState(false);
  const [cloudMode, setCloudMode] = useState<'localhost' | 'cloud'>('localhost');
  const [remoteUrl, setRemoteUrl] = useState('');
  const [testing, setTesting] = useState(false);
  const [aggregators, setAggregators] = useState<AggregatorRow[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState({
    mode: 'middleware' as 'middleware' | 'direct',
    middleware_preset: 'urbanpiper',
    api_base_url: '',
    store_id: '',
    api_key: '',
    webhook_secret: '',
    menu_sync_enabled: true,
    enabled: true,
  });

  const load = useCallback(async () => {
    try {
      const [cRes, aRes] = await Promise.all([
        api.get('/suite/growth/cloud-config'),
        api.get('/suite/growth/aggregators'),
      ]);
      setCloudMode(cRes.data?.mode === 'cloud' ? 'cloud' : 'localhost');
      setRemoteUrl(String(cRes.data?.remoteUrl || ''));
      setAggregators(Array.isArray(aRes.data) ? aRes.data : []);
    } catch {
      // Optional card
    }
  }, []);

  useEffect(() => {
    if (!expanded) return;
    let cancelled = false;
    Promise.all([api.get('/suite/growth/cloud-config'), api.get('/suite/growth/aggregators')])
      .then(([cRes, aRes]) => {
        if (cancelled) return;
        setCloudMode(cRes.data?.mode === 'cloud' ? 'cloud' : 'localhost');
        setRemoteUrl(String(cRes.data?.remoteUrl || ''));
        setAggregators(Array.isArray(aRes.data) ? aRes.data : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [expanded]);

  const saveCloud = async () => {
    try {
      await api.put('/suite/growth/cloud-config', { mode: cloudMode, remoteUrl });
      toast.success(`Server mode saved: ${cloudMode}`);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || 'Could not save cloud settings');
    }
  };

  const testCloud = async () => {
    setTesting(true);
    try {
      const res = await api.post('/suite/growth/cloud-config/test', { remoteUrl });
      if (res.data?.ok) toast.success('Cloud server reachable!');
      else toast.error(res.data?.error || `Health check returned ${res.data?.status}`);
    } catch {
      toast.error('Cloud server test failed');
    } finally {
      setTesting(false);
    }
  };

  const openEdit = (a: AggregatorRow) => {
    setEditing(a.provider);
    setDraft({
      mode: a.mode,
      middleware_preset: a.middleware_preset || 'urbanpiper',
      api_base_url: a.api_base_url || '',
      store_id: a.store_id || '',
      api_key: '',
      webhook_secret: '',
      menu_sync_enabled: a.menu_sync_enabled,
      enabled: a.enabled,
    });
  };

  const saveAgg = async (provider: string) => {
    try {
      await api.put(`/suite/growth/aggregators/${provider}`, draft);
      toast.success(`${provider} connector updated`);
      setEditing(null);
      void load();
    } catch {
      toast.error('Failed to save connector');
    }
  };

  const copyWebhook = async (webhookPath: string) => {
    const base =
      cloudMode === 'cloud' && remoteUrl
        ? remoteUrl.replace(/\/+$/, '')
        : typeof window !== 'undefined'
          ? window.location.origin
          : '';
    try {
      await navigator.clipboard.writeText(`${base}${webhookPath}`);
      toast.success('Webhook URL copied');
    } catch {
      toast.error('Copy failed');
    }
  };

  if (!expanded) {
    return (
      <div className="rounded-xl border bg-card p-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Cloud className="size-4 text-primary" />
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Cloud Server & Delivery Aggregators
            </h3>
            <p className="text-xs text-muted-foreground">
              Switch between Localhost & Cloud, and configure Zomato, Swiggy, Uber Eats & DoorDash
              connectors.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
        >
          Configure
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-xl border bg-card p-4 space-y-4">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cloud className="size-4 text-primary" />
            <h3 className="text-sm font-semibold text-foreground">
              Cloud Server Connection (Localhost vs Always-On Cloud)
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setExpanded(false)}
            className="rounded border px-2 py-0.5 text-xs hover:bg-muted"
          >
            Hide
          </button>
        </div>
        <p className="text-xs text-muted-foreground">
          Run locally for 100% offline-first billing, or connect an always-on HTTPS cloud host so
          branches sync remotely and receive live Zomato/Swiggy/Uber Eats/DoorDash webhooks 24/7.
        </p>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setCloudMode('localhost')}
            className={`inline-flex items-center gap-1 rounded-md border px-3 py-1.5 ${
              cloudMode === 'localhost' ? 'bg-primary text-primary-foreground border-primary' : ''
            }`}
          >
            <Server className="size-3.5" />
            Localhost (Offline-first)
          </button>
          <button
            type="button"
            onClick={() => setCloudMode('cloud')}
            className={`inline-flex items-center gap-1 rounded-md border px-3 py-1.5 ${
              cloudMode === 'cloud' ? 'bg-primary text-primary-foreground border-primary' : ''
            }`}
          >
            <Cloud className="size-3.5" />
            Cloud Remote Server
          </button>
          <input
            value={remoteUrl}
            onChange={(e) => setRemoteUrl(e.target.value)}
            placeholder="https://pos.yourshop.com"
            className="min-w-60 flex-1 rounded-md border bg-background px-2.5 py-1.5 text-xs"
          />
          <button
            type="button"
            onClick={testCloud}
            disabled={testing}
            className="rounded-md border px-2.5 py-1.5 hover:bg-muted"
          >
            {testing ? 'Testing...' : 'Test'}
          </button>
          <button
            type="button"
            onClick={saveCloud}
            className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-primary-foreground"
          >
            <Save className="size-3.5" />
            Save
          </button>
        </div>
      </div>

      <div className="border-t pt-3 space-y-2">
        <div className="flex items-center gap-2">
          <PlugZap className="size-4 text-primary" />
          <h4 className="text-sm font-semibold text-foreground">
            Delivery Aggregator Connectors (Zomato, Swiggy, Uber Eats, DoorDash)
          </h4>
        </div>
        <p className="text-xs text-muted-foreground">
          Enter your approved partner API credentials (or UrbanPiper / Deliverect middleware) to
          route orders straight into <strong>Online Orders</strong>.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {aggregators.map((a) => (
            <div key={a.provider} className="rounded-lg border p-3 text-xs space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-foreground">{a.display_name}</span>{' '}
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase">
                    {a.status}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => copyWebhook(a.webhook_path)}
                    className="inline-flex items-center gap-1 rounded border px-2 py-0.5 hover:bg-muted"
                  >
                    <Copy className="size-3" />
                    Webhook
                  </button>
                  <button
                    type="button"
                    onClick={() => (editing === a.provider ? setEditing(null) : openEdit(a))}
                    className="rounded bg-primary px-2 py-0.5 text-primary-foreground"
                  >
                    {editing === a.provider ? 'Close' : 'Configure'}
                  </button>
                </div>
              </div>
              {editing === a.provider && (
                <div className="space-y-2 pt-2 border-t">
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={draft.mode}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          mode: e.target.value === 'direct' ? 'direct' : 'middleware',
                        }))
                      }
                      className="rounded border bg-background px-2 py-1"
                    >
                      <option value="middleware">Middleware (UrbanPiper/Deliverect)</option>
                      <option value="direct">Direct Partner API</option>
                    </select>
                    <input
                      value={draft.store_id}
                      onChange={(e) => setDraft((d) => ({ ...d, store_id: e.target.value }))}
                      placeholder="Outlet / Store ID"
                      className="rounded border bg-background px-2 py-1"
                    />
                    <input
                      value={draft.api_key}
                      onChange={(e) => setDraft((d) => ({ ...d, api_key: e.target.value }))}
                      placeholder={
                        a.has_api_key ? 'API key saved (leave blank to keep)' : 'API key'
                      }
                      className="rounded border bg-background px-2 py-1"
                    />
                    <input
                      value={draft.webhook_secret}
                      onChange={(e) => setDraft((d) => ({ ...d, webhook_secret: e.target.value }))}
                      placeholder={a.has_webhook_secret ? 'Secret saved (keep)' : 'Webhook secret'}
                      className="rounded border bg-background px-2 py-1"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={draft.enabled}
                        onChange={(e) => setDraft((d) => ({ ...d, enabled: e.target.checked }))}
                      />
                      Enabled
                    </label>
                    <button
                      type="button"
                      onClick={() => saveAgg(a.provider)}
                      className="rounded bg-primary px-3 py-1 text-primary-foreground"
                    >
                      Save Connector
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
