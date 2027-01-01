'use client';

import { useState, type ChangeEvent } from 'react';
import toast from 'react-hot-toast';
import { Upload, Download, CheckCircle2, FileSpreadsheet, AlertCircle } from 'lucide-react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { ClientBrandHeader } from '@/components/suite/ClientBrandHeader';

type DatasetChoice = 'auto' | 'menu' | 'customers' | 'inventory' | 'expenses';

interface ImportResult {
  detectedDataset: 'menu' | 'customers' | 'inventory' | 'expenses';
  headers: string[];
  rowCount: number;
  mapping: Record<string, string>;
  sampleRows: Record<string, string | number>[];
  summary: {
    toCreate: number;
    toUpdate: number;
    toSkip: number;
    categoriesCreated: number;
    errors: string[];
  };
}

const TEMPLATES: Record<Exclude<DatasetChoice, 'auto'>, { filename: string; content: string }> = {
  menu: {
    filename: 'petpooja-menu-template.csv',
    content: [
      'Category,Item Name,Short Code,Price,GST %,Attribute,HSN Code,Description,In Stock',
      'Hot Beverages,Masala Chai,MC01,30,5,Veg,9963,Spiced Indian tea,Yes',
      'Snacks,Paneer Roll,PR01,120,5,Veg,9963,Grilled paneer wrap,Yes',
    ].join('\n'),
  },
  customers: {
    filename: 'petpooja-customers-template.csv',
    content: [
      'Customer Name,Phone,Email,Address,Notes',
      'Rahul Sharma,9876543210,rahul@example.com,MG Road Kochi,Regular guest',
    ].join('\n'),
  },
  inventory: {
    filename: 'petpooja-raw-materials-template.csv',
    content: [
      'Raw Material,Unit,Current Stock,Minimum Stock,Purchase Rate',
      'Milk,l,25,5,62',
      'Tea Powder,kg,4,1,480',
    ].join('\n'),
  },
  expenses: {
    filename: 'petpooja-expenses-template.csv',
    content: [
      'Date,Category,Description,Vendor,Amount,Notes',
      '2026-12-28,Utilities,Electricity Bill,KSEB,4500,UPI',
    ].join('\n'),
  },
};

