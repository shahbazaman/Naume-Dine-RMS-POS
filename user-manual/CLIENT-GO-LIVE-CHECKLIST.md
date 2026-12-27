# Client Go-Live Handover Checklist (Single-Outlet Local / LAN)

Use this step-by-step sheet on handover day so the restaurant starts cleanly with zero demo data and verified printing.

## 1. Before Leaving the Client's PC (15–20 Minutes)
- [ ] **Install Node.js 22+ LTS** on the billing PC (Windows 10/11, 8 GB RAM, SSD).
- [ ] **Copy project folder** (excluding `reference/`, `.env`, and your test `flo.db`!).
- [ ] **Start fresh (no demo data):** Confirm there is NO `flo.db` inside the folder, then double-click **`START-POS.bat`**.
  - Auto-generates `.env` with a unique random `JWT_SECRET`.
  - Auto-creates a brand-new clean SQLite `flo.db` (`Schema v166`) + seeds 23 default accounts & inventory rules.
- [ ] **Run First-Run Setup Wizard** at `http://localhost:3001`:
  - Enter client's real **Business Name**, **Owner Email & Password**.
  - Select **Restaurant**, **India**, **INR (₹)**, **Asia/Kolkata (IST)**.
  - Choose **Clean Setup** (NOT Demo Mode!).

## 2. Configure Real Store & GST Details (15 Minutes)
- [ ] **Settings → General:** Address, phone, **15-char GSTIN**, **FSSAI No.**, Business Day Start (`04:00` for late-night).
- [ ] **Settings → Invoice Numbering:** Reset Period = **Financial Year (April–March)** (`INV-2627-0001`).
- [ ] **Settings → Tax:** Verify **`community-india@1.0.0`** is active (`5%` default SAC `9963` = CGST 2.5% + SGST 2.5%).
- [ ] **Settings → Printers:** Add 80mm thermal printer (USB or LAN `9100`), add logo/GSTIN/FSSAI/UPI QR, run **`/print-test`**.
- [ ] **Staff (`/staff`):** Create Manager / Cashier / Waiter / Chef logins + **4–6 digit PINs**.

## 3. Menu & Floor Setup (30–60 Minutes)
- [ ] Add Categories & Menu items (`/products`) with selling price, `gst_5`, `SAC 9963`, Veg/Non-Veg badges (or CSV import).
- [ ] Add Variants & Add-on Groups (`/addon-groups`).
- [ ] Create Dine-In Tables (`/tables`) and Kitchen Stations (`/settings`).
- [ ] Optional: Set Short Codes, Menu Groupings, and Order Preferences (`/menu-extras`).

## 4. Pair Store Wi-Fi Devices (10 Minutes)
- [ ] Assign a **static LAN IP** to the billing PC in the router (e.g., `192.168.1.25`).
- [ ] Allow TCP ports `3001`, `3002`, `3003` on the Windows **Private** Firewall profile.
- [ ] Test Kitchen Tablet: `http://<HOST-IP>:3002/kds-standalone` (sign in as Chef/Manager).
- [ ] Test Waiter Phone: `http://<HOST-IP>:3003/server-standalone` (bookmark to home screen).

## 5. Mandatory 5-Minute Live Smoke Test Before Opening Rush
- [ ] Punch 1 Dine-In test order → verify KOT appears on KDS (`:3002`) → mark Ready.
- [ ] Settle bill with split Cash + UPI → verify **80mm GST receipt prints** cleanly with `INV-2627-0001`.
- [ ] Open `/insights`, `/risk-analysis`, `/reports-hub`, `/procurement`, `/finance-ops`, and `/accounting` (click `Sync Today's POS Sales` & verify Trial Balance = Balanced).
- [ ] Run **`BACKUP-DB.bat`** once to prove backup creation works.
- [ ] Hand over [Naume-RMS-and-POS-User-Manual.pdf](./Naume-RMS-and-POS-User-Manual.pdf) to the Owner/Manager.

## 6. Known Honest Limitations (Communicate Upfront to Client!)
- **Smart Discounts (`/discounts`) & Short Codes (`/menu-extras`)** currently manage rules/metadata separately — cashiers still use FloCafe's built-in POS discount control at checkout until Phase C2 auto-apply is wired.
- **No direct Zomato/Swiggy live webhook** yet (requires partner API onboarding; manual/channel inbox works).
- **WhatsApp Baileys (`libsignal`)** is optional — leave disabled if unused; swap to Meta WhatsApp Cloud API before selling closed-source desktop installers.
- **Single-outlet local LAN** runs at **₹0/month** software & hosting! Cloud VPS (UPI-payable via Hostinger India) can be added anytime later.
