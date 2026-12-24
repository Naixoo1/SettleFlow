# Konteks Proyek Sementara — Tech League 2026 (Software Development)

Dokumen ini menyimpan konteks awal, ruang lingkup masalah, dan rancangan fitur gabungan untuk aplikasi web (*browser-based*) yang akan dikembangkan pada cabang **Software Development — Tech League 2026 (GDG on Campus IPB University)**.

## 1. Informasi & Ketentuan Kompetisi

| Aspek | Ketentuan dari Guidebook |
| :--- | :--- |
| **Tema Besar** | *Agentic Era: Human-AI Collaboration in the Digital Economy* |
| **Bentuk Produk** | Aplikasi web (*browser-based*) utuh dengan antarmuka interaktif dan logika *backend* |
| **Target Fokus** | 1 masalah utama dan 1 segmen pelanggan utama di sektor ekonomi digital |
| **Periode Pengerjaan** | 7 Desember 2026 – 6 Januari 2027 (23.59 WIB) |
| **Status Karya Setelah Preliminary** | Dikunci (*code freeze*) pada 6 Januari 2027; hanya *pitch deck* yang ditambahkan untuk Final (17 Januari 2027) |
| **Aturan Data** | Wajib menggunakan data sintetis/*dummy* atau *open data* berlisensi (dilarang menampilkan data pribadi/transaksi nyata tanpa izin tertulis) |
| **Akses Deployment** | URL aktif (Vercel, Railway, Render, Cloud Run, dsb.) tanpa hambatan login atau disertai akun demo, aktif minimal hingga 19 Januari 2027 |

## 2. Masalah Utama & Target Pelanggan

- **Target Pelanggan Utama**: *Freelancer* dan pelaku UMKM jasa/agensi kreatif skala kecil (desain, pengembangan web, produksi konten, konsultan) yang menangani banyak proyek dan klien secara paralel.
- **Masalah Utama**: Siklus administrasi proyek hingga pembayaran (*quote-to-cash*) masih berjalan manual dan terfragmentasi. Dua hambatan utama yang saling berkaitan:
  1. **Data operasional tidak seragam dan rawan salah input**: Detail proyek, identitas klien, rincian RAB/termin, dan syarat pembayaran sering tersebar di berbagai berkas (PDF penawaran, kontrak, chat, atau catatan teks), sehingga proses pengisian data ke sistem sering tidak akurat, tidak lengkap, atau terjadi salah hitung.
  2. **Arus kas tersendat akibat pengelolaan penagihan manual**: Pelacakan *milestone*, pembuatan faktur (*invoice*), pencocokan mutasi pembayaran, dan pengiriman pengingat tagihan jatuh tempo memakan waktu produktif serta sering terlewat.

## 3. Konsep Solusi (Gabungan Pilihan #2 + #5)

Aplikasi web asisten operasional berbasis agen AI yang bertindak sebagai **mitra kerja administrasi & penagihan** bagi *freelancer* dan UMKM jasa. Sistem menggabungkan:

- **Inti dari Pilihan #2**: Otomatisasi siklus *invoicing*, rekonsiliasi pembayaran, dan tindak lanjut (*follow-up*) tagihan jatuh tempo.
- **Integrasi dari Pilihan #5**: Ekstraksi, pengisian data otomatis (*smart data entry*), dan validasi dokumen/anggaran (penawaran, kontrak, RAB, data klien) untuk memastikan seluruh data operasional yang masuk ke sistem akurat, konsisten, dan valid sebelum dipakai untuk menerbitkan faktur atau transaksi.

### 5 Fitur Utama

1. **Ekstraksi & Pengisian Data Terstruktur + Validasi (Adaptasi Pilihan #5)**
   - Pengguna mengunggah dokumen tidak terstruktur (PDF/teks kontrak, penawaran proyek, RAB, atau profil klien).
   - Agen mengekstrak kolom penting (nama & kontak klien, rincian *item* pekerjaan, jadwal termin/DP, subtotal, pajak/diskon, tanggal jatuh tempo), mengisi formulir database secara otomatis, lalu menjalankan pengecekan validasi (kelengkapan kolom wajib, konsistensi penjumlahan angka, dan kesesuaian terhadap pagu anggaran/kontrak).
   - Bidang yang hilang, tidak cocok, atau ambigu ditandai secara eksplisit agar dilengkapi/dikonfirmasi pengguna.
2. **Pembuatan *Invoice* & Tautan Pembayaran Otomatis (Pilihan #2)**
   - Agen memantau status *milestone*/termin proyek di database, menghasilkan dokumen PDF *invoice* yang rapi menggunakan data yang sudah tervalidasi, serta memanggil API *payment gateway* (*sandbox*, mis. Midtrans/Xendit) untuk membuat tautan pembayaran simulasi.