export default function ImportDataPage() {
  const [dataset, setDataset] = useState<DatasetChoice>('auto');
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState('');
  const [updateExisting, setUpdateExisting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [applied, setApplied] = useState<ImportResult | null>(null);

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setPreview(null);
    setApplied(null);
    if (/\.xlsx$/i.test(file.name)) {
      setLoading(true);
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
        const { data } = await api.post<{ sheetName: string; csvText: string }>(
          '/suite/import/xlsx-to-csv',
          { base64: btoa(binary) },
        );
        setCsvText(data.csvText);
        toast.success(`Loaded Excel sheet "${data.sheetName}" — click Preview Import.`);
      } catch (err: unknown) {
        const msg =
          (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
          'Could not read Excel (.xlsx) file.';
        toast.error(msg);
      } finally {
        setLoading(false);
      }
      return;
    }
    setCsvText(await file.text());
  };

  const downloadTemplate = (key: Exclude<DatasetChoice, 'auto'>) => {
    const tpl = TEMPLATES[key];
    const blob = new Blob([tpl.content], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = tpl.filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const runPreview = async () => {
    if (!csvText.trim()) {
      toast.error('Upload a CSV file or paste CSV rows first.');
      return;
    }
    setLoading(true);
    setApplied(null);
    try {
      const { data } = await api.post<ImportResult>('/suite/import/preview', {
        dataset,
        csvText,
        updateExisting,
      });
      setPreview(data);
      toast.success(`Detected ${data.detectedDataset.toUpperCase()} (${data.rowCount} rows)`);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Could not parse CSV.';
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const runApply = async () => {
    if (!csvText.trim()) return;
    setLoading(true);
    try {
      const { data } = await api.post<ImportResult>('/suite/import/apply', {
        dataset: preview?.detectedDataset ?? dataset,
        csvText,
        updateExisting,
      });
      setApplied(data);
      setPreview(data);
      toast.success(
        `Imported ${data.summary.toCreate} new, ${data.summary.toUpdate} updated, ${data.summary.toSkip} skipped.`,
      );
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Import failed.';
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const sampleCols = preview?.sampleRows[0] ? Object.keys(preview.sampleRows[0]) : [];

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-12">
      <ClientBrandHeader showEditLink={false} />

      <div className="rounded-2xl border border-border bg-card p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
              <FileSpreadsheet className="size-5 text-brand" />
              Import Data (Petpooja &amp; POS CSV)
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Upload any CSV exported from Petpooja (or Excel saved as CSV). Columns are
              auto-detected, previewed safely, and saved in one atomic database transaction.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(['menu', 'customers', 'inventory', 'expenses'] as const).map((k) => (
              <Button
                key={k}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => downloadTemplate(k)}
              >
                <Download className="size-3.5 me-1.5" />
                {k.charAt(0).toUpperCase() + k.slice(1)} CSV
              </Button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="font-medium text-foreground">Data Type</span>
            <select
              value={dataset}
              onChange={(e) => {
                setDataset(e.target.value as DatasetChoice);
                setPreview(null);
              }}
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm"
            >
              <option value="auto">Auto-detect from CSV headers</option>
              <option value="menu">Menu &amp; Categories</option>
              <option value="customers">Customers</option>
              <option value="inventory">Inventory / Raw Materials</option>
              <option value="expenses">Expenses</option>
            </select>
          </label>

          <label className="space-y-1 text-sm">
            <span className="font-medium text-foreground">Upload CSV or Excel (.xlsx)</span>
            <div className="flex h-10 items-center gap-2 rounded-lg border border-dashed border-border bg-background px-3">
              <Upload className="size-4 shrink-0 text-muted-foreground" />
              <input
                type="file"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={handleFile}
                className="w-full text-xs file:me-2 file:rounded file:border-0 file:bg-muted file:px-2 file:py-1 file:text-xs"
              />
            </div>
            {fileName && <p className="text-xs text-muted-foreground truncate">{fileName}</p>}
          </label>
        </div>

        <label className="block space-y-1 text-sm">
          <span className="font-medium text-foreground">Or Paste CSV Data</span>
          <textarea
            rows={5}
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value);
              setPreview(null);
              setApplied(null);
            }}
            placeholder="Category,Item Name,Short Code,Price,GST %,Attribute&#10;Beverages,Masala Chai,MC01,30,5,Veg"
            className="w-full rounded-lg border border-border bg-background p-3 font-mono text-xs outline-none focus:ring-2 focus:ring-brand/30"
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={updateExisting}
              onChange={(e) => {
                setUpdateExisting(e.target.checked);
                setPreview(null);
              }}
              className="size-4 rounded border-border"
            />
            Update existing matching records (otherwise skip duplicates)
          </label>

          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={loading || !csvText.trim()}
              onClick={runPreview}
            >
              Preview Import
            </Button>
            <Button type="button" disabled={loading || !preview} onClick={runApply}>
              Confirm &amp; Import to Database
            </Button>
          </div>
        </div>
      </div>

      {preview && (
        <div className="rounded-2xl border border-border bg-card p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
              {applied ? (
                <CheckCircle2 className="size-5 text-emerald-600" />
              ) : (
                <FileSpreadsheet className="size-5 text-brand" />
              )}
              {applied ? 'Import Completed' : 'Dry-Run Preview'} —{' '}
              <span className="uppercase">{preview.detectedDataset}</span>
            </h2>
            <span className="text-xs text-muted-foreground">{preview.rowCount} rows parsed</span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-border bg-background p-3">
              <p className="text-xs text-muted-foreground">{applied ? 'Created' : 'Will Create'}</p>
              <p className="text-2xl font-bold text-emerald-600">{preview.summary.toCreate}</p>
            </div>
            <div className="rounded-xl border border-border bg-background p-3">
              <p className="text-xs text-muted-foreground">{applied ? 'Updated' : 'Will Update'}</p>
              <p className="text-2xl font-bold text-brand">{preview.summary.toUpdate}</p>
            </div>
            <div className="rounded-xl border border-border bg-background p-3">
              <p className="text-xs text-muted-foreground">{applied ? 'Skipped' : 'Will Skip'}</p>
              <p className="text-2xl font-bold text-foreground">{preview.summary.toSkip}</p>
            </div>
            <div className="rounded-xl border border-border bg-background p-3">
              <p className="text-xs text-muted-foreground">Row Issues</p>
              <p className="text-2xl font-bold text-amber-600">{preview.summary.errors.length}</p>
            </div>
          </div>

          {preview.summary.errors.length > 0 && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300 space-y-1">
              <p className="font-semibold flex items-center gap-1.5">
                <AlertCircle className="size-4" /> Skipped rows with missing/invalid fields:
              </p>
              {preview.summary.errors.slice(0, 8).map((err) => (
                <p key={err}>{err}</p>
              ))}
            </div>
          )}

          {sampleCols.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-start text-xs">
                <thead className="bg-muted/60 text-muted-foreground">
                  <tr>
                    {sampleCols.map((col) => (
                      <th key={col} className="px-3 py-2 text-start font-semibold capitalize">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {preview.sampleRows.map((row, idx) => (
                    <tr key={idx}>
                      {sampleCols.map((col) => (
                        <td key={col} className="px-3 py-2 text-foreground whitespace-nowrap">
                          {String(row[col] ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="rounded-2xl border border-border bg-card p-5 shadow-xs space-y-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            Branch Profile Clone (60-Second New Branch Setup)
          </h2>
          <p className="text-xs text-muted-foreground">
            Export store settings, numbering patterns, branding, categories, and menu items as one
            JSON bundle — excludes orders, bills, customers, payments, passwords, and API keys.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={async () => {
              try {
                const res = await api.get('/suite/extras/branch-profile/export', {
                  responseType: 'blob',
                });
                const url = URL.createObjectURL(res.data as Blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'branch-profile.json';
                a.click();
                URL.revokeObjectURL(url);
                toast.success('Exported branch profile bundle');
              } catch {
                toast.error('Failed to export branch profile');
              }
            }}
          >
            <Download className="size-4" /> Export Branch Profile
          </Button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm font-medium hover:bg-muted">
            <Upload className="size-4" /> Import Branch Profile
            <input
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                try {
                  const bundle = JSON.parse(await file.text());
                  const res = await api.post('/suite/extras/branch-profile/import', bundle);
                  toast.success(
                    `Imported ${res.data.settingsUpdated} settings, ${res.data.categoriesAdded} categories, ${res.data.productsAdded} products`,
                  );
                } catch {
                  toast.error('Invalid branch profile JSON file');
                }
              }}
            />
          </label>
        </div>
      </div>
    </div>
  );
}
