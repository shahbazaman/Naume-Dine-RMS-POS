'use client';

import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Download, Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';

interface ShiftRow {
  id: string;
  staff_name: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  hourly_rate: number;
}

interface PayrollRow {
  staff_name: string;
  shifts: number;
  scheduled_hours: number;
  hourly_rate: number;
  gross_pay: number;
}

export function ShiftPayrollPanel() {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [shifts, setShifts] = useState<ShiftRow[]>([]);
  const [payroll, setPayroll] = useState<PayrollRow[]>([]);
  const [staffName, setStaffName] = useState('');
  const [shiftDate, setShiftDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('17:00');
  const [hourlyRate, setHourlyRate] = useState('120');

  const load = useCallback(async () => {
    try {
      const [sRes, pRes] = await Promise.all([
        api.get(`/suite/growth/shifts?month=${month}`),
        api.get(`/suite/growth/payroll/summary?month=${month}`),
      ]);
      setShifts(Array.isArray(sRes.data) ? sRes.data : []);
      setPayroll(Array.isArray(pRes.data?.rows) ? pRes.data.rows : []);
    } catch {
      // Optional panel
    }
  }, [month]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.get(`/suite/growth/shifts?month=${month}`),
      api.get(`/suite/growth/payroll/summary?month=${month}`),
    ])
      .then(([sRes, pRes]) => {
        if (cancelled) return;
        setShifts(Array.isArray(sRes.data) ? sRes.data : []);
        setPayroll(Array.isArray(pRes.data?.rows) ? pRes.data.rows : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [month]);

  const add = async () => {
    if (!staffName.trim() || !shiftDate) {
      toast.error('Enter staff name and date');
      return;
    }
    try {
      await api.post('/suite/growth/shifts', {
        staff_name: staffName.trim(),
        shift_date: shiftDate,
        start_time: startTime,
        end_time: endTime,
        hourly_rate: Number(hourlyRate || 0),
      });
      setStaffName('');
      toast.success('Shift scheduled');
      void load();
    } catch {
      toast.error('Failed to add shift');
    }
  };

  const remove = async (id: string) => {
    await api.delete(`/suite/growth/shifts/${id}`);
    void load();
  };

  const exportCsv = () => {
    window.open(`/api/suite/growth/payroll/export.csv?month=${month}`, '_blank');
  };

  return (
    <div className="rounded-xl border bg-card p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarDays className="size-4 text-primary" />
          <h3 className="text-sm font-semibold text-foreground">Shift Roster & Monthly Payroll</h3>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-md border bg-background px-2 py-1 text-xs"
          />
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-muted"
          >
            <Download className="size-3.5" />
            Payroll CSV
          </button>
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
        <input
          value={staffName}
          onChange={(e) => setStaffName(e.target.value)}
          placeholder="Staff name"
          className="rounded-md border bg-background px-2 py-1.5 text-xs"
        />
        <input
          type="date"
          value={shiftDate}
          onChange={(e) => setShiftDate(e.target.value)}
          className="rounded-md border bg-background px-2 py-1.5 text-xs"
        />
        <input
          type="time"
          value={startTime}
          onChange={(e) => setStartTime(e.target.value)}
          className="rounded-md border bg-background px-2 py-1.5 text-xs"
        />
        <input
          type="time"
          value={endTime}
          onChange={(e) => setEndTime(e.target.value)}
          className="rounded-md border bg-background px-2 py-1.5 text-xs"
        />
        <input
          type="number"
          value={hourlyRate}
          onChange={(e) => setHourlyRate(e.target.value)}
          placeholder="Rate/hr"
          className="rounded-md border bg-background px-2 py-1.5 text-xs"
        />
        <button
          type="button"
          onClick={add}
          className="inline-flex items-center justify-center gap-1 rounded-md bg-primary px-2 py-1.5 text-xs font-medium text-primary-foreground"
        >
          <Plus className="size-3.5" />
          Add Shift
        </button>
      </div>
      {payroll.length > 0 && (
        <div className="rounded-lg border p-2.5 text-xs space-y-1">
          <div className="font-semibold text-foreground">Payroll Summary ({month})</div>
          {payroll.map((p) => (
            <div key={p.staff_name} className="flex justify-between">
              <span>
                {p.staff_name} ({p.shifts} shifts · {p.scheduled_hours}h)
              </span>
              <span className="font-semibold">{p.gross_pay.toFixed(2)}</span>
            </div>
          ))}
        </div>
      )}
      {shifts.length > 0 && (
        <div className="max-h-36 overflow-y-auto divide-y text-xs">
          {shifts.map((s) => (
            <div key={s.id} className="flex items-center justify-between py-1.5">
              <span>
                <strong>{s.staff_name}</strong> · {s.shift_date} ({s.start_time}–{s.end_time}) ·{' '}
                {s.hourly_rate}/hr
              </span>
              <button type="button" onClick={() => remove(s.id)} aria-label="Remove shift">
                <Trash2 className="size-3.5 text-muted-foreground" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
