'use client';

import { useEffect, useRef, useState } from 'react';
import { useFormatter, useTranslations } from 'use-intl';
import { Copy, Download, RotateCcw, Trash2, Upload } from 'lucide-react';
import {
  MERCHANT_TEMPLATE_BLOCK_KINDS,
  MERCHANT_TEMPLATE_FORMAT,
  MERCHANT_TEMPLATE_LABEL_FIELDS,
  MERCHANT_TEMPLATE_SCHEMA_VERSION,
  type MerchantPrintTemplatePayload,
  type MerchantTemplateBlockKind,
  type MerchantTemplateBlockSpec,
} from '@print/merchant-template';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import api from '@/lib/api';

export type InvoiceDesign = {
  id: string;
  name: string;
  origin: 'created' | 'imported' | 'cloned';
  status: 'draft' | 'active' | 'archived';
  hasPreviousPayload?: boolean;
};

type BlockKind = MerchantTemplateBlockKind;

const BLOCK_LABELS = {
  'business-header': 'settings.businessName',
  'document-meta': 'print.invoiceTitle',
  customer: 'print.customerDetails',
  'item-table': 'receipt.item',
  totals: 'receipt.grandTotal',
  'tax-breakdown': 'receipt.taxDetails',
  payments: 'receipt.payments',
  message: 'settings.footerMessage',
} as const satisfies Record<BlockKind, string>;

const LABEL_KEYS = {
  title: 'print.invoiceTitle',
  invoiceNumber: 'print.invoiceNumber',
  item: 'receipt.item',
  quantity: 'receipt.qty',
  amount: 'receipt.amount',
  note: 'print.note',
  subtotal: 'common.subtotal',
  discount: 'common.discount',
  tax: 'common.tax',
  grandTotal: 'receipt.grandTotal',
  pointsRedeemed: 'print.pointsRedeemed',
  pointsEarned: 'print.pointsEarned',
  pointsBalance: 'print.pointsBalance',
  reprintBanner: 'receipt.reprint',
  onlineOrderBanner: 'receipt.onlineOrder',
  thankYou: 'receipt.thankYou',
} as const;

function labelKey(key: string) {
  return LABEL_KEYS[key as keyof typeof LABEL_KEYS];
}

const REQUIRED_BLOCKS: readonly BlockKind[] = [
  'business-header',
  'document-meta',
  'item-table',
  'totals',
  'tax-breakdown',
];

const INITIAL_BLOCKS: readonly MerchantTemplateBlockSpec[] = [
  'business-header',
  'document-meta',
  'customer',
  'item-table',
  'tax-breakdown',
  'totals',
  'payments',
  'message',
].map((kind) => ({ kind: kind as BlockKind }));

const PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  blocks: readonly MerchantTemplateBlockSpec[];
}> = [
  {
    id: 'classic',
    label: 'Classic',
    blocks: INITIAL_BLOCKS,
  },
  {
    id: 'compact',
    label: 'Compact',
    blocks: [
      { kind: 'business-header', visible: true },
      { kind: 'document-meta', visible: true, labels: { title: 'RECEIPT', invoiceNumber: 'Bill' } },
      { kind: 'item-table', visible: true, labels: { item: 'Item', quantity: 'Qty', amount: 'Amt' } },
      { kind: 'tax-breakdown', visible: true },
      { kind: 'totals', visible: true, labels: { grandTotal: 'TOTAL' } },
      { kind: 'customer', visible: false },
      { kind: 'payments', visible: false },
      { kind: 'message', visible: true, labels: { thankYou: 'Thank you!' } },
    ],
  },
  {
    id: 'chaaya',
    label: 'Chaaya Co Style',
    blocks: [
      { kind: 'business-header', visible: true },
      {
        kind: 'document-meta',
        visible: true,
        labels: { title: 'TAX INVOICE', invoiceNumber: 'Invoice #' },
      },
      { kind: 'customer', visible: true },
      {
        kind: 'item-table',
        visible: true,
        labels: { item: 'Item', quantity: 'Qty', amount: 'Amount', note: 'Note' },
      },
      { kind: 'tax-breakdown', visible: true },
      {
        kind: 'totals',
        visible: true,
        labels: {
          subtotal: 'Subtotal',
          discount: 'Discount',
          tax: 'Tax',
          grandTotal: 'TOTAL',
          pointsEarned: 'Points Earned',
          pointsBalance: 'Points Balance',
        },
      },
      { kind: 'payments', visible: true },
      { kind: 'message', visible: true, labels: { thankYou: 'Thank you!' } },
    ],
  },
];

