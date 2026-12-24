# SettleFlow — Spesifikasi Desain Sistem & Produk (`design.md`)

**Kompetisi**: Tech League 2026 — Software Development (GDG on Campus IPB University)  
**Tema**: *Agentic Era: Human-AI Collaboration in the Digital Economy*  
**Tipe Produk**: Aplikasi Web *Agentic Operations & Billing Copilot* (berbasis browser)  
**Status**: Cetak Biru Pra-Implementasi (*Code Freeze*: 6 Januari 2027, 23.59 WIB)

---

## 1. Visi Produk & Ruang Lingkup

### 1.1 Target Pelanggan & Pernyataan Masalah
- **Pelanggan Utama**: *Freelancer*, UMKM jasa kecil, dan agensi kreatif (desain, pengembangan web, produksi konten, konsultan) yang mengelola banyak klien dan proyek secara paralel.
- **Kendala Utama**:
  1. **Data Operasional Tidak Terstruktur & Rawan Salah Input**: Detail klien, ruang lingkup, rincian anggaran (RAB/BoQ), dan termin pembayaran tersebar di berbagai berkas (PDF, kontrak, *chat*) sehingga rentan salah hitung atau tidak lengkap.
  2. **Keterlambatan Arus Kas Akibat Alur Manual**: Memantau termin, membuat faktur (*invoice*), merekonsiliasi bukti transfer, dan mengirim pengingat tagihan jatuh tempo sangat menyita waktu dan sering terlewat.

### 1.2 Solusi: SettleFlow
SettleFlow adalah kopilot administrasi dan penagihan berbasis agen AI yang mengotomatisasi siklus **kontrak ke kas (*quote-to-cash*)** sambil tetap menempatkan manusia sebagai pengendali utama untuk keputusan finansial dan integritas data.

---

## 2. Fitur Utama & Batas Kendali Manusia (*Human-in-the-Loop*)

| # | Fitur | Aksi Otonom Agen AI | Gerbang Persetujuan Manusia (*HITL*) |
| :- | :--- | :--- | :--- |
| 1 | **Intake, Ekstraksi & Validasi Dokumen** | Mengurai kontrak/proposal/RAB (PDF, DOCX, gambar); mengekstrak data klien, *line items*, termin, pajak, dan tanggal jatuh tempo; menjalankan aturan validasi deterministik. | Berhenti sebelum menyimpan data yang memiliki anomali, kolom kosong, atau selisih hitung. Pengguna meninjau dan mengonfirmasi perbaikan. |
| 2 | **Pembuatan Invoice & Tautan Pembayaran Otomatis** | Memantau jadwal termin, membuat *invoice* PDF terstandar (`pdf-lib`), dan membuat tautan pembayaran melalui *Sandbox Payment Gateway* / Simulator. | Berhenti sebelum menerbitkan dan mengirim *invoice* final ke klien. |
| 3 | **Rekonsiliasi Pembayaran & Pemantauan Arus Kas** | Mengurai log transaksi masuk (CSV/API *dummy*), mencocokkan nominal dengan *invoice* terbuka, mendeteksi pembayaran parsial/lebih bayar dan tunggakan. | Berhenti sebelum menandai transaksi di buku besar sebagai `PAID` atau menerapkan denda keterlambatan saat terjadi selisih. |
| 4 | **Tindak Lanjut Tagihan Bertingkat Adaptif** | Menyusun draf pengingat sesuai tingkat keterlambatan (`T-3` ramah, `T+3` formal, `T+7` eskalasi) lengkap dengan detail *invoice* dan tautan pembayaran. | Berhenti sebelum mengirim email atau pesan eskalasi eksternal apa pun. |
| 5 | **Panel *Agent Workbench* & Log Eksekusi** | Memecah instruksi tingkat tinggi menjadi sub-tugas dan menampilkan log *tool calling* secara *real-time* (kueri DB, validasi, panggilan API). | Pengguna dapat memeriksa setiap langkah, menyetujui/menolak antrean aksi, atau mengubah hasil ekstraksi. |

---

