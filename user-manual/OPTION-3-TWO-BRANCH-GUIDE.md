# Option 3 Guide: Both Branches on Store PCs + Free Cloudflare Tunnel (₹0/mo Hosting)

This guide runs **Branch 1** and **Branch 2** on each shop's own Windows PC with **₹0/month** cloud hosting, full **offline-first POS/KDS/printing**, **Android tablet support over Wi-Fi**, and **live combined Admin Reports** via `/branches`.

---

## 1. Thermal / POS Printer Support

Yes — **Naume RMS and POS** natively supports standard **58mm & 80mm ESC/POS thermal receipt and kitchen printers** plus impact KOT printers:
- **Connections:** USB (native Electron/Windows), LAN / Ethernet TCP `:9100`, WebUSB, Serial/Bluetooth, and CUPS.
- **Features:** Store logo, GST/FSSAI numbers, CGST/SGST/IGST breakdown, HSN/SAC codes, dynamic UPI payment QR code, kitchen station KOT routing, and RJ11 cash drawer kick.
- **Android tablets:** Send prints through the branch PC to any USB or LAN printer configured under **Settings → Printers**.

---

## 2. What Each Branch Needs (Hardware)

- **1 Windows 10/11 PC (or mini-PC)** per branch (4 GB+ RAM recommended).
- **1 small UPS** connected to the PC + Wi-Fi router (prevents SQLite corruption during power cuts).
- **Optional Android tablets / phones** on the same shop Wi-Fi for POS, Waiter App, and KDS (nothing is stored in tablet File Manager — Chrome uses only a few MB of cache).
- **Domain (recommended, ~₹899/yr + GST):** One `.in` domain added to free Cloudflare DNS so each branch gets a **permanent HTTPS link**:
  - `https://branch1.yourclient.in`
  - `https://branch2.yourclient.in`
  *(Without a domain, Cloudflare's Quick Tunnel still works free for testing, but the `*.trycloudflare.com` URL changes on every restart.)*

---

## 3. Install & Start Each Branch PC

Repeat on **Branch 1 PC** and **Branch 2 PC**:

1. Install **Node.js 22 LTS** from https://nodejs.org (keep default settings).
2. Copy this project folder onto the PC (keep `dist/` and `frontend/out/` already built, OR run `npm install && npm run build && npm run build:frontend` once).
3. Double-click **`SETUP-CLOUDFLARE-TUNNEL.bat`**:
   - First run installs `cloudflared` automatically via `winget`.
   - Re-open and pick:
     - **`1`** for instant free Quick Tunnel (testing), OR
     - **`2`** for permanent Named Tunnel (e.g., `naume-branch1` → `branch1.yourclient.in`).
4. Double-click **`START-BRANCH-WITH-TUNNEL.bat`**:
   - Starts POS (`:3001`), KDS (`:3002`), Waiter App (`:3003`), and the Cloudflare HTTPS tunnel.
   - Complete First-Run Setup **directly on the PC** at `http://localhost:3001/setup/` (no `ALLOW_REMOTE_SETUP` needed!).
   - Write down the **Android tablet Wi-Fi links** printed in the black window (e.g. `http://192.168.1.5:3001`).

> **Important:** If you already entered live data on Northflank Branch 1 (`naume-dine`), download a database backup from **Settings → Database → Backup/Export** FIRST, and import/restore it onto Branch 1 PC. Only delete/stop the Northflank services **after** confirming both PCs work properly!

---

## 4. Connect Android Tablets (Per Branch)

1. Connect the Android tablet to the **same shop Wi-Fi** as that branch's PC.
2. Open Chrome and visit the PC's Wi-Fi IP printed by `START-BRANCH-WITH-TUNNEL.bat`:
   - **Cashier / Admin:** `http://<PC-IP>:3001`
   - **Kitchen KDS:** `http://<PC-IP>:3002/kds-standalone`
   - **Waiter App:** `http://<PC-IP>:3003/server-standalone`
3. Tap Chrome menu **⋮ → Add to Home screen** for a full-screen app shortcut.
4. *(Allow Windows Firewall inbound TCP ports `3001`, `3002`, `3003` on **Private** network only — never expose them publicly on the router!)*

---

## 5. Link Branch 2 into Branch 1's Combined Admin Reports (`/branches`)

1. Open **Branch 2** → log in as Owner → **Multi-Branch Reports (`/branches`)** → **Manage Branches & Key**.
2. Set **This Branch Label** (e.g. `Branch 2 - Airport Road`) and click **Generate Key**. Copy the key right away (shown once).
3. Open **Branch 1** → log in as Owner → **Multi-Branch Reports (`/branches`)** → **Manage Branches & Key**.
4. Under **Add Branch**, enter:
   - **Branch Name:** `Branch 2 - Airport Road`
   - **Branch HTTPS URL:** `https://branch2.yourclient.in` (or Branch 2's quick-tunnel URL)
   - **Read-Only Report Key:** paste Branch 2's key
5. Click **Link Branch** → **Test** (confirm green) → switch to **Combined Reports**!

> **Keep in mind:** Both PCs must be **ON and connected to the internet** when the owner checks remote reports. If Branch 2's PC is off, Branch 1 still works and marks Branch 2 **`Offline`**.

---

## 6. Mandatory Daily Safety Checklist

- **Backups:** Run **`BACKUP-DB.bat`** daily (or configure **Google Drive auto-backup** inside Settings). Copy backups off the PC so hard-disk failure never loses GST/sales data.
- **Power & Sleep:** Set Windows **Power & Sleep → Never sleep** when plugged in. Use a UPS.
- **Auto-start:** Place a shortcut to `START-BRANCH-WITH-TUNNEL.bat` in `shell:startup` (`Win + R` → `shell:startup`) so rebooting the PC automatically brings POS + Tunnel back up.
- **Windows Updates:** Set Active Hours to cover restaurant timings so Windows doesn't reboot mid-service.
- **Security:** Keep `ALLOW_REMOTE_SETUP` unset on local PCs, never forward router ports, and do not share Branch 2's Report Key publicly.