function editableBlocks(blocks: readonly MerchantTemplateBlockSpec[]) {
  const existing = new Set(blocks.map(({ kind }) => kind));
  return [
    ...blocks.map((block) =>
      REQUIRED_BLOCKS.includes(block.kind) ? { ...block, visible: true } : block,
    ),
    ...MERCHANT_TEMPLATE_BLOCK_KINDS.filter((kind) => !existing.has(kind)).map((kind) => ({
      kind,
      visible: REQUIRED_BLOCKS.includes(kind),
    })),
  ];
}

export function InvoiceDesigner({
  businessName,
  currency,
  onClose,
  onChanged,
}: {
  businessName: string;
  currency: string;
  onClose: () => void;
  onChanged: (template: InvoiceDesign) => void;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const importRef = useRef<HTMLInputElement>(null);
  const [templates, setTemplates] = useState<InvoiceDesign[]>([]);
  const [selected, setSelected] = useState<InvoiceDesign | null>(null);
  const [name, setName] = useState('');
  const [blocks, setBlocks] = useState(INITIAL_BLOCKS);
  const [footerMessage, setFooterMessage] = useState('');
  const [footerDirty, setFooterDirty] = useState(false);
  const [previewWidth, setPreviewWidth] = useState<'58mm' | '80mm'>('80mm');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [failed, setFailed] = useState(false);
  const [statusNote, setStatusNote] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      api.get<{ templates: InvoiceDesign[] }>('/print-templates', {
        signal: controller.signal,
        timeout: 10_000,
      }),
      api
        .get<{ value?: string }>('/settings/bill_footer_message', {
          signal: controller.signal,
          timeout: 10_000,
        })
        .catch(() => ({ data: { value: '' } })),
    ])
      .then(([{ data }, footerRes]) => {
        setTemplates((current) => {
          const currentIds = new Set(current.map(({ id }) => id));
          return [...data.templates.filter(({ id }) => !currentIds.has(id)), ...current];
        });
        setFooterMessage(String(footerRes.data?.value || ''));
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  async function load(id: string) {
    const template = templates.find((row) => row.id === id);
    setFailed(false);
    setStatusNote('');
    if (!template) {
      setSelected(null);
      setName('');
      setBlocks(INITIAL_BLOCKS);
      setDirty(false);
      return;
    }
    setBusy(true);
    try {
      const { data } = await api.get<{ payload: MerchantPrintTemplatePayload }>(
        `/print-templates/${template.id}/payload`,
      );
      setSelected(template);
      setName(template.name);
      setBlocks(editableBlocks(data.payload.blocks));
      setDirty(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  function updateBlocks(next: readonly MerchantTemplateBlockSpec[]) {
    setBlocks(next);
    setDirty(true);
  }

  function updateBlock(index: number, next: MerchantTemplateBlockSpec) {
    updateBlocks(blocks.map((block, i) => (i === index ? next : block)));
  }

  function move(index: number, difference: -1 | 1) {
    const next = [...blocks];
    const destination = index + difference;
    [next[index], next[destination]] = [next[destination], next[index]];
    updateBlocks(next);
  }

  function applyPreset(preset: (typeof PRESETS)[number]) {
    setBlocks(editableBlocks(preset.blocks));
    if (!name.trim()) setName(`${preset.label} Copy`);
    setDirty(true);
    setStatusNote(`Loaded "${preset.label}" preset — click Save to keep changes.`);
  }

  function resetAllLabels() {
    updateBlocks(blocks.map(({ kind, visible }) => ({ kind, visible })));
    setStatusNote('Labels reset to defaults — click Save to apply.');
  }

  async function duplicateCurrent() {
    setBusy(true);
    setFailed(false);
    setStatusNote('');
    try {
      const copyName = `${(name.trim() || 'Custom Receipt').slice(0, 72)} Copy`;
      const payload: MerchantPrintTemplatePayload = {
        format: MERCHANT_TEMPLATE_FORMAT,
        schemaVersion: MERCHANT_TEMPLATE_SCHEMA_VERSION,
        documentType: 'receipt',
        blocks,
      };
      const { data } = await api.post<{ template: InvoiceDesign }>('/print-templates', {
        name: copyName,
        origin: 'cloned',
        payload,
      });
      setSelected(data.template);
      setName(data.template.name);
      setDirty(false);
      setTemplates((rows) => [...rows, data.template]);
      onChanged(data.template);
      setStatusNote(`Duplicated as "${data.template.name}".`);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function archiveSelected() {
    if (!selected) return;
    setBusy(true);
    setFailed(false);
    setStatusNote('');
    try {
      await api.post(`/print-templates/${selected.id}/archive`);
      setTemplates((rows) => rows.filter((row) => row.id !== selected.id));
      setSelected(null);
      setName('');
      setBlocks(INITIAL_BLOCKS);
      setDirty(false);
      setStatusNote('Template archived.');
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function rollbackSelected() {
    if (!selected) return;
    setBusy(true);
    setFailed(false);
    setStatusNote('');
    try {
      const { data } = await api.post<{ template: InvoiceDesign }>(
        `/print-templates/${selected.id}/rollback`,
      );
      const { data: payloadData } = await api.get<{ payload: MerchantPrintTemplatePayload }>(
        `/print-templates/${selected.id}/payload`,
      );
      setSelected(data.template);
      setName(data.template.name);
      setBlocks(editableBlocks(payloadData.payload.blocks));
      setDirty(false);
      setTemplates((rows) => [...rows.filter((row) => row.id !== data.template.id), data.template]);
      onChanged(data.template);
      setStatusNote('Rolled back to previous saved version.');
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function exportSelected() {
    if (!selected) return;
    setBusy(true);
    setFailed(false);
    try {
      const res = await api.get<string>(`/print-templates/${selected.id}/export`, {
        responseType: 'text',
      });
      const blob = new Blob([typeof res.data === 'string' ? res.data : JSON.stringify(res.data)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${selected.name.replace(/[^a-zA-Z0-9_-]+/g, '-') || 'template'}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusNote('Template exported as JSON.');
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function importFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setFailed(false);
    setStatusNote('');
    try {
      const text = await file.text();
      const { data } = await api.post<{ template: InvoiceDesign }>('/print-templates/import', {
        file: text,
        fileName: file.name,
      });
      setTemplates((rows) => [...rows, data.template]);
      const { data: payloadData } = await api.get<{ payload: MerchantPrintTemplatePayload }>(
        `/print-templates/${data.template.id}/payload`,
      );
      setSelected(data.template);
      setName(data.template.name);
      setBlocks(editableBlocks(payloadData.payload.blocks));
      setDirty(false);
      onChanged(data.template);
      setStatusNote(`Imported "${data.template.name}" as draft.`);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
      if (importRef.current) importRef.current.value = '';
    }
  }

  async function save(activate = false) {
    setBusy(true);
    setFailed(false);
    setStatusNote('');
    try {
      if (footerDirty) {
        await api.put('/settings/bill_footer_message', { value: footerMessage });
        setFooterDirty(false);
      }
      const payload: MerchantPrintTemplatePayload = {
        format: MERCHANT_TEMPLATE_FORMAT,
        schemaVersion: MERCHANT_TEMPLATE_SCHEMA_VERSION,
        documentType: 'receipt',
        blocks,
      };
      if (activate && selected) {
        const { data } = await api.post<{ template: InvoiceDesign }>(
          `/print-templates/${selected.id}/activate`,
        );
        const template = data.template;
        setSelected(template);
        setName(template.name);
        setDirty(false);
        setTemplates((rows) => [...rows.filter((row) => row.id !== template.id), template]);
        onChanged(template);
        setStatusNote('Template activated.');
      } else if (name.trim() && (dirty || !selected)) {
        const { data } = selected
          ? await api.put<{ template: InvoiceDesign }>(`/print-templates/${selected.id}`, {
              name,
              payload,
            })
          : await api.post<{ template: InvoiceDesign }>('/print-templates', { name, payload });
        const template = data.template;
        setSelected(template);
        setName(template.name);
        setDirty(false);
        setTemplates((rows) => [...rows.filter((row) => row.id !== template.id), template]);
        onChanged(template);
        setStatusNote('Saved template.');
      } else {
        setStatusNote('Saved footer message.');
      }
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const price = (amount: number) => format.number(amount, { style: 'currency', currency });
  function preview(block: MerchantTemplateBlockSpec) {
    const label = (key: string) => block.labels?.[key] || t(labelKey(key));
    const row = (title: string, value: string) => (
      <div className="flex justify-between gap-2">
        <span>{title}</span>
        <bdi>{value}</bdi>
      </div>
    );
    switch (block.kind) {
      case 'business-header':
        return (
          <div className="text-center">
            <p className="font-bold">{businessName || t('common.businessNameFallback')}</p>
            <p className="text-[10px] text-gray-600">Tel: 8330082455</p>
          </div>
        );
      case 'document-meta':
        return (
          <>
            <p className="text-center font-bold">{label('title')}</p>
            {row(label('invoiceNumber'), 'INV-0001')}
            {row('Date', '02/01/27 12:45 PM')}
          </>
        );
      case 'customer':
        return (
          <>
            {row(t('print.customerShort'), 'Avery Lee')}
            {row('Table', 'T1')}
          </>
        );
      case 'item-table':
        return (
          <>
            <div className="flex justify-between gap-2 font-bold">
              <span>{`${label('item')} × ${label('quantity')}`}</span>
              <span>{label('amount')}</span>
            </div>
            {row('Signature Tea × 2', price(50))}
            {row('Masala Bun × 1', price(40))}
          </>
        );
      case 'tax-breakdown':
        return row(t('receipt.totalTax'), price(4.5));
      case 'totals':
        return (
          <>
            {row(label('subtotal'), price(90))}
            {row(label('discount'), `-${price(10)}`)}
            {row(label('tax'), price(4.5))}
            <strong className="mt-1 block border-t border-dashed border-gray-400 pt-1 text-sm">
              {row(label('grandTotal'), price(84.5))}
            </strong>
            <div className="mt-1 text-[10px] text-gray-600">
              {row(label('pointsEarned'), '1')}
              {row(label('pointsBalance'), '12')}
            </div>
          </>
        );
      case 'payments':
        return (
          <>
            {row('Cash', price(100))}
            {row('Change', price(15.5))}
          </>
        );
      case 'message':
        return (
          <div className="text-center">
            <p>{label('thankYou')}</p>
            {footerMessage.trim() && (
              <p className="mt-1 text-[10px] text-gray-600">{footerMessage.trim()}</p>
            )}
          </div>
        );
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-5xl">
        <DialogTitle>{t('settings.invoiceDesigner')}</DialogTitle>
        <DialogDescription>{t('settings.invoiceDesignerHint')}</DialogDescription>

        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2.5 text-xs">
          <span className="font-medium text-foreground">Starter presets:</span>
          {PRESETS.map((preset) => (
            <Button
              key={preset.id}
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => applyPreset(preset)}
            >
              {preset.label}
            </Button>
          ))}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={resetAllLabels}
          >
            <RotateCcw className="size-3.5" />
            Reset Labels
          </Button>
          <div className="ms-auto flex flex-wrap gap-1.5">
            <input
              ref={importRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => void importFile(e.target.files?.[0])}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => importRef.current?.click()}
            >
              <Upload className="size-3.5" />
              Import JSON
            </Button>
            {selected && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void exportSelected()}
              >
                <Download className="size-3.5" />
                Export JSON
              </Button>
            )}
          </div>
        </div>

        <div className="grid gap-5 md:grid-cols-[1fr_19rem]">
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                {t('settings.billTemplate')}
                <select
                  className="mt-1 w-full rounded-md border bg-background px-2 py-2"
                  value={selected?.id ?? ''}
                  disabled={loading || busy || dirty}
                  onChange={(event) => void load(event.target.value)}
                >
                  <option value="">{t('common.create')}</option>
                  {templates
                    .filter(({ status }) => status !== 'archived')
                    .map((template) => (
                      <option key={template.id} value={template.id}>
                        {template.name} ({template.status})
                      </option>
                    ))}
                </select>
              </label>
              <label className="block text-sm">
                {t('settings.name')}
                <input
                  className="mt-1 w-full rounded-md border bg-background px-2 py-2"
                  value={name}
                  maxLength={80}
                  placeholder="e.g. Store Custom Receipt"
                  disabled={busy}
                  onChange={(event) => {
                    setName(event.target.value);
                    setDirty(true);
                  }}
                />
              </label>
            </div>

            <label className="block text-sm">
              Receipt Footer Note (applies across all printed receipts)
              <input
                className="mt-1 w-full rounded-md border bg-background px-2 py-2"
                value={footerMessage}
                maxLength={200}
                placeholder="e.g. Visit again! Follow @chaayaco"
                disabled={busy}
                onChange={(event) => {
                  setFooterMessage(event.target.value);
                  setFooterDirty(true);
                }}
              />
            </label>

            <ol className="space-y-2">
              {blocks.map((block, index) => {
                const title = t(BLOCK_LABELS[block.kind]);
                return (
                  <li key={block.kind} className="space-y-2 rounded-md border p-3">
                    <div className="flex items-center gap-2">
                      <label className="flex flex-1 items-center gap-2 font-semibold">
                        <input
                          type="checkbox"
                          checked={block.visible !== false}
                          disabled={busy || REQUIRED_BLOCKS.includes(block.kind)}
                          onChange={(event) =>
                            updateBlock(index, { ...block, visible: event.target.checked })
                          }
                        />
                        {title}
                        {REQUIRED_BLOCKS.includes(block.kind) && (
                          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
                            Required
                          </span>
                        )}
                      </label>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`${title} ↑`}
                        disabled={busy || index === 0}
                        onClick={() => move(index, -1)}
                      >
                        ↑
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`${title} ↓`}
                        disabled={busy || index === blocks.length - 1}
                        onClick={() => move(index, 1)}
                      >
                        ↓
                      </Button>
                    </div>
                    {block.visible !== false &&
                      MERCHANT_TEMPLATE_LABEL_FIELDS[block.kind].length > 0 && (
                        <div className="grid gap-2 sm:grid-cols-2">
                          {MERCHANT_TEMPLATE_LABEL_FIELDS[block.kind].map((key) => (
                            <label className="text-xs" key={key}>
                              {t(labelKey(key))}
                              <input
                                className="mt-1 w-full rounded border bg-background px-2 py-1"
                                value={block.labels?.[key] ?? ''}
                                placeholder={t(labelKey(key))}
                                disabled={busy}
                                maxLength={120}
                                onChange={(event) => {
                                  const labels = { ...block.labels };
                                  const value = event.target.value;
                                  if (value.trim()) labels[key] = value;
                                  else delete labels[key];
                                  updateBlock(index, { ...block, labels });
                                }}
                              />
                            </label>
                          ))}
                        </div>
                      )}
                  </li>
                );
              })}
            </ol>
          </div>
          <aside className="self-start rounded-md border bg-muted p-3 md:sticky md:top-0">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">{t('whatsapp.automation.previewTitle')}</h3>
              <div className="flex overflow-hidden rounded border border-border bg-background text-[11px]">
                {(['58mm', '80mm'] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    className={`px-2 py-0.5 font-medium ${
                      previewWidth === w
                        ? 'bg-brand text-primary-foreground'
                        : 'text-muted-foreground hover:bg-muted'
                    }`}
                    onClick={() => setPreviewWidth(w)}
                  >
                    {w}
                  </button>
                ))}
              </div>
            </div>
            <div
              className={`mx-auto divide-y divide-dashed divide-gray-300 whitespace-pre-wrap rounded border border-gray-200 bg-white p-3 font-mono text-gray-950 shadow-sm ${
                previewWidth === '58mm' ? 'max-w-[13.5rem] text-[10px]' : 'w-full text-xs'
              }`}
            >
              {blocks
                .filter((block) => block.visible !== false)
                .map((block) => (
                  <div key={block.kind} className="break-words py-2">
                    {preview(block)}
                  </div>
                ))}
            </div>
          </aside>
        </div>

        {statusNote && (
          <p className="rounded bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
            {statusNote}
          </p>
        )}
        {failed && (
          <p role="alert" className="text-sm text-destructive">
            {t('common.failedToSave')}
          </p>
        )}

        <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 border-t bg-background pt-3">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void duplicateCurrent()}
            >
              <Copy className="size-3.5" />
              Duplicate
            </Button>
            {selected?.hasPreviousPayload && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void rollbackSelected()}
              >
                <RotateCcw className="size-3.5" />
                Rollback
              </Button>
            )}
            {selected && selected.status !== 'active' && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void archiveSelected()}
              >
                <Trash2 className="size-3.5 text-destructive" />
                Delete Draft
              </Button>
            )}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={onClose}>
              {t('common.close')}
            </Button>
            <Button
              disabled={busy || (!footerDirty && (!name.trim() || !dirty))}
              onClick={() => void save()}
            >
              {t('common.save')}
            </Button>
            {selected?.status === 'draft' && (
              <Button disabled={busy || dirty} onClick={() => void save(true)}>
                {t('settings.activateInvoiceDesign')}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