## 3. Arsitektur Sistem

Berdasarkan cetak biru arsitektur yang telah ditetapkan:

```text
[ Next.js Web UI ]
  (Dashboard, Intake, Invoices, Reconciliation, Inbox, Copilot Sidebar)
         │
         ▼
[ Next.js App Router API Routes ]
         │
         ├──► [ Agent Orchestrator ] (Gemini 3.5 Flash Lite Tool Calling + Demo Fallback)
         │           │
         │           ├──► Deterministic Validation Engine (RAB Math, Termin 100%, Dupes, Discrepancies)
         │           ├──► PDF Invoice Generator (pdf-lib)
         │           ├──► Hybrid Email Service (In-App Inbox + Optional Resend)
         │           ├──► Hybrid Payment Service (Simulator /pay/[id] + Midtrans/Xendit Sandbox)
         │           │           │
         │           │           └──► POST /api/webhooks/payment (kembali ke API Routes)
         │           └──► Drizzle ORM (PostgreSQL + Local PGlite Fallback)
         │
         └──► [ Drizzle ORM ] (PostgreSQL + Local PGlite Fallback)
```

### Keputusan Arsitektur Kunci
- **Ketahanan Demo (*Zero-Failure Demo*)**: *Fallback* `PGlite` lokal memastikan basis data tetap berjalan tanpa koneksi PostgreSQL eksternal; *Hybrid Payment Simulator* (`/pay/[id]`) dan *In-App Inbox* memastikan *live demo* tidak terhenti akibat kendala *sandbox* pihak ketiga.
- **Pagar Pengaman Deterministik**: Seluruh perhitungan aritmatika (total RAB, jumlah persentase termin = 100%, deteksi *invoice* ganda) dieksekusi oleh fungsi TypeScript deterministik—tidak diserahkan sepenuhnya pada tebakan LLM.

---

## 4. Model Data & Aturan Validasi Deterministik

| Entitas | Kolom Utama | Aturan Validasi |
| :--- | :--- | :--- |
| **Profil Workspace** | Nama bisnis, email, nomor rekening *dummy*, format penomoran *invoice*, status pajak | Format email dan rekening valid; penomoran *invoice* berurutan tanpa duplikat |
| **Klien** | Nama PIC, nama perusahaan, email penagihan, alamat/kontak | Deteksi klien ganda di basis data; verifikasi format email sebelum pengiriman |
| **Proyek & Termin (RAB)** | Judul, daftar item & harga satuan, nilai kontrak total, persentase/nominal termin, target tanggal | Jumlah persentase termin wajib tepat **100%**; total *line item* harus sama dengan nilai kontrak; tidak boleh ada tanggal jatuh tempo yang sudah lewat saat pembuatan baru |
| **Invoice & Pembayaran** | Nomor *invoice*, referensi proyek, nominal tagihan, status (`Draft`, `Sent`, `Overdue`, `Paid`), nominal & tanggal transaksi | Pengecekan selisih (kurang bayar/lebih bayar); pencegahan duplikasi *invoice* pada termin yang sama |
| **Agent Runs & Approvals** | ID *run*, rencana tugas, jejak *tool call* (JSON), status, *payload* aksi tertunda | Log audit *immutable*; aksi tidak dapat mengubah buku besar atau mengirim pesan eksternal tanpa status `APPROVED` |

---

## 5. Sistem Desain Visual & Panduan UI

Mengacu pada *mockup* antarmuka **SettleFlow** (*workspace* `Northstar Studio`):

