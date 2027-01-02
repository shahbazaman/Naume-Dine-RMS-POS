import * as fs from 'node:fs';
import * as path from 'node:path';
import { getDatabase } from '../db';

function readKey(key: string): string | null {
  try {
    const row = getDatabase()
      .prepare('SELECT value FROM pp_inventory_settings WHERE key = ?')
      .get(key) as { value?: string } | undefined;
    return row?.value?.trim() || null;
  } catch {
    return null;
  }
}

export function readStoredGoogleDriveCredentials(): {
  clientId: string;
  clientSecret: string;
} | null {
  const clientId = readKey('google_drive_client_id');
  const clientSecret = readKey('google_drive_client_secret');
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function readDropboxFallbackAppKey(): string | null {
  try {
    const file = path.join(__dirname, '../../dropbox-client.json');
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as { appKey?: string };
    if (parsed.appKey?.trim()) return parsed.appKey.trim();
  } catch {
    // Fall through to DB lookup
  }
  return readKey('dropbox_app_key');
}
