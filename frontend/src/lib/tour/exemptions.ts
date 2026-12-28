import type { TourExemption } from './types';

export const TOUR_EXEMPTIONS: readonly TourExemption[] = [
  { route: '/print-test', reason: 'Developer print diagnostics, not part of staff workflows.' },
  { route: '/order-history-demo', reason: 'Fixture page used only by automated tests.' },
  { route: '/drive-through', reason: 'Opt-in waiting-car list with no setup steps.' },
  { route: '/my-reports', reason: 'Read-only personal report with no setup steps.' },
  { route: '/staff-comparison', reason: 'Read-only staff comparison table with no setup steps.' },
  {
    route: '/variance-review',
    reason: 'Review list with a single action per row, no setup steps.',
  },
  {
    route: '/insights',
    reason: 'Read-only extended analytics dashboard; separate from core tour.',
  },
  { route: '/risk-analysis', reason: 'Read-only 9-area leakage audit view; no setup steps.' },
  { route: '/reports-hub', reason: 'Extended report launcher and tables; no setup steps.' },
  { route: '/discounts', reason: 'Optional extended discount wizard; self-guided 3-step form.' },
  { route: '/procurement', reason: 'Optional extended procurement & stock closing module.' },
  { route: '/finance-ops', reason: 'Optional extended due ledger and denomination calculator.' },
  { route: '/accounting', reason: 'Optional double-entry accounting & Tally XML export module.' },
  { route: '/menu-extras', reason: 'Optional extended item metadata, feedback, and quick links.' },
  { route: '/branding', reason: 'Optional client logo and restaurant name branding page.' },
  { route: '/branches', reason: 'Optional multi-branch consolidated admin reports page.' },
  {
    route: '/import-data',
    reason: 'Self-guided Petpooja & POS CSV migration page with preview and templates.',
  },
  {
    route: '/modern-ops',
    reason: 'Optional UPI QR, KDS SLA, EOD WhatsApp report, and attendance tools.',
  },
];