### 5.1 Palet Warna
| Token | Peran | Kode Hex |
| :--- | :--- | :--- |
| `--sf-navy` | *Sidebar* Utama, Judul, Kartu Gelap | `#0B1F3A` |
| `--sf-navy-soft` | Aksen Gelap Sekunder | `#132B4C` |
| `--sf-orange` | Tombol Aksi Utama (CTA), Menu Aktif, Sorotan | `#F2741F` |
| `--sf-orange-soft` | Latar *Badge* Peringatan/Tinjauan | `#FFF0E6` |
| `--sf-blue` | CTA Sekunder, Garis Grafik *Inflow*, Aksen Unggah | `#1D56A5` |
| `--sf-blue-soft` | Latar *Callout* Informasi / Pencocokan Tertunda | `#EBF2FC` |
| `--sf-cream` | Latar Belakang Kanvas Aplikasi Utama | `#FAF7F2` |
| `--sf-surface` | Permukaan Kartu & Kolom Input | `#FFFFFF` |
| `--sf-border` | Pembatas Kartu & Garis Tepi Input | `#E6E0D6` |
| `--sf-success` | Status Lunas, Delta Positif, Langkah Selesai | `#1E8E5A` |
| `--sf-danger` | Status Jatuh Tempo, Error, Peringatan Tindak Lanjut | `#D64545` |

### 5.2 Tipografi
- **Judul / *Display***: *Serif* berkontras tinggi (misalnya *Playfair Display* atau *Fraunces*) untuk judul halaman seperti *"Good afternoon, Nadia."* dan *"Upload Contract or Proposal"* guna memberi kesan editorial yang tepercaya.
- **UI / Isi / Angka**: *Sans-Serif* bersih (misalnya *Inter* atau *Plus Jakarta Sans*) dengan `tabular-nums` untuk nilai mata uang (`Rp 48.250.000`), nomor *invoice*, dan tabel.

### 5.3 Layar Utama & Pola Tata Letak
- ***App Shell***: *Sidebar* kiri biru *navy* tetap (`240px`) berisi logo, navigasi utama (`Overview`, `Inbox`, `Clients`, `Projects`, `Quotes & RAB`, `Invoices`, `Payments`, `Reconciliation`, `Reports`, `Agent activity`, `Settings`), dan pemilih *workspace* di bagian bawah (`Northstar Studio`).
- ***Top Bar***: *Breadcrumb* (`Workspace / Overview`), kolom pencarian global, lonceng notifikasi dengan titik indikator, dan avatar pengguna (`NS`).
- **Dasbor *Overview***:
  - 4 kartu KPI dengan aksen garis tepi kiri (`Outstanding`, `Collected this month`, `Awaiting approval`, `Overdue invoices`).
  - Grafik garis *Cash Flow* dua seri (filter `30D`, `90D`, `12M`).
  - Kartu **Needs your attention** dengan aksi cepat satu klik (`Review`, `Follow up`, `Match`).
  - Tabel **Recent activity** dengan filter (`All`, `Invoices`, `Payments`).
  - Kartu **Agent workbench** berisi indikator progres sub-tugas, jumlah tugas aktif, dan area *dropzone* cepat.
- **Intake Proyek (`Upload Contract or Proposal`)**:
  - Tata letak terbagi dua: kolom kiri berisi area *drag-and-drop* berkas + formulir input manual; kolom kanan berisi *stepper* **Data Extraction Progress**, kartu **Project Summary**, dan banner status **SettleFlow Agent**.

---

## 6. Kepatuhan Kompetisi & Kesiapan Demo

- **Mode Demo 1-Klik & Reset Data**: Menyertakan tombol masuk demo instan dan fitur **Reset Data Dummy** agar dewan juri dapat menguji aplikasi secara mandiri tanpa hambatan login hingga 19 Januari 2027.
- **Data Sintetis**: Seluruh *workspace*, klien (`PT Maju Jaya`, `Studio Karsa`, `Ruang Reka`, `Awan Creative`, `Mitra Kreatif`), *invoice*, dan rekening bank menggunakan data *dummy*.
- **Alur Video Demo 1-Take (90 detik–3 menit)**:
  1. Unggah kontrak PDF *dummy* yang sengaja memiliki selisih hitung RAB.
  2. Tampilkan *Agent Workbench* memecah tugas, mengekstrak data, dan menandai selisih tersebut.
  3. Setujui perbaikan data di gerbang *Human-in-the-Loop*.
  4. Buat *invoice* PDF + tautan pembayaran simulasi, picu *webhook* pembayaran, dan konfirmasi rekonsiliasi buku besar.