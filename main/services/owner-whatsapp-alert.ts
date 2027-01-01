import { getSettingValue } from '../db';
import { parsePhoneE164 } from '../lib/phone';
import { sendMessage } from './whatsapp';

/** Sends a best-effort WhatsApp alert to the owner's configured phone; never throws or blocks POS. */
export function sendOwnerWhatsAppAlert(title: string, details: string): void {
  try {
    const rawPhone =
      getSettingValue('owner_alert_phone') ||
      getSettingValue('whatsapp_auto_zreport_phone') ||
      getSettingValue('business_phone') ||
      getSettingValue('phone') ||
      '';
    const clean = rawPhone.trim();
    if (!clean) return;
    const country = getSettingValue('country') || 'IN';
    const parsed = parsePhoneE164(clean, country);
    if (!parsed?.e164) return;
    const storeName = getSettingValue('business_name') || getSettingValue('store_name') || 'Store';
    const body = `[${storeName}] ${title}\n${details}\nTime: ${new Date().toLocaleString()}`;
    void sendMessage({
      phoneE164: parsed.e164,
      body,
      billId: null,
      customerId: null,
      kind: 'z_report',
      userId: null,
    }).catch((err) => {
      console.warn(
        '[OwnerAlert] WhatsApp alert skipped:',
        err instanceof Error ? err.message : err,
      );
    });
  } catch (err) {
    console.warn('[OwnerAlert] Alert error:', err instanceof Error ? err.message : err);
  }
}

export function notifyBackupFailed(
  provider: 'Google Drive' | 'Dropbox',
  errorCode?: string | null,
): void {
  const details = `Backup to ${provider} failed${errorCode ? ` (${errorCode})` : ''}. Please check Settings -> Backup & Data and create a local backup.`;
  sendOwnerWhatsAppAlert('BACKUP FAILED ALERT', details);
}

export function notifyVoidOrRefund(args: {
  action: 'Void' | 'Refund' | 'Cancelled';
  reference: string;
  amount: number;
  actor?: string | null;
  reason?: string | null;
}): void {
  if (getSettingValue('owner_alert_void_enabled') === 'false') return;
  const threshold = Number(getSettingValue('owner_alert_threshold') || 0);
  if (Number.isFinite(threshold) && threshold > 0 && args.amount < threshold) return;
  const currency = getSettingValue('currency') || 'INR';
  const lines = [
    `Action: ${args.action}`,
    `Ref: ${args.reference}`,
    `Amount: ${currency} ${args.amount.toFixed(2)}`,
    ...(args.actor ? [`By: ${args.actor}`] : []),
    ...(args.reason ? [`Reason: ${args.reason}`] : []),
  ];
  sendOwnerWhatsAppAlert(`${args.action.toUpperCase()} ALERT`, lines.join('\n'));
}
