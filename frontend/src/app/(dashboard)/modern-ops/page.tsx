'use client';

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { QrCode, Timer, FileText, Clock, Download, Send, Copy, Tv } from 'lucide-react';
import Link from 'next/link';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { ClientBrandHeader } from '@/components/suite/ClientBrandHeader';

type TabKey = 'upi' | 'sla' | 'eod' | 'attendance';

interface EodData {
  date: string;
  orders: number;
  revenue: number;
  expenses: number;
  net: number;
  tenders: Record<string, number>;
  topItems: Array<{ name: string; qty: number; sales: number }>;
  shareText: string;
  whatsappUrl: string;
}

interface AttendanceData {
  month: string;
  records: Array<{
    id: string;
    staff_name: string;
    clock_in_at: string;
    clock_out_at: string | null;
    minutes_worked: number;
  }>;
  summary: Array<{ staffName: string; shifts: number; totalMinutes: number; totalHours: number }>;
}

export default function ModernOpsPage() {
  const [tab, setTab] = useState<TabKey>('upi');
  const [upiVpa, setUpiVpa] = useState('');
  const [upiName, setUpiName] = useState('');
  const [eodPhone, setEodPhone] = useState('');
  const [qrAmount, setQrAmount] = useState('100');
  const [qrSvg, setQrSvg] = useState('');
  const [warnMin, setWarnMin] = useState(10);
  const [critMin, setCritMin] = useState(15);
  const [slaSound, setSlaSound] = useState(true);
  const [eodDate, setEodDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [eod, setEod] = useState<EodData | null>(null);
  const [attMonth, setAttMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [staffName, setStaffName] = useState('');
  const [attendance, setAttendance] = useState<AttendanceData | null>(null);

  useEffect(() => {
    api
      .get('/suite/modern/upi-config')
      .then((res) => {
        setUpiVpa(res.data?.vpa || '');
        setUpiName(res.data?.name || '');
        setEodPhone(res.data?.phone || '');
      })
      .catch(() => {});
    api
      .get('/suite/modern/kds-sla')
      .then((res) => {
        setWarnMin(res.data?.warnMinutes ?? 10);
        setCritMin(res.data?.critMinutes ?? 15);
        setSlaSound(res.data?.soundEnabled !== false);
      })
      .catch(() => {});
  }, []);

  const loadEod = (d = eodDate) => {
    api
      .get<EodData>(`/suite/modern/eod-summary?date=${encodeURIComponent(d)}`)
      .then((r) => setEod(r.data))
      .catch(() => toast.error('Could not load EOD summary'));
  };

  const loadAttendance = (m = attMonth) => {
    api
      .get<AttendanceData>(`/suite/modern/attendance?month=${encodeURIComponent(m)}`)
      .then((r) => setAttendance(r.data))
      .catch(() => toast.error('Could not load attendance'));
  };

  const saveUpi = async () => {
    try {
      await api.put('/suite/modern/upi-config', { vpa: upiVpa, name: upiName, phone: eodPhone });
      toast.success('UPI & EOD settings saved');
    } catch {
      toast.error('Failed to save settings');
    }
  };

  const makeQr = async () => {
    try {
      const { data } = await api.get<{ svg: string }>(
        `/suite/modern/upi-qr?amount=${encodeURIComponent(qrAmount)}&note=Bill`,
      );
      setQrSvg(data.svg);
    } catch (err: unknown) {
      toast.error(
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
          'Enter and save a valid UPI ID first',
      );
    }
  };

  const saveSla = async () => {
    try {
      await api.put('/suite/modern/kds-sla', {
        warnMinutes: warnMin,
        critMinutes: critMin,
        soundEnabled: slaSound,
      });
      toast.success('KDS SLA thresholds saved');
    } catch {
      toast.error('Could not save SLA thresholds');
    }
  };

  const punch = async () => {
    if (!staffName.trim()) {
      toast.error('Enter staff name');
      return;
    }
    try {
      const { data } = await api.post<{ action: string; minutesWorked?: number }>(
        '/suite/modern/attendance/punch',
        { staffName: staffName.trim() },
      );
      toast.success(
        data.action === 'clock_in'
          ? `Clocked IN: ${staffName.trim()}`
          : `Clocked OUT: ${staffName.trim()} (${data.minutesWorked ?? 0} min)`,
      );
      loadAttendance(attMonth);
    } catch {
      toast.error('Punch failed');
    }
  };

  const tabs: Array<{ key: TabKey; label: string; icon: typeof QrCode }> = [
    { key: 'upi', label: 'UPI Dynamic QR', icon: QrCode },
    { key: 'sla', label: 'KDS Timer SLA', icon: Timer },
    { key: 'eod', label: 'Daily EOD Report', icon: FileText },
    { key: 'attendance', label: 'Staff Attendance', icon: Clock },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-12">
      <ClientBrandHeader showEditLink={false} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {tabs.map((item) => (
            <Button
              key={item.key}
              type="button"
              size="sm"
              variant={tab === item.key ? 'default' : 'outline'}
              onClick={() => {
                setTab(item.key);
                if (item.key === 'eod') loadEod(eodDate);
                if (item.key === 'attendance') loadAttendance(attMonth);
              }}
            >
              <item.icon className="size-4 me-1.5" />
              {item.label}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/qr-menu" target="_blank">
              <QrCode className="size-4 me-1.5" />
              Open QR Menu
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/token-display" target="_blank">
              <Tv className="size-4 me-1.5" />
              Open Token TV Screen
            </Link>
          </Button>
        </div>
      </div>

      {tab === 'upi' && (
        <div className="grid gap-4 md:grid-cols-2 rounded-2xl border border-border bg-card p-5">
          <div className="space-y-3">
            <h2 className="text-lg font-semibold">UPI Dynamic QR Generator (Free / Offline)</h2>
            <input
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm"
              placeholder="Merchant UPI ID (e.g. chaayaco@okicici)"
              value={upiVpa}
              onChange={(e) => setUpiVpa(e.target.value)}
            />
            <input
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm"
              placeholder="Display Name (e.g. Chaaya Co)"
              value={upiName}
              onChange={(e) => setUpiName(e.target.value)}
            />
            <input
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm"
              placeholder="Owner WhatsApp for EOD (91XXXXXXXXXX)"
              value={eodPhone}
              onChange={(e) => setEodPhone(e.target.value)}
            />
            <Button type="button" onClick={saveUpi}>
              Save UPI &amp; Owner Phone
            </Button>
            <div className="flex gap-2 pt-2">
              <input
                type="number"
                className="h-10 flex-1 rounded-lg border border-border bg-background px-3 text-sm"
                value={qrAmount}
                onChange={(e) => setQrAmount(e.target.value)}
                placeholder="Amount (INR)"
              />
              <Button type="button" variant="outline" onClick={makeQr}>
                Generate QR
              </Button>
            </div>
          </div>
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-background p-6 min-h-60">
            {qrSvg ? (
              <div
                className="rounded-lg bg-white p-3"
                dangerouslySetInnerHTML={{ __html: qrSvg }}
              />
            ) : (
              <p className="text-sm text-muted-foreground text-center">
                Save your UPI ID and click Generate QR to display a scannable exact-amount code.
              </p>
            )}
          </div>
        </div>
      )}

      {tab === 'sla' && (
        <div className="rounded-2xl border border-border bg-card p-5 space-y-4 max-w-xl">
          <h2 className="text-lg font-semibold">Kitchen Prep Timer SLA Escalation</h2>
          <label className="block text-sm space-y-1">
            <span>Amber Warning (minutes)</span>
            <input
              type="number"
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm"
              value={warnMin}
              onChange={(e) => setWarnMin(Number(e.target.value))}
            />
          </label>
          <label className="block text-sm space-y-1">
            <span>Red Critical Alert (minutes)</span>
            <input
              type="number"
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm"
              value={critMin}
              onChange={(e) => setCritMin(Number(e.target.value))}
            />
          </label>
          <label className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={slaSound}
              onChange={(e) => setSlaSound(e.target.checked)}
            />
            Play sound chime when token becomes Ready
          </label>
          <div>
            <Button type="button" onClick={saveSla}>
              Save SLA Settings
            </Button>
          </div>
        </div>
      )}

      {tab === 'eod' && (
        <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={eodDate}
              onChange={(e) => {
                setEodDate(e.target.value);
                loadEod(e.target.value);
              }}
              className="h-10 rounded-lg border border-border bg-background px-3 text-sm"
            />
            <Button type="button" variant="outline" onClick={() => loadEod(eodDate)}>
              Refresh
            </Button>
            {eod && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    void navigator.clipboard.writeText(eod.shareText);
                    toast.success('Report copied');
                  }}
                >
                  <Copy className="size-4 me-1.5" />
                  Copy
                </Button>
                <Button asChild>
                  <a href={eod.whatsappUrl} target="_blank" rel="noopener noreferrer">
                    <Send className="size-4 me-1.5" />
                    Send on WhatsApp
                  </a>
                </Button>
              </>
            )}
          </div>
          {eod && (
            <pre className="whitespace-pre-wrap rounded-xl border border-border bg-background p-4 text-sm font-mono">
              {eod.shareText}
            </pre>
          )}
        </div>
      )}

      {tab === 'attendance' && (
        <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
          <div className="flex flex-wrap gap-2">
            <input
              className="h-10 flex-1 min-w-48 rounded-lg border border-border bg-background px-3 text-sm"
              placeholder="Staff name"
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
            />
            <Button type="button" onClick={punch}>
              Clock In / Out
            </Button>
            <input
              type="month"
              value={attMonth}
              onChange={(e) => {
                setAttMonth(e.target.value);
                loadAttendance(e.target.value);
              }}
              className="h-10 rounded-lg border border-border bg-background px-3 text-sm"
            />
            <Button asChild variant="outline">
              <a
                href={`/api/suite/modern/attendance/export.csv?month=${encodeURIComponent(attMonth)}`}
              >
                <Download className="size-4 me-1.5" />
                Export CSV
              </a>
            </Button>
          </div>
          {attendance && (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-sm">
                <thead className="bg-muted/60 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-start">Staff</th>
                    <th className="px-3 py-2 text-end">Shifts</th>
                    <th className="px-3 py-2 text-end">Total Hours</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {attendance.summary.map((s) => (
                    <tr key={s.staffName}>
                      <td className="px-3 py-2 font-medium">{s.staffName}</td>
                      <td className="px-3 py-2 text-end">{s.shifts}</td>
                      <td className="px-3 py-2 text-end">{s.totalHours.toFixed(2)} hrs</td>
                    </tr>
                  ))}
                  {attendance.summary.length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-3 py-4 text-center text-muted-foreground">
                        No attendance records for {attendance.month}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