3. **Rekonsiliasi Pembayaran & Pemantauan Arus Kas (Pilihan #2)**
   - Agen mencocokkan catatan mutasi masuk (*dummy*/unggah CSV) dengan daftar faktur terbuka untuk mengidentifikasi pembayaran penuh, pembayaran parsial, selisih nominal, atau tagihan melewati jatuh tempo.
4. ***Follow-up* Penagihan Bertingkat Adaptif (Pilihan #2)**
   - Agen menyusun draf email/pesan pengingat berdasarkan lama keterlambatan (H-3 pengingat ramah, H+3 tindak lanjut formal, H+7 eskalasi) dengan melampirkan detail faktur dan tautan pembayaran yang sesuai.
5. **Panel *Agent Trace* & *Approval Gate* (*Human-in-the-Loop*)**
   - Antarmuka transparan yang menampilkan daftar *sub-task* yang direncanakan agen, log eksekusi *tool calling* (kueri DB, validasi, pemanggilan API) secara *real-time*, serta kotak persetujuan sebelum setiap aksi kritis dieksekusi permanen.

## 4. Pemetaan 4 Kriteria Teknis Agen AI

| Kriteria Guidebook (Hal. 6) | Implementasi pada Aplikasi Web |
| :--- | :--- |
| **1. *Beyond Text Generation*** | Agen tidak sekadar menjawab pertanyaan di kolom *chat*, tetapi memproses berkas, memvalidasi skema data, mengubah status database, menghasilkan berkas PDF, dan memicu API/*webhook* eksternal. |
| **2. *Tool Calling / Action Execution*** | Memanggil *tool* terprogram: parser & validator dokumen, kueri/tulis database (proyek, klien, faktur, mutasi), generator PDF *invoice*, API *payment gateway sandbox*, dan *webhook* pengiriman email/notifikasi (*sandbox*). |
| **3. *Reasoning & Task Decomposition*** | Menerima instruksi tingkat tinggi (contoh: *"Proses kontrak baru klien A, validasi data RAB-nya, lalu siapkan tagihan DP dan tindak lanjuti faktur bulan lalu yang jatuh tempo"*) lalu memecahnya menjadi *sub-tasks* berurutan dan adaptif sesuai hasil validasi. |
| **4. *Human-in-the-Loop* (*Approval Gate*)** | Agen wajib berhenti di titik persetujuan sebelum: (a) menyimpan data hasil ekstraksi yang memiliki peringatan validasi/anomali, (b) menerbitkan dan mengirim *invoice* final ke klien, (c) mengirim pesan *follow-up* eskalasi, dan (d) mengubah status pembukuan menjadi lunas atau menerapkan denda. |

## 5. Kebutuhan Validasi Data untuk UMKM / *Freelancer*

Untuk memastikan data yang dihasilkan akurat dan valid (nilai tambah utama dari penggabungan fitur #5 ke #2), sistem menerapkan lapisan validasi berikut:

| Entitas Data | Kolom Wajib yang Diisi & Diekstrak | Aturan Validasi Agen |
| :--- | :--- | :--- |
| **Profil UMKM / *Freelancer*** | Nama usaha/pribadi, email bisnis, nomor rekening (*dummy*), format nomor faktur, status pajak (opsional) | Format email & nomor rekening valid, penomoran faktur berurutan tanpa duplikasi |
| **Data Klien** | Nama PIC, nama entitas/perusahaan, email penagihan, alamat/kontak | Deteksi duplikasi klien di database, validasi format kontak sebelum pengiriman |
| **Proyek, RAB, & Termin** | Judul proyek, daftar *item* & harga satuan, total nilai kontrak, persentase/nominal termin (DP, progres, pelunasan), tanggal target | Total persentase termin harus tepat 100%, penjumlahan *item* cocok dengan total kontrak, tidak ada tanggal jatuh tempo di masa lalu saat pembuatan baru |
| **Faktur & Mutasi Pembayaran** | Nomor faktur, referensi proyek, nominal tagihan, status bayar, nominal & tanggal mutasi masuk | Pengecekan selisih nominal (bayar kurang/lebih), pencegahan faktur ganda untuk termin yang sama |

## 6. Checklist Kepatuhan Berkas & Penilaian

- **Proposal Teknis (PDF)**: Maksimal 10 halaman isi (+ 1 halaman daftar pustaka + maksimal 5 halaman lampiran berisi 3–6 *screenshot* aplikasi berjalan).
- **Poster Karya (PNG/JPG)**: Rasio 4:5 vertikal (min. 1080 × 1350 px) memuat arsitektur/fitur utama, visual UI, dan QR code menuju *preview* karya tanpa login.
- **Video Demonstrasi**: Durasi 90 detik – 3 menit (min. 720p), **satu *take* berkelanjutan** tanpa potongan yang menyembunyikan *error*, menampilkan alur *end-to-end* (ekstraksi & validasi data → *task decomposition* & *tool calling* → *approval gate* → eksekusi akhir).
- **Repositori Publik (GitHub/GitLab)**: Memuat `README.md` lengkap (project header, key feature, tech stack, system prerequisites, environment variables, getting started, usage example, demo credential, license & acknowledgments).
- **Kesiapan *Live Demo* Final (10 menit + 10 menit tanya jawab)**: Menyediakan tombol *1-click demo login* dan fitur *reset* data *dummy* agar alur uji mandiri juri maupun *live demo* berjalan stabil.

## 7. Keputusan Berikutnya yang Perlu Dilengkapi

- [ ] **Nama Aplikasi & Nama Tim**: `[Belum ditentukan]`
- [ ] **Pembagian Peran Tim (2–4 orang)**: `[Frontend / Backend / AI Agent / UI-UX & Proposal]`
- [ ] **Pilihan *Tech Stack***: `[Mis. Next.js / React, FastAPI / Node.js, PostgreSQL / Supabase, LLM API + Function Calling]`
- [ ] **Skenario Demo Utama (1 *Take*)**: `[Menentukan 1 kasus lengkap dari unggah dokumen kontrak dummy hingga rekonsiliasi & approval penagihan]`
