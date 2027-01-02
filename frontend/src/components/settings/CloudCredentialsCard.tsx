'use client';

import { useEffect, useState } from 'react';
import { CloudCog, KeyRound, Plus, Save, Trash2, Wifi } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';

interface CredStatus {
  google_drive_has_client_id: boolean;
  google_drive_has_client_secret: boolean;
  dropbox_has_app_key: boolean;
  dropbox_has_app_secret: boolean;
}

interface CustomCloud {
  id: string;
  name: string;
  provider_type: string;
  endpoint_url: string;
  bucket_or_folder: string;
  has_access_key: boolean;
  has_secret_key: boolean;
  last_status: string | null;
}

export function CloudCredentialsCard({ onSaved }: { onSaved?: () => void }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<CredStatus | null>(null);
  const [clouds, setClouds] = useState<CustomCloud[]>([]);
  const [keys, setKeys] = useState({
    google_drive_client_id: '',
    google_drive_client_secret: '',
    dropbox_app_key: '',
    dropbox_app_secret: '',
  });
  const [newCloud, setNewCloud] = useState({
    name: '',
    provider_type: 's3',
    endpoint_url: '',
    bucket_or_folder: '',
    access_key: '',
    secret_key: '',
  });

  const reload = async () => {
    try {
      const [sRes, cRes] = await Promise.all([
        api.get('/suite/growth/backup-credentials'),
        api.get('/suite/growth/custom-clouds'),
      ]);
      setStatus(sRes.data);
      setClouds(Array.isArray(cRes.data) ? cRes.data : []);
    } catch {
      // Optional panel
    }
  };

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    Promise.all([
      api.get('/suite/growth/backup-credentials'),
      api.get('/suite/growth/custom-clouds'),
    ])
      .then(([sRes, cRes]) => {
        if (cancelled) return;
        setStatus(sRes.data);
        setClouds(Array.isArray(cRes.data) ? cRes.data : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) {
    return (
      <div className="rounded-lg border border-dashed border-border p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <KeyRound className="size-4 text-primary" />
          <span>
            <strong>Google Drive, Dropbox & Custom Cloud Keys:</strong> Paste your API keys/secrets
            or add S3, Cloudflare R2, Backblaze B2, WebDAV, Nextcloud, or custom cloud storage.
          </span>
        </div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-md bg-primary px-3 py-1 font-medium text-primary-foreground"
        >
          Configure Keys & Clouds
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-border p-4 space-y-4 text-xs">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 font-semibold text-sm text-foreground">
          <CloudCog className="size-4 text-primary" />
          API Keys, Secrets & Custom Cloud Connections
        </div>
        <button type="button" onClick={() => setOpen(false)} className="rounded border px-2 py-0.5">
          Hide
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="rounded border p-3 space-y-2">
          <div className="font-semibold text-foreground">Google Drive OAuth Keys</div>
          <input
            value={keys.google_drive_client_id}
            onChange={(e) => setKeys((k) => ({ ...k, google_drive_client_id: e.target.value }))}
            placeholder={
              status?.google_drive_has_client_id
                ? 'Client ID saved (leave blank to keep)'
                : 'Paste Google Drive Client ID'
            }
            className="w-full rounded border bg-background px-2.5 py-1.5"
          />
          <input
            type="password"
            value={keys.google_drive_client_secret}
            onChange={(e) => setKeys((k) => ({ ...k, google_drive_client_secret: e.target.value }))}
            placeholder={
              status?.google_drive_has_client_secret
                ? 'Client Secret saved (leave blank to keep)'
                : 'Paste Google Drive Client Secret'
            }
            className="w-full rounded border bg-background px-2.5 py-1.5"
          />
        </div>
        <div className="rounded border p-3 space-y-2">
          <div className="font-semibold text-foreground">Dropbox App Key & Secret</div>
          <input
            value={keys.dropbox_app_key}
            onChange={(e) => setKeys((k) => ({ ...k, dropbox_app_key: e.target.value }))}
            placeholder={
              status?.dropbox_has_app_key
                ? 'App Key saved (leave blank to keep)'
                : 'Paste Dropbox App Key'
            }
            className="w-full rounded border bg-background px-2.5 py-1.5"
          />
          <input
            type="password"
            value={keys.dropbox_app_secret}
            onChange={(e) => setKeys((k) => ({ ...k, dropbox_app_secret: e.target.value }))}
            placeholder={
              status?.dropbox_has_app_secret
                ? 'App Secret saved (leave blank to keep)'
                : 'Paste Dropbox App Secret (optional)'
            }
            className="w-full rounded border bg-background px-2.5 py-1.5"
          />
        </div>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground">
          After saving, click Refresh above to activate the Google Drive / Dropbox Connect buttons.
        </span>
        <button
          type="button"
          onClick={async () => {
            await api.put('/suite/growth/backup-credentials', keys);
            setKeys({
              google_drive_client_id: '',
              google_drive_client_secret: '',
              dropbox_app_key: '',
              dropbox_app_secret: '',
            });
            toast.success('Cloud credentials saved');
            void reload();
            onSaved?.();
          }}
          className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-primary-foreground"
        >
          <Save className="size-3.5" /> Save Keys
        </button>
      </div>

      <div className="border-t pt-3 space-y-2">
        <div className="font-semibold text-foreground">
          Custom Clouds & Storage Connections (S3 / Cloudflare R2 / Backblaze B2 / WebDAV /
          Nextcloud)
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
          <input
            value={newCloud.name}
            onChange={(e) => setNewCloud((c) => ({ ...c, name: e.target.value }))}
            placeholder="Label (e.g. R2)"
            className="rounded border bg-background px-2 py-1"
          />
          <select
            value={newCloud.provider_type}
            onChange={(e) => setNewCloud((c) => ({ ...c, provider_type: e.target.value }))}
            className="rounded border bg-background px-2 py-1"
          >
            <option value="s3">AWS S3</option>
            <option value="r2">Cloudflare R2</option>
            <option value="b2">Backblaze B2</option>
            <option value="webdav">WebDAV / Nextcloud</option>
            <option value="custom_api">Custom Cloud API</option>
          </select>
          <input
            value={newCloud.endpoint_url}
            onChange={(e) => setNewCloud((c) => ({ ...c, endpoint_url: e.target.value }))}
            placeholder="https://endpoint..."
            className="rounded border bg-background px-2 py-1"
          />
          <input
            value={newCloud.access_key}
            onChange={(e) => setNewCloud((c) => ({ ...c, access_key: e.target.value }))}
            placeholder="Access / API Key"
            className="rounded border bg-background px-2 py-1"
          />
          <input
            type="password"
            value={newCloud.secret_key}
            onChange={(e) => setNewCloud((c) => ({ ...c, secret_key: e.target.value }))}
            placeholder="Secret Key"
            className="rounded border bg-background px-2 py-1"
          />
          <button
            type="button"
            onClick={async () => {
              if (!newCloud.name.trim() || !newCloud.endpoint_url.trim()) {
                return toast.error('Enter name and endpoint URL');
              }
              try {
                await api.post('/suite/growth/custom-clouds', newCloud);
                setNewCloud({
                  name: '',
                  provider_type: 's3',
                  endpoint_url: '',
                  bucket_or_folder: '',
                  access_key: '',
                  secret_key: '',
                });
                toast.success('Custom cloud added');
                void reload();
              } catch (err: unknown) {
                const msg = (err as { response?: { data?: { error?: string } } })?.response?.data
                  ?.error;
                toast.error(msg || 'Failed to add custom cloud');
              }
            }}
            className="inline-flex items-center justify-center gap-1 rounded bg-primary px-2 py-1 text-primary-foreground"
          >
            <Plus className="size-3.5" /> Add
          </button>
        </div>
        {clouds.length > 0 && (
          <div className="divide-y rounded border">
            {clouds.map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <div>
                  <strong>{c.name}</strong>{' '}
                  <span className="rounded bg-muted px-1.5 py-0.5 uppercase text-[10px]">
                    {c.provider_type}
                  </span>{' '}
                  <span className="text-muted-foreground">{c.endpoint_url}</span>
                  {c.last_status && (
                    <span className="ml-2 text-muted-foreground">({c.last_status})</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await api.post(`/suite/growth/custom-clouds/${c.id}/test`, {});
                      if (res.data?.ok) toast.success(`${c.name}: ${res.data.status}`);
                      else toast.error(`${c.name}: ${res.data?.status}`);
                      void reload();
                    }}
                    className="inline-flex items-center gap-1 rounded border px-2 py-0.5 hover:bg-muted"
                  >
                    <Wifi className="size-3" /> Test
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.delete(`/suite/growth/custom-clouds/${c.id}`);
                      void reload();
                    }}
                    aria-label="Delete cloud"
                  >
                    <Trash2 className="size-3.5 text-muted-foreground" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
