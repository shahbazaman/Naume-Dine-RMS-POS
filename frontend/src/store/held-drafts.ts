import { create } from 'zustand';
import api from '@/lib/api';
import type { CartItem, Customer } from '@/lib/types';
import { onSessionBoundary } from './session-events';

export type HeldDraftStatus = 'held' | 'recalled' | 'completed' | 'cancelled';

export interface HeldDraftOrder {
  id: string;
  referenceCode: string;
  originalOrderId: number | null;
  status: HeldDraftStatus;
  orderType: string;
  tableId: string | null;
  customerId: string | null;
  customer: Partial<Customer> | null;
  guestCount: number;
  orderNotes: string;
  deliveryAddress: string;
  deliveryNote: string;
  onlinePlatform: string;
  externalOrderId: string;
  items: CartItem[];
  waivedChargeIds: string[];
  optedInChargeIds: string[];
  discount: Record<string, unknown> | null;
  subtotal: number;
  taxAmount: number;
  total: number;
  itemCount: number;
  createdByUserId: string | null;
  createdByName: string | null;
  heldAt: string;
  recalledAt: string | null;
  recalledByUserId: string | null;
  completedAt: string | null;
}

export interface SaveHeldDraftInput {
  id?: string | null;
  originalOrderId?: number | null;
  orderType: string;
  tableId: string | null;
  customerId: string | number | null;
  customer: Partial<Customer> | null;
  guestCount: number;
  orderNotes: string;
  deliveryAddress: string;
  deliveryNote: string;
  onlinePlatform: string;
  externalOrderId: string;
  items: CartItem[];
  waivedChargeIds: string[];
  optedInChargeIds: string[];
  discount?: Record<string, unknown> | null;
  subtotal: number;
  taxAmount: number;
  total: number;
}

interface HeldDraftsState {
  drafts: HeldDraftOrder[];
  counts: { held: number; recalled: number };
  loading: boolean;
  drawerOpen: boolean;
  activeDraftId: string | null;
  activeDraftRef: string | null;
  activeOriginalOrderId: number | null;
  setDrawerOpen: (open: boolean) => void;
  setActiveDraft: (draft: HeldDraftOrder | null) => void;
  clearActiveDraft: () => void;
  fetchDrafts: (opts?: { status?: string; date?: string; q?: string }) => Promise<void>;
  saveDraft: (input: SaveHeldDraftInput) => Promise<HeldDraftOrder>;
  recallDraft: (id: string) => Promise<HeldDraftOrder>;
  releaseDraft: (id: string) => Promise<void>;
  completeDraft: (id: string, orderId?: number | null) => Promise<void>;
  deleteDraft: (id: string) => Promise<void>;
}

export const useHeldDraftsStore = create<HeldDraftsState>()((set, get) => ({
  drafts: [],
  counts: { held: 0, recalled: 0 },
  loading: false,
  drawerOpen: false,
  activeDraftId: null,
  activeDraftRef: null,
  activeOriginalOrderId: null,

  setDrawerOpen: (open) => set({ drawerOpen: open }),
  setActiveDraft: (draft) =>
    set({
      activeDraftId: draft?.id ?? null,
      activeDraftRef: draft?.referenceCode ?? null,
      activeOriginalOrderId: draft?.originalOrderId ?? null,
    }),
  clearActiveDraft: () =>
    set({ activeDraftId: null, activeDraftRef: null, activeOriginalOrderId: null }),

  fetchDrafts: async (opts = {}) => {
    set({ loading: true });
    try {
      const params: Record<string, string> = { status: opts.status || 'held' };
      if (opts.date) params.date = opts.date;
      if (opts.q?.trim()) params.q = opts.q.trim();
      const { data } = await api.get<{
        drafts: HeldDraftOrder[];
        counts: { held: number; recalled: number };
      }>('/held-drafts', { params });
      set({
        drafts: Array.isArray(data?.drafts) ? data.drafts : [],
        counts: data?.counts || { held: 0, recalled: 0 },
      });
    } finally {
      set({ loading: false });
    }
  },

  saveDraft: async (input) => {
    const { data } = await api.post<{ success: boolean; draft: HeldDraftOrder }>(
      '/held-drafts',
      input,
    );
    await get().fetchDrafts({ status: 'active' });
    return data.draft;
  },

  recallDraft: async (id) => {
    const { data } = await api.post<{ success: boolean; draft: HeldDraftOrder }>(
      `/held-drafts/${encodeURIComponent(id)}/recall`,
    );
    set({
      activeDraftId: data.draft.id,
      activeDraftRef: data.draft.referenceCode,
      activeOriginalOrderId: data.draft.originalOrderId,
    });
    await get().fetchDrafts({ status: 'held' });
    return data.draft;
  },

  releaseDraft: async (id) => {
    await api.post(`/held-drafts/${encodeURIComponent(id)}/release`);
    if (get().activeDraftId === id) {
      set({ activeDraftId: null, activeDraftRef: null, activeOriginalOrderId: null });
    }
    await get().fetchDrafts({ status: 'held' });
  },

  completeDraft: async (id, orderId) => {
    await api.post(`/held-drafts/${encodeURIComponent(id)}/complete`, { orderId });
    if (get().activeDraftId === id) {
      set({ activeDraftId: null, activeDraftRef: null, activeOriginalOrderId: null });
    }
    await get().fetchDrafts({ status: 'held' });
  },

  deleteDraft: async (id) => {
    await api.delete(`/held-drafts/${encodeURIComponent(id)}`);
    if (get().activeDraftId === id) {
      set({ activeDraftId: null, activeDraftRef: null, activeOriginalOrderId: null });
    }
    set((state) => ({
      drafts: state.drafts.filter((d) => d.id !== id),
    }));
    await get().fetchDrafts({ status: 'held' });
  },
}));

onSessionBoundary(() => {
  useHeldDraftsStore.setState({
    drafts: [],
    counts: { held: 0, recalled: 0 },
    loading: false,
    drawerOpen: false,
    activeDraftId: null,
    activeDraftRef: null,
    activeOriginalOrderId: null,
  });
});
