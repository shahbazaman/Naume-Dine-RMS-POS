'use client';

import { useCallback, useState } from 'react';
import { AccountCredentialsDialog } from '@/components/auth/AccountCredentialsDialog';
import { KdsHeader } from '@/components/kds/KdsHeader';
import { KdsKanbanBoard } from '@/components/kds/KdsKanbanBoard';
import { KdsTabsView } from '@/components/kds/KdsTabsView';
import { useKdsView } from '@/hooks/useKdsView';
import type { KitchenStatus, UseKdsConnectionResult } from '@/hooks/useKdsConnection';
import { SoundAlertCenter } from '@/components/sound/SoundAlertCenter';
import { soundTransport } from '@/lib/sound/client';

type BumpedEntry = { itemId: number; previousStatus: KitchenStatus; orderLabel: string };

function speakOrderReady(orderLabel: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(`Order ${orderLabel} ready`);
    utter.rate = 0.95;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore browser speech synthesis failures.
  }
}

/** Renders the KDS header, active view mode, voice callout, recall bumped item, and credentials dialog. */
export function KdsWorkspace({
  conn,
  serverDefault,
}: {
  conn: UseKdsConnectionResult;
  serverDefault: 'tabs' | 'kanban' | null;
}) {
  const { viewMode, setViewMode } = useKdsView(serverDefault);
  const [credentialsOpen, setCredentialsOpen] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('kds_voice_callout') === 'true';
  });
  const [bumpedHistory, setBumpedHistory] = useState<BumpedEntry[]>([]);

  const handleToggleVoice = () => {
    setVoiceEnabled((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('kds_voice_callout', String(next));
      }
      if (next) speakOrderReady('test');
      return next;
    });
  };

  const handleUpdateItemStatus = useCallback(
    async (
      itemId: number,
      nextStatus: KitchenStatus,
      opts?: { silent?: boolean; expectedStatus?: KitchenStatus },
    ): Promise<boolean> => {
      let prevStatus: KitchenStatus = 'preparing';
      let orderLabel = '';
      for (const ord of conn.orders) {
        const hit = ord.items?.find((it) => it.id === itemId);
        if (hit) {
          prevStatus = (hit.status as KitchenStatus) || 'preparing';
          orderLabel = String(ord.order_number || ord.id).slice(-4);
          break;
        }
      }
      const ok = await conn.updateItemStatus(itemId, nextStatus, opts);
      if (ok && (nextStatus === 'ready' || nextStatus === 'served')) {
        setBumpedHistory((prev) => [
          { itemId, previousStatus: prevStatus, orderLabel },
          ...prev.slice(0, 9),
        ]);
        if (nextStatus === 'ready' && voiceEnabled && orderLabel) {
          speakOrderReady(orderLabel);
        }
      }
      return ok;
    },
    [conn, voiceEnabled],
  );

  const handleRecallLastBumped = useCallback(async () => {
    const [latest, ...rest] = bumpedHistory;
    if (!latest) return;
    setBumpedHistory(rest);
    await conn.updateItemStatus(latest.itemId, latest.previousStatus || 'preparing');
  }, [bumpedHistory, conn]);

  const handleChangeView = (nextView: 'tabs' | 'kanban') => {
    setViewMode(nextView);
    conn.persistViewMode?.(nextView);
  };

  return (
    <div data-testid="kds-workspace" data-tour="kds-workspace" className="h-full flex flex-col">
      <KdsHeader
        userName={conn.user!.name}
        userRole={conn.user!.role}
        connected={conn.connected}
        connectionMode={conn.connectionMode}
        viewMode={viewMode}
        onChangeView={handleChangeView}
        onOpenCredentials={() => setCredentialsOpen(true)}
        onLogout={conn.handleLogout}
        voiceEnabled={voiceEnabled}
        onToggleVoice={handleToggleVoice}
        bumpedCount={bumpedHistory.length}
        onRecallLastBumped={() => void handleRecallLastBumped()}
      />
      <div className="flex-1 min-h-0 flex flex-col">
        {viewMode === 'kanban' ? (
          <KdsKanbanBoard
            orders={conn.orders}
            updating={conn.updating}
            updateItemStatus={handleUpdateItemStatus}
          />
        ) : (
          <KdsTabsView
            orders={conn.orders}
            updating={conn.updating}
            updateItemStatus={handleUpdateItemStatus}
          />
        )}
      </div>
      {conn.api && (
        <SoundAlertCenter
          key={conn.user?.id}
          surface="kds"
          transport={soundTransport(
            conn.api,
            conn.credentialEndpoints?.me.startsWith('/api/') ? '/api' : '',
          )}
          snapshot={{ ...conn.snapshot, orders: conn.orders }}
        />
      )}
      {conn.ConfirmDialog}
      {conn.api && (
        <AccountCredentialsDialog
          open={credentialsOpen}
          onOpenChange={setCredentialsOpen}
          apiClient={conn.api}
          endpoints={conn.credentialEndpoints}
          initialHasPin={conn.user?.has_pin}
          userId={conn.user?.id}
          getSessionToken={() =>
            typeof window !== 'undefined' ? window.localStorage.getItem('token') : null
          }
          onSessionUpdated={({ token, hasPin }) => conn.replaceSessionToken?.(token, hasPin)}
        />
      )}
    </div>
  );
}
