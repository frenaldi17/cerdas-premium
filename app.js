'use strict';
const $ = id => document.getElementById(id);
const KUNCI_SESI = 'CERDAS_PREMIUM_SESI';
const KUNCI_ENDPOINT = 'CERDAS_PREMIUM_ENDPOINT';
const KUNCI_AKTIVITAS = 'CERDAS_PREMIUM_AKTIVITAS';
const KUNCI_INGAT = 'CERDAS_PREMIUM_PENGINGAT';
const KUNCI_KELUAR = 'CERDAS_PREMIUM_KELUAR';
let generasiSesi = 0;
const URL_APPS_SCRIPT = (window.CERDAS_CONFIG && (window.CERDAS_CONFIG.endpoint || window.CERDAS_CONFIG.apiUrl)) || '';
const BULAN = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
const HARI = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
let sesi = null, bootstrap = null, halaman = 'beranda';
let jenisAbsen = 'masuk', posisi = null, fotoDataUrl = '', streamSelfie = null, streamScan = null;
let kelasData = null, kelasPilihan = '', kelasMode = 'datang', pilihanAnak = [];
/* V15: akses kelas guru. Tiap guru hanya bisa mengabsen anak kelasnya
   sendiri; Kepala Sekolah dan Admin Aplikasi semua kelas. Daftar ini
   hanya untuk tampilan — server (backend V8.19) memeriksa ulang tiap
   permintaan, jadi mengubah tampilan tidak bisa membuka kelas lain. */
const SEMUA_KELAS = ['Kelas Semangka', 'Kelas Ceri', 'Kelas Anggur'];
const KELAS_GURU = [
  ['resti maulinda', 'Kelas Semangka'], ['ai rina maryani', 'Kelas Semangka'],
  ['tenti sri juwita', 'Kelas Ceri'], ['rania nataesa', 'Kelas Ceri'],
  ['nina sri mulyaningsih', 'Kelas Anggur'], ['niswa shopa', 'Kelas Anggur']
];
function kelasAksesSaya() {
  const idn = (sesi && sesi.identitas) || {};
  if (Array.isArray(idn.kelasAkses) && idn.kelasAkses.length)
    return SEMUA_KELAS.filter(k => idn.kelasAkses.indexOf(k) >= 0);
  if (idn.adminAplikasi) return SEMUA_KELAS.slice();
  if (String(idn.jabatan || '').toLowerCase().indexOf('kepala') >= 0) return SEMUA_KELAS.slice();
  const nama = String(idn.nama || '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ');
  const cocok = KELAS_GURU.find(([kunci]) => nama.indexOf(kunci) >= 0);
  return cocok ? [cocok[1]] : [];
}
let arsipRows = [], spesimenCache = '', muridRows = [], guruRows = [], staffOptions = [];
let editMuridId = '', editGuruId = '', rekapGuruData = null, rekapMuridData = null;
let scanTerakhir = { kode: '', waktu: 0 }, chatSibuk = false;

function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, c =>
    ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}
/* Pengaturan sesi aman dibaca walau sesi sedang kosong (mis. preview
   surat digambar sebelum sesi pulih / sesudah sesi berakhir di tengah
   jalan). Tanpa ini: Cannot read properties of null (reading 'settings'). */
function pengaturanSesi() { return (sesi && sesi.settings) || {}; }
function endpoint() { return URL_APPS_SCRIPT || localStorage.getItem(KUNCI_ENDPOINT) || ''; }
async function api(aksi, data = {}, pakaiToken = true) {
  const url = endpoint();
  if (!url) throw new Error('Alamat sambungan belum diatur.');
  const body = { aksi, data };
  if (pakaiToken && sesi) body.token = sesi.token;
  let r;
  const kontrol = new AbortController();
  const batas = setTimeout(() => kontrol.abort(), 90000);
  try {
    r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body), redirect: 'follow', signal: kontrol.signal });
  } catch (e) {
    throw new Error(e && e.name === 'AbortError'
      ? 'Server CERDAS terlalu lama menjawab. Periksa internet lalu coba lagi.'
      : 'Tidak bisa menghubungi server CERDAS. Periksa internet lalu coba lagi.');
  } finally { clearTimeout(batas); }
  const j = await r.json().catch(() => null);
  if (!j) throw new Error('Jawaban server tidak terbaca. Coba lagi ya.');
  if (!j.ok) throw new Error(j.pesan || 'Permintaan ditolak server.');
  return j.data;
}
function pesan(id, teks, ok) {
  const el = $(id); if (!el) return;
  /* Pesan teknis (mis. Cannot read properties of null) jangan pernah
     tampil ke guru; ganti bahasa yang bisa ditindaklanjuti. */
  if (!ok && teks && /cannot read|typeerror|referenceerror|is not defined|is not a function|failed to fetch|networkerror|unexpected token/i.test(String(teks))) {
    teks = 'Ada gangguan sebentar. Coba lagi ya, kalau masih muncul keluar lalu masuk kembali.';
  }
  el.textContent = teks || '';
  el.className = 'msg' + (teks ? ' tampil ' + (ok ? 'ok' : 'salah') : '');
}


/* ===== Skeleton loading berkilau (tampilan saja) =====
   Bayangan kartu/daftar berkilau emas selama data asli dimuat dari
   server. Hanya tampil bila wadahnya masih kosong: data yang sudah
   tampil (cache Beranda / daftar lama) TIDAK diganti skeleton, jadi
   anti-freeze tetap jalan dan layar tidak berkedip saat Segarkan. */
function skeletonKartu(n) {
  return Array.from({ length: n || 6 }, () =>
    '<div class="kartu-stat skeleton-kartu" aria-hidden="true">' +
    '<span class="skeleton-baris skeleton-angka"></span>' +
    '<span class="skeleton-baris skeleton-label"></span></div>').join('');
}
function skeletonDaftar(n) {
  return '<div class="skeleton-daftar" aria-hidden="true">' +
    Array.from({ length: n || 5 }, () =>
      '<div class="skeleton-baris-panjang"><span class="skeleton-bulat"></span>' +
      '<span class="skeleton-teks"><span class="skeleton-baris skeleton-nama"></span>' +
      '<span class="skeleton-baris skeleton-kecil"></span></span></div>').join('') + '</div>';
}
function tampilSkeleton(id, html) {
  const el = $(id); if (!el) return;
  if (!el.innerHTML.trim() || el.querySelector('.skeleton-daftar,.skeleton-kartu'))
    el.innerHTML = html;
}

/* ===== Efek premium (tampilan saja, tidak menyentuh data/aturan) =====
   1) Ripple + membal + glow emas tombol utama & kartu portal.
   2) Transisi halaman meluncur halus + kartu masuk berurutan.
   3) Centang sukses hanya sesudah server menyatakan berhasil. */
const SELEKTOR_EFEK_TOMBOL = '.btn-masuk-pembuka,.btn-lanjut,.btn-dengarkan,.btn,.utama,.sekunder,' +
  '.keluar-atas,#menuPortal button,.grid-portal button,.subnav button,.pilih-jenis button,' +
  '.pilih-kelas,.melayang,.btn-kembali-awal,.btn-kembali-pembuka,.server-sekolah,button.panduan-kartu,.panduan-kembali,.btn-jepret,.btn-batal-kamera,#btnWaOrangTua';
document.addEventListener('pointerdown', e => {
  const t = e.target.closest ? e.target.closest(SELEKTOR_EFEK_TOMBOL) : null;
  if (!t || t.disabled || t.classList.contains('tersembunyi')) return;
  t.classList.remove('efek-tekan'); void t.offsetWidth; t.classList.add('efek-tekan');
  setTimeout(() => t.classList.remove('efek-tekan'), 560);
  const r = t.getBoundingClientRect();
  const d = Math.max(r.width, r.height) * 2.2;
  const riak = document.createElement('span');
  riak.className = 'riak-efek';
  riak.style.width = riak.style.height = d + 'px';
  riak.style.left = ((e.clientX || r.left + r.width / 2) - r.left - d / 2) + 'px';
  riak.style.top = ((e.clientY || r.top + r.height / 2) - r.top - d / 2) + 'px';
  t.appendChild(riak);
  setTimeout(() => riak.remove(), 680);
}, { passive: true });

function transisiMasuk(el, arah) {
  if (!el) return;
  el.classList.remove('transisi-masuk', 'transisi-mundur');
  void el.offsetWidth;
  el.classList.add(arah === 'mundur' ? 'transisi-mundur' : 'transisi-masuk');
  setTimeout(() => el.classList.remove('transisi-masuk', 'transisi-mundur'), 620);
  /* Anti-freeze: hanya kartu yang terlihat, maks 12, SATU reflow untuk
     semua (dulu void offsetWidth per kartu di seluruh aplikasi). */
  const kartu = [...el.querySelectorAll(
    ':scope .panel,:scope .card,:scope .kartu-stat,:scope .grid-portal button,:scope .pembuka-kartu,:scope .server-sekolah')]
    .filter(k => !k.classList.contains('tersembunyi') && k.offsetParent !== null).slice(0, 12);
  kartu.forEach((k, i) => {
    k.style.setProperty('--urutan', Math.min(i, 8));
    k.classList.remove('kartu-masuk');
  });
  void el.offsetWidth;
  kartu.forEach(k => k.classList.add('kartu-masuk'));
  setTimeout(() => kartu.forEach(k => k.classList.remove('kartu-masuk')), 900);
}

let suksesTimer = null;
document.addEventListener('DOMContentLoaded', () => {
  const b = $('btnSuksesTutup'); if (b) b.onclick = tutupSukses;
  const ov = $('suksesOverlay'); if (ov) ov.addEventListener('click', e => { if (e.target === ov) tutupSukses(); });
});
if (document.readyState !== 'loading') {
  const b = $('btnSuksesTutup'); if (b) b.onclick = tutupSukses;
}
function semburKonfeti() {
  const wadah = $('konfetiWadah'); if (!wadah) return;
  wadah.innerHTML = '';
  const warna = ['#f2b705','#ffe38a','#0b6e63','#2fa38f','#fff3c4','#e3b94e'];
  for (let i = 0; i < 70; i++) {
    const k = document.createElement('i');
    const bintang = i % 4 === 0;
    if (bintang) {
      k.textContent = '★';
      k.style.color = warna[i % warna.length];
      k.style.fontSize = (12 + Math.random() * 14) + 'px';
      k.style.fontStyle = 'normal'; k.style.lineHeight = '1';
    } else {
      const ukuran = 6 + Math.random() * 7;
      k.style.width = ukuran + 'px';
      k.style.height = (i % 3 === 0 ? ukuran : ukuran * 0.45) + 'px';
      k.style.background = warna[i % warna.length];
      k.style.borderRadius = i % 3 === 0 ? '50%' : '2px';
    }
    k.style.left = (Math.random() * 100) + '%';
    k.style.setProperty('--geser', Math.round((Math.random() - 0.5) * 260) + 'px');
    k.style.setProperty('--putar', Math.round(360 + Math.random() * 540) + 'deg');
    k.style.setProperty('--dur', (2 + Math.random() * 1.3).toFixed(2) + 's');
    k.style.setProperty('--tunda', (Math.random() * 0.45).toFixed(2) + 's');
    wadah.appendChild(k);
  }
}
function tampilSukses(judul, detail, tanpaBlok, konfeti) {
  const ov = $('suksesOverlay'); if (!ov) return;
  if (konfeti) semburKonfeti();
  else { const w = $('konfetiWadah'); if (w) w.innerHTML = ''; }
  $('suksesJudul').textContent = judul;
  $('suksesDetail').textContent = detail || '';
  ov.classList.toggle('tanpa-blok', !!tanpaBlok);
  ov.classList.remove('tersembunyi', 'sukses-jalan');
  void ov.offsetWidth;
  ov.classList.add('sukses-jalan');
  clearTimeout(suksesTimer);
  suksesTimer = setTimeout(tutupSukses, tanpaBlok ? 1900 : 3200);
}
function tutupSukses() {
  const ov = $('suksesOverlay'); if (!ov) return;
  ov.classList.add('tersembunyi'); ov.classList.remove('sukses-jalan');
  const w = $('konfetiWadah'); if (w) w.innerHTML = '';
}

/* Loading sesudah PIN: pop-up tampil seketika klik Masuk (sebelum
   request ke server), animasinya transform/opacity saja jadi tetap
   bergerak selama server memeriksa PIN, layar tidak freeze. Hilang
   sesudah server selesai DAN Beranda tergambar; data dashboard baru
   menyusul seperti anti-freeze. Minimal tampil 850ms supaya tidak
   berkedip kalau server menjawab sangat cepat. */
let loadingPinMulai = 0, loadingPinTimer = null;
function tampilLoadingPin() {
  const ov = $('loadingPinOverlay'); if (!ov) return;
  clearTimeout(loadingPinTimer);
  loadingPinMulai = Date.now();
  ov.classList.remove('tersembunyi', 'menghilang');
}
function sembunyiLoadingPin(segera) {
  const ov = $('loadingPinOverlay'); if (!ov || ov.classList.contains('tersembunyi')) return;
  clearTimeout(loadingPinTimer);
  const sisa = segera ? 0 : Math.max(0, 850 - (Date.now() - loadingPinMulai));
  loadingPinTimer = setTimeout(() => {
    ov.classList.add('menghilang');
    setTimeout(() => { ov.classList.add('tersembunyi'); ov.classList.remove('menghilang'); }, 300);
  }, sisa);
}

const FMT_JAM = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit',
  minute: '2-digit', second: '2-digit', hour12: false });
const FMT_TANGGAL = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long',
  day: 'numeric', month: 'long', year: 'numeric' });
const FMT_TAHUN = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric' });
function jamWib(d = new Date()) { return FMT_JAM.format(d).replace(/\./g, ':'); }
function tanggalWib(d = new Date()) { return FMT_TANGGAL.format(d); }
function jamWibAngka() { return Number(jamWib().slice(0, 2)); }
function modeWaktu(j) {
  if (j >= 4 && j < 10) return 'pagi';
  if (j >= 10 && j < 15) return 'siang';
  if (j >= 15 && j < 18) return 'sore';
  return 'malam';
}
function sapaanJam() {
  const m = modeWaktu(jamWibAngka());
  if (m === 'pagi') return '☀️ Selamat pagi, Bu Guru!';
  if (m === 'siang') return '🌤️ Selamat siang, Bu Guru!';
  if (m === 'sore') return '🌇 Selamat sore, Bu Guru!';
  return '🌙 Selamat malam, Bu Guru!';
}

/* Suara sapaan tiap user: file MP3 suara perempuan Indonesia pilihan E
   yang sama dengan halaman awal (bukan TTS bawaan HP). Hanya dipanggil
   dari login PIN yang baru berhasil, sekali per login. */
let sapaanSudahBunyi=false, audioSapaan=null;
const FILE_SAPAAN=[
  ['ai siti rohayati','ai-siti-rohayati'],
  ['nina sri mulyaningsih','nina-sri-mulyaningsih'],
  ['resti maulinda','resti-maulinda'],
  ['rania nataesa nurassyfa','rania-nataesa-nurassyfa'],
  ['tenti sri juwita henda','tenti-sri-juwita-henda'],
  ['niswa shopa riyani','niswa-shopa-riyani'],
  ['ai rina maryani','ai-rina-maryani']
];
function slugSapaanUser(){
  if(!sesi||!sesi.identitas)return '';
  if(sesi.identitas.adminAplikasi)return 'admin-aplikasi';
  const nama=String(sesi.identitas.nama||'').toLowerCase().replace(/[^a-z ]/g,' ').replace(/\s+/g,' ');
  const cocok=FILE_SAPAAN.find(([k])=>nama.indexOf(k)>=0);
  return cocok?cocok[1]:'';
}
function bunyikanSapaanUser(){
  if(sapaanSudahBunyi||!sesi)return;
  const slug=slugSapaanUser();
  if(!slug)return; /* user baru di luar roster: diam, jangan TTS jelek */
  sapaanSudahBunyi=true;
  const j=jamWibAngka();
  const waktu=modeWaktu(j);
  try{
    if(audioSapaan){audioSapaan.pause();audioSapaan.currentTime=0;}
    audioSapaan=new Audio('sapaan/'+slug+'-'+waktu+'.mp3?v=20261229-sapaan-sore-malam');
    audioSapaan.play().catch(()=>{});
  }catch(e){}
}
function hentikanSapaanUser(){
  try{if(audioSapaan){audioSapaan.pause();audioSapaan.currentTime=0;}}catch(e){}
}
/* Satu request liburList dipakai bersama kalender + sinkron APK.
   Dulu dua request Apps Script jalan bareng sesudah login. */
let liburJanji = null;
function ambilLiburList() {
  if (!liburJanji) liburJanji = api('liburList', {}).catch(e => { liburJanji = null; throw e; });
  return liburJanji;
}
async function sinkronHariLiburApk(){
  try{
    const rows=await ambilLiburList();
    const tanggal=(rows||[]).map(r=>r.tanggal).filter(Boolean).join(',');
    if(window.CerdasAndroid&&CerdasAndroid.simpanHariLibur)CerdasAndroid.simpanHariLibur(tanggal);
  }catch(e){/* backend lama: APK tetap pakai tanggal merah bawaan */}
}


/* Langit halaman awal suara AI: pagi matahari terbit, siang matahari
   tinggi, sore matahari terbenam, malam bulan + bintang jatuh.
   Otomatis mengikuti jam WIB, tanpa tombol. */
let modeLangitAktif = '';
function terapkanLangit() {
  const awal = $('awal'); if (!awal) return;
  const m = modeWaktu(jamWibAngka());
  if (m === modeLangitAktif) return;
  modeLangitAktif = m;
  awal.classList.remove('langit-pagi','langit-siang','langit-sore','langit-malam');
  awal.classList.add('langit-' + m);
  const salam = { pagi:'☀️ Selamat pagi, Bu Guru', siang:'🌤️ Selamat siang, Bu Guru',
    sore:'🌇 Selamat sore, Bu Guru', malam:'🌙 Selamat malam, Bu Guru' }[m];
  if ($('splashSapaan')) $('splashSapaan').textContent = salam;
  const wadah = awal.querySelector('.langit-bintang');
  if (wadah && !wadah.children.length) {
    for (let i = 0; i < 42; i++) {
      const b = document.createElement('i');
      const uk = 2 + Math.random() * 2.5;
      b.style.cssText = 'left:' + (Math.random()*100) + '%;top:' + (Math.random()*62) +
        '%;width:' + uk + 'px;height:' + uk + 'px;animation-delay:' + (Math.random()*2.4) + 's';
      wadah.appendChild(b);
    }
  }
  if (m === 'malam') setTimeout(bintangJatuh, 600);
}
function bintangJatuh() {
  const awal = $('awal');
  if (!awal || awal.classList.contains('tersembunyi') || document.hidden) return;
  if (modeLangitAktif !== 'malam') return;
  const langit = awal.querySelector('.langit'); if (!langit) return;
  const s = document.createElement('span');
  s.className = 'langit-jatuh';
  s.style.left = (55 + Math.random() * 40) + '%';
  s.style.top = (4 + Math.random() * 26) + '%';
  langit.appendChild(s);
  setTimeout(() => s.remove(), 1300);
}
setInterval(bintangJatuh, 2600);

function perbaruiJam() {
  if (document.hidden) return;
  const t = tanggalWib(), j = jamWib() + ' WIB';
  /* Tahun footer otomatis tahun berjalan (WIB); minimal 2027 atas
     permintaan Feby 29 Des 2026, sesudah itu berganti sendiri tiap tahun. */
  const tahunWib = Number(FMT_TAHUN.format(new Date()));
  if ($('tahunFooter')) $('tahunFooter').textContent = String(Math.max(2027, tahunWib));
  ['splashTanggal','loginTanggal','sampingTanggal'].forEach(id => { if ($(id)) $(id).textContent = t; });
  ['splashJam','loginJam','sampingJam'].forEach(id => { if ($(id)) $(id).textContent = j; });
  document.querySelectorAll('[data-sapaan]').forEach(el => el.textContent = sapaanJam());
  terapkanLangit();
}
setInterval(perbaruiJam, 1000); perbaruiJam();
function hariIni() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
}
function bulanIni() { return hariIni().slice(0, 7); }
function tanggalIndo(iso) {
  const p = String(iso || '').split('-');
  return p.length === 3 ? Number(p[2]) + ' ' + BULAN[Number(p[1]) - 1] + ' ' + p[0] : String(iso || '');
}
function sentuhAktivitas() { sessionStorage.setItem(KUNCI_AKTIVITAS, String(Date.now())); }
['click','keydown','touchstart'].forEach(ev =>
  document.addEventListener(ev, () => { if (sesi) sentuhAktivitas(); }, { passive: true }));

/* ===== Halaman awal + suara ===== */
function tampilkanAwal(arah) {
  const awal = $('awal');
  awal.classList.remove('tersembunyi', 'animasi-awal');
  void awal.offsetWidth; /* paksa animasi mulai ulang tiap tampil */
  awal.classList.add('animasi-awal');
  transisiMasuk(awal, arah);
}
let suaraSudah = false;
function mainkanSuara() {
  if (suaraSudah || $('awal').classList.contains('tersembunyi')) return;
  const a = $('audioSelamatDatang');
  a.play().then(() => {
    suaraSudah = true;
    if ($('awal').classList.contains('tersembunyi')) { a.pause(); a.currentTime = 0; }
  }).catch(() => {});
}
/* ===== Server Pusat -> layar pembuka -> halaman awal suara AI =====
   Server Pusat halaman paling awal (list sekolah, sekarang baru
   TK BKOW Purwaasih). Kembali di layar pembuka balik Server Pusat,
   Kembali di halaman awal suara AI balik layar pembuka. Alur
   Keluar/refresh/idle tidak berubah. */
function tampilServerPusat(arah) {
  $('pembuka').classList.add('tersembunyi');
  $('awal').classList.add('tersembunyi');
  const sp = $('serverPusat');
  sp.classList.remove('tersembunyi');
  transisiMasuk(sp, arah || 'mundur');
}
function tampilPembuka(arah) {
  $('serverPusat').classList.add('tersembunyi');
  $('awal').classList.add('tersembunyi');
  const pb = $('pembuka');
  pb.classList.remove('tersembunyi');
  transisiMasuk(pb, arah || 'maju');
}
$('sekolahPurwaasih').onclick = () => tampilPembuka('maju');
$('btnKembaliPembuka').onclick = () => tampilServerPusat('mundur');
$('btnKembaliAwal').onclick = () => {
  $('audioSelamatDatang').pause();
  tampilPembuka('mundur');
};
$('btnMasukPembuka').onclick = () => {
  $('pembuka').classList.add('tersembunyi');
  tampilkanAwal('maju');
  suaraSudah = false; perbaruiJam(); mainkanSuara();
};
$('btnDengarkan').onclick = () => { suaraSudah = false; mainkanSuara(); };
$('awal').addEventListener('pointerdown', e => {
  if (e.target.id !== 'btnDengarkan' && e.target.id !== 'btnLanjut' && e.target.id !== 'btnKembaliAwal') mainkanSuara();
});
window.addEventListener('load', () => setTimeout(mainkanSuara, 500));
$('btnLanjut').onclick = () => {
  $('audioSelamatDatang').pause();
  $('awal').classList.add('tersembunyi');
  $('login').classList.remove('tersembunyi');
  transisiMasuk($('login'), 'maju');
  perbaruiJam();
};
$('btnEndpoint').onclick = () => {
  const baru = prompt('Tempel alamat deployment Apps Script CERDAS (…/exec):', endpoint());
  if (baru) { localStorage.setItem(KUNCI_ENDPOINT, baru.trim()); muatBootstrap(); }
};

async function muatBootstrap() {
  try {
    bootstrap = await api('bootstrap', {}, false);
    const staff = bootstrap.staff || [];
    staffOptions = staff.filter(p => p.id !== '__ADMIN__');
    $('pilihanNama').innerHTML = '<option value="">— Pilih nama —</option>' + staff.map(p =>
      '<option value="' + esc(p.id) + '">' + esc(p.nama) +
      (p.jabatan ? ' (' + esc(p.jabatan) + ')' : '') + '</option>').join('');
    const opts = '<option value="">— Pilih nama —</option>' + staffOptions.map(p =>
      '<option value="' + esc(p.id) + '">' + esc(p.nama) + '</option>').join('');
    ['korNama','catatNama'].forEach(id => $(id).innerHTML = opts);
    pesan('loginPesan', '', true);
  } catch (e) { pesan('loginPesan', e.message, false); }
}
$('btnLogin').onclick = async () => {
  if ($('btnLogin').disabled) return;
  const id = $('pilihanNama').value, pin = $('pin').value.trim();
  if (!id || !pin) return pesan('loginPesan', 'Pilih nama dan isi PIN dulu ya.', false);
  $('btnLogin').disabled = true; $('btnLogin').textContent = 'Memeriksa PIN…';
  tampilLoadingPin();
  try {
    const hasil = await api('login', { id, pin }, false);
    sesi = { token: hasil.token, identitas: hasil.identitas, settings: hasil.settings };
    generasiSesi++;
    sessionStorage.removeItem(KUNCI_KELUAR);
    sessionStorage.setItem(KUNCI_SESI, JSON.stringify(sesi));
    sessionStorage.setItem('CERDAS_PREMIUM_HALAMAN', 'beranda');
    $('pin').value = '';
    sentuhAktivitas();
    masukAplikasi(true);
    /* Beranda sudah tergambar di belakang pop-up (data menyusul);
       pop-up hilang sesudah paint berikutnya. */
    requestAnimationFrame(() => requestAnimationFrame(() => sembunyiLoadingPin(false)));
  } catch (e) { sembunyiLoadingPin(true); pesan('loginPesan', e.message, false); }
  $('btnLogin').disabled = false; $('btnLogin').textContent = '🔐 Masuk';
};
$('pin').addEventListener('keydown', e => { if (e.key === 'Enter') $('btnLogin').click(); });

function masukAplikasi(dariLoginBaru) {
  $('serverPusat').classList.add('tersembunyi');
  $('pembuka').classList.add('tersembunyi');
  $('awal').classList.add('tersembunyi');
  $('login').classList.add('tersembunyi');
  $('aplikasi').classList.remove('tersembunyi');
  /* Menu samping meluncur membal + ikon menu membal satu-satu,
     hanya pas masuk aplikasi (refresh tetap menu, tanpa login lagi). */
  const appEl = $('aplikasi');
  appEl.classList.remove('aplikasi-tampil'); void appEl.offsetWidth;
  appEl.classList.add('aplikasi-tampil');
  setTimeout(() => appEl.classList.remove('aplikasi-tampil'), 1600);
  ['btnPanduan','btnAsisten'].forEach(id => $(id).classList.remove('tersembunyi'));
  const nama = sesi.identitas.nama;
  $('sapaan').textContent = nama + (sesi.identitas.jabatan ? ' · ' + sesi.identitas.jabatan : '');
  const peran = sesi.identitas.peran || {};
  document.querySelectorAll('#menuPortal button').forEach(b => {
    const p = b.dataset.portal;
    b.classList.toggle('tersembunyi',
      (p === 'arsip' && !peran.arsip) || (p === 'admin' && !peran.admin) ||
      (p === 'guru' && !peran.guru) || (p === 'kelas' && !peran.kelas));
  });
  document.querySelectorAll('[data-buka]').forEach(b => {
    const p = b.dataset.buka;
    b.classList.toggle('tersembunyi',
      (p === 'arsip' && !peran.arsip) || (p === 'admin' && !peran.admin) ||
      (p === 'guru' && !peran.guru) || (p === 'kelas' && !peran.kelas));
  });
  if (sesi.identitas.foto) {
    $('fotoResmiSaya').src = sesi.identitas.foto;
    $('fotoResmiSaya').classList.remove('tersembunyi');
  }
  const tersimpan = sessionStorage.getItem('CERDAS_PREMIUM_HALAMAN') || 'beranda';
  bukaPortal(tersimpan, true);
  if (dariLoginBaru) transisiMasuk($('halaman-' + halaman), 'maju');
  /* Anti-freeze: pengingat, sinkron libur APK, dan suara sapaan
     menyusul sesudah Beranda tergambar, tidak berebut detik login. */
  const gen = generasiSesi;
  setTimeout(() => {
    if (!sesi || gen !== generasiSesi) return;
    mulaiPengingat();
    sinkronHariLiburApk();
    if (dariLoginBaru) bunyikanSapaanUser();
  }, 900);
  setTimeout(() => {
    if (!sesi || gen !== generasiSesi) return;
    cekPengajuanMasuk();
  }, 1700);
}
function keluar() {
  // UI pindah ke halaman awal PALING DULU, sebelum bersih-bersih apa pun.
  // Kalau ada cleanup yang error atau server lambat, pengguna tetap
  // sudah keluar. Bendera KUNCI_KELUAR membuat refresh sesudah Keluar
  // tetap di halaman awal dan sesi tidak dipulihkan diam-diam.
  const tokenLama = sesi && sesi.token;
  generasiSesi++;
  sesi = null;
  try {
    sessionStorage.setItem(KUNCI_KELUAR, '1');
    sessionStorage.removeItem(KUNCI_SESI);
    sessionStorage.removeItem(KUNCI_AKTIVITAS);
    sessionStorage.removeItem('CERDAS_PREMIUM_HALAMAN');
    sessionStorage.removeItem('CERDAS_DASH_CACHE');
  } catch (e) {}
  clearTimeout(loadingPinTimer);
  ['serverPusat','pembuka','aplikasi','login','btnPanduan','btnAsisten','kotakPanduan','kotakAsisten',
   'kotakLonceng','layarSelfie','layarScan','loadingPinOverlay','popupPengajuan','kirimPengajuanOverlay'].forEach(id => {
    const el = $(id); if (el) el.classList.add('tersembunyi');
  });
  document.body.classList.remove('kamera-terbuka');
  daftarPengajuanMenunggu = [];
  perbaruiBadgePengajuan(0);
  tutupSukses();
  try { berhentiQuotes(); } catch (e) {}
  tampilkanAwal('mundur');
  // Bersih-bersih sesudah UI pindah, semuanya dijaga try/catch.
  try {
    spesimenCache = ''; spesimenNotulisCache = {}; kelasData = null; kelasPilihan = '';
    fotoDataUrl = ''; fotoMentah = null; posisi = null;
    arsipRows = []; muridRows = []; guruRows = []; pilihanAnak = [];
    rekapGuruData = null; rekapMuridData = null; chatSibuk = false;
    profilData = null; profilTargetId = '';
    $('fotoSelfie').removeAttribute('src');
    $('fotoSelfie').classList.add('tersembunyi');
    $('chatIsi').innerHTML = ''; $('chatInput').value = '';
    $('pin').value = '';
    pesan('absenPesan', '', true); pesan('pesan', '', true); pesan('loginPesan', '', true);
  } catch (e) {}
  try { berhentiKamera(); } catch (e) {}
  try { berhentiScan(); } catch (e) {}
  suaraSudah = false; sapaanSudahBunyi=false; hentikanSapaanUser(); perbaruiJam(); mainkanSuara();
  if (tokenLama && endpoint()) {
    fetch(endpoint(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ aksi: 'logout', data: {}, token: tokenLama }),
      redirect: 'follow', keepalive: true }).catch(() => {});
  }
}
window.__cerdasKeluar = keluar;

function bukaPortal(nama, tanpaTransisi) {
  if (!sesi) { $('aplikasi').classList.add('tersembunyi'); $('serverPusat').classList.add('tersembunyi'); $('pembuka').classList.add('tersembunyi'); tampilkanAwal('mundur'); return; }
  const urutanPortal = ['beranda','guru','kelas','arsip','admin','profil'];
  const arahPortal = urutanPortal.indexOf(nama) < urutanPortal.indexOf(halaman) ? 'mundur' : 'maju';
  const portalBerubah = nama !== halaman;
  const peran = (sesi && sesi.identitas.peran) || {};
  if ((nama === 'arsip' && !peran.arsip) || (nama === 'admin' && !peran.admin) ||
      (nama === 'guru' && !peran.guru) || (nama === 'kelas' && !peran.kelas)) nama = 'beranda';
  halaman = nama;
  sessionStorage.setItem('CERDAS_PREMIUM_HALAMAN', nama);
  ['beranda','guru','kelas','arsip','admin','profil'].forEach(p =>
    $('halaman-' + p).classList.toggle('tersembunyi', p !== nama));
  /* V4: tepat SATU tab aktif sesuai panel yang tampil. Semua tab
     dimatikan dulu, baru tab panel ini dinyalakan; fokus sisa
     ketukan tab lama dilepas biar tidak kelihatan nyala dobel. */
  document.querySelectorAll('#menuPortal button').forEach(b => {
    const aktif = b.dataset.portal === nama;
    b.classList.toggle('aktif', aktif);
    if (aktif) b.setAttribute('aria-current', 'page');
    else { b.removeAttribute('aria-current'); if (document.activeElement === b) b.blur(); }
  });
  $('judulHalaman').textContent = { beranda: 'Beranda', guru: 'Portal Guru', kelas: 'Portal Kelas',
    arsip: 'Manajemen Arsip', admin: 'Portal Admin', profil: 'Profil' }[nama];
  pesan('pesan', '', true);
  ['kotakPanduan','kotakAsisten','kotakLonceng'].forEach(id => $(id).classList.add('tersembunyi'));
  if (nama !== 'guru') pesan('absenPesan', '', true);
  if (nama !== 'kelas') berhentiScan();
  if (nama === 'beranda') muatDashboard();
  if (nama === 'guru') { perbaruiHintAbsen(); perbaruiStatusKirim(); }
  if (nama === 'kelas') muatKelas();
  if (nama === 'arsip') muatArsip();
  if (nama === 'admin') muatAdmin();
  if (nama === 'profil') muatProfil();
  if (!tanpaTransisi && portalBerubah) transisiMasuk($('halaman-' + nama), arahPortal);
  window.scrollTo(0, 0);
}
document.querySelectorAll('#menuPortal button').forEach(b => b.onclick = () => bukaPortal(b.dataset.portal));
document.querySelectorAll('[data-buka]').forEach(b => b.onclick = () => bukaPortal(b.dataset.buka));

/* Kartu portal Beranda miring 3D mengikuti jari/mouse, kilau emas
   mengikuti sentuhan; klik tetap masuk portal + Ripple Membal. */
document.querySelectorAll('.grid-portal button').forEach(kartu => {
  const miring = e => {
    const r = kartu.getBoundingClientRect();
    const px = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const py = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    kartu.style.setProperty('--mx', (px * 100) + '%');
    kartu.style.setProperty('--my', (py * 100) + '%');
    kartu.style.transform = 'rotateX(' + ((0.5 - py) * 14) + 'deg) rotateY(' +
      ((px - 0.5) * 16) + 'deg) translateY(-5px) scale(1.03)';
    kartu.style.boxShadow = '0 26px 44px rgba(6,63,58,.3)';
    kartu.classList.add('miring');
  };
  const lurus = () => {
    kartu.style.transform = ''; kartu.style.boxShadow = '';
    kartu.classList.remove('miring');
  };
  kartu.addEventListener('pointermove', miring);
  kartu.addEventListener('pointerdown', miring);
  kartu.addEventListener('pointerleave', lurus);
  kartu.addEventListener('pointerup', () => setTimeout(lurus, 180));
  kartu.addEventListener('pointercancel', lurus);
});

/* Partikel bintang emas beterbangan dari titik sentuh/klik kartu
   portal, berbarengan Ripple Membal + miring 3D. Tampilan saja. */
document.querySelectorAll('.grid-portal button').forEach(kartu => {
  kartu.addEventListener('pointerdown', e => {
    if (kartu.classList.contains('tersembunyi')) return;
    const x = e.clientX || innerWidth / 2, y = e.clientY || innerHeight / 2;
    for (let i = 0; i < 14; i++) {
      const b = document.createElement('span');
      b.className = 'partikel-bintang'; b.textContent = '★';
      b.style.left = x + 'px'; b.style.top = y + 'px';
      b.style.fontSize = (10 + Math.random() * 13) + 'px';
      if (i % 3 === 0) b.style.color = '#ffe38a';
      document.body.appendChild(b);
      const sudut = (Math.PI * 2 * i) / 14 + Math.random() * 0.5;
      const jarak = 55 + Math.random() * 85;
      const dx = Math.round(Math.cos(sudut) * jarak);
      const dy = Math.round(Math.sin(sudut) * jarak - 34);
      const anim = b.animate([
        { transform: 'translate(-50%,-50%) scale(.4) rotate(0deg)', opacity: 1 },
        { transform: 'translate(calc(-50% + ' + dx + 'px),calc(-50% + ' + dy +
            'px)) scale(1.15) rotate(' + Math.round(120 + Math.random() * 240) + 'deg)',
          opacity: 0 }
      ], { duration: 650 + Math.random() * 320, easing: 'cubic-bezier(.17,.84,.44,1)' });
      anim.onfinish = () => b.remove();
      setTimeout(() => b.remove(), 1200);
    }
  }, { passive: true });
});

/* Segarkan: ikon ↻ berputar selama data dimuat ulang dari server,
   tanpa logout dan tanpa PIN lagi. Tampilan saja. */
let segarkanTimer = null;
$('btnSegarkan').onclick = () => {
  const btn = $('btnSegarkan');
  btn.classList.remove('berputar'); void btn.offsetWidth;
  btn.classList.add('berputar');
  clearTimeout(segarkanTimer);
  segarkanTimer = setTimeout(() => btn.classList.remove('berputar'), 1700);
  bukaPortal(halaman);
};
$('btnMenuPortal').onclick = () => bukaPortal('beranda');

function subnav(attr, panelAttr, cb) {
  const panelNama = 'data-' + attr + '-panel';
  document.querySelectorAll('[data-' + attr + ']').forEach(b => b.onclick = () => {
    document.querySelectorAll('[data-' + attr + ']').forEach(x =>
      x.classList.toggle('aktif', x === b));
    document.querySelectorAll('[' + panelNama + ']').forEach(p =>
      p.classList.toggle('tersembunyi', p.dataset[panelAttr] !== b.dataset[attr]));
    const panelAktif = document.querySelector(
      '[' + panelNama + '="' + b.dataset[attr] + '"]');
    if (panelAktif) transisiMasuk(panelAktif, 'maju');
    if (cb) cb(b.dataset[attr]);
  });
}
subnav('guru', 'guruPanel', p => {
  if (p === 'riwayat') muatRiwayat();
  if (p === 'pengajuan') muatPengajuanSaya();
});
subnav('arsip', 'arsipPanel', p => {
  if (p === 'keluar') gambarPreviewSurat();
  if (p === 'rekapguru') muatRekapGuru();
  if (p === 'rekapmurid') muatRekapMurid();
});
subnav('admin', 'adminPanel', p => muatAdminPanel(p));


/* ===== Quotes pendidikan + kalender mini Beranda =====
   Quotes: 365 unik, berganti otomatis mengikuti tanggal WIB, sama di
   HP dan laptop untuk akun yang sama. Tiap akun mulai dari urutan
   berbeda (geser jauh antar akun) lalu maju satu tiap hari, jadi
   hari yang sama tiap guru dapat quotes lain dan tetap penasaran.
   Ditulis "Terinspirasi dari pemikiran [tokoh]" agar
   tidak mengklaim kutipan kata-per-kata. Tanpa tombol contoh dan
   tanpa tulisan hari ke sekian, cukup hari tanggal bulan tahun.
   Kalender: tanggal merah + libur manual sekolah dari data asli
   server (aksi liburList yang sama untuk sinkron pengingat APK). */
const QUOTES_PENDIDIKAN = [{"t": "Anak belajar paling baik ketika ia merasa aman, dihargai, dan berani mencoba, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Maka didiklah dengan ilmu, adab, dan niat yang ikhlas.", "a": "Al-Ghazali", "c": "Islam"}, {"t": "Pertanyaan anak adalah tanda akalnya sedang bekerja, jangan buru-buru dipadamkan, karena keberanian bertanya adalah awal dari kebijaksanaan. Rawatlah semangat kebangsaan melalui bahasa, budaya, dan gotong royong.", "a": "Ki Hajar Dewantara", "c": "Indonesia"}, {"t": "Pendidikan sejati menghubungkan pengetahuan dengan perbuatan nyata, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Anak yang berani berpikir akan berani mengubah masa depannya.", "a": "Maria Montessori", "c": "Dunia"}, {"t": "Lingkungan belajar yang rapi dan ceria membantu pikiran anak tertata, sebab anak meniru suasana sebelum memahami kata-kata. Ajarkan anak mencintai ilmu sebagaimana ia mencintai kebaikan.", "a": "Ibnu Khaldun", "c": "Islam"}, {"t": "Rasa syukur yang diajarkan sejak dini membuat anak menghargai kehidupan, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Tanamkan kebanggaan pada budaya sendiri tanpa menutup diri dari dunia.", "a": "Dewi Sartika", "c": "Indonesia"}, {"t": "Anak memahami dunia melalui tangan, mata, telinga, dan hatinya, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Kreativitas dan ketekunan adalah bekal menghadapi masa depan.", "a": "John Dewey", "c": "Dunia"}, {"t": "Anak belajar berbagi ketika orang dewasa memberi contoh berbagi, karena setiap anak memiliki irama belajarnya sendiri. Jadikan amanah mendidik sebagai jalan pengabdian dan keberkahan.", "a": "Ibnu Sina", "c": "Islam"}, {"t": "Kebiasaan baik yang diulang dengan gembira akan menjadi karakter, sebab guru adalah penjaga masa depan yang sedang tumbuh. Anak Indonesia yang berkarakter akan menjaga tanah airnya dengan ilmu.", "a": "R.A. Kartini", "c": "Indonesia"}, {"t": "Guru yang mengenal muridnya akan tahu kapan menuntun dan kapan melepas, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Jadikan kelas ruang aman untuk bertanya, mencoba, dan bertumbuh.", "a": "Paulo Freire", "c": "Dunia"}, {"t": "Bahasa yang lembut membuka hati anak sebelum membuka bukunya, karena adab yang baik membuat ilmu menjadi berkah. Didiklah akalnya, sucikan hatinya, dan kuatkan akhlaknya.", "a": "Al-Farabi", "c": "Islam"}, {"t": "Membaca bersama anak menumbuhkan bahasa sekaligus kedekatan hati, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Anak yang mengenal bangsanya akan tumbuh dengan jati diri yang kuat.", "a": "Rohana Kudus", "c": "Indonesia"}, {"t": "Rasa percaya diri anak tumbuh dari keberhasilan kecil yang dirayakan, sebab masa kanak-kanak tidak pernah terulang dua kali. Anak yang gemar membaca akan memiliki banyak jendela menuju dunia.", "a": "Jean Piaget", "c": "Dunia"}, {"t": "Kedisiplinan yang baik lahir dari pemahaman, bukan rasa takut, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Rawatlah fitrah anak agar tumbuh berilmu dan berakhlak mulia.", "a": "Ibnu Rusyd", "c": "Islam"}, {"t": "Keteladanan guru sering berbicara lebih kuat daripada nasihat yang panjang, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Jadikan sekolah tempat menumbuhkan cinta belajar dan cinta negeri.", "a": "Maria Walanda Maramis", "c": "Indonesia"}, {"t": "Kreativitas anak tumbuh ketika ia bebas membayangkan dan mencoba, karena keberanian bertanya adalah awal dari kebijaksanaan. Pendidikan yang membebaskan dimulai dari menghargai suara anak.", "a": "Lev Vygotsky", "c": "Dunia"}, {"t": "Belajar bermakna lahir saat anak memahami alasan di balik setiap kegiatan, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Setiap anak adalah amanah yang harus dijaga tumbuh kembangnya.", "a": "Imam Syafi'i", "c": "Islam"}, {"t": "Anak tidak hanya membutuhkan ilmu, tetapi juga teladan tentang cara hidup, sebab anak meniru suasana sebelum memahami kata-kata. Gotong royong di kelas mengajarkan anak arti hidup bersama.", "a": "Soekarno", "c": "Indonesia"}, {"t": "Kelas yang hangat membuat pertanyaan kecil tumbuh menjadi keberanian besar, karena setiap anak memiliki irama belajarnya sendiri. Hargai perbedaan cara belajar, karena setiap pikiran itu unik.", "a": "Friedrich Froebel", "c": "Dunia"}, {"t": "Setiap hari di sekolah adalah kesempatan menanam nilai yang kelak berbuah, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Semoga setiap pelajaran menjadi amal yang terus mengalir pahalanya.", "a": "Al-Khawarizmi", "c": "Islam"}, {"t": "Setiap anak membawa benih kemampuan yang menunggu dirawat dengan sabar, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Didiklah anak menjadi manusia merdeka yang bertanggung jawab.", "a": "Mohammad Hatta", "c": "Indonesia"}, {"t": "Kasih sayang dan ketegasan dapat berjalan bersama dalam mendidik, sebab guru adalah penjaga masa depan yang sedang tumbuh. Setiap anak berhak atas kesempatan belajar yang bermakna.", "a": "Johann Heinrich Pestalozzi", "c": "Dunia"}, {"t": "Guru yang tulus menyalakan semangat, bukan sekadar menyampaikan pelajaran, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Mulailah pendidikan dari keteladanan, sebab anak belajar dari yang ia lihat.", "a": "Ibnu al-Haytham", "c": "Islam"}, {"t": "Anak yang diberi kesempatan memilih belajar bertanggung jawab atas pilihannya, karena adab yang baik membuat ilmu menjadi berkah. Kemerdekaan berpikir harus disertai tanggung jawab dan kesantunan.", "a": "B.J. Habibie", "c": "Indonesia"}, {"t": "Pendidikan yang hidup menumbuhkan rasa ingin tahu sebelum menuntut jawaban, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Pendidikan terbaik menyiapkan anak untuk hidup, bukan hanya untuk ujian.", "a": "Rabindranath Tagore", "c": "Dunia"}, {"t": "Mengajar adalah seni menuntun tanpa mematahkan semangat, sebab masa kanak-kanak tidak pernah terulang dua kali. Tanamkan iman, akhlak, dan semangat menuntut ilmu sejak dini.", "a": "Al-Biruni", "c": "Islam"}, {"t": "Anak belajar paling baik ketika ia merasa aman, dihargai, dan berani mencoba, karena keberanian bertanya adalah awal dari kebijaksanaan. Semangat perjuangan para pendahulu hidup dalam ketekunan guru hari ini.", "a": "Tan Malaka", "c": "Indonesia"}, {"t": "Rasa percaya diri anak tumbuh dari keberhasilan kecil yang dirayakan, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Belajar bukan perlombaan, melainkan perjalanan menemukan diri.", "a": "Nelson Mandela", "c": "Dunia"}, {"t": "Pendidikan sejati menghubungkan pengetahuan dengan perbuatan nyata, karena keberanian bertanya adalah awal dari kebijaksanaan. Semoga kelas menjadi taman ilmu yang menumbuhkan generasi saleh dan cerdas.", "a": "Fatimah al-Fihri", "c": "Islam"}, {"t": "Guru yang terus belajar akan melahirkan murid yang gemar belajar, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Jadilah guru yang menyalakan harapan bagi anak-anak Indonesia.", "a": "Sutan Sjahrir", "c": "Indonesia"}, {"t": "Rasa syukur yang diajarkan sejak dini membuat anak menghargai kehidupan, sebab anak meniru suasana sebelum memahami kata-kata. Semangat belajar yang dijaga hari ini akan menerangi hari esok.", "a": "Malala Yousafzai", "c": "Dunia"}, {"t": "Pendidikan anak usia dini adalah fondasi karakter, bahasa, dan keberanian, karena setiap anak memiliki irama belajarnya sendiri. Bimbinglah anak mengenal kebenaran dengan hikmah dan kasih sayang.", "a": "Jalaluddin Rumi", "c": "Islam"}, {"t": "Anak belajar berbagi ketika orang dewasa memberi contoh berbagi, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Bangunlah generasi yang cerdas, berani, dan peduli sesama.", "a": "Cut Nyak Dhien", "c": "Indonesia"}, {"t": "Kesalahan anak bukan akhir pelajaran, melainkan pintu menuju pemahaman baru, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Guru yang inspiratif mengubah rasa takut menjadi keberanian mencoba.", "a": "Albert Einstein", "c": "Dunia"}, {"t": "Guru yang mengenal muridnya akan tahu kapan menuntun dan kapan melepas, sebab guru adalah penjaga masa depan yang sedang tumbuh. Guru yang ikhlas meninggalkan jejak kebaikan di hati muridnya.", "a": "KH Ahmad Dahlan", "c": "Islam"}, {"t": "Permainan yang terarah adalah jalan alami anak mengenal dunia, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Pendidikan yang merata adalah jalan menuju bangsa yang bermartabat.", "a": "Pangeran Diponegoro", "c": "Indonesia"}, {"t": "Membaca bersama anak menumbuhkan bahasa sekaligus kedekatan hati, karena adab yang baik membuat ilmu menjadi berkah. Dengan demikian, pendidikan menjadi jalan menuju kemanusiaan yang lebih baik.", "a": "Socrates", "c": "Dunia"}, {"t": "Anak yang didengar dengan sungguh-sungguh akan belajar menghargai orang lain, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Ilmu yang diamalkan dengan adab akan menerangi kehidupan.", "a": "KH Hasyim Asy'ari", "c": "Islam"}, {"t": "Kedisiplinan yang baik lahir dari pemahaman, bukan rasa takut, sebab masa kanak-kanak tidak pernah terulang dua kali. Bahasa yang baik dan budi pekerti luhur adalah warisan untuk anak bangsa.", "a": "W.R. Soepratman", "c": "Indonesia"}, {"t": "Keteladanan guru sering berbicara lebih kuat daripada nasihat yang panjang, karena keberanian bertanya adalah awal dari kebijaksanaan. Dunia berubah, tetapi kebutuhan anak akan cinta dan teladan tetap sama.", "a": "Plato", "c": "Dunia"}, {"t": "Mengajar adalah seni menuntun tanpa mematahkan semangat, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Biasakan anak jujur, disiplin, dan bertanggung jawab sebagai wujud akhlak mulia.", "a": "Buya Hamka", "c": "Islam"}, {"t": "Belajar bermakna lahir saat anak memahami alasan di balik setiap kegiatan, sebab anak meniru suasana sebelum memahami kata-kata. Dari kelas kecil inilah masa depan Indonesia sedang disiapkan.", "a": "Mohammad Yamin", "c": "Indonesia"}, {"t": "Pertanyaan anak adalah tanda akalnya sedang bekerja, jangan buru-buru dipadamkan, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Rawatlah rasa ingin tahu itu, sebab ia adalah mesin belajar seumur hidup.", "a": "Aristoteles", "c": "Dunia"}, {"t": "Kelas yang hangat membuat pertanyaan kecil tumbuh menjadi keberanian besar, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Jadilah guru yang sabar, karena kesabaran adalah bagian dari dakwah.", "a": "Mohammad Natsir", "c": "Islam"}, {"t": "Lingkungan belajar yang rapi dan ceria membantu pikiran anak tertata, karena setiap anak memiliki irama belajarnya sendiri. Setiap guru ikut menulis masa depan Indonesia dari ruang kelasnya.", "a": "E.F.E. Douwes Dekker", "c": "Indonesia"}, {"t": "Setiap anak membawa benih kemampuan yang menunggu dirawat dengan sabar, sebab guru adalah penjaga masa depan yang sedang tumbuh. Ajarkan anak berpikir kritis tanpa kehilangan empati.", "a": "Confucius", "c": "Dunia"}, {"t": "Anak memahami dunia melalui tangan, mata, telinga, dan hatinya, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Maka didiklah dengan ilmu, adab, dan niat yang ikhlas.", "a": "Nurcholish Madjid", "c": "Islam"}, {"t": "Guru yang tulus menyalakan semangat, bukan sekadar menyampaikan pelajaran, karena adab yang baik membuat ilmu menjadi berkah. Rawatlah semangat kebangsaan melalui bahasa, budaya, dan gotong royong.", "a": "Sutan Takdir Alisjahbana", "c": "Indonesia"}, {"t": "Kebiasaan baik yang diulang dengan gembira akan menjadi karakter, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Anak yang berani berpikir akan berani mengubah masa depannya.", "a": "Lao Tzu", "c": "Dunia"}, {"t": "Pendidikan yang hidup menumbuhkan rasa ingin tahu sebelum menuntut jawaban, sebab masa kanak-kanak tidak pernah terulang dua kali. Ajarkan anak mencintai ilmu sebagaimana ia mencintai kebaikan.", "a": "M. Quraish Shihab", "c": "Islam"}, {"t": "Bahasa yang lembut membuka hati anak sebelum membuka bukunya, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Tanamkan kebanggaan pada budaya sendiri tanpa menutup diri dari dunia.", "a": "Pramoedya Ananta Toer", "c": "Indonesia"}, {"t": "Anak belajar paling baik ketika ia merasa aman, dihargai, dan berani mencoba, karena perhatian yang tulus membuat anak merasa berharga. Kreativitas dan ketekunan adalah bekal menghadapi masa depan.", "a": "Mahatma Gandhi", "c": "Dunia"}, {"t": "Rasa percaya diri anak tumbuh dari keberhasilan kecil yang dirayakan, karena keberanian bertanya adalah awal dari kebijaksanaan. Jadikan amanah mendidik sebagai jalan pengabdian dan keberkahan.", "a": "Azyumardi Azra", "c": "Islam"}, {"t": "Kedisiplinan yang baik lahir dari pemahaman, bukan rasa takut, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Anak Indonesia yang berkarakter akan menjaga tanah airnya dengan ilmu.", "a": "Taufik Ismail", "c": "Indonesia"}, {"t": "Guru yang terus belajar akan melahirkan murid yang gemar belajar, sebab anak meniru suasana sebelum memahami kata-kata. Jadikan kelas ruang aman untuk bertanya, mencoba, dan bertumbuh.", "a": "Helen Keller", "c": "Dunia"}, {"t": "Kreativitas anak tumbuh ketika ia bebas membayangkan dan mencoba, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Didiklah akalnya, sucikan hatinya, dan kuatkan akhlaknya.", "a": "Syed Muhammad Naquib al-Attas", "c": "Islam"}, {"t": "Pendidikan anak usia dini adalah fondasi karakter, bahasa, dan keberanian, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Anak yang mengenal bangsanya akan tumbuh dengan jati diri yang kuat.", "a": "Sapardi Djoko Damono", "c": "Indonesia"}, {"t": "Anak tidak hanya membutuhkan ilmu, tetapi juga teladan tentang cara hidup, karena setiap anak memiliki irama belajarnya sendiri. Anak yang gemar membaca akan memiliki banyak jendela menuju dunia.", "a": "Anne Sullivan", "c": "Dunia"}, {"t": "Kesalahan anak bukan akhir pelajaran, melainkan pintu menuju pemahaman baru, sebab guru adalah penjaga masa depan yang sedang tumbuh. Rawatlah fitrah anak agar tumbuh berilmu dan berakhlak mulia.", "a": "Ismail Raji al-Faruqi", "c": "Islam"}, {"t": "Setiap hari di sekolah adalah kesempatan menanam nilai yang kelak berbuah, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Jadikan sekolah tempat menumbuhkan cinta belajar dan cinta negeri.", "a": "W.S. Rendra", "c": "Indonesia"}, {"t": "Permainan yang terarah adalah jalan alami anak mengenal dunia, karena adab yang baik membuat ilmu menjadi berkah. Pendidikan yang membebaskan dimulai dari menghargai suara anak.", "a": "Howard Gardner", "c": "Dunia"}, {"t": "Kasih sayang dan ketegasan dapat berjalan bersama dalam mendidik, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Setiap anak adalah amanah yang harus dijaga tumbuh kembangnya.", "a": "Fazlur Rahman", "c": "Islam"}, {"t": "Anak yang didengar dengan sungguh-sungguh akan belajar menghargai orang lain, sebab masa kanak-kanak tidak pernah terulang dua kali. Gotong royong di kelas mengajarkan anak arti hidup bersama.", "a": "Butet Manurung", "c": "Indonesia"}, {"t": "Anak yang diberi kesempatan memilih belajar bertanggung jawab atas pilihannya, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Hargai perbedaan cara belajar, karena setiap pikiran itu unik.", "a": "Jerome Bruner", "c": "Dunia"}, {"t": "Pendidikan yang hidup menumbuhkan rasa ingin tahu sebelum menuntut jawaban, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Semoga setiap pelajaran menjadi amal yang terus mengalir pahalanya.", "a": "Muhammad Iqbal", "c": "Islam"}, {"t": "Mengajar adalah seni menuntun tanpa mematahkan semangat, karena keberanian bertanya adalah awal dari kebijaksanaan. Didiklah anak menjadi manusia merdeka yang bertanggung jawab.", "a": "Najelaa Shihab", "c": "Indonesia"}, {"t": "Anak belajar paling baik ketika ia merasa aman, dihargai, dan berani mencoba, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Setiap anak berhak atas kesempatan belajar yang bermakna.", "a": "Erik Erikson", "c": "Dunia"}, {"t": "Pertanyaan anak adalah tanda akalnya sedang bekerja, jangan buru-buru dipadamkan, sebab anak meniru suasana sebelum memahami kata-kata. Mulailah pendidikan dari keteladanan, sebab anak belajar dari yang ia lihat.", "a": "Bediuzzaman Said Nursi", "c": "Islam"}, {"t": "Pendidikan sejati menghubungkan pengetahuan dengan perbuatan nyata, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Kemerdekaan berpikir harus disertai tanggung jawab dan kesantunan.", "a": "Itje Chodidjah", "c": "Indonesia"}, {"t": "Lingkungan belajar yang rapi dan ceria membantu pikiran anak tertata, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Pendidikan terbaik menyiapkan anak untuk hidup, bukan hanya untuk ujian.", "a": "Abraham Maslow", "c": "Dunia"}, {"t": "Rasa syukur yang diajarkan sejak dini membuat anak menghargai kehidupan, karena setiap anak memiliki irama belajarnya sendiri. Tanamkan iman, akhlak, dan semangat menuntut ilmu sejak dini.", "a": "Ibnu Miskawaih", "c": "Islam"}, {"t": "Anak memahami dunia melalui tangan, mata, telinga, dan hatinya, sebab guru adalah penjaga masa depan yang sedang tumbuh. Semangat perjuangan para pendahulu hidup dalam ketekunan guru hari ini.", "a": "Armijn Pane", "c": "Indonesia"}, {"t": "Anak belajar berbagi ketika orang dewasa memberi contoh berbagi, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Belajar bukan perlombaan, melainkan perjalanan menemukan diri.", "a": "Carl Rogers", "c": "Dunia"}, {"t": "Kebiasaan baik yang diulang dengan gembira akan menjadi karakter, karena adab yang baik membuat ilmu menjadi berkah. Semoga kelas menjadi taman ilmu yang menumbuhkan generasi saleh dan cerdas.", "a": "Al-Ghazali", "c": "Islam"}, {"t": "Guru yang mengenal muridnya akan tahu kapan menuntun dan kapan melepas, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Jadilah guru yang menyalakan harapan bagi anak-anak Indonesia.", "a": "Ki Hajar Dewantara", "c": "Indonesia"}, {"t": "Bahasa yang lembut membuka hati anak sebelum membuka bukunya, sebab masa kanak-kanak tidak pernah terulang dua kali. Semangat belajar yang dijaga hari ini akan menerangi hari esok.", "a": "Albert Bandura", "c": "Dunia"}, {"t": "Membaca bersama anak menumbuhkan bahasa sekaligus kedekatan hati, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Bimbinglah anak mengenal kebenaran dengan hikmah dan kasih sayang.", "a": "Ibnu Khaldun", "c": "Islam"}, {"t": "Anak yang didengar dengan sungguh-sungguh akan belajar menghargai orang lain, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Bangunlah generasi yang cerdas, berani, dan peduli sesama.", "a": "Dewi Sartika", "c": "Indonesia"}, {"t": "Kedisiplinan yang baik lahir dari pemahaman, bukan rasa takut, karena keberanian bertanya adalah awal dari kebijaksanaan. Guru yang inspiratif mengubah rasa takut menjadi keberanian mencoba.", "a": "Ken Robinson", "c": "Dunia"}, {"t": "Keteladanan guru sering berbicara lebih kuat daripada nasihat yang panjang, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Guru yang ikhlas meninggalkan jejak kebaikan di hati muridnya.", "a": "Ibnu Sina", "c": "Islam"}, {"t": "Kreativitas anak tumbuh ketika ia bebas membayangkan dan mencoba, sebab anak meniru suasana sebelum memahami kata-kata. Pendidikan yang merata adalah jalan menuju bangsa yang bermartabat.", "a": "R.A. Kartini", "c": "Indonesia"}, {"t": "Belajar bermakna lahir saat anak memahami alasan di balik setiap kegiatan, karena setiap anak memiliki irama belajarnya sendiri. Dengan demikian, pendidikan menjadi jalan menuju kemanusiaan yang lebih baik.", "a": "Angela Duckworth", "c": "Dunia"}, {"t": "Anak tidak hanya membutuhkan ilmu, tetapi juga teladan tentang cara hidup, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Ilmu yang diamalkan dengan adab akan menerangi kehidupan.", "a": "Al-Farabi", "c": "Islam"}, {"t": "Kelas yang hangat membuat pertanyaan kecil tumbuh menjadi keberanian besar, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Bahasa yang baik dan budi pekerti luhur adalah warisan untuk anak bangsa.", "a": "Rohana Kudus", "c": "Indonesia"}, {"t": "Setiap hari di sekolah adalah kesempatan menanam nilai yang kelak berbuah, sebab guru adalah penjaga masa depan yang sedang tumbuh. Dunia berubah, tetapi kebutuhan anak akan cinta dan teladan tetap sama.", "a": "Carol Dweck", "c": "Dunia"}, {"t": "Setiap anak membawa benih kemampuan yang menunggu dirawat dengan sabar, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Biasakan anak jujur, disiplin, dan bertanggung jawab sebagai wujud akhlak mulia.", "a": "Ibnu Rusyd", "c": "Islam"}, {"t": "Kasih sayang dan ketegasan dapat berjalan bersama dalam mendidik, karena adab yang baik membuat ilmu menjadi berkah. Dari kelas kecil inilah masa depan Indonesia sedang disiapkan.", "a": "Maria Walanda Maramis", "c": "Indonesia"}, {"t": "Guru yang tulus menyalakan semangat, bukan sekadar menyampaikan pelajaran, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Rawatlah rasa ingin tahu itu, sebab ia adalah mesin belajar seumur hidup.", "a": "Daniel Goleman", "c": "Dunia"}, {"t": "Anak yang diberi kesempatan memilih belajar bertanggung jawab atas pilihannya, sebab masa kanak-kanak tidak pernah terulang dua kali. Jadilah guru yang sabar, karena kesabaran adalah bagian dari dakwah.", "a": "Imam Syafi'i", "c": "Islam"}, {"t": "Pendidikan yang hidup menumbuhkan rasa ingin tahu sebelum menuntut jawaban, karena keberanian bertanya adalah awal dari kebijaksanaan. Setiap guru ikut menulis masa depan Indonesia dari ruang kelasnya.", "a": "Soekarno", "c": "Indonesia"}, {"t": "Bahasa yang lembut membuka hati anak sebelum membuka bukunya, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Ajarkan anak berpikir kritis tanpa kehilangan empati.", "a": "Benjamin Bloom", "c": "Dunia"}, {"t": "Anak belajar paling baik ketika ia merasa aman, dihargai, dan berani mencoba, sebab anak meniru suasana sebelum memahami kata-kata. Maka didiklah dengan ilmu, adab, dan niat yang ikhlas.", "a": "Al-Khawarizmi", "c": "Islam"}, {"t": "Rasa percaya diri anak tumbuh dari keberhasilan kecil yang dirayakan, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Rawatlah semangat kebangsaan melalui bahasa, budaya, dan gotong royong.", "a": "Mohammad Hatta", "c": "Indonesia"}, {"t": "Pendidikan sejati menghubungkan pengetahuan dengan perbuatan nyata, sebab anak meniru suasana sebelum memahami kata-kata. Anak yang berani berpikir akan berani mengubah masa depannya.", "a": "Maria Montessori", "c": "Dunia"}, {"t": "Guru yang terus belajar akan melahirkan murid yang gemar belajar, karena setiap anak memiliki irama belajarnya sendiri. Ajarkan anak mencintai ilmu sebagaimana ia mencintai kebaikan.", "a": "Ibnu al-Haytham", "c": "Islam"}, {"t": "Rasa syukur yang diajarkan sejak dini membuat anak menghargai kehidupan, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Tanamkan kebanggaan pada budaya sendiri tanpa menutup diri dari dunia.", "a": "B.J. Habibie", "c": "Indonesia"}, {"t": "Pendidikan anak usia dini adalah fondasi karakter, bahasa, dan keberanian, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Kreativitas dan ketekunan adalah bekal menghadapi masa depan.", "a": "John Dewey", "c": "Dunia"}, {"t": "Anak belajar berbagi ketika orang dewasa memberi contoh berbagi, sebab guru adalah penjaga masa depan yang sedang tumbuh. Jadikan amanah mendidik sebagai jalan pengabdian dan keberkahan.", "a": "Al-Biruni", "c": "Islam"}, {"t": "Kesalahan anak bukan akhir pelajaran, melainkan pintu menuju pemahaman baru, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Anak Indonesia yang berkarakter akan menjaga tanah airnya dengan ilmu.", "a": "Tan Malaka", "c": "Indonesia"}, {"t": "Guru yang mengenal muridnya akan tahu kapan menuntun dan kapan melepas, karena adab yang baik membuat ilmu menjadi berkah. Jadikan kelas ruang aman untuk bertanya, mencoba, dan bertumbuh.", "a": "Paulo Freire", "c": "Dunia"}, {"t": "Permainan yang terarah adalah jalan alami anak mengenal dunia, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Didiklah akalnya, sucikan hatinya, dan kuatkan akhlaknya.", "a": "Fatimah al-Fihri", "c": "Islam"}, {"t": "Membaca bersama anak menumbuhkan bahasa sekaligus kedekatan hati, sebab masa kanak-kanak tidak pernah terulang dua kali. Anak yang mengenal bangsanya akan tumbuh dengan jati diri yang kuat.", "a": "Sutan Sjahrir", "c": "Indonesia"}, {"t": "Anak yang didengar dengan sungguh-sungguh akan belajar menghargai orang lain, karena keberanian bertanya adalah awal dari kebijaksanaan. Anak yang gemar membaca akan memiliki banyak jendela menuju dunia.", "a": "Jean Piaget", "c": "Dunia"}, {"t": "Anak yang diberi kesempatan memilih belajar bertanggung jawab atas pilihannya, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Rawatlah fitrah anak agar tumbuh berilmu dan berakhlak mulia.", "a": "Jalaluddin Rumi", "c": "Islam"}, {"t": "Keteladanan guru sering berbicara lebih kuat daripada nasihat yang panjang, sebab anak meniru suasana sebelum memahami kata-kata. Jadikan sekolah tempat menumbuhkan cinta belajar dan cinta negeri.", "a": "Cut Nyak Dhien", "c": "Indonesia"}, {"t": "Mengajar adalah seni menuntun tanpa mematahkan semangat, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Pendidikan yang membebaskan dimulai dari menghargai suara anak.", "a": "Lev Vygotsky", "c": "Dunia"}, {"t": "Belajar bermakna lahir saat anak memahami alasan di balik setiap kegiatan, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Setiap anak adalah amanah yang harus dijaga tumbuh kembangnya.", "a": "KH Ahmad Dahlan", "c": "Islam"}, {"t": "Pertanyaan anak adalah tanda akalnya sedang bekerja, jangan buru-buru dipadamkan, karena setiap anak memiliki irama belajarnya sendiri. Gotong royong di kelas mengajarkan anak arti hidup bersama.", "a": "Pangeran Diponegoro", "c": "Indonesia"}, {"t": "Kelas yang hangat membuat pertanyaan kecil tumbuh menjadi keberanian besar, sebab guru adalah penjaga masa depan yang sedang tumbuh. Hargai perbedaan cara belajar, karena setiap pikiran itu unik.", "a": "Friedrich Froebel", "c": "Dunia"}, {"t": "Lingkungan belajar yang rapi dan ceria membantu pikiran anak tertata, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Semoga setiap pelajaran menjadi amal yang terus mengalir pahalanya.", "a": "KH Hasyim Asy'ari", "c": "Islam"}, {"t": "Setiap anak membawa benih kemampuan yang menunggu dirawat dengan sabar, karena adab yang baik membuat ilmu menjadi berkah. Didiklah anak menjadi manusia merdeka yang bertanggung jawab.", "a": "W.R. Soepratman", "c": "Indonesia"}, {"t": "Anak memahami dunia melalui tangan, mata, telinga, dan hatinya, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Setiap anak berhak atas kesempatan belajar yang bermakna.", "a": "Johann Heinrich Pestalozzi", "c": "Dunia"}, {"t": "Guru yang tulus menyalakan semangat, bukan sekadar menyampaikan pelajaran, sebab masa kanak-kanak tidak pernah terulang dua kali. Mulailah pendidikan dari keteladanan, sebab anak belajar dari yang ia lihat.", "a": "Buya Hamka", "c": "Islam"}, {"t": "Kebiasaan baik yang diulang dengan gembira akan menjadi karakter, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Kemerdekaan berpikir harus disertai tanggung jawab dan kesantunan.", "a": "Mohammad Yamin", "c": "Indonesia"}, {"t": "Pendidikan yang hidup menumbuhkan rasa ingin tahu sebelum menuntut jawaban, karena perhatian yang tulus membuat anak merasa berharga. Pendidikan terbaik menyiapkan anak untuk hidup, bukan hanya untuk ujian.", "a": "Rabindranath Tagore", "c": "Dunia"}, {"t": "Bahasa yang lembut membuka hati anak sebelum membuka bukunya, karena keberanian bertanya adalah awal dari kebijaksanaan. Tanamkan iman, akhlak, dan semangat menuntut ilmu sejak dini.", "a": "Mohammad Natsir", "c": "Islam"}, {"t": "Membaca bersama anak menumbuhkan bahasa sekaligus kedekatan hati, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Semangat perjuangan para pendahulu hidup dalam ketekunan guru hari ini.", "a": "E.F.E. Douwes Dekker", "c": "Indonesia"}, {"t": "Rasa percaya diri anak tumbuh dari keberhasilan kecil yang dirayakan, sebab anak meniru suasana sebelum memahami kata-kata. Belajar bukan perlombaan, melainkan perjalanan menemukan diri.", "a": "Nelson Mandela", "c": "Dunia"}, {"t": "Kedisiplinan yang baik lahir dari pemahaman, bukan rasa takut, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Semoga kelas menjadi taman ilmu yang menumbuhkan generasi saleh dan cerdas.", "a": "Nurcholish Madjid", "c": "Islam"}, {"t": "Guru yang terus belajar akan melahirkan murid yang gemar belajar, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Jadilah guru yang menyalakan harapan bagi anak-anak Indonesia.", "a": "Sutan Takdir Alisjahbana", "c": "Indonesia"}, {"t": "Kreativitas anak tumbuh ketika ia bebas membayangkan dan mencoba, karena setiap anak memiliki irama belajarnya sendiri. Semangat belajar yang dijaga hari ini akan menerangi hari esok.", "a": "Malala Yousafzai", "c": "Dunia"}, {"t": "Pendidikan anak usia dini adalah fondasi karakter, bahasa, dan keberanian, sebab guru adalah penjaga masa depan yang sedang tumbuh. Bimbinglah anak mengenal kebenaran dengan hikmah dan kasih sayang.", "a": "M. Quraish Shihab", "c": "Islam"}, {"t": "Anak tidak hanya membutuhkan ilmu, tetapi juga teladan tentang cara hidup, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Bangunlah generasi yang cerdas, berani, dan peduli sesama.", "a": "Pramoedya Ananta Toer", "c": "Indonesia"}, {"t": "Kesalahan anak bukan akhir pelajaran, melainkan pintu menuju pemahaman baru, karena adab yang baik membuat ilmu menjadi berkah. Guru yang inspiratif mengubah rasa takut menjadi keberanian mencoba.", "a": "Albert Einstein", "c": "Dunia"}, {"t": "Setiap hari di sekolah adalah kesempatan menanam nilai yang kelak berbuah, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Guru yang ikhlas meninggalkan jejak kebaikan di hati muridnya.", "a": "Azyumardi Azra", "c": "Islam"}, {"t": "Permainan yang terarah adalah jalan alami anak mengenal dunia, sebab masa kanak-kanak tidak pernah terulang dua kali. Pendidikan yang merata adalah jalan menuju bangsa yang bermartabat.", "a": "Taufik Ismail", "c": "Indonesia"}, {"t": "Kasih sayang dan ketegasan dapat berjalan bersama dalam mendidik, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Dengan demikian, pendidikan menjadi jalan menuju kemanusiaan yang lebih baik.", "a": "Socrates", "c": "Dunia"}, {"t": "Guru yang tulus menyalakan semangat, bukan sekadar menyampaikan pelajaran, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Ilmu yang diamalkan dengan adab akan menerangi kehidupan.", "a": "Syed Muhammad Naquib al-Attas", "c": "Islam"}, {"t": "Anak yang diberi kesempatan memilih belajar bertanggung jawab atas pilihannya, karena keberanian bertanya adalah awal dari kebijaksanaan. Bahasa yang baik dan budi pekerti luhur adalah warisan untuk anak bangsa.", "a": "Sapardi Djoko Damono", "c": "Indonesia"}, {"t": "Pendidikan yang hidup menumbuhkan rasa ingin tahu sebelum menuntut jawaban, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Dunia berubah, tetapi kebutuhan anak akan cinta dan teladan tetap sama.", "a": "Plato", "c": "Dunia"}, {"t": "Mengajar adalah seni menuntun tanpa mematahkan semangat, sebab anak meniru suasana sebelum memahami kata-kata. Biasakan anak jujur, disiplin, dan bertanggung jawab sebagai wujud akhlak mulia.", "a": "Ismail Raji al-Faruqi", "c": "Islam"}, {"t": "Anak belajar paling baik ketika ia merasa aman, dihargai, dan berani mencoba, karena setiap anak memiliki irama belajarnya sendiri. Dari kelas kecil inilah masa depan Indonesia sedang disiapkan.", "a": "W.S. Rendra", "c": "Indonesia"}, {"t": "Pertanyaan anak adalah tanda akalnya sedang bekerja, jangan buru-buru dipadamkan, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Rawatlah rasa ingin tahu itu, sebab ia adalah mesin belajar seumur hidup.", "a": "Aristoteles", "c": "Dunia"}, {"t": "Pendidikan sejati menghubungkan pengetahuan dengan perbuatan nyata, karena setiap anak memiliki irama belajarnya sendiri. Jadilah guru yang sabar, karena kesabaran adalah bagian dari dakwah.", "a": "Fazlur Rahman", "c": "Islam"}, {"t": "Lingkungan belajar yang rapi dan ceria membantu pikiran anak tertata, sebab guru adalah penjaga masa depan yang sedang tumbuh. Setiap guru ikut menulis masa depan Indonesia dari ruang kelasnya.", "a": "Butet Manurung", "c": "Indonesia"}, {"t": "Rasa syukur yang diajarkan sejak dini membuat anak menghargai kehidupan, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Ajarkan anak berpikir kritis tanpa kehilangan empati.", "a": "Confucius", "c": "Dunia"}, {"t": "Anak memahami dunia melalui tangan, mata, telinga, dan hatinya, karena adab yang baik membuat ilmu menjadi berkah. Maka didiklah dengan ilmu, adab, dan niat yang ikhlas.", "a": "Muhammad Iqbal", "c": "Islam"}, {"t": "Anak belajar berbagi ketika orang dewasa memberi contoh berbagi, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Rawatlah semangat kebangsaan melalui bahasa, budaya, dan gotong royong.", "a": "Najelaa Shihab", "c": "Indonesia"}, {"t": "Kebiasaan baik yang diulang dengan gembira akan menjadi karakter, sebab masa kanak-kanak tidak pernah terulang dua kali. Anak yang berani berpikir akan berani mengubah masa depannya.", "a": "Lao Tzu", "c": "Dunia"}, {"t": "Guru yang mengenal muridnya akan tahu kapan menuntun dan kapan melepas, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Ajarkan anak mencintai ilmu sebagaimana ia mencintai kebaikan.", "a": "Bediuzzaman Said Nursi", "c": "Islam"}, {"t": "Permainan yang terarah adalah jalan alami anak mengenal dunia, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Tanamkan kebanggaan pada budaya sendiri tanpa menutup diri dari dunia.", "a": "Itje Chodidjah", "c": "Indonesia"}, {"t": "Membaca bersama anak menumbuhkan bahasa sekaligus kedekatan hati, karena keberanian bertanya adalah awal dari kebijaksanaan. Kreativitas dan ketekunan adalah bekal menghadapi masa depan.", "a": "Mahatma Gandhi", "c": "Dunia"}, {"t": "Anak yang didengar dengan sungguh-sungguh akan belajar menghargai orang lain, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Jadikan amanah mendidik sebagai jalan pengabdian dan keberkahan.", "a": "Ibnu Miskawaih", "c": "Islam"}, {"t": "Kedisiplinan yang baik lahir dari pemahaman, bukan rasa takut, sebab anak meniru suasana sebelum memahami kata-kata. Anak Indonesia yang berkarakter akan menjaga tanah airnya dengan ilmu.", "a": "Armijn Pane", "c": "Indonesia"}, {"t": "Keteladanan guru sering berbicara lebih kuat daripada nasihat yang panjang, karena setiap anak memiliki irama belajarnya sendiri. Jadikan kelas ruang aman untuk bertanya, mencoba, dan bertumbuh.", "a": "Helen Keller", "c": "Dunia"}, {"t": "Kreativitas anak tumbuh ketika ia bebas membayangkan dan mencoba, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Didiklah akalnya, sucikan hatinya, dan kuatkan akhlaknya.", "a": "Al-Ghazali", "c": "Islam"}, {"t": "Belajar bermakna lahir saat anak memahami alasan di balik setiap kegiatan, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Anak yang mengenal bangsanya akan tumbuh dengan jati diri yang kuat.", "a": "Ki Hajar Dewantara", "c": "Indonesia"}, {"t": "Anak tidak hanya membutuhkan ilmu, tetapi juga teladan tentang cara hidup, sebab guru adalah penjaga masa depan yang sedang tumbuh. Anak yang gemar membaca akan memiliki banyak jendela menuju dunia.", "a": "Anne Sullivan", "c": "Dunia"}, {"t": "Kelas yang hangat membuat pertanyaan kecil tumbuh menjadi keberanian besar, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Rawatlah fitrah anak agar tumbuh berilmu dan berakhlak mulia.", "a": "Ibnu Khaldun", "c": "Islam"}, {"t": "Setiap hari di sekolah adalah kesempatan menanam nilai yang kelak berbuah, karena adab yang baik membuat ilmu menjadi berkah. Jadikan sekolah tempat menumbuhkan cinta belajar dan cinta negeri.", "a": "Dewi Sartika", "c": "Indonesia"}, {"t": "Setiap anak membawa benih kemampuan yang menunggu dirawat dengan sabar, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Pendidikan yang membebaskan dimulai dari menghargai suara anak.", "a": "Howard Gardner", "c": "Dunia"}, {"t": "Kasih sayang dan ketegasan dapat berjalan bersama dalam mendidik, sebab masa kanak-kanak tidak pernah terulang dua kali. Setiap anak adalah amanah yang harus dijaga tumbuh kembangnya.", "a": "Ibnu Sina", "c": "Islam"}, {"t": "Guru yang tulus menyalakan semangat, bukan sekadar menyampaikan pelajaran, karena keberanian bertanya adalah awal dari kebijaksanaan. Gotong royong di kelas mengajarkan anak arti hidup bersama.", "a": "R.A. Kartini", "c": "Indonesia"}, {"t": "Kebiasaan baik yang diulang dengan gembira akan menjadi karakter, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Hargai perbedaan cara belajar, karena setiap pikiran itu unik.", "a": "Jerome Bruner", "c": "Dunia"}, {"t": "Pendidikan yang hidup menumbuhkan rasa ingin tahu sebelum menuntut jawaban, sebab anak meniru suasana sebelum memahami kata-kata. Semoga setiap pelajaran menjadi amal yang terus mengalir pahalanya.", "a": "Al-Farabi", "c": "Islam"}, {"t": "Bahasa yang lembut membuka hati anak sebelum membuka bukunya, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Didiklah anak menjadi manusia merdeka yang bertanggung jawab.", "a": "Rohana Kudus", "c": "Indonesia"}, {"t": "Anak belajar paling baik ketika ia merasa aman, dihargai, dan berani mencoba, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Setiap anak berhak atas kesempatan belajar yang bermakna.", "a": "Erik Erikson", "c": "Dunia"}, {"t": "Rasa percaya diri anak tumbuh dari keberhasilan kecil yang dirayakan, karena setiap anak memiliki irama belajarnya sendiri. Mulailah pendidikan dari keteladanan, sebab anak belajar dari yang ia lihat.", "a": "Ibnu Rusyd", "c": "Islam"}, {"t": "Pendidikan sejati menghubungkan pengetahuan dengan perbuatan nyata, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Kemerdekaan berpikir harus disertai tanggung jawab dan kesantunan.", "a": "Maria Walanda Maramis", "c": "Indonesia"}, {"t": "Guru yang terus belajar akan melahirkan murid yang gemar belajar, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Pendidikan terbaik menyiapkan anak untuk hidup, bukan hanya untuk ujian.", "a": "Abraham Maslow", "c": "Dunia"}, {"t": "Rasa syukur yang diajarkan sejak dini membuat anak menghargai kehidupan, sebab guru adalah penjaga masa depan yang sedang tumbuh. Tanamkan iman, akhlak, dan semangat menuntut ilmu sejak dini.", "a": "Imam Syafi'i", "c": "Islam"}, {"t": "Pendidikan anak usia dini adalah fondasi karakter, bahasa, dan keberanian, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Semangat perjuangan para pendahulu hidup dalam ketekunan guru hari ini.", "a": "Soekarno", "c": "Indonesia"}, {"t": "Anak belajar berbagi ketika orang dewasa memberi contoh berbagi, karena adab yang baik membuat ilmu menjadi berkah. Belajar bukan perlombaan, melainkan perjalanan menemukan diri.", "a": "Carl Rogers", "c": "Dunia"}, {"t": "Kesalahan anak bukan akhir pelajaran, melainkan pintu menuju pemahaman baru, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Semoga kelas menjadi taman ilmu yang menumbuhkan generasi saleh dan cerdas.", "a": "Al-Khawarizmi", "c": "Islam"}, {"t": "Guru yang mengenal muridnya akan tahu kapan menuntun dan kapan melepas, sebab masa kanak-kanak tidak pernah terulang dua kali. Jadilah guru yang menyalakan harapan bagi anak-anak Indonesia.", "a": "Mohammad Hatta", "c": "Indonesia"}, {"t": "Permainan yang terarah adalah jalan alami anak mengenal dunia, karena keberanian bertanya adalah awal dari kebijaksanaan. Semangat belajar yang dijaga hari ini akan menerangi hari esok.", "a": "Albert Bandura", "c": "Dunia"}, {"t": "Kasih sayang dan ketegasan dapat berjalan bersama dalam mendidik, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Bimbinglah anak mengenal kebenaran dengan hikmah dan kasih sayang.", "a": "Ibnu al-Haytham", "c": "Islam"}, {"t": "Anak yang didengar dengan sungguh-sungguh akan belajar menghargai orang lain, sebab anak meniru suasana sebelum memahami kata-kata. Bangunlah generasi yang cerdas, berani, dan peduli sesama.", "a": "B.J. Habibie", "c": "Indonesia"}, {"t": "Anak yang diberi kesempatan memilih belajar bertanggung jawab atas pilihannya, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Guru yang inspiratif mengubah rasa takut menjadi keberanian mencoba.", "a": "Ken Robinson", "c": "Dunia"}, {"t": "Keteladanan guru sering berbicara lebih kuat daripada nasihat yang panjang, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Guru yang ikhlas meninggalkan jejak kebaikan di hati muridnya.", "a": "Al-Biruni", "c": "Islam"}, {"t": "Mengajar adalah seni menuntun tanpa mematahkan semangat, karena setiap anak memiliki irama belajarnya sendiri. Pendidikan yang merata adalah jalan menuju bangsa yang bermartabat.", "a": "Tan Malaka", "c": "Indonesia"}, {"t": "Belajar bermakna lahir saat anak memahami alasan di balik setiap kegiatan, sebab guru adalah penjaga masa depan yang sedang tumbuh. Dengan demikian, pendidikan menjadi jalan menuju kemanusiaan yang lebih baik.", "a": "Angela Duckworth", "c": "Dunia"}, {"t": "Pertanyaan anak adalah tanda akalnya sedang bekerja, jangan buru-buru dipadamkan, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Ilmu yang diamalkan dengan adab akan menerangi kehidupan.", "a": "Fatimah al-Fihri", "c": "Islam"}, {"t": "Kelas yang hangat membuat pertanyaan kecil tumbuh menjadi keberanian besar, karena adab yang baik membuat ilmu menjadi berkah. Bahasa yang baik dan budi pekerti luhur adalah warisan untuk anak bangsa.", "a": "Sutan Sjahrir", "c": "Indonesia"}, {"t": "Lingkungan belajar yang rapi dan ceria membantu pikiran anak tertata, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Dunia berubah, tetapi kebutuhan anak akan cinta dan teladan tetap sama.", "a": "Carol Dweck", "c": "Dunia"}, {"t": "Setiap anak membawa benih kemampuan yang menunggu dirawat dengan sabar, sebab masa kanak-kanak tidak pernah terulang dua kali. Biasakan anak jujur, disiplin, dan bertanggung jawab sebagai wujud akhlak mulia.", "a": "Jalaluddin Rumi", "c": "Islam"}, {"t": "Anak memahami dunia melalui tangan, mata, telinga, dan hatinya, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Dari kelas kecil inilah masa depan Indonesia sedang disiapkan.", "a": "Cut Nyak Dhien", "c": "Indonesia"}, {"t": "Guru yang tulus menyalakan semangat, bukan sekadar menyampaikan pelajaran, karena perhatian yang tulus membuat anak merasa berharga. Rawatlah rasa ingin tahu itu, sebab ia adalah mesin belajar seumur hidup.", "a": "Daniel Goleman", "c": "Dunia"}, {"t": "Kebiasaan baik yang diulang dengan gembira akan menjadi karakter, karena keberanian bertanya adalah awal dari kebijaksanaan. Jadilah guru yang sabar, karena kesabaran adalah bagian dari dakwah.", "a": "KH Ahmad Dahlan", "c": "Islam"}, {"t": "Guru yang mengenal muridnya akan tahu kapan menuntun dan kapan melepas, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Setiap guru ikut menulis masa depan Indonesia dari ruang kelasnya.", "a": "Pangeran Diponegoro", "c": "Indonesia"}, {"t": "Bahasa yang lembut membuka hati anak sebelum membuka bukunya, sebab anak meniru suasana sebelum memahami kata-kata. Ajarkan anak berpikir kritis tanpa kehilangan empati.", "a": "Benjamin Bloom", "c": "Dunia"}, {"t": "Membaca bersama anak menumbuhkan bahasa sekaligus kedekatan hati, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Maka didiklah dengan ilmu, adab, dan niat yang ikhlas.", "a": "KH Hasyim Asy'ari", "c": "Islam"}, {"t": "Rasa percaya diri anak tumbuh dari keberhasilan kecil yang dirayakan, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Rawatlah semangat kebangsaan melalui bahasa, budaya, dan gotong royong.", "a": "W.R. Soepratman", "c": "Indonesia"}, {"t": "Kedisiplinan yang baik lahir dari pemahaman, bukan rasa takut, karena setiap anak memiliki irama belajarnya sendiri. Anak yang berani berpikir akan berani mengubah masa depannya.", "a": "Maria Montessori", "c": "Dunia"}, {"t": "Guru yang terus belajar akan melahirkan murid yang gemar belajar, sebab guru adalah penjaga masa depan yang sedang tumbuh. Ajarkan anak mencintai ilmu sebagaimana ia mencintai kebaikan.", "a": "Buya Hamka", "c": "Islam"}, {"t": "Kreativitas anak tumbuh ketika ia bebas membayangkan dan mencoba, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Tanamkan kebanggaan pada budaya sendiri tanpa menutup diri dari dunia.", "a": "Mohammad Yamin", "c": "Indonesia"}, {"t": "Pendidikan anak usia dini adalah fondasi karakter, bahasa, dan keberanian, karena adab yang baik membuat ilmu menjadi berkah. Kreativitas dan ketekunan adalah bekal menghadapi masa depan.", "a": "John Dewey", "c": "Dunia"}, {"t": "Anak tidak hanya membutuhkan ilmu, tetapi juga teladan tentang cara hidup, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Jadikan amanah mendidik sebagai jalan pengabdian dan keberkahan.", "a": "Mohammad Natsir", "c": "Islam"}, {"t": "Kesalahan anak bukan akhir pelajaran, melainkan pintu menuju pemahaman baru, sebab masa kanak-kanak tidak pernah terulang dua kali. Anak Indonesia yang berkarakter akan menjaga tanah airnya dengan ilmu.", "a": "E.F.E. Douwes Dekker", "c": "Indonesia"}, {"t": "Setiap hari di sekolah adalah kesempatan menanam nilai yang kelak berbuah, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Jadikan kelas ruang aman untuk bertanya, mencoba, dan bertumbuh.", "a": "Paulo Freire", "c": "Dunia"}, {"t": "Setiap anak membawa benih kemampuan yang menunggu dirawat dengan sabar, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Didiklah akalnya, sucikan hatinya, dan kuatkan akhlaknya.", "a": "Nurcholish Madjid", "c": "Islam"}, {"t": "Kasih sayang dan ketegasan dapat berjalan bersama dalam mendidik, karena keberanian bertanya adalah awal dari kebijaksanaan. Anak yang mengenal bangsanya akan tumbuh dengan jati diri yang kuat.", "a": "Sutan Takdir Alisjahbana", "c": "Indonesia"}, {"t": "Guru yang tulus menyalakan semangat, bukan sekadar menyampaikan pelajaran, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Anak yang gemar membaca akan memiliki banyak jendela menuju dunia.", "a": "Jean Piaget", "c": "Dunia"}, {"t": "Anak yang diberi kesempatan memilih belajar bertanggung jawab atas pilihannya, sebab anak meniru suasana sebelum memahami kata-kata. Rawatlah fitrah anak agar tumbuh berilmu dan berakhlak mulia.", "a": "M. Quraish Shihab", "c": "Islam"}, {"t": "Pendidikan yang hidup menumbuhkan rasa ingin tahu sebelum menuntut jawaban, karena setiap anak memiliki irama belajarnya sendiri. Jadikan sekolah tempat menumbuhkan cinta belajar dan cinta negeri.", "a": "Pramoedya Ananta Toer", "c": "Indonesia"}, {"t": "Mengajar adalah seni menuntun tanpa mematahkan semangat, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Pendidikan yang membebaskan dimulai dari menghargai suara anak.", "a": "Lev Vygotsky", "c": "Dunia"}, {"t": "Anak belajar paling baik ketika ia merasa aman, dihargai, dan berani mencoba, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Setiap anak adalah amanah yang harus dijaga tumbuh kembangnya.", "a": "Azyumardi Azra", "c": "Islam"}, {"t": "Pertanyaan anak adalah tanda akalnya sedang bekerja, jangan buru-buru dipadamkan, sebab guru adalah penjaga masa depan yang sedang tumbuh. Gotong royong di kelas mengajarkan anak arti hidup bersama.", "a": "Taufik Ismail", "c": "Indonesia"}, {"t": "Pendidikan sejati menghubungkan pengetahuan dengan perbuatan nyata, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Hargai perbedaan cara belajar, karena setiap pikiran itu unik.", "a": "Friedrich Froebel", "c": "Dunia"}, {"t": "Lingkungan belajar yang rapi dan ceria membantu pikiran anak tertata, karena adab yang baik membuat ilmu menjadi berkah. Semoga setiap pelajaran menjadi amal yang terus mengalir pahalanya.", "a": "Syed Muhammad Naquib al-Attas", "c": "Islam"}, {"t": "Rasa syukur yang diajarkan sejak dini membuat anak menghargai kehidupan, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Didiklah anak menjadi manusia merdeka yang bertanggung jawab.", "a": "Sapardi Djoko Damono", "c": "Indonesia"}, {"t": "Anak memahami dunia melalui tangan, mata, telinga, dan hatinya, sebab masa kanak-kanak tidak pernah terulang dua kali. Setiap anak berhak atas kesempatan belajar yang bermakna.", "a": "Johann Heinrich Pestalozzi", "c": "Dunia"}, {"t": "Anak belajar berbagi ketika orang dewasa memberi contoh berbagi, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Mulailah pendidikan dari keteladanan, sebab anak belajar dari yang ia lihat.", "a": "Ismail Raji al-Faruqi", "c": "Islam"}, {"t": "Kesalahan anak bukan akhir pelajaran, melainkan pintu menuju pemahaman baru, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Kemerdekaan berpikir harus disertai tanggung jawab dan kesantunan.", "a": "W.S. Rendra", "c": "Indonesia"}, {"t": "Guru yang mengenal muridnya akan tahu kapan menuntun dan kapan melepas, karena keberanian bertanya adalah awal dari kebijaksanaan. Pendidikan terbaik menyiapkan anak untuk hidup, bukan hanya untuk ujian.", "a": "Rabindranath Tagore", "c": "Dunia"}, {"t": "Permainan yang terarah adalah jalan alami anak mengenal dunia, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Tanamkan iman, akhlak, dan semangat menuntut ilmu sejak dini.", "a": "Fazlur Rahman", "c": "Islam"}, {"t": "Membaca bersama anak menumbuhkan bahasa sekaligus kedekatan hati, sebab anak meniru suasana sebelum memahami kata-kata. Semangat perjuangan para pendahulu hidup dalam ketekunan guru hari ini.", "a": "Butet Manurung", "c": "Indonesia"}, {"t": "Anak yang didengar dengan sungguh-sungguh akan belajar menghargai orang lain, karena setiap anak memiliki irama belajarnya sendiri. Belajar bukan perlombaan, melainkan perjalanan menemukan diri.", "a": "Nelson Mandela", "c": "Dunia"}, {"t": "Kedisiplinan yang baik lahir dari pemahaman, bukan rasa takut, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Semoga kelas menjadi taman ilmu yang menumbuhkan generasi saleh dan cerdas.", "a": "Muhammad Iqbal", "c": "Islam"}, {"t": "Keteladanan guru sering berbicara lebih kuat daripada nasihat yang panjang, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Jadilah guru yang menyalakan harapan bagi anak-anak Indonesia.", "a": "Najelaa Shihab", "c": "Indonesia"}, {"t": "Kreativitas anak tumbuh ketika ia bebas membayangkan dan mencoba, sebab guru adalah penjaga masa depan yang sedang tumbuh. Semangat belajar yang dijaga hari ini akan menerangi hari esok.", "a": "Malala Yousafzai", "c": "Dunia"}, {"t": "Belajar bermakna lahir saat anak memahami alasan di balik setiap kegiatan, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Bimbinglah anak mengenal kebenaran dengan hikmah dan kasih sayang.", "a": "Bediuzzaman Said Nursi", "c": "Islam"}, {"t": "Anak tidak hanya membutuhkan ilmu, tetapi juga teladan tentang cara hidup, karena adab yang baik membuat ilmu menjadi berkah. Bangunlah generasi yang cerdas, berani, dan peduli sesama.", "a": "Itje Chodidjah", "c": "Indonesia"}, {"t": "Kelas yang hangat membuat pertanyaan kecil tumbuh menjadi keberanian besar, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Guru yang inspiratif mengubah rasa takut menjadi keberanian mencoba.", "a": "Albert Einstein", "c": "Dunia"}, {"t": "Setiap hari di sekolah adalah kesempatan menanam nilai yang kelak berbuah, sebab masa kanak-kanak tidak pernah terulang dua kali. Guru yang ikhlas meninggalkan jejak kebaikan di hati muridnya.", "a": "Ibnu Miskawaih", "c": "Islam"}, {"t": "Setiap anak membawa benih kemampuan yang menunggu dirawat dengan sabar, karena keberanian bertanya adalah awal dari kebijaksanaan. Pendidikan yang merata adalah jalan menuju bangsa yang bermartabat.", "a": "Armijn Pane", "c": "Indonesia"}, {"t": "Anak memahami dunia melalui tangan, mata, telinga, dan hatinya, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Dengan demikian, pendidikan menjadi jalan menuju kemanusiaan yang lebih baik.", "a": "Socrates", "c": "Dunia"}, {"t": "Guru yang tulus menyalakan semangat, bukan sekadar menyampaikan pelajaran, sebab anak meniru suasana sebelum memahami kata-kata. Ilmu yang diamalkan dengan adab akan menerangi kehidupan.", "a": "Al-Ghazali", "c": "Islam"}, {"t": "Kebiasaan baik yang diulang dengan gembira akan menjadi karakter, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Bahasa yang baik dan budi pekerti luhur adalah warisan untuk anak bangsa.", "a": "Ki Hajar Dewantara", "c": "Indonesia"}, {"t": "Pendidikan yang hidup menumbuhkan rasa ingin tahu sebelum menuntut jawaban, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Dunia berubah, tetapi kebutuhan anak akan cinta dan teladan tetap sama.", "a": "Plato", "c": "Dunia"}, {"t": "Bahasa yang lembut membuka hati anak sebelum membuka bukunya, karena setiap anak memiliki irama belajarnya sendiri. Biasakan anak jujur, disiplin, dan bertanggung jawab sebagai wujud akhlak mulia.", "a": "Ibnu Khaldun", "c": "Islam"}, {"t": "Anak belajar paling baik ketika ia merasa aman, dihargai, dan berani mencoba, sebab guru adalah penjaga masa depan yang sedang tumbuh. Dari kelas kecil inilah masa depan Indonesia sedang disiapkan.", "a": "Dewi Sartika", "c": "Indonesia"}, {"t": "Rasa percaya diri anak tumbuh dari keberhasilan kecil yang dirayakan, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Rawatlah rasa ingin tahu itu, sebab ia adalah mesin belajar seumur hidup.", "a": "Aristoteles", "c": "Dunia"}, {"t": "Pendidikan sejati menghubungkan pengetahuan dengan perbuatan nyata, sebab guru adalah penjaga masa depan yang sedang tumbuh. Jadilah guru yang sabar, karena kesabaran adalah bagian dari dakwah.", "a": "Ibnu Sina", "c": "Islam"}, {"t": "Guru yang terus belajar akan melahirkan murid yang gemar belajar, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Setiap guru ikut menulis masa depan Indonesia dari ruang kelasnya.", "a": "R.A. Kartini", "c": "Indonesia"}, {"t": "Rasa syukur yang diajarkan sejak dini membuat anak menghargai kehidupan, karena adab yang baik membuat ilmu menjadi berkah. Ajarkan anak berpikir kritis tanpa kehilangan empati.", "a": "Confucius", "c": "Dunia"}, {"t": "Pendidikan anak usia dini adalah fondasi karakter, bahasa, dan keberanian, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Maka didiklah dengan ilmu, adab, dan niat yang ikhlas.", "a": "Al-Farabi", "c": "Islam"}, {"t": "Anak belajar berbagi ketika orang dewasa memberi contoh berbagi, sebab masa kanak-kanak tidak pernah terulang dua kali. Rawatlah semangat kebangsaan melalui bahasa, budaya, dan gotong royong.", "a": "Rohana Kudus", "c": "Indonesia"}, {"t": "Kesalahan anak bukan akhir pelajaran, melainkan pintu menuju pemahaman baru, karena keberanian bertanya adalah awal dari kebijaksanaan. Anak yang berani berpikir akan berani mengubah masa depannya.", "a": "Lao Tzu", "c": "Dunia"}, {"t": "Setiap hari di sekolah adalah kesempatan menanam nilai yang kelak berbuah, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Ajarkan anak mencintai ilmu sebagaimana ia mencintai kebaikan.", "a": "Ibnu Rusyd", "c": "Islam"}, {"t": "Permainan yang terarah adalah jalan alami anak mengenal dunia, sebab anak meniru suasana sebelum memahami kata-kata. Tanamkan kebanggaan pada budaya sendiri tanpa menutup diri dari dunia.", "a": "Maria Walanda Maramis", "c": "Indonesia"}, {"t": "Kasih sayang dan ketegasan dapat berjalan bersama dalam mendidik, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Kreativitas dan ketekunan adalah bekal menghadapi masa depan.", "a": "Mahatma Gandhi", "c": "Dunia"}, {"t": "Anak yang didengar dengan sungguh-sungguh akan belajar menghargai orang lain, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Jadikan amanah mendidik sebagai jalan pengabdian dan keberkahan.", "a": "Imam Syafi'i", "c": "Islam"}, {"t": "Anak yang diberi kesempatan memilih belajar bertanggung jawab atas pilihannya, karena setiap anak memiliki irama belajarnya sendiri. Anak Indonesia yang berkarakter akan menjaga tanah airnya dengan ilmu.", "a": "Soekarno", "c": "Indonesia"}, {"t": "Keteladanan guru sering berbicara lebih kuat daripada nasihat yang panjang, sebab guru adalah penjaga masa depan yang sedang tumbuh. Jadikan kelas ruang aman untuk bertanya, mencoba, dan bertumbuh.", "a": "Helen Keller", "c": "Dunia"}, {"t": "Mengajar adalah seni menuntun tanpa mematahkan semangat, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Didiklah akalnya, sucikan hatinya, dan kuatkan akhlaknya.", "a": "Al-Khawarizmi", "c": "Islam"}, {"t": "Belajar bermakna lahir saat anak memahami alasan di balik setiap kegiatan, karena adab yang baik membuat ilmu menjadi berkah. Anak yang mengenal bangsanya akan tumbuh dengan jati diri yang kuat.", "a": "Mohammad Hatta", "c": "Indonesia"}, {"t": "Pertanyaan anak adalah tanda akalnya sedang bekerja, jangan buru-buru dipadamkan, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Anak yang gemar membaca akan memiliki banyak jendela menuju dunia.", "a": "Anne Sullivan", "c": "Dunia"}, {"t": "Kelas yang hangat membuat pertanyaan kecil tumbuh menjadi keberanian besar, sebab masa kanak-kanak tidak pernah terulang dua kali. Rawatlah fitrah anak agar tumbuh berilmu dan berakhlak mulia.", "a": "Ibnu al-Haytham", "c": "Islam"}, {"t": "Lingkungan belajar yang rapi dan ceria membantu pikiran anak tertata, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Jadikan sekolah tempat menumbuhkan cinta belajar dan cinta negeri.", "a": "B.J. Habibie", "c": "Indonesia"}, {"t": "Setiap anak membawa benih kemampuan yang menunggu dirawat dengan sabar, karena perhatian yang tulus membuat anak merasa berharga. Pendidikan yang membebaskan dimulai dari menghargai suara anak.", "a": "Howard Gardner", "c": "Dunia"}, {"t": "Anak memahami dunia melalui tangan, mata, telinga, dan hatinya, karena keberanian bertanya adalah awal dari kebijaksanaan. Setiap anak adalah amanah yang harus dijaga tumbuh kembangnya.", "a": "Al-Biruni", "c": "Islam"}, {"t": "Anak belajar berbagi ketika orang dewasa memberi contoh berbagi, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Gotong royong di kelas mengajarkan anak arti hidup bersama.", "a": "Tan Malaka", "c": "Indonesia"}, {"t": "Kebiasaan baik yang diulang dengan gembira akan menjadi karakter, sebab anak meniru suasana sebelum memahami kata-kata. Hargai perbedaan cara belajar, karena setiap pikiran itu unik.", "a": "Jerome Bruner", "c": "Dunia"}, {"t": "Guru yang mengenal muridnya akan tahu kapan menuntun dan kapan melepas, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Semoga setiap pelajaran menjadi amal yang terus mengalir pahalanya.", "a": "Fatimah al-Fihri", "c": "Islam"}, {"t": "Bahasa yang lembut membuka hati anak sebelum membuka bukunya, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Didiklah anak menjadi manusia merdeka yang bertanggung jawab.", "a": "Sutan Sjahrir", "c": "Indonesia"}, {"t": "Membaca bersama anak menumbuhkan bahasa sekaligus kedekatan hati, karena setiap anak memiliki irama belajarnya sendiri. Setiap anak berhak atas kesempatan belajar yang bermakna.", "a": "Erik Erikson", "c": "Dunia"}, {"t": "Rasa percaya diri anak tumbuh dari keberhasilan kecil yang dirayakan, sebab guru adalah penjaga masa depan yang sedang tumbuh. Mulailah pendidikan dari keteladanan, sebab anak belajar dari yang ia lihat.", "a": "Jalaluddin Rumi", "c": "Islam"}, {"t": "Kedisiplinan yang baik lahir dari pemahaman, bukan rasa takut, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Kemerdekaan berpikir harus disertai tanggung jawab dan kesantunan.", "a": "Cut Nyak Dhien", "c": "Indonesia"}, {"t": "Guru yang terus belajar akan melahirkan murid yang gemar belajar, karena adab yang baik membuat ilmu menjadi berkah. Pendidikan terbaik menyiapkan anak untuk hidup, bukan hanya untuk ujian.", "a": "Abraham Maslow", "c": "Dunia"}, {"t": "Kreativitas anak tumbuh ketika ia bebas membayangkan dan mencoba, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Tanamkan iman, akhlak, dan semangat menuntut ilmu sejak dini.", "a": "KH Ahmad Dahlan", "c": "Islam"}, {"t": "Pendidikan anak usia dini adalah fondasi karakter, bahasa, dan keberanian, sebab masa kanak-kanak tidak pernah terulang dua kali. Semangat perjuangan para pendahulu hidup dalam ketekunan guru hari ini.", "a": "Pangeran Diponegoro", "c": "Indonesia"}, {"t": "Anak tidak hanya membutuhkan ilmu, tetapi juga teladan tentang cara hidup, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Belajar bukan perlombaan, melainkan perjalanan menemukan diri.", "a": "Carl Rogers", "c": "Dunia"}, {"t": "Kelas yang hangat membuat pertanyaan kecil tumbuh menjadi keberanian besar, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Semoga kelas menjadi taman ilmu yang menumbuhkan generasi saleh dan cerdas.", "a": "KH Hasyim Asy'ari", "c": "Islam"}, {"t": "Setiap hari di sekolah adalah kesempatan menanam nilai yang kelak berbuah, karena keberanian bertanya adalah awal dari kebijaksanaan. Jadilah guru yang menyalakan harapan bagi anak-anak Indonesia.", "a": "W.R. Soepratman", "c": "Indonesia"}, {"t": "Setiap anak membawa benih kemampuan yang menunggu dirawat dengan sabar, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Semangat belajar yang dijaga hari ini akan menerangi hari esok.", "a": "Albert Bandura", "c": "Dunia"}, {"t": "Kasih sayang dan ketegasan dapat berjalan bersama dalam mendidik, sebab anak meniru suasana sebelum memahami kata-kata. Bimbinglah anak mengenal kebenaran dengan hikmah dan kasih sayang.", "a": "Buya Hamka", "c": "Islam"}, {"t": "Guru yang tulus menyalakan semangat, bukan sekadar menyampaikan pelajaran, karena setiap anak memiliki irama belajarnya sendiri. Bangunlah generasi yang cerdas, berani, dan peduli sesama.", "a": "Mohammad Yamin", "c": "Indonesia"}, {"t": "Anak yang diberi kesempatan memilih belajar bertanggung jawab atas pilihannya, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Guru yang inspiratif mengubah rasa takut menjadi keberanian mencoba.", "a": "Ken Robinson", "c": "Dunia"}, {"t": "Pendidikan yang hidup menumbuhkan rasa ingin tahu sebelum menuntut jawaban, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Guru yang ikhlas meninggalkan jejak kebaikan di hati muridnya.", "a": "Mohammad Natsir", "c": "Islam"}, {"t": "Mengajar adalah seni menuntun tanpa mematahkan semangat, sebab guru adalah penjaga masa depan yang sedang tumbuh. Pendidikan yang merata adalah jalan menuju bangsa yang bermartabat.", "a": "E.F.E. Douwes Dekker", "c": "Indonesia"}, {"t": "Anak belajar paling baik ketika ia merasa aman, dihargai, dan berani mencoba, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Dengan demikian, pendidikan menjadi jalan menuju kemanusiaan yang lebih baik.", "a": "Angela Duckworth", "c": "Dunia"}, {"t": "Pertanyaan anak adalah tanda akalnya sedang bekerja, jangan buru-buru dipadamkan, karena adab yang baik membuat ilmu menjadi berkah. Ilmu yang diamalkan dengan adab akan menerangi kehidupan.", "a": "Nurcholish Madjid", "c": "Islam"}, {"t": "Pendidikan sejati menghubungkan pengetahuan dengan perbuatan nyata, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Bahasa yang baik dan budi pekerti luhur adalah warisan untuk anak bangsa.", "a": "Sutan Takdir Alisjahbana", "c": "Indonesia"}, {"t": "Lingkungan belajar yang rapi dan ceria membantu pikiran anak tertata, sebab masa kanak-kanak tidak pernah terulang dua kali. Dunia berubah, tetapi kebutuhan anak akan cinta dan teladan tetap sama.", "a": "Carol Dweck", "c": "Dunia"}, {"t": "Rasa syukur yang diajarkan sejak dini membuat anak menghargai kehidupan, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Biasakan anak jujur, disiplin, dan bertanggung jawab sebagai wujud akhlak mulia.", "a": "M. Quraish Shihab", "c": "Islam"}, {"t": "Pendidikan anak usia dini adalah fondasi karakter, bahasa, dan keberanian, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Dari kelas kecil inilah masa depan Indonesia sedang disiapkan.", "a": "Pramoedya Ananta Toer", "c": "Indonesia"}, {"t": "Anak belajar berbagi ketika orang dewasa memberi contoh berbagi, karena keberanian bertanya adalah awal dari kebijaksanaan. Rawatlah rasa ingin tahu itu, sebab ia adalah mesin belajar seumur hidup.", "a": "Daniel Goleman", "c": "Dunia"}, {"t": "Kesalahan anak bukan akhir pelajaran, melainkan pintu menuju pemahaman baru, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Jadilah guru yang sabar, karena kesabaran adalah bagian dari dakwah.", "a": "Azyumardi Azra", "c": "Islam"}, {"t": "Guru yang mengenal muridnya akan tahu kapan menuntun dan kapan melepas, sebab anak meniru suasana sebelum memahami kata-kata. Setiap guru ikut menulis masa depan Indonesia dari ruang kelasnya.", "a": "Taufik Ismail", "c": "Indonesia"}, {"t": "Permainan yang terarah adalah jalan alami anak mengenal dunia, karena setiap anak memiliki irama belajarnya sendiri. Ajarkan anak berpikir kritis tanpa kehilangan empati.", "a": "Benjamin Bloom", "c": "Dunia"}, {"t": "Membaca bersama anak menumbuhkan bahasa sekaligus kedekatan hati, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Maka didiklah dengan ilmu, adab, dan niat yang ikhlas.", "a": "Syed Muhammad Naquib al-Attas", "c": "Islam"}, {"t": "Anak yang didengar dengan sungguh-sungguh akan belajar menghargai orang lain, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Rawatlah semangat kebangsaan melalui bahasa, budaya, dan gotong royong.", "a": "Sapardi Djoko Damono", "c": "Indonesia"}, {"t": "Kedisiplinan yang baik lahir dari pemahaman, bukan rasa takut, sebab guru adalah penjaga masa depan yang sedang tumbuh. Anak yang berani berpikir akan berani mengubah masa depannya.", "a": "Maria Montessori", "c": "Dunia"}, {"t": "Keteladanan guru sering berbicara lebih kuat daripada nasihat yang panjang, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Ajarkan anak mencintai ilmu sebagaimana ia mencintai kebaikan.", "a": "Ismail Raji al-Faruqi", "c": "Islam"}, {"t": "Kreativitas anak tumbuh ketika ia bebas membayangkan dan mencoba, karena adab yang baik membuat ilmu menjadi berkah. Tanamkan kebanggaan pada budaya sendiri tanpa menutup diri dari dunia.", "a": "W.S. Rendra", "c": "Indonesia"}, {"t": "Belajar bermakna lahir saat anak memahami alasan di balik setiap kegiatan, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Kreativitas dan ketekunan adalah bekal menghadapi masa depan.", "a": "John Dewey", "c": "Dunia"}, {"t": "Anak tidak hanya membutuhkan ilmu, tetapi juga teladan tentang cara hidup, sebab masa kanak-kanak tidak pernah terulang dua kali. Jadikan amanah mendidik sebagai jalan pengabdian dan keberkahan.", "a": "Fazlur Rahman", "c": "Islam"}, {"t": "Kelas yang hangat membuat pertanyaan kecil tumbuh menjadi keberanian besar, karena keberanian bertanya adalah awal dari kebijaksanaan. Anak Indonesia yang berkarakter akan menjaga tanah airnya dengan ilmu.", "a": "Butet Manurung", "c": "Indonesia"}, {"t": "Lingkungan belajar yang rapi dan ceria membantu pikiran anak tertata, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Jadikan kelas ruang aman untuk bertanya, mencoba, dan bertumbuh.", "a": "Paulo Freire", "c": "Dunia"}, {"t": "Setiap anak membawa benih kemampuan yang menunggu dirawat dengan sabar, sebab anak meniru suasana sebelum memahami kata-kata. Didiklah akalnya, sucikan hatinya, dan kuatkan akhlaknya.", "a": "Muhammad Iqbal", "c": "Islam"}, {"t": "Anak memahami dunia melalui tangan, mata, telinga, dan hatinya, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Anak yang mengenal bangsanya akan tumbuh dengan jati diri yang kuat.", "a": "Najelaa Shihab", "c": "Indonesia"}, {"t": "Guru yang tulus menyalakan semangat, bukan sekadar menyampaikan pelajaran, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Anak yang gemar membaca akan memiliki banyak jendela menuju dunia.", "a": "Jean Piaget", "c": "Dunia"}, {"t": "Kebiasaan baik yang diulang dengan gembira akan menjadi karakter, karena setiap anak memiliki irama belajarnya sendiri. Rawatlah fitrah anak agar tumbuh berilmu dan berakhlak mulia.", "a": "Bediuzzaman Said Nursi", "c": "Islam"}, {"t": "Pendidikan yang hidup menumbuhkan rasa ingin tahu sebelum menuntut jawaban, sebab guru adalah penjaga masa depan yang sedang tumbuh. Jadikan sekolah tempat menumbuhkan cinta belajar dan cinta negeri.", "a": "Itje Chodidjah", "c": "Indonesia"}, {"t": "Bahasa yang lembut membuka hati anak sebelum membuka bukunya, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Pendidikan yang membebaskan dimulai dari menghargai suara anak.", "a": "Lev Vygotsky", "c": "Dunia"}, {"t": "Anak belajar paling baik ketika ia merasa aman, dihargai, dan berani mencoba, karena adab yang baik membuat ilmu menjadi berkah. Setiap anak adalah amanah yang harus dijaga tumbuh kembangnya.", "a": "Ibnu Miskawaih", "c": "Islam"}, {"t": "Rasa percaya diri anak tumbuh dari keberhasilan kecil yang dirayakan, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Gotong royong di kelas mengajarkan anak arti hidup bersama.", "a": "Armijn Pane", "c": "Indonesia"}, {"t": "Pendidikan sejati menghubungkan pengetahuan dengan perbuatan nyata, karena adab yang baik membuat ilmu menjadi berkah. Hargai perbedaan cara belajar, karena setiap pikiran itu unik.", "a": "Friedrich Froebel", "c": "Dunia"}, {"t": "Guru yang terus belajar akan melahirkan murid yang gemar belajar, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Semoga setiap pelajaran menjadi amal yang terus mengalir pahalanya.", "a": "Al-Ghazali", "c": "Islam"}, {"t": "Rasa syukur yang diajarkan sejak dini membuat anak menghargai kehidupan, sebab masa kanak-kanak tidak pernah terulang dua kali. Didiklah anak menjadi manusia merdeka yang bertanggung jawab.", "a": "Ki Hajar Dewantara", "c": "Indonesia"}, {"t": "Pendidikan anak usia dini adalah fondasi karakter, bahasa, dan keberanian, karena keberanian bertanya adalah awal dari kebijaksanaan. Setiap anak berhak atas kesempatan belajar yang bermakna.", "a": "Johann Heinrich Pestalozzi", "c": "Dunia"}, {"t": "Anak tidak hanya membutuhkan ilmu, tetapi juga teladan tentang cara hidup, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Mulailah pendidikan dari keteladanan, sebab anak belajar dari yang ia lihat.", "a": "Ibnu Khaldun", "c": "Islam"}, {"t": "Kesalahan anak bukan akhir pelajaran, melainkan pintu menuju pemahaman baru, sebab anak meniru suasana sebelum memahami kata-kata. Kemerdekaan berpikir harus disertai tanggung jawab dan kesantunan.", "a": "Dewi Sartika", "c": "Indonesia"}, {"t": "Setiap hari di sekolah adalah kesempatan menanam nilai yang kelak berbuah, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Pendidikan terbaik menyiapkan anak untuk hidup, bukan hanya untuk ujian.", "a": "Rabindranath Tagore", "c": "Dunia"}, {"t": "Permainan yang terarah adalah jalan alami anak mengenal dunia, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Tanamkan iman, akhlak, dan semangat menuntut ilmu sejak dini.", "a": "Ibnu Sina", "c": "Islam"}, {"t": "Kasih sayang dan ketegasan dapat berjalan bersama dalam mendidik, karena setiap anak memiliki irama belajarnya sendiri. Semangat perjuangan para pendahulu hidup dalam ketekunan guru hari ini.", "a": "R.A. Kartini", "c": "Indonesia"}, {"t": "Anak yang didengar dengan sungguh-sungguh akan belajar menghargai orang lain, sebab guru adalah penjaga masa depan yang sedang tumbuh. Belajar bukan perlombaan, melainkan perjalanan menemukan diri.", "a": "Nelson Mandela", "c": "Dunia"}, {"t": "Anak yang diberi kesempatan memilih belajar bertanggung jawab atas pilihannya, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Semoga kelas menjadi taman ilmu yang menumbuhkan generasi saleh dan cerdas.", "a": "Al-Farabi", "c": "Islam"}, {"t": "Keteladanan guru sering berbicara lebih kuat daripada nasihat yang panjang, karena adab yang baik membuat ilmu menjadi berkah. Jadilah guru yang menyalakan harapan bagi anak-anak Indonesia.", "a": "Rohana Kudus", "c": "Indonesia"}, {"t": "Mengajar adalah seni menuntun tanpa mematahkan semangat, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Semangat belajar yang dijaga hari ini akan menerangi hari esok.", "a": "Malala Yousafzai", "c": "Dunia"}, {"t": "Belajar bermakna lahir saat anak memahami alasan di balik setiap kegiatan, sebab masa kanak-kanak tidak pernah terulang dua kali. Bimbinglah anak mengenal kebenaran dengan hikmah dan kasih sayang.", "a": "Ibnu Rusyd", "c": "Islam"}, {"t": "Pertanyaan anak adalah tanda akalnya sedang bekerja, jangan buru-buru dipadamkan, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Bangunlah generasi yang cerdas, berani, dan peduli sesama.", "a": "Maria Walanda Maramis", "c": "Indonesia"}, {"t": "Kelas yang hangat membuat pertanyaan kecil tumbuh menjadi keberanian besar, karena perhatian yang tulus membuat anak merasa berharga. Guru yang inspiratif mengubah rasa takut menjadi keberanian mencoba.", "a": "Albert Einstein", "c": "Dunia"}, {"t": "Lingkungan belajar yang rapi dan ceria membantu pikiran anak tertata, karena keberanian bertanya adalah awal dari kebijaksanaan. Guru yang ikhlas meninggalkan jejak kebaikan di hati muridnya.", "a": "Imam Syafi'i", "c": "Islam"}, {"t": "Rasa syukur yang diajarkan sejak dini membuat anak menghargai kehidupan, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Pendidikan yang merata adalah jalan menuju bangsa yang bermartabat.", "a": "Soekarno", "c": "Indonesia"}, {"t": "Anak memahami dunia melalui tangan, mata, telinga, dan hatinya, sebab anak meniru suasana sebelum memahami kata-kata. Dengan demikian, pendidikan menjadi jalan menuju kemanusiaan yang lebih baik.", "a": "Socrates", "c": "Dunia"}, {"t": "Anak belajar berbagi ketika orang dewasa memberi contoh berbagi, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Ilmu yang diamalkan dengan adab akan menerangi kehidupan.", "a": "Al-Khawarizmi", "c": "Islam"}, {"t": "Kebiasaan baik yang diulang dengan gembira akan menjadi karakter, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Bahasa yang baik dan budi pekerti luhur adalah warisan untuk anak bangsa.", "a": "Mohammad Hatta", "c": "Indonesia"}, {"t": "Guru yang mengenal muridnya akan tahu kapan menuntun dan kapan melepas, karena setiap anak memiliki irama belajarnya sendiri. Dunia berubah, tetapi kebutuhan anak akan cinta dan teladan tetap sama.", "a": "Plato", "c": "Dunia"}, {"t": "Bahasa yang lembut membuka hati anak sebelum membuka bukunya, sebab guru adalah penjaga masa depan yang sedang tumbuh. Biasakan anak jujur, disiplin, dan bertanggung jawab sebagai wujud akhlak mulia.", "a": "Ibnu al-Haytham", "c": "Islam"}, {"t": "Membaca bersama anak menumbuhkan bahasa sekaligus kedekatan hati, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Dari kelas kecil inilah masa depan Indonesia sedang disiapkan.", "a": "B.J. Habibie", "c": "Indonesia"}, {"t": "Rasa percaya diri anak tumbuh dari keberhasilan kecil yang dirayakan, karena adab yang baik membuat ilmu menjadi berkah. Rawatlah rasa ingin tahu itu, sebab ia adalah mesin belajar seumur hidup.", "a": "Aristoteles", "c": "Dunia"}, {"t": "Kedisiplinan yang baik lahir dari pemahaman, bukan rasa takut, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Jadilah guru yang sabar, karena kesabaran adalah bagian dari dakwah.", "a": "Al-Biruni", "c": "Islam"}, {"t": "Guru yang terus belajar akan melahirkan murid yang gemar belajar, sebab masa kanak-kanak tidak pernah terulang dua kali. Setiap guru ikut menulis masa depan Indonesia dari ruang kelasnya.", "a": "Tan Malaka", "c": "Indonesia"}, {"t": "Kreativitas anak tumbuh ketika ia bebas membayangkan dan mencoba, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Ajarkan anak berpikir kritis tanpa kehilangan empati.", "a": "Confucius", "c": "Dunia"}, {"t": "Belajar bermakna lahir saat anak memahami alasan di balik setiap kegiatan, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Maka didiklah dengan ilmu, adab, dan niat yang ikhlas.", "a": "Fatimah al-Fihri", "c": "Islam"}, {"t": "Anak tidak hanya membutuhkan ilmu, tetapi juga teladan tentang cara hidup, karena keberanian bertanya adalah awal dari kebijaksanaan. Rawatlah semangat kebangsaan melalui bahasa, budaya, dan gotong royong.", "a": "Sutan Sjahrir", "c": "Indonesia"}, {"t": "Kelas yang hangat membuat pertanyaan kecil tumbuh menjadi keberanian besar, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Anak yang berani berpikir akan berani mengubah masa depannya.", "a": "Lao Tzu", "c": "Dunia"}, {"t": "Setiap hari di sekolah adalah kesempatan menanam nilai yang kelak berbuah, sebab anak meniru suasana sebelum memahami kata-kata. Ajarkan anak mencintai ilmu sebagaimana ia mencintai kebaikan.", "a": "Jalaluddin Rumi", "c": "Islam"}, {"t": "Setiap anak membawa benih kemampuan yang menunggu dirawat dengan sabar, karena setiap anak memiliki irama belajarnya sendiri. Tanamkan kebanggaan pada budaya sendiri tanpa menutup diri dari dunia.", "a": "Cut Nyak Dhien", "c": "Indonesia"}, {"t": "Kasih sayang dan ketegasan dapat berjalan bersama dalam mendidik, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Kreativitas dan ketekunan adalah bekal menghadapi masa depan.", "a": "Mahatma Gandhi", "c": "Dunia"}, {"t": "Guru yang tulus menyalakan semangat, bukan sekadar menyampaikan pelajaran, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Jadikan amanah mendidik sebagai jalan pengabdian dan keberkahan.", "a": "KH Ahmad Dahlan", "c": "Islam"}, {"t": "Anak yang diberi kesempatan memilih belajar bertanggung jawab atas pilihannya, sebab guru adalah penjaga masa depan yang sedang tumbuh. Anak Indonesia yang berkarakter akan menjaga tanah airnya dengan ilmu.", "a": "Pangeran Diponegoro", "c": "Indonesia"}, {"t": "Pendidikan yang hidup menumbuhkan rasa ingin tahu sebelum menuntut jawaban, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Jadikan kelas ruang aman untuk bertanya, mencoba, dan bertumbuh.", "a": "Helen Keller", "c": "Dunia"}, {"t": "Mengajar adalah seni menuntun tanpa mematahkan semangat, karena adab yang baik membuat ilmu menjadi berkah. Didiklah akalnya, sucikan hatinya, dan kuatkan akhlaknya.", "a": "KH Hasyim Asy'ari", "c": "Islam"}, {"t": "Anak belajar paling baik ketika ia merasa aman, dihargai, dan berani mencoba, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Anak yang mengenal bangsanya akan tumbuh dengan jati diri yang kuat.", "a": "W.R. Soepratman", "c": "Indonesia"}, {"t": "Pertanyaan anak adalah tanda akalnya sedang bekerja, jangan buru-buru dipadamkan, sebab masa kanak-kanak tidak pernah terulang dua kali. Anak yang gemar membaca akan memiliki banyak jendela menuju dunia.", "a": "Anne Sullivan", "c": "Dunia"}, {"t": "Pendidikan sejati menghubungkan pengetahuan dengan perbuatan nyata, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Rawatlah fitrah anak agar tumbuh berilmu dan berakhlak mulia.", "a": "Buya Hamka", "c": "Islam"}, {"t": "Guru yang terus belajar akan melahirkan murid yang gemar belajar, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Jadikan sekolah tempat menumbuhkan cinta belajar dan cinta negeri.", "a": "Mohammad Yamin", "c": "Indonesia"}, {"t": "Rasa syukur yang diajarkan sejak dini membuat anak menghargai kehidupan, karena keberanian bertanya adalah awal dari kebijaksanaan. Pendidikan yang membebaskan dimulai dari menghargai suara anak.", "a": "Howard Gardner", "c": "Dunia"}, {"t": "Pendidikan anak usia dini adalah fondasi karakter, bahasa, dan keberanian, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Setiap anak adalah amanah yang harus dijaga tumbuh kembangnya.", "a": "Mohammad Natsir", "c": "Islam"}, {"t": "Anak belajar berbagi ketika orang dewasa memberi contoh berbagi, sebab anak meniru suasana sebelum memahami kata-kata. Gotong royong di kelas mengajarkan anak arti hidup bersama.", "a": "E.F.E. Douwes Dekker", "c": "Indonesia"}, {"t": "Kesalahan anak bukan akhir pelajaran, melainkan pintu menuju pemahaman baru, karena setiap anak memiliki irama belajarnya sendiri. Hargai perbedaan cara belajar, karena setiap pikiran itu unik.", "a": "Jerome Bruner", "c": "Dunia"}, {"t": "Guru yang mengenal muridnya akan tahu kapan menuntun dan kapan melepas, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Semoga setiap pelajaran menjadi amal yang terus mengalir pahalanya.", "a": "Nurcholish Madjid", "c": "Islam"}, {"t": "Permainan yang terarah adalah jalan alami anak mengenal dunia, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Didiklah anak menjadi manusia merdeka yang bertanggung jawab.", "a": "Sutan Takdir Alisjahbana", "c": "Indonesia"}, {"t": "Membaca bersama anak menumbuhkan bahasa sekaligus kedekatan hati, sebab guru adalah penjaga masa depan yang sedang tumbuh. Setiap anak berhak atas kesempatan belajar yang bermakna.", "a": "Erik Erikson", "c": "Dunia"}, {"t": "Anak yang didengar dengan sungguh-sungguh akan belajar menghargai orang lain, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Mulailah pendidikan dari keteladanan, sebab anak belajar dari yang ia lihat.", "a": "M. Quraish Shihab", "c": "Islam"}, {"t": "Kedisiplinan yang baik lahir dari pemahaman, bukan rasa takut, karena adab yang baik membuat ilmu menjadi berkah. Kemerdekaan berpikir harus disertai tanggung jawab dan kesantunan.", "a": "Pramoedya Ananta Toer", "c": "Indonesia"}, {"t": "Keteladanan guru sering berbicara lebih kuat daripada nasihat yang panjang, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Pendidikan terbaik menyiapkan anak untuk hidup, bukan hanya untuk ujian.", "a": "Abraham Maslow", "c": "Dunia"}, {"t": "Kreativitas anak tumbuh ketika ia bebas membayangkan dan mencoba, sebab masa kanak-kanak tidak pernah terulang dua kali. Tanamkan iman, akhlak, dan semangat menuntut ilmu sejak dini.", "a": "Azyumardi Azra", "c": "Islam"}, {"t": "Belajar bermakna lahir saat anak memahami alasan di balik setiap kegiatan, karena keberanian bertanya adalah awal dari kebijaksanaan. Semangat perjuangan para pendahulu hidup dalam ketekunan guru hari ini.", "a": "Taufik Ismail", "c": "Indonesia"}, {"t": "Pertanyaan anak adalah tanda akalnya sedang bekerja, jangan buru-buru dipadamkan, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Belajar bukan perlombaan, melainkan perjalanan menemukan diri.", "a": "Carl Rogers", "c": "Dunia"}, {"t": "Kelas yang hangat membuat pertanyaan kecil tumbuh menjadi keberanian besar, sebab anak meniru suasana sebelum memahami kata-kata. Semoga kelas menjadi taman ilmu yang menumbuhkan generasi saleh dan cerdas.", "a": "Syed Muhammad Naquib al-Attas", "c": "Islam"}, {"t": "Lingkungan belajar yang rapi dan ceria membantu pikiran anak tertata, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Jadilah guru yang menyalakan harapan bagi anak-anak Indonesia.", "a": "Sapardi Djoko Damono", "c": "Indonesia"}, {"t": "Setiap anak membawa benih kemampuan yang menunggu dirawat dengan sabar, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Semangat belajar yang dijaga hari ini akan menerangi hari esok.", "a": "Albert Bandura", "c": "Dunia"}, {"t": "Anak memahami dunia melalui tangan, mata, telinga, dan hatinya, karena setiap anak memiliki irama belajarnya sendiri. Bimbinglah anak mengenal kebenaran dengan hikmah dan kasih sayang.", "a": "Ismail Raji al-Faruqi", "c": "Islam"}, {"t": "Guru yang tulus menyalakan semangat, bukan sekadar menyampaikan pelajaran, sebab guru adalah penjaga masa depan yang sedang tumbuh. Bangunlah generasi yang cerdas, berani, dan peduli sesama.", "a": "W.S. Rendra", "c": "Indonesia"}, {"t": "Kebiasaan baik yang diulang dengan gembira akan menjadi karakter, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Guru yang inspiratif mengubah rasa takut menjadi keberanian mencoba.", "a": "Ken Robinson", "c": "Dunia"}, {"t": "Pendidikan yang hidup menumbuhkan rasa ingin tahu sebelum menuntut jawaban, karena adab yang baik membuat ilmu menjadi berkah. Guru yang ikhlas meninggalkan jejak kebaikan di hati muridnya.", "a": "Fazlur Rahman", "c": "Islam"}, {"t": "Bahasa yang lembut membuka hati anak sebelum membuka bukunya, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Pendidikan yang merata adalah jalan menuju bangsa yang bermartabat.", "a": "Butet Manurung", "c": "Indonesia"}, {"t": "Anak belajar paling baik ketika ia merasa aman, dihargai, dan berani mencoba, sebab masa kanak-kanak tidak pernah terulang dua kali. Dengan demikian, pendidikan menjadi jalan menuju kemanusiaan yang lebih baik.", "a": "Angela Duckworth", "c": "Dunia"}, {"t": "Rasa percaya diri anak tumbuh dari keberhasilan kecil yang dirayakan, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Ilmu yang diamalkan dengan adab akan menerangi kehidupan.", "a": "Muhammad Iqbal", "c": "Islam"}, {"t": "Pendidikan sejati menghubungkan pengetahuan dengan perbuatan nyata, sebab masa kanak-kanak tidak pernah terulang dua kali. Bahasa yang baik dan budi pekerti luhur adalah warisan untuk anak bangsa.", "a": "Najelaa Shihab", "c": "Indonesia"}, {"t": "Guru yang terus belajar akan melahirkan murid yang gemar belajar, karena keberanian bertanya adalah awal dari kebijaksanaan. Dunia berubah, tetapi kebutuhan anak akan cinta dan teladan tetap sama.", "a": "Carol Dweck", "c": "Dunia"}, {"t": "Kreativitas anak tumbuh ketika ia bebas membayangkan dan mencoba, karena hati yang tenang lebih mudah menerima cahaya pengetahuan. Biasakan anak jujur, disiplin, dan bertanggung jawab sebagai wujud akhlak mulia.", "a": "Bediuzzaman Said Nursi", "c": "Islam"}, {"t": "Pendidikan anak usia dini adalah fondasi karakter, bahasa, dan keberanian, sebab anak meniru suasana sebelum memahami kata-kata. Dari kelas kecil inilah masa depan Indonesia sedang disiapkan.", "a": "Itje Chodidjah", "c": "Indonesia"}, {"t": "Anak tidak hanya membutuhkan ilmu, tetapi juga teladan tentang cara hidup, sebab pertumbuhan anak tidak dapat dipaksa, hanya dapat dituntun. Rawatlah rasa ingin tahu itu, sebab ia adalah mesin belajar seumur hidup.", "a": "Daniel Goleman", "c": "Dunia"}, {"t": "Kesalahan anak bukan akhir pelajaran, melainkan pintu menuju pemahaman baru, karena belajar yang gembira lebih mudah diingat sepanjang hayat. Jadilah guru yang sabar, karena kesabaran adalah bagian dari dakwah.", "a": "Ibnu Miskawaih", "c": "Islam"}, {"t": "Setiap hari di sekolah adalah kesempatan menanam nilai yang kelak berbuah, karena setiap anak memiliki irama belajarnya sendiri. Setiap guru ikut menulis masa depan Indonesia dari ruang kelasnya.", "a": "Armijn Pane", "c": "Indonesia"}, {"t": "Permainan yang terarah adalah jalan alami anak mengenal dunia, sebab guru adalah penjaga masa depan yang sedang tumbuh. Ajarkan anak berpikir kritis tanpa kehilangan empati.", "a": "Benjamin Bloom", "c": "Dunia"}, {"t": "Kasih sayang dan ketegasan dapat berjalan bersama dalam mendidik, sebab pengalaman langsung meninggalkan kesan yang lebih dalam. Maka didiklah dengan ilmu, adab, dan niat yang ikhlas.", "a": "Al-Ghazali", "c": "Islam"}, {"t": "Anak yang didengar dengan sungguh-sungguh akan belajar menghargai orang lain, karena adab yang baik membuat ilmu menjadi berkah. Rawatlah semangat kebangsaan melalui bahasa, budaya, dan gotong royong.", "a": "Ki Hajar Dewantara", "c": "Indonesia"}, {"t": "Anak yang diberi kesempatan memilih belajar bertanggung jawab atas pilihannya, karena karakter dibentuk oleh kebiasaan yang dilihat dan dilakukan. Anak yang berani berpikir akan berani mengubah masa depannya.", "a": "Maria Montessori", "c": "Dunia"}, {"t": "Keteladanan guru sering berbicara lebih kuat daripada nasihat yang panjang, sebab masa kanak-kanak tidak pernah terulang dua kali. Ajarkan anak mencintai ilmu sebagaimana ia mencintai kebaikan.", "a": "Ibnu Khaldun", "c": "Islam"}, {"t": "Mengajar adalah seni menuntun tanpa mematahkan semangat, sebab ilmu yang bermanfaat harus menyentuh akal sekaligus hati. Tanamkan kebanggaan pada budaya sendiri tanpa menutup diri dari dunia.", "a": "Dewi Sartika", "c": "Indonesia"}];
let quotesTimer = null, liburKalenderCache = null;
function geserQuotesAkun() {
  /* Urutan akun roster + Admin Aplikasi digeser 47 quotes antar akun
     (47 tidak membagi 365) supaya 8 akun tidak pernah dapat quotes
     yang sama di hari yang sama. Akun baru di luar roster: geser
     tetap dari hash id/nama, sama di HP dan laptop. */
  if (!sesi || !sesi.identitas) return 0;
  let urutan = -1;
  if (sesi.identitas.adminAplikasi) urutan = FILE_SAPAAN.length;
  else {
    const slug = slugSapaanUser();
    urutan = FILE_SAPAAN.findIndex(function (x) { return x[1] === slug; });
  }
  if (urutan >= 0) return (urutan * 47) % 365;
  const kunci = String(sesi.identitas.id || '') + '|' + String(sesi.identitas.nama || '');
  let h = 0;
  for (let i = 0; i < kunci.length; i++) h = (h * 31 + kunci.charCodeAt(i)) >>> 0;
  return (h % 365) * 47 % 365;
}
function quotesHariIni() {
  const iso = hariIni();
  const p = iso.split('-').map(Number);
  const awal = Date.UTC(p[0], 0, 0);
  const hariKe = Math.floor((Date.UTC(p[0], p[1] - 1, p[2]) - awal) / 86400000);
  return QUOTES_PENDIDIKAN[(hariKe - 1 + geserQuotesAkun()) % 365];
}
function ketikQuotes() {
  const q = quotesHariIni();
  const el = $('quotesTyped'); if (!el) return;
  $('quotesTokoh').textContent = '— Terinspirasi dari pemikiran ' + q.a;
  $('quotesTanggal').textContent = '📅 ' + tanggalWib();
  clearInterval(quotesTimer);
  el.textContent = '';
  let i = 0;
  quotesTimer = setTimeout(function langkah() {
    i = Math.min(q.t.length, i + 3);
    el.textContent = q.t.slice(0, i);
    if (i < q.t.length) quotesTimer = setTimeout(langkah, 42);
  }, 650);
}
function berhentiQuotes() {
  clearTimeout(quotesTimer); quotesTimer = null;
  liburKalenderCache = null; liburJanji = null; fotoGuruCache = null;
  dashboardJanji = null;
}
async function gambarKalenderBeranda() {
  const grid = $('kalenderGrid'); if (!grid) return;
  const gen = generasiSesi;
  let libur = {};
  if (liburKalenderCache) {
    liburKalenderCache.forEach(h => { if (h.tanggal) libur[h.tanggal] = h; });
  } else {
    /* Kalender tampil seketika; tanda libur menyusul dari server. */
    ambilLiburList().then(rows => {
      liburKalenderCache = rows || [];
      if (sesi && gen === generasiSesi && halaman === 'beranda') gambarKalenderBeranda();
    }).catch(() => {});
  }
  const iso = hariIni();
  const p = iso.split('-').map(Number);
  const tahun = p[0], bulan = p[1] - 1, hariIniTgl = p[2];
  $('kalenderJudul').textContent = BULAN[bulan] + ' ' + tahun;
  let html = ['Min','Sen','Sel','Rab','Kam','Jum','Sab'].map((d, i) =>
    '<div class="kal-dow' + (i === 0 ? ' minggu' : '') + '">' + d + '</div>').join('');
  const pertama = new Date(Date.UTC(tahun, bulan, 1)).getUTCDay();
  const total = new Date(Date.UTC(tahun, bulan + 1, 0)).getUTCDate();
  for (let i = 0; i < pertama; i++) html += '<div class="kal-hari kosong"></div>';
  for (let d = 1; d <= total; d++) {
    const tglIso = tahun + '-' + String(bulan + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    const dow = new Date(Date.UTC(tahun, bulan, d)).getUTCDay();
    const h = libur[tglIso];
    const kelas = ['kal-hari'];
    if (dow === 0) kelas.push('minggu');
    if (h) kelas.push(h.otomatis ? 'merah' : 'libur-sekolah');
    if (d === hariIniTgl) kelas.push('hari-ini');
    html += '<div class="' + kelas.join(' ') + '"' +
      (h && h.keterangan ? ' title="' + esc(h.keterangan) + '"' : '') + '>' + d + '</div>';
  }
  grid.innerHTML = html;
  const hIni = libur[iso];
  const dowIni = new Date(Date.UTC(tahun, bulan, hariIniTgl)).getUTCDay();
  $('kalenderCatatan').textContent = hIni
    ? (hIni.otomatis
        ? 'Hari ini tanggal merah: ' + (hIni.keterangan || 'hari libur') + '.'
        : 'Hari ini libur sekolah: ' + (hIni.keterangan || 'libur') + '. Guru yang piket tetap bisa absen.')
    : (dowIni === 0 || dowIni === 6
        ? 'Hari ini akhir pekan. Selamat beristirahat, Bu Guru.'
        : 'Hari ini hari kerja, semangat mengajar Bu Guru!');
}
function tampilQuotesKalender() { ketikQuotes(); gambarKalenderBeranda(); }
document.addEventListener('DOMContentLoaded', () => {
  const panel = $('quotesPanel'); if (panel) panel.onclick = ketikQuotes;
});
if (document.readyState !== 'loading') {
  const panel = $('quotesPanel'); if (panel) panel.onclick = ketikQuotes;
}

/* ===== Foto guru Dashboard Guru muncul membal satu-satu =====
   Foto resmi dari data asli (admin.guruList), cadangan selfie absen
   hari itu, terakhir inisial nama. Status/jam dari absensi asli. */
let fotoGuruCache = null;
async function petaFotoGuru() {
  if (fotoGuruCache) return fotoGuruCache;
  const peta = {};
  try {
    const rows = await api('admin.guruList', {});
    (rows || []).forEach(g => { if (g.id && g.foto) peta[g.id] = g.foto; });
  } catch (e) { /* cadangan selfie/inisial tetap jalan */ }
  fotoGuruCache = peta;
  return peta;
}
function inisialNama(nama) {
  return String(nama || '?').replace(/,.*$/, '').trim().split(/\s+/)
    .slice(0, 2).map(k => k.charAt(0).toUpperCase()).join('') || '?';
}
async function kartuGuruMembal(rows, libur) {
  if (!rows.length) return '<p class="catatan">Belum ada data guru.</p>';
  const peta = await petaFotoGuru();
  return (libur ? '<p class="pill">' + esc(libur) + '</p>' : '') +
    '<div class="guru-membal-daftar">' + rows.map((r, i) => {
      const foto = peta[r.id] || r.thumbMasuk || r.thumbPulang || '';
      return '<div class="guru-membal" style="--i:' + i + '">' +
        '<div class="guru-membal-foto">' +
        (foto ? '<img src="' + esc(foto) + '" alt="Foto ' + esc(r.nama) + '" loading="lazy">'
              : esc(inisialNama(r.nama))) + '</div>' +
        '<div class="guru-membal-isi"><b>' + esc(r.nama) + '</b>' +
        '<span class="catatan">' + esc(r.jabatan || '') + '</span>' +
        '<span class="pill">' + esc(r.status || '-') + '</span>' +
        '<div class="guru-membal-jam">Masuk ' + esc(r.jamMasuk || '-') +
        ' · Pulang ' + esc(r.jamPulang || '-') +
        (r.keterangan ? ' · ' + esc(r.keterangan) : '') + '</div></div></div>';
    }).join('') + '</div>';
}

/* Foto guru zoom membal disentuh: sentuh membesar cincin emas,
   sentuh lagi kembali kecil. Hanya tampilan. */
document.addEventListener('click', e => {
  const f = e.target.closest ? e.target.closest('.guru-membal-foto') : null;
  if (!f) return;
  document.querySelectorAll('.guru-membal-foto.zoom').forEach(x => {
    if (x !== f) x.classList.remove('zoom');
  });
  f.classList.toggle('zoom');
});

/* ===== Beranda / dashboard ===== */
let dashboardJanji = null;
async function muatDashboard() {
  tampilQuotesKalender();
  const gen = generasiSesi;
  /* Data terakhir tampil seketika, data baru menyusul dari server. */
  try {
    const cache = JSON.parse(sessionStorage.getItem('CERDAS_DASH_CACHE') || 'null');
    if (cache && cache.id === sesi.identitas.id) gambarDashboard(cache.d);
    else if (!$('kartuStatistik').innerHTML) {
      tampilSkeleton('kartuStatistik', skeletonKartu(6));
      tampilSkeleton('ringkasanHariIni', skeletonDaftar(5));
    }
  } catch (e) {}
  if (dashboardJanji) return dashboardJanji;
  dashboardJanji = (async () => {
  try {
    const d = await api('dashboard', {});
    if (!sesi || gen !== generasiSesi) return; // sudah Keluar saat data dimuat
    try { sessionStorage.setItem('CERDAS_DASH_CACHE',
      JSON.stringify({ id: sesi.identitas.id, d })); } catch (e) {}
    gambarDashboard(d);
  } catch (e) { pesan('pesan', e.message, false); }
  finally { dashboardJanji = null; }
  })();
  return dashboardJanji;
}
function gambarDashboard(d) {
    sesi.settings = d.settings || sesi.settings;
    const a = d.admin;
    if (a) {
      perbaruiBadgePengajuan(Number(a.pengajuanMenunggu || 0));
      const r = a.ringkasan || {};
      $('kartuStatistik').innerHTML =
        [['Total Guru', r.total], ['Hadir', r.hadir], ['Terlambat', r.terlambat],
         ['Izin/Sakit/Cuti', r.izinSakitCuti], ['Belum Absen', r.belum],
         ['Pengajuan Menunggu', a.pengajuanMenunggu]]
        .map(x => '<div class="kartu-stat"><strong>' + esc(x[1] == null ? 0 : x[1]) +
          '</strong>' + esc(x[0]) + '</div>').join('');
      $('ringkasanHariIni').innerHTML = tabelGuruHariIni(a.rows || [], a.keteranganLibur);
    } else {
      const hari = d.hariIni || {};
      $('kartuStatistik').innerHTML =
        '<div class="kartu-stat"><strong>' + esc(hari.jamMasuk || 'Belum') +
        '</strong>Absen masuk hari ini</div>' +
        '<div class="kartu-stat"><strong>' + esc(hari.jamPulang || 'Belum') +
        '</strong>Absen pulang hari ini</div>' +
        '<div class="kartu-stat"><strong>' + esc(d.tanggal || '') + '</strong>Tanggal hari ini</div>';
      $('ringkasanHariIni').innerHTML = '<p class="catatan">Selamat datang, ' +
        esc(sesi.identitas.nama) + '. Buka Portal Guru untuk absen, atau Portal Kelas untuk absensi anak.</p>';
    }
}
function tabelGuruHariIni(rows, libur) {
  if (!rows.length) return '<p class="catatan">Belum ada data guru.</p>';
  return (libur ? '<p class="pill">' + esc(libur) + '</p>' : '') +
    '<table><thead><tr><th>Nama</th><th>Status</th><th>Masuk</th><th>Pulang</th><th>Keterangan</th></tr></thead><tbody>' +
    rows.map(r => '<tr><td><b>' + esc(r.nama) + '</b><br><span class="catatan">' + esc(r.jabatan) +
      '</span></td><td><span class="pill">' + esc(r.status || '-') + '</span></td><td>' +
      esc(r.jamMasuk || '-') + '</td><td>' + esc(r.jamPulang || '-') + '</td><td>' +
      esc(r.keterangan || '-') + '</td></tr>').join('') + '</tbody></table>';
}

/* ===== Portal Guru: absen ===== */
function perbaruiHintAbsen() {
  const s = pengaturanSesi();
  const hints = ['Jam masuk ' + (s.jamMasuk || '-') + ' (toleransi ' + (s.toleransiMenit || 0) +
    ' menit), jam pulang ' + (s.jamPulang || '-') + '.'];
  if (s.wajibGPS) hints.push('GPS wajib aktif dan kamu harus berada dalam radius ' + s.radiusMeter + ' m dari sekolah.');
  if (s.wajibSelfie) hints.push('Selfie wajib diambil saat absen, kamera live saja.');
  $('absenHint').textContent = hints.join(' ');
}
function jarakMeter(lat1, lng1, lat2, lng2) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}
function jarakKeSekolah() {
  const s = pengaturanSesi();
  if (!posisi || s.latitudeSekolah == null || s.longitudeSekolah == null) return null;
  return jarakMeter(posisi.lat, posisi.lng, Number(s.latitudeSekolah), Number(s.longitudeSekolah));
}
function perbaruiStatusKirim() {
  const s = pengaturanSesi();
  const jarak = jarakKeSekolah();
  const radius = Number(s.radiusMeter || 50);
  let status;
  if (!posisi) status = 'GPS belum terbaca. Buka kamera selfie untuk membaca GPS.';
  else if (jarak == null) status = 'GPS terbaca: ' + posisi.lat.toFixed(6) + ', ' + posisi.lng.toFixed(6) + '.';
  else if (jarak <= radius) status = '📍 Kamu berada ' + jarak + ' m dari sekolah (maks ' + radius + ' m). Di dalam area sekolah, siap absen.';
  else status = '📍 Kamu berada ' + jarak + ' m dari sekolah (maks ' + radius + ' m). Absen harus di area sekolah.';
  $('statusGPS').textContent = status;
  const siapFoto = !s.wajibSelfie || !!fotoDataUrl;
  const siapGps = !s.wajibGPS || !!posisi;
  const diArea = !s.wajibGPS || jarak == null || jarak <= radius;
  const btn = $('btnKirimAbsen');
  btn.disabled = !(siapFoto && siapGps && diArea);
  btn.textContent = '📨 Kirim Absen ' + (jenisAbsen === 'masuk' ? 'Masuk' : 'Pulang');
  $('absenSyarat').textContent = btn.disabled
    ? 'Belum bisa kirim: ' + [!siapFoto && 'ambil selfie live dulu',
        !siapGps && 'GPS belum terbaca',
        siapFoto && siapGps && !diArea && 'kamu di luar radius sekolah']
        .filter(Boolean).join(', ') + '.'
    : 'Foto dan GPS siap. Ketuk Kirim Absen.';
}
function setJenisAbsen(j) {
  jenisAbsen = j;
  $('jenisMasuk').classList.toggle('aktif', j === 'masuk');
  $('jenisPulang').classList.toggle('aktif', j === 'pulang');
  if (fotoDataUrl) jepretUlangTimemark();
  perbaruiStatusKirim();
}
$('jenisMasuk').onclick = () => setJenisAbsen('masuk');
$('jenisPulang').onclick = () => setJenisAbsen('pulang');

function bacaGPS() {
  if (!navigator.geolocation) { pesan('absenPesan', 'Perangkat ini tidak mendukung GPS.', false); return; }
  navigator.geolocation.getCurrentPosition(p => {
    posisi = { lat: p.coords.latitude, lng: p.coords.longitude, akurasi: p.coords.accuracy };
    perbaruiStatusKirim();
  }, () => {
    posisi = null;
    $('statusGPS').textContent = 'GPS belum terbaca. Izinkan lokasi, lalu ketuk Baca GPS Lagi.';
    pesan('absenPesan', 'GPS tidak bisa dibaca. Izinkan lokasi untuk browser ini lalu ketuk Baca GPS Lagi.', false);
    perbaruiStatusKirim();
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
}
function berhentiKamera() {
  if (streamSelfie) streamSelfie.getTracks().forEach(t => t.stop());
  streamSelfie = null;
}
async function bukaKamera() {
  pesan('absenPesan', '', true);
  bacaGPS();
  try {
    berhentiKamera();
    streamSelfie = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
    const v = $('videoSelfie');
    v.srcObject = streamSelfie;
    await v.play().catch(() => {});
    // Layar khusus kamera penuh kayak CERDAS lama; foto lama baru
    // diganti sesudah jepret, jadi Batal tidak menghapus foto sebelumnya.
    $('layarSelfieInfo').textContent = 'Absen ' + (jenisAbsen === 'pulang' ? 'Pulang' : 'Masuk') +
      ' • ' + (sesi && sesi.identitas ? sesi.identitas.nama : 'CERDAS');
    $('layarSelfie').classList.remove('tersembunyi');
    document.body.classList.add('kamera-terbuka');
    perbaruiStatusKirim();
  } catch (e) {
    tutupLayarSelfie();
    pesan('absenPesan', 'Kamera tidak bisa dibuka. Izin kamera ditolak atau kamera dipakai aplikasi lain. Izinkan kamera untuk situs ini di pengaturan browser, lalu ketuk Buka Kamera Selfie lagi.', false);
  }
}
function tutupLayarSelfie() {
  berhentiKamera();
  $('layarSelfie').classList.add('tersembunyi');
  document.body.classList.remove('kamera-terbuka');
}
$('btnKamera').onclick = bukaKamera;
$('btnBatalSelfie').onclick = () => { tutupLayarSelfie(); pesan('absenPesan', 'Kamera ditutup. Foto sebelumnya tidak berubah.', true); };
$('btnBacaGPS').onclick = () => { pesan('absenPesan', '', true); bacaGPS(); };
$('btnFotoUlang').onclick = bukaKamera;

const logoTimemark = {};
['tk','kab'].forEach(k => {
  const img = new Image();
  img.src = k === 'tk' ? 'logo-tk.png' : 'logo-kabupaten.png';
  logoTimemark[k] = img;
});
function stampLines(nama, jenis, lat, lng) {
  const now = new Date();
  const tgl = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long',
    day: 'numeric', month: 'long', year: 'numeric' }).format(now);
  return [
    'CERDAS • TK BKOW Purwaasih',
    'Catatan Elektronik Rekap Data Administrasi Sekolah',
    nama + ' • Absen ' + (jenis === 'pulang' ? 'Pulang' : 'Masuk'),
    tgl + ' • ' + jamWib(now) + ' WIB',
    (lat != null && lng != null) ? Number(lat).toFixed(6) + ', ' + Number(lng).toFixed(6) : ''
  ].filter(Boolean);
}
function gambarTimemark(ctx, w, h, lines) {
  const padX = Math.max(8, Math.round(w * 0.018));
  let font = Math.max(10, Math.round(w * 0.023));
  const logoLebar = () => ['tk','kab'].reduce((total, k) => {
    const img = logoTimemark[k];
    return total + (img && img.complete && img.naturalWidth
      ? Math.round(font * 1.35 * 1.12) * img.naturalWidth / img.naturalHeight : 0);
  }, 0);
  const muat = () => {
    ctx.font = '600 ' + font + 'px system-ui, Arial, sans-serif';
    const barisLain = lines.slice(1).every(l => ctx.measureText(l).width <= w - 2 * padX);
    const barisSatu = ctx.measureText(lines[0]).width + logoLebar() +
      Math.round(font * 0.35) * 2 <= w - 2 * padX;
    return barisLain && barisSatu;
  };
  while (!muat() && font > 11) font -= 1;
  const lineH = Math.round(font * 1.24);
  const barH = lineH * lines.length + padX;
  const y0 = h - barH;
  ctx.fillStyle = 'rgba(6,46,43,0.72)';
  ctx.fillRect(0, y0, w, barH);
  ctx.fillStyle = '#d9b45b';
  ctx.fillRect(0, y0, w, Math.max(3, Math.round(h * 0.006)));
  ctx.font = '600 ' + font + 'px system-ui, Arial, sans-serif';
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.fillStyle = '#ffffff';
  const lh = Math.round(lineH * 1.02);
  const gap = Math.round(font * 0.35);
  let x = padX;
  const gambarLogo = k => {
    const img = logoTimemark[k];
    if (img && img.complete && img.naturalWidth) {
      const lw = lh * img.naturalWidth / img.naturalHeight;
      ctx.drawImage(img, x, y0 + Math.round(padX / 2) - Math.round((lh - font) / 2), lw, lh);
      x += lw + gap;
    }
  };
  gambarLogo('tk');
  ctx.fillText(lines[0], x, y0 + Math.round(padX / 2));
  x += ctx.measureText(lines[0]).width + gap;
  gambarLogo('kab');
  lines.slice(1).forEach((l, i) => {
    ctx.fillText(l, padX, y0 + Math.round(padX / 2) + (i + 1) * lineH);
  });
}
let fotoMentah = null;
function jepretUlangTimemark() {
  if (!fotoMentah) return;
  const c = $('canvasSelfie');
  const skala = Math.min(1, 800 / Math.max(fotoMentah.width, fotoMentah.height));
  c.width = Math.round(fotoMentah.width * skala);
  c.height = Math.round(fotoMentah.height * skala);
  const ctx = c.getContext('2d');
  ctx.drawImage(fotoMentah, 0, 0, c.width, c.height);
  gambarTimemark(ctx, c.width, c.height, stampLines(sesi.identitas.nama, jenisAbsen,
    posisi && posisi.lat, posisi && posisi.lng));
  fotoDataUrl = c.toDataURL('image/jpeg', 0.85);
  $('fotoSelfie').src = fotoDataUrl;
  perbaruiStatusKirim();
}
$('btnJepret').onclick = () => {
  const v = $('videoSelfie');
  if (!v.videoWidth) return pesan('absenPesan', 'Kamera belum siap. Tunggu gambar muncul lalu jepret.', false);
  fotoMentah = document.createElement('canvas');
  fotoMentah.width = v.videoWidth; fotoMentah.height = v.videoHeight;
  fotoMentah.getContext('2d').drawImage(v, 0, 0);
  tutupLayarSelfie();
  $('fotoSelfie').classList.remove('tersembunyi');
  $('btnFotoUlang').classList.remove('tersembunyi');
  $('btnUnduhFoto').classList.remove('tersembunyi');
  jepretUlangTimemark();
};
$('btnUnduhFoto').onclick = () => {
  if (!fotoDataUrl) return;
  const a = document.createElement('a');
  a.href = fotoDataUrl;
  a.download = 'absen-' + jenisAbsen + '-' + hariIni() + '.jpg';
  a.click();
};
$('btnKirimAbsen').onclick = async () => {
  const btn = $('btnKirimAbsen');
  btn.disabled = true;
  btn.textContent = '⏳ Mengirim Absen…';
  pesan('absenPesan', 'Mengirim absen…', true);
  try {
    const hasil = await api('guru.absen', { jenis: jenisAbsen,
      lat: posisi ? posisi.lat : null, lng: posisi ? posisi.lng : null,
      fotoBase64: fotoDataUrl ? fotoDataUrl.split(',')[1] : '' });
    pesan('absenPesan', (hasil && hasil.pesan) || 'Absen tersimpan. Terima kasih!', true);
    tampilSukses(jenisAbsen === 'pulang' ? 'Absen Pulang Berhasil' : 'Absen Masuk Berhasil',
      ((sesi && sesi.identitas.nama) || '') + ' · ' + tanggalWib() + ' pukul ' + jamWib() + ' WIB',
      false, true);
    fotoDataUrl = ''; fotoMentah = null;
    $('fotoSelfie').classList.add('tersembunyi');
    $('btnFotoUlang').classList.add('tersembunyi');
    $('btnUnduhFoto').classList.add('tersembunyi');
  } catch (e) { pesan('absenPesan', e.message, false); }
  perbaruiStatusKirim();
};

/* ===== Portal Guru: pengajuan, riwayat, PIN, foto resmi ===== */
async function muatPengajuanSaya() {
  tampilSkeleton('pengajuanSaya', skeletonDaftar(3));
  try {
    const d = await api('dashboard', {});
    const rows = (d.pengajuanSaya || []);
    $('pengajuanSaya').innerHTML = rows.length
      ? '<table><thead><tr><th>Jenis</th><th>Tanggal</th><th>Alasan</th><th>Status</th></tr></thead><tbody>' +
        rows.map(r => '<tr><td>' + esc(r.jenis) + '</td><td>' + esc(r.mulai) + ' s.d. ' + esc(r.selesai) +
          '</td><td>' + esc(r.alasan) + '</td><td><span class="pill">' + esc(r.status) + '</span></td></tr>').join('') +
        '</tbody></table>'
      : '<p class="catatan">Belum ada pengajuan.</p>';
  } catch (e) { pesan('pengajuanPesan', e.message, false); }
}
/* Notifikasi kirim pengajuan gaya pop-up loading login: logo TK
   berdenyut cincin emas berputar selama server memproses, lalu
   centang membal + bintang emas sesudah server menyatakan berhasil.
   Gagal: pop-up hilang, pesan error tampil biasa. */
let kirimPengajuanSibuk = false, kirimPengajuanTimer = null;
function tampilKirimPengajuan() {
  const ov = $('kirimPengajuanOverlay'); if (!ov) return;
  clearTimeout(kirimPengajuanTimer);
  ov.querySelector('.loading-pin-logo').classList.remove('tersembunyi');
  ov.querySelector('.loading-pin-cincin').classList.remove('berhenti');
  ov.querySelector('.kirim-pengajuan-centang').classList.add('tersembunyi');
  ov.querySelector('.kirim-pengajuan-bintang').classList.add('tersembunyi');
  $('btnKirimPengajuanTutup').classList.add('tersembunyi');
  $('kirimPengajuanJudul').textContent = 'Mengirim pengajuan…';
  $('kirimPengajuanDetail').innerHTML =
    'Mohon tunggu sebentar, pengajuan Bu Guru sedang dikirim' +
    '<span class="loading-pin-titik" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span>';
  ov.classList.remove('tersembunyi', 'menghilang');
}
function suksesKirimPengajuan(teks) {
  const ov = $('kirimPengajuanOverlay'); if (!ov) return;
  ov.querySelector('.loading-pin-logo').classList.add('tersembunyi');
  ov.querySelector('.loading-pin-cincin').classList.add('berhenti');
  const c = ov.querySelector('.kirim-pengajuan-centang');
  c.classList.remove('tersembunyi', 'membal'); void c.offsetWidth; c.classList.add('membal');
  ov.querySelector('.kirim-pengajuan-bintang').classList.remove('tersembunyi');
  $('kirimPengajuanJudul').textContent = 'Pengajuan berhasil terkirim';
  $('kirimPengajuanDetail').textContent = teks;
  $('btnKirimPengajuanTutup').classList.remove('tersembunyi');
  if (navigator.vibrate) navigator.vibrate(60);
  clearTimeout(kirimPengajuanTimer);
  kirimPengajuanTimer = setTimeout(sembunyiKirimPengajuan, 3600);
}
function sembunyiKirimPengajuan() {
  const ov = $('kirimPengajuanOverlay'); if (!ov) return;
  clearTimeout(kirimPengajuanTimer);
  ov.classList.add('menghilang');
  setTimeout(() => { ov.classList.add('tersembunyi'); ov.classList.remove('menghilang'); }, 280);
}
$('btnKirimPengajuanTutup').onclick = sembunyiKirimPengajuan;
$('formPengajuan').onsubmit = async e => {
  e.preventDefault();
  if (kirimPengajuanSibuk) return;
  kirimPengajuanSibuk = true;
  const btn = $('btnKirimPengajuan'); if (btn) btn.disabled = true;
  tampilKirimPengajuan();
  try {
    const hasil = await api('guru.pengajuan', { jenis: $('pengajuanJenis').value,
      mulai: $('pengajuanMulai').value, selesai: $('pengajuanSelesai').value,
      alasan: $('pengajuanAlasan').value.trim() });
    const teks = (hasil && hasil.pesan) || 'Pengajuan terkirim, menunggu persetujuan kepala sekolah.';
    pesan('pengajuanPesan', teks, true);
    $('pengajuanAlasan').value = '';
    suksesKirimPengajuan(teks);
    muatPengajuanSaya();
  } catch (err) {
    sembunyiKirimPengajuan();
    pesan('pengajuanPesan', err.message, false);
  } finally {
    kirimPengajuanSibuk = false;
    if (btn) btn.disabled = false;
  }
};
async function muatRiwayat() {
  const bulan = $('riwayatBulan').value || bulanIni();
  tampilSkeleton('riwayatGuru', skeletonDaftar(6));
  try {
    const r = await api('guru.riwayat', { bulan });
    const rows = r.rows || [];
    $('riwayatGuru').innerHTML = rows.length
      ? '<table><thead><tr><th>Tanggal</th><th>Status</th><th>Masuk</th><th>Pulang</th><th>Keterangan</th></tr></thead><tbody>' +
        rows.map(x => '<tr><td>' + esc(x.tanggal) + '</td><td><span class="pill">' + esc(x.status || '-') +
          '</span></td><td>' + esc(x.jamMasuk || '-') + '</td><td>' + esc(x.jamPulang || '-') +
          '</td><td>' + esc(x.keterangan || '-') + '</td></tr>').join('') + '</tbody></table>'
      : '<p class="catatan">Belum ada riwayat bulan ini.</p>';
  } catch (e) { $('riwayatGuru').innerHTML = '<p class="catatan">' + esc(e.message) + '</p>'; }
}
$('btnRiwayat').onclick = muatRiwayat;
$('btnGantiPin').onclick = async () => {
  const a = $('pinBaru1').value.trim(), b = $('pinBaru2').value.trim();
  if (!/^\d{4,8}$/.test(a)) return pesan('gantiPinPesan', 'PIN baru harus angka 4-8 digit.', false);
  if (a !== b) return pesan('gantiPinPesan', 'PIN baru dan ulangannya tidak sama.', false);
  try {
    await api('guru.gantiPin', { pinBaru: a });
    pesan('gantiPinPesan', 'PIN berhasil diganti. Login lagi memakai PIN baru ya.', true);
    setTimeout(keluar, 1200);
  } catch (e) { pesan('gantiPinPesan', e.message, false); }
};
function latarMerah(img) {
  const c = document.createElement('canvas');
  c.width = 100; c.height = Math.max(1, Math.round(100 * img.height / img.width));
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const data = ctx.getImageData(0, 0, c.width, c.height).data;
  let total = 0, merah = 0;
  for (let y = 0; y < c.height * 0.35; y++) {
    for (let x = 0; x < c.width; x++) {
      if (x > c.width * 0.22 && x < c.width * 0.78 && y > c.height * 0.08) continue;
      const i = (y * c.width + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      total++;
      if (r > 110 && r > g * 1.45 && r > b * 1.45) merah++;
    }
  }
  return total > 0 && (merah / total) >= 0.55;
}
function bacaFotoResmi(file, pesanId, kirim) {
  if (!file) return;
  pesan(pesanId, 'Memeriksa foto…', true);
  const img = new Image();
  img.onload = async () => {
    if (!latarMerah(img)) {
      URL.revokeObjectURL(img.src);
      pesan(pesanId, 'Foto ditolak: latar belakangnya bukan merah polos. Pakai foto resmi berlatar merah ya.', false);
      return;
    }
    const skala = Math.min(1, 600 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * skala);
    canvas.height = Math.round(img.height * skala);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(img.src);
    pesan(pesanId, 'Mengunggah foto resmi…', true);
    try { await kirim(canvas.toDataURL('image/jpeg', 0.85).split(',')[1]); }
    catch (e) { pesan(pesanId, e.message, false); }
  };
  img.onerror = () => pesan(pesanId, 'Foto tidak bisa dibaca. Coba foto lain ya.', false);
  img.src = URL.createObjectURL(file);
}
$('fileFotoResmi').onchange = e => bacaFotoResmi(e.target.files[0], 'fotoResmiPesan', async base64 => {
  const hasil = await api('guru.fotoResmi', { fotoBase64: base64 });
  if (hasil.foto) {
    $('fotoResmiSaya').src = hasil.foto;
    $('fotoResmiSaya').classList.remove('tersembunyi');
  }
  pesan('fotoResmiPesan', 'Foto resmi tersimpan. Terima kasih!', true);
});

/* ===== Portal Kelas ===== */
async function muatKelas() {
  if (!kelasData) tampilSkeleton('daftarAnak', skeletonDaftar(6));
  try {
    kelasData = await api('kelas.data', {});
    if (kelasPilihan && kelasAksesSaya().indexOf(kelasPilihan) < 0) {
      kelasPilihan = '';
      $('kelasArea').classList.add('tersembunyi');
      $('pilihKelasPanel').classList.remove('tersembunyi');
    }
    gambarPilihKelas();
    if (kelasPilihan) gambarKelas();
    muatPilihanAnak();
  } catch (e) { pesan('kelasPesan', e.message, false); }
}
function anakKelas(kelas) {
  return (kelasData && kelasData.murid || []).filter(m => m.kelas === kelas);
}
function gambarPilihKelas() {
  const jml = { 'Kelas Semangka': 'jmlSemangka', 'Kelas Ceri': 'jmlCeri', 'Kelas Anggur': 'jmlAnggur' };
  const akses = kelasAksesSaya();
  Object.keys(jml).forEach(k => {
    const anak = anakKelas(k);
    const hadir = anak.filter(m => m.jamDatang).length;
    $(jml[k]).textContent = anak.length + ' anak · ' + hadir + ' sudah datang';
  });
  document.querySelectorAll('[data-kelas]').forEach(b =>
    b.classList.toggle('tersembunyi', akses.indexOf(b.dataset.kelas) < 0));
  const catatan = $('pilihKelasCatatan');
  if (catatan) catatan.textContent = akses.length === 1
    ? 'Ibu memegang ' + akses[0] + ', jadi yang tampil hanya kelas Ibu.'
    : (akses.length ? 'Kepala Sekolah dan Admin Aplikasi bisa membuka semua kelas.'
      : 'Kelas Ibu belum diatur. Hubungi Admin Aplikasi ya.');
}
document.querySelectorAll('[data-kelas]').forEach(b => b.onclick = () => {
  if (kelasAksesSaya().indexOf(b.dataset.kelas) < 0) {
    pesan('kelasPesan', 'Ibu hanya bisa mengabsen anak ' +
      (kelasAksesSaya()[0] || 'kelas Ibu sendiri') + '.', false);
    return;
  }
  kelasPilihan = b.dataset.kelas;
  $('pilihKelasPanel').classList.add('tersembunyi');
  $('kelasArea').classList.remove('tersembunyi');
  transisiMasuk($('kelasArea'), 'maju');
  gambarKelas();
});
$('btnGantiKelas').onclick = () => {
  berhentiScan();
  kelasPilihan = '';
  $('kelasArea').classList.add('tersembunyi');
  $('pilihKelasPanel').classList.remove('tersembunyi');
  transisiMasuk($('pilihKelasPanel'), 'mundur');
  gambarPilihKelas();
};
function gambarKelas() {
  $('kelasTerpilihNama').textContent = kelasPilihan;
  $('btnGantiKelas').classList.toggle('tersembunyi', kelasAksesSaya().length <= 1);
  $('kelasInfo').textContent = 'Tanggal ' + tanggalIndo(kelasData.tanggal) +
    '. Arahkan kamera ke kartu QR anak ' + kelasPilihan + '.';
  const anak = anakKelas(kelasPilihan);
  $('daftarAnak').innerHTML = anak.length ? anak.map(m =>
    '<div class="anak-baris"><div><b>' + esc(m.nama) + '</b> <span class="pill">' +
    esc(m.status || 'Belum datang') + '</span><br><span class="catatan">' +
    (m.jamDatang ? 'Datang ' + esc(m.jamDatang) : 'Belum datang') +
    (m.jamPulang ? ' · Pulang ' + esc(m.jamPulang) : '') +
    (m.penjemput ? ' · Dijemput ' + esc(m.penjemput) : '') + '</span></div>' +
    '<div class="anak-aksi">' +
    ['Hadir','Izin','Sakit','Alfa'].map(s =>
      '<button type="button" data-manual="' + esc(m.id) + '" data-status="' + s + '">' + s + '</button>').join('') +
    tombolWaAnak(m) +
    '</div></div>').join('')
    : '<p class="catatan">Belum ada anak aktif di kelas ini.</p>';
  document.querySelectorAll('[data-manual]').forEach(b => b.onclick = () =>
    catatManual(b.dataset.manual, b.dataset.status));
}
function setModeKelas(mode) {
  kelasMode = mode;
  $('modeDatang').classList.toggle('aktif', mode === 'datang');
  $('modePulang').classList.toggle('aktif', mode === 'pulang');
  $('penjemputBox').classList.toggle('tersembunyi', mode !== 'pulang');
}
$('modeDatang').onclick = () => setModeKelas('datang');
$('modePulang').onclick = () => setModeKelas('pulang');
function normalWa(nomor) {
  let n = String(nomor || '').replace(/\D/g, '');
  if (n.startsWith('0')) n = '62' + n.slice(1);
  else if (n.startsWith('8')) n = '62' + n;
  return n;
}

const IKON_WA = '<svg class="ikon-wa" viewBox="0 0 32 32" aria-hidden="true" focusable="false">' +
  '<path fill="currentColor" d="M16 3C9.4 3 4 8.3 4 14.9c0 2.6.8 5 2.4 7.1L4 29l7.3-2.3c1.4.8 3 1.2 4.7 1.2 6.6 0 12-5.3 12-11.9S22.6 3 16 3zm0 21.8c-1.5 0-3-.4-4.3-1.2l-.3-.2-3.2 1 1-3.1-.2-.3c-.9-1.4-1.4-3-1.4-4.7C7.6 11.2 11.4 7.5 16 7.5s8.4 3.7 8.4 8.4-3.8 8.9-8.4 8.9zm4.6-6.2c-.3-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1-2.3-1.1-3.8-2.4-4.7-4-.2-.3 0-.5.2-.7l.5-.6c.1-.2.1-.4 0-.5l-.8-1.9c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.5.1-.7.3-.9.9-1.1 2.2-.3 3.9 1 2.1 2.6 4 4.8 5.3 1.8 1.1 2.6 1.2 3.5 1 .6-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2 0-.1-.2-.2-.5-.3z"/></svg>';
function labelWa(nama) {
  return IKON_WA + '<span>Kirim WA ke Orang Tua ' + esc(nama) + '</span>';
}
/* Tautan WA anak yang sudah tercatat disimpan di sesi ini, supaya
   tombol WA berjejer di daftar kelas: pas anak lagi penuh guru pindai
   semua dulu satset, kirim WA-nya belakangan sesudah anak di kelas. */
function petaWaAnak() {
  try {
    const d = JSON.parse(sessionStorage.getItem('CERDAS_WA_ANAK') || 'null');
    if (d && d.tanggal === hariIni()) return d.peta || {};
  } catch (e) {}
  return {};
}
function simpanWaAnak(id, mode, href) {
  if (!id || !href) return;
  const peta = petaWaAnak(); peta[id + '_' + mode] = href;
  try { sessionStorage.setItem('CERDAS_WA_ANAK',
    JSON.stringify({ tanggal: hariIni(), peta })); } catch (e) {}
}
function hrefWaAnak(hasil, mode) {
  const wa = normalWa(hasil.waWali); if (!wa) return '';
  const jam = mode === 'pulang' ? hasil.jamPulang : hasil.jamDatang;
  const jamWa = String(jam || '').slice(0, 5);
  const teks = mode === 'pulang'
    ? 'Assalamu’alaikum Bapak/Ibu ' + (hasil.wali || '') + ', Ananda ' + hasil.nama +
      ' (' + hasil.kelas + ') sudah pulang dari TK BKOW Purwaasih pukul ' + jamWa +
      (hasil.penjemput ? ', dijemput oleh ' + hasil.penjemput : '') + '. Terima kasih.'
    : 'Assalamu’alaikum Bapak/Ibu ' + (hasil.wali || '') + ', Ananda ' + hasil.nama +
      ' (' + hasil.kelas + ') sudah tiba di TK BKOW Purwaasih pukul ' + jamWa + '. Terima kasih.';
  return 'https://wa.me/' + wa + '?text=' + encodeURIComponent(teks);
}
function tombolWaAnak(m) {
  const peta = petaWaAnak();
  const mode = m.jamPulang ? 'pulang' : (m.jamDatang ? 'datang' : '');
  let href = mode ? (peta[m.id + '_' + mode] || '') : '';
  if (!href && mode && m.waWali) href = hrefWaAnak(m, mode);
  if (!href) return '';
  return '<a class="btn-wa-anak" href="' + esc(href) + '" target="_blank" rel="noopener" ' +
    'aria-label="Kirim WA ke orang tua ' + esc(m.nama) + '">' + IKON_WA +
    '<span>WA Orang Tua</span></a>';
}
function tampilHasilAnak(hasil, mode) {
  // Pop-up nama + tombol WA tampil dulu; gambar ulang daftar anak yang
  // berat menyusul di frame berikutnya supaya tidak menahan pop-up.
  if (hasil.data) kelasData = hasil.data;
  else if (kelasData && kelasData.murid) {
    const baris = kelasData.murid.find(m => m.nama === hasil.nama && m.kelas === hasil.kelas);
    if (baris) {
      baris.status = hasil.status || 'Hadir';
      if (hasil.jamDatang) baris.jamDatang = hasil.jamDatang;
      if (hasil.jamPulang) baris.jamPulang = hasil.jamPulang;
      if (hasil.penjemput) baris.penjemput = hasil.penjemput;
    }
  }
  const jam = mode === 'pulang' ? hasil.jamPulang : hasil.jamDatang;
  pesan('kelasPesan', hasil.nama + ' (' + hasil.kelas + ') tercatat ' +
    (mode === 'pulang' ? 'pulang' : 'datang') + (jam ? ' pukul ' + jam : '') +
    (hasil.penjemput ? ', dijemput ' + hasil.penjemput : '') + '.', true);
  const hrefWa = hrefWaAnak(hasil, mode);
  const btn = $('btnWaOrangTua');
  if (hrefWa) {
    btn.href = hrefWa;
    btn.innerHTML = labelWa(hasil.nama);
    btn.classList.remove('tersembunyi');
    const barisAnak = ((kelasData && kelasData.murid) || [])
      .find(m => m.nama === hasil.nama && m.kelas === hasil.kelas);
    simpanWaAnak(barisAnak && barisAnak.id, mode, hrefWa);
  } else btn.classList.add('tersembunyi');
  /* Pop-up membal di atas kamera live: nama anak + kelas/jam +
     tombol WA orang tua. Getar + bip sudah bunyi berbarengan saat
     QR terbaca (bipTerbaca), pop-up ini konfirmasi tercatatnya. */
  popupAnak(mode === 'pulang' ? '👋 Sampai jumpa, ' + hasil.nama + '!'
      : '🎒 Selamat datang, ' + hasil.nama + '!', true,
    hasil.kelas + (jam ? ' · ' + String(jam).slice(0, 5) + ' WIB' : '') +
      (hasil.penjemput ? ' · dijemput ' + hasil.penjemput : ''),
    hrefWa, hasil.nama);
  requestAnimationFrame(() => { gambarPilihKelas(); gambarKelas(); });
}
function popupAnak(teks, sukses, detail, hrefWa, namaAnak) {
  const pop = $('popupTerbaca');
  $('popupTerbacaJudul').textContent = teks;
  $('popupTerbacaDetail').textContent = detail || '';
  const btnWa = $('popupWaOrangTua');
  if (hrefWa) {
    btnWa.href = hrefWa;
    btnWa.innerHTML = labelWa(namaAnak || '');
    btnWa.classList.remove('tersembunyi');
  } else btnWa.classList.add('tersembunyi');
  pop.classList.toggle('gagal', !sukses);
  pop.classList.remove('tampil', 'membal');
  void pop.offsetWidth; // satu reflow: animasi membal mulai dari awal
  pop.classList.add('tampil', 'membal');
  clearTimeout(popupAnak._t);
  popupAnak._t = setTimeout(() => pop.classList.remove('tampil', 'membal'),
    sukses ? 3600 : 4500);
}
$('popupWaOrangTua').addEventListener('click', () => berhentiScan());
function anakDariKode(kode) {
  // Nama pemilik barcode dicari dari data murid yang sudah termuat dari
  // server saat Portal Kelas dibuka, jadi pop-up bisa tampil seketika
  // tanpa menunggu jawaban server yang sekalian memuat ulang daftar.
  let id = String(kode || '').trim();
  const m = id.match(/[?&]kode=([A-Za-z0-9-]+)/);
  if (m) id = m[1];
  id = id.replace(/^(CERIA|CERDAS)-MURID:/i, '').trim().toUpperCase();
  return ((kelasData && kelasData.murid) || []).find(x =>
    String(x.id).toUpperCase() === id) || null;
}
async function kirimKode(kode) {
  const mode = kelasMode;
  const anak = anakDariKode(kode);
  if (anak && anak.kelas === kelasPilihan) {
    popupAnak(mode === 'pulang' ? '👋 Sampai jumpa, ' + anak.nama + '!'
      : '🎒 Selamat datang, ' + anak.nama + '!', true,
      anak.kelas + ' · mencatat…');
  } else if (!anak) {
    popupAnak('⏳ Memproses kartu…', true, 'Mencatat kehadiran anak…');
  }
  try {
    const hasil = await api('kelas.scan', { kode, mode,
      penjemput: $('penjemputInput').value.trim(), kelasDipilih: kelasPilihan });
    tampilHasilAnak(hasil, mode);
    tampilSukses(mode === 'pulang' ? 'Sampai Jumpa, ' + hasil.nama + '!'
        : 'Selamat Datang, ' + hasil.nama + '!',
      hasil.nama + ' · ' + hasil.kelas + ' tercatat ' +
      (mode === 'pulang' ? 'pulang' : 'datang') + '.' +
      (normalWa(hasil.waWali) ? ' WA orang tua siap dikirim.'
        : ' Nomor WA orang tua belum ada, jadi tombol WA tidak ditampilkan.'), true);
    $('penjemputInput').value = '';
  } catch (e) {
    popupAnak('⚠️ ' + e.message, false);
    pesan('kelasPesan', e.message, false);
  }
}
async function catatManual(idMurid, status) {
  try {
    const hasil = await api('kelas.manual', { idMurid, status,
      penjemput: status === 'Hadir' && kelasMode === 'pulang' ? $('penjemputInput').value.trim() : '' });
    if (hasil.data) kelasData = hasil.data;
    else if (kelasData && kelasData.murid) { const b = kelasData.murid.find(m => m.id === idMurid); if (b) { b.status = hasil.status; if (hasil.jamDatang) b.jamDatang = hasil.jamDatang; if (hasil.jamPulang) b.jamPulang = hasil.jamPulang; if (hasil.penjemput) b.penjemput = hasil.penjemput; } }
    gambarPilihKelas(); gambarKelas();
    pesan('kelasPesan', hasil.nama + ' tercatat ' + status + '.', true);
    if (status === 'Hadir') {
      tampilHasilAnak(hasil, kelasMode);
      tampilSukses(kelasMode === 'pulang' ? 'Sampai Jumpa, ' + hasil.nama + '!'
          : 'Selamat Datang, ' + hasil.nama + '!',
        hasil.nama + ' tercatat Hadir.' +
        (normalWa(hasil.waWali) ? ' WA orang tua siap dikirim.'
          : ' Nomor WA orang tua belum ada, jadi tombol WA tidak ditampilkan.'), true);
    } else {
      const wa = normalWa(hasil.waWali);
      const btn = $('btnWaOrangTua');
      if (wa) {
        btn.href = 'https://wa.me/' + wa + '?text=' + encodeURIComponent(
          'Assalamu’alaikum Bapak/Ibu ' + (hasil.wali || '') + ', Ananda ' + hasil.nama +
          ' (' + hasil.kelas + ') hari ini tercatat ' + status +
          ' di TK BKOW Purwaasih. Terima kasih.');
        btn.innerHTML = labelWa(hasil.nama);
        btn.classList.remove('tersembunyi');
      } else btn.classList.add('tersembunyi');
    }
  } catch (e) { pesan('kelasPesan', e.message, false); }
}
$('btnKodeManual').onclick = () => {
  const kode = $('kodeManualInput').value.trim();
  if (kode) { kirimKode(kode); $('kodeManualInput').value = ''; }
};
let ctxBip = null;
function jembatanApk() {
  // Nanti di APK: window.CerdasAndroid / window.Android menyediakan
  // getar + bip native yang jauh lebih kuat dari web.
  const j = window.CerdasAndroid || window.Android || null;
  return j && (typeof j.getarBip === 'function' || typeof j.vibrateBeep === 'function' ||
    typeof j.qrTerbaca === 'function') ? j : null;
}
function siapkanBip() {
  try {
    if (!ctxBip) ctxBip = new (window.AudioContext || window.webkitAudioContext)();
    if (ctxBip.state === 'suspended') ctxBip.resume();
  } catch (e) {}
  return ctxBip;
}
function bunyiBip(kuat) {
  const ctx = siapkanBip();
  if (!ctx) return;
  const main = () => {
    try {
      const t = ctx.currentTime;
      // Dua nada kasir pendek, gelombang kotak + gain besar supaya
      // terdengar di speaker HP (nada sine pelan kemarin tidak terdengar).
      [[1568, 0], [2093, 0.11]].forEach(([freq, jeda]) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = freq; o.type = 'square';
        g.gain.setValueAtTime(kuat ? 0.32 : 0.12, t + jeda);
        g.gain.exponentialRampToValueAtTime(0.001, t + jeda + 0.1);
        o.connect(g); g.connect(ctx.destination);
        o.start(t + jeda); o.stop(t + jeda + 0.12);
      });
    } catch (e) {}
  };
  if (ctx.state === 'suspended') ctx.resume().then(main).catch(main);
  else main();
}
function getarDuaKali() {
  const j = jembatanApk();
  if (j) {
    try {
      if (j.getarBip) { j.getarBip(); return true; }
      if (j.vibrateBeep) { j.vibrateBeep(); return true; }
      if (j.qrTerbaca) { j.qrTerbaca(); return true; }
    } catch (e) {}
  }
  try { return !!(navigator.vibrate && navigator.vibrate([300, 120, 300])); }
  catch (e) { return false; }
}
function bipTerbaca() {
  // Dipanggil langsung saat QR terbaca, sebelum menunggu server.
  const native = getarDuaKali();
  if (!native) bunyiBip(true);
}
function ujiGetarBipDariKetukan() {
  // Dari ketukan guru membuka kamera: izin bunyi/getar browser masih
  // segar di sini. Bunyi uji pendek + getar pendek membuktikan speaker
  // dan getar HP hidup sebelum anak pertama dipindai.
  siapkanBip();
  const j = jembatanApk();
  if (!j) { bunyiBip(false); try { navigator.vibrate && navigator.vibrate(80); } catch (e) {} }
}
let scanSelesai = false;
function berhentiScan() {
  if (streamScan) streamScan.getTracks().forEach(t => t.stop());
  streamScan = null;
  $('layarScan').classList.add('tersembunyi');
  document.body.classList.remove('kamera-terbuka');
  $('btnScanKamera').classList.remove('tersembunyi');
}
$('btnStopScan').onclick = berhentiScan;
$('btnScanKamera').onclick = async () => {
  ujiGetarBipDariKetukan(); // dari ketukan guru: bunyi uji + getar pendek
  if (typeof jsQR === 'undefined') {
    return pesan('kelasPesan', 'Pemindai QR belum termuat. Periksa internet, atau ketik kode kartu.', false);
  }
  try {
    streamScan = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } }, audio: false });
    const v = $('scanVideo');
    v.srcObject = streamScan;
    await v.play();
    scanSelesai = false;
    $('popupTerbaca').classList.remove('tampil');
    $('layarScanInfo').textContent = kelasPilihan + ' • Anak ' + (kelasMode === 'pulang' ? 'Pulang' : 'Datang');
    $('layarScan').classList.remove('tersembunyi');
    document.body.classList.add('kamera-terbuka');
    $('btnScanKamera').classList.add('tersembunyi');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    // Satset: frame diperkecil maks 640px (dulu resolusi penuh tiap
    // frame, berat di HP) dan jsQR tanpa inversionAttempts.
    let detektor = null;
    try { if ('BarcodeDetector' in window) detektor = new BarcodeDetector({ formats: ['qr_code'] }); } catch (e) {}
    let terakhirCek = 0, terakhirJsQr = 0, deteksiJalan = false;
    const putaran = () => {
      if (!streamScan) return;
      const kini = Date.now();
      if (v.readyState === v.HAVE_ENOUGH_DATA && v.videoWidth && kini - terakhirCek >= 60 && !deteksiJalan) {
        terakhirCek = kini;
        const skala = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
        // V3 anti patah-patah: canvas hanya di-resize bila ukuran berubah
        // (assign width tiap 60ms mengalokasi ulang canvas terus-menerus).
        const lebarFrame = Math.round(v.videoWidth * skala);
        const tinggiFrame = Math.round(v.videoHeight * skala);
        if (canvas.width !== lebarFrame) canvas.width = lebarFrame;
        if (canvas.height !== tinggiFrame) canvas.height = tinggiFrame;
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        const proses = (dataKode) => {
          const kode = dataKode ? { data: dataKode } : null;
        if (kode && kode.data && !scanSelesai) {
          const sekarang = Date.now();
          if (!(kode.data === scanTerakhir.kode && sekarang - scanTerakhir.waktu < 4000)) {
            scanTerakhir = { kode: kode.data, waktu: sekarang };
            scanSelesai = true;
            bipTerbaca(); // getar + bip native APK tetap dari sini
            // Pop-up nama anak tampil di atas kamera dulu, baru balik
            // ke Portal Kelas tempat tombol WA orang tua menunggu.
            kirimKode(kode.data);
            setTimeout(berhentiScan, 2400);
          }
        }
        };
        if (detektor) {
          deteksiJalan = true;
          detektor.detect(canvas).then(hasil => {
            deteksiJalan = false;
            if (hasil && hasil[0] && hasil[0].rawValue) proses(hasil[0].rawValue);
            // V3: jsQR cadangan hanya tiap ~360ms, bukan tiap frame.
            // Dulu BarcodeDetector + getImageData + jsQR jalan dobel
            // tiap 60ms berebut CPU dengan video live = patah-patah.
            else if (kini - terakhirJsQr >= 360) {
              terakhirJsQr = kini;
              const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const k = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
              if (k && k.data) proses(k.data);
            }
          }).catch(() => { deteksiJalan = false; });
        } else {
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const k = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
          if (k && k.data) proses(k.data);
        }
      }
      requestAnimationFrame(putaran);
    };
    putaran();
  } catch (e) {
    berhentiScan();
    pesan('kelasPesan', 'Kamera belakang tidak bisa dibuka. Izin kamera ditolak atau kamera dipakai aplikasi lain. Izinkan kamera untuk situs ini di pengaturan browser, lalu coba lagi, atau ketik kode kartu.', false);
  }
};
async function muatPilihanAnak() {
  try {
    pilihanAnak = await api('kelas.pilihanAnak', {});
    $('paNama').innerHTML = '<option value="">— Pilih nama anak —</option>' +
      pilihanAnak.map(m => '<option value="' + esc(m.nama) + '">' + esc(m.nama) + '</option>').join('');
    const list = await api('kelas.pengajuanList', {});
    $('paList').innerHTML = list.length
      ? '<h4>Pengajuan Izin Anak Tercatat</h4>' + list.slice(0, 20).map(r =>
          '<div class="anak-baris"><span><b>' + esc(r.nama) + '</b> · ' + esc(r.kelas) +
          '<br><span class="catatan">' + esc(r.tanggal) + ' · ' + esc(r.jenis) + ' · ' +
          esc(r.alasan) + '</span></span><span class="pill">' + esc(r.status) + '</span></div>').join('')
      : '';
  } catch (e) { pesan('paPesan', e.message, false); }
}
$('paNama').onchange = () => {
  const anak = pilihanAnak.find(m => m.nama === $('paNama').value);
  $('paKelas').value = anak ? anak.kelas : '';
};
$('formPengajuanAnak').onsubmit = async e => {
  e.preventDefault();
  if (!$('paNama').value) return pesan('paPesan', 'Pilih nama anak dulu ya.', false);
  try {
    await api('kelas.pengajuanAnak', { tanggal: $('paTanggal').value, nama: $('paNama').value,
      jenis: $('paJenis').value, alasan: $('paAlasan').value.trim() });
    pesan('paPesan', 'Pengajuan izin anak tersimpan.', true);
    $('paAlasan').value = '';
    muatPilihanAnak();
  } catch (err) { pesan('paPesan', err.message, false); }
};

/* ===== Manajemen Arsip ===== */
async function ambilSpesimen() {
  if (!spesimenCache) {
    const hasil = await api('arsip.spesimen', {});
    const url = typeof hasil === 'string' ? hasil : (hasil && hasil.dataUrl) || '';
    if (!/^data:image\//.test(url)) throw new Error('Spesimen ttd dan cap tidak terkirim dari server. Coba centang ulang, atau masuk kembali sebagai Kepala Sekolah, Operator, atau Admin Aplikasi.');
    spesimenCache = url;
  }
  return spesimenCache;
}
function kopHtml(varian) {
  return '<div class="kop"><div class="kop-baris">' +
    '<img src="logo-kabupaten.png" alt="Logo Kabupaten Tasikmalaya">' +
    '<div><h3>DINAS PENDIDIKAN DAN KEBUDAYAAN KAB. TASIKMALAYA</h3>' +
    '<h2>TK BKOW PURWAASIH</h2><p><b>KECAMATAN CIAWI</b></p>' +
    '<p' + (varian === 'surat' ? ' style="text-decoration:underline"' : '') +
    '>Jl. Kusnadi Belanegara Desa Ciawi Kec. Ciawi Kab. Tasikmalaya Kode Pos 46156</p></div>' +
    '<img src="logo-tk.png" alt="Logo TK BKOW Purwaasih"></div>' +
    '<hr style="border-top:' + (varian === 'surat' ? '3px solid #000' : '3px double #000') +
    ';border-bottom:0"></div>';
}
function ttdHtml(tanggalIso, nama, nip, spesimen, labelTtd) {
  return '<div class="ttd-wrap"><div class="ttd">' +
    '<p>Ciawi, ' + esc(tanggalIndo(tanggalIso || hariIni())) + '</p>' +
    '<p>' + esc(labelTtd || 'Kepala Sekolah,') + '</p>' +
    (spesimen ? '<img src="' + spesimen + '" alt="Spesimen tanda tangan dan cap">' : '<div style="height:110px"></div>') +
    '<p class="nama-ttd">' + esc(nama || '(........................................)') + '</p>' +
    (nip ? '<p class="nip-ttd">NIP. ' + esc(nip) + '</p>' : '') + '</div></div>';
}
async function muatArsip() {
  const gen = generasiSesi;
  if (!arsipRows.length) {
    tampilSkeleton('arsipMasukList', skeletonDaftar(4));
    tampilSkeleton('arsipKeluarList', skeletonDaftar(4));
  }
  try {
    const rows = await api('arsip.list', {});
    if (!sesi || gen !== generasiSesi) return;
    arsipRows = rows;
    pesan('arsipPesan', '', true);
    gambarArsip();
    gambarPreviewSurat();
  } catch (e) { if (sesi && gen === generasiSesi) pesan('arsipPesan', e.message, false); }
}
function tabelArsip(jenis) {
  const rows = arsipRows.filter(r => r.jenis === jenis);
  if (!rows.length) return '<p class="catatan">Belum ada data.</p>';
  return '<table><thead><tr><th>Centang</th><th>Nomor</th><th>Tanggal Surat</th><th>' +
    (jenis === 'Surat Masuk' ? 'Pengirim' : 'Tujuan') +
    '</th><th>Perihal</th><th>Waktu Input</th><th>File</th></tr></thead><tbody>' +
    rows.map(r => '<tr><td><input type="checkbox" class="centang-arsip" value="' + esc(r.baris) +
      '"></td><td>' + esc(r.nomor) + '</td><td>' + esc(r.tanggal) + '</td><td>' + esc(r.pihak) +
      '</td><td>' + esc(r.perihal) + '</td><td>' + esc(r.dicatat) + '</td><td>' +
      (r.file ? '<a href="' + esc(r.file) + '" target="_blank" rel="noopener">👁️ Lihat</a>' : '-') +
      '</td></tr>').join('') + '</tbody></table>';
}
function gambarArsip() {
  $('arsipMasukList').innerHTML = tabelArsip('Surat Masuk');
  $('arsipKeluarList').innerHTML = tabelArsip('Surat Keluar');
}
function fileKeBase64(file) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve('');
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(new Error('File tidak bisa dibaca.'));
    r.readAsDataURL(file);
  });
}
$('btnSimpanSuratMasuk').onclick = async () => {
  try {
    const file = $('smFile').files[0];
    await api('arsip.suratMasuk', { nomor: $('smNomor').value.trim(),
      tanggal: $('smTanggal').value, pengirim: $('smPengirim').value.trim(),
      perihal: $('smPerihal').value.trim(), namaFile: file ? file.name : '',
      pdfBase64: await fileKeBase64(file) });
    pesan('arsipPesan', 'Surat masuk tersimpan di arsip.', true);
    tampilSukses('Surat Tersimpan', 'Surat masuk sudah masuk Arsip Surat.');
    $('smNomor').value = ''; $('smPengirim').value = ''; $('smPerihal').value = ''; $('smFile').value = '';
    muatArsip();
  } catch (e) { pesan('arsipPesan', e.message, false); }
};
$('btnHapusTerpilih').onclick = async () => {
  const baris = [...document.querySelectorAll('.centang-arsip:checked')].map(x => Number(x.value));
  if (!baris.length) return pesan('arsipPesan', 'Centang dulu data surat yang mau dihapus.', false);
  if (!confirm('Hapus ' + baris.length + ' data surat yang dicentang dari arsip?')) return;
  try {
    const hasil = await api('arsip.hapus', { baris });
    pesan('arsipPesan', 'Terhapus ' + (hasil.dihapus || baris.length) + ' data surat.', true);
    muatArsip();
  } catch (e) { pesan('arsipPesan', e.message, false); }
};
const TEMPLATE_UNDANGAN =
  'Assalamu\'alaikum Warahmatullahi Wabarakatuh\n\n' +
  'Dengan hormat, kami mengundang Bapak/Ibu untuk menghadiri kegiatan [nama kegiatan] yang insya Allah dilaksanakan pada:\n\n' +
  'Hari/Tanggal : [hari, tanggal]\nWaktu : [pukul]\nTempat : TK BKOW Purwaasih, Kecamatan Ciawi\nAcara : [acara]\n\n' +
  'Demikian undangan ini kami sampaikan. Atas perhatian dan kehadiran Bapak/Ibu, kami ucapkan terima kasih.\n\n' +
  'Wassalamu\'alaikum Warahmatullahi Wabarakatuh';
/* ===== Jenis Surat V9 ===== */
let jenisSurat = 'undangan';
let baHadir = [], baFoto = ['', '', '', ''], spesimenNotulisCache = {};
const JENIS_SURAT = {
  undangan: { label: 'Surat Undangan', perihal: '', template: TEMPLATE_UNDANGAN },
  berita: { label: 'Berita Acara', perihal: 'Berita Acara', template: '' },
  pembicara: { label: 'Surat Permohonan Pembicara', perihal: 'Permohonan Menjadi Pembicara',
    template: 'Assalamu\'alaikum Wr. Wb.\n\n' +
      'Puji dan syukur kami panjatkan ke dzat Ilahi Robbi atas segala limpahan rahmat dan karunia-Nya, semoga kita selalu berada dalam lindungan-Nya, Aamiin.\n\n' +
      'Sehubungan dengan akan diadakannya kegiatan [nama kegiatan] di lembaga kami TK BKOW Purwaasih Ciawi, maka kami mengharapkan kesediaan [nama pembicara] untuk menjadi Pembicara dalam kegiatan tersebut yang akan dilaksanakan pada:\n\n' +
      'Hari/tanggal: [hari, tanggal]\nWaktu: Pukul [jam mulai] s.d. [jam selesai] WIB\nTempat: [tempat]\n\n' +
      'Demikian permohonan ini kami sampaikan, atas perhatian dan kesediaannya kami ucapkan terima kasih.\n\n' +
      'Wassalamu\'alaikum Wr. Wb.' },
  peminjaman: { label: 'Surat Peminjaman Tempat', perihal: 'Permohonan Ijin Tempat',
    template: 'Assalamu\'alaikum Wr. Wb.\n\n' +
      'Segala puji kita panjatkan kepada Allah SWT. Sholawat serta salam semoga tercurah limpah kepada Rosululloh Muhammad SAW. Sehubungan akan dilaksanakannya Kegiatan "[nama kegiatan]", maka kami bermaksud memohon ijin kepada Bapak/Ibu untuk menggunakan [nama tempat] sebagai tempat kegiatan tersebut. Adapun acara tersebut akan dilaksanakan pada:\n\n' +
      'Hari / Tanggal: [hari, tanggal]\nWaktu: Pukul [jam mulai] - [jam selesai]\nPeserta: [peserta]\n\n' +
      'Demikian surat permohonan ini kami sampaikan, atas perhatian dan kerjasamanya kami ucapkan terima kasih.\n\n' +
      'Wassalamu\'alaikum Wr. Wb.' },
  pemberitahuan: { label: 'Surat Pemberitahuan', perihal: 'Pemberitahuan Kegiatan',
    template: 'Assalamu\'alaikum Wr. Wb.\n\n' +
      'Dengan hormat, dalam rangka [tujuan kegiatan], maka TK BKOW akan melaksanakan kegiatan "[nama kegiatan]". Adapun kegiatan tersebut akan dilaksanakan pada:\n\n' +
      'Waktu: [hari, tanggal]\nTempat: [tempat]\nPeserta: [peserta]\n\n' +
      'Mengingat pentingnya kegiatan ini, kami mengharapkan Ayah/Bunda dapat berpartisipasi dan mendukung kegiatan tersebut. Demikian surat pemberitahuan ini kami sampaikan. Atas perhatian dan kerjasamanya kami ucapkan terima kasih.\n\n' +
      'Wassalamu\'alaikum Wr. Wb.' },
  pernyataan: { label: 'Surat Pernyataan', perihal: 'Surat Pernyataan',
    template: 'Yang bertanda tangan di bawah ini:\n\n' +
      'Nama: [nama]\nJabatan: [jabatan]\nNama Sekolah: TK BKOW Purwaasih\n' +
      'Alamat Sekolah: Jl. Kusnadi Belanegara, Desa Ciawi, Kec. Ciawi, Kab. Tasikmalaya\n\n' +
      'Dengan ini menyatakan bahwa [isi pernyataan].\n\n' +
      'Seluruh data dan informasi yang disampaikan adalah benar, lengkap, dan dapat dipertanggungjawabkan. Apabila di kemudian hari data yang disampaikan tidak benar atau tidak dapat dipertanggungjawabkan, maka kami bersedia menerima sanksi administratif sesuai ketentuan perundang-undangan yang berlaku.\n\n' +
      'Demikian surat pernyataan ini dibuat dengan sebenar-benarnya untuk dipergunakan sebagaimana mestinya.' }
};
const ROSTER_BERITA = [
  ['Ai Siti Rohayati, S.Pd', 'Kepala Sekolah'],
  ['Nina Sri Mulyaningsih, S.Pd', 'Guru Kelas'],
  ['Resti Maulinda, S.Pd.Gr', 'Guru Kelas'],
  ['Rania Nataesa Nurassyfa, S.Pd', 'Guru Kelas'],
  ['Tenti Sri Juwita Henda', 'Guru Kelas'],
  ['Niswa Shopa Riyani', 'Guru Kelas'],
  ['Ai Rina Maryani', 'Guru Kelas']
];
const NUPTK_NOTULIS = {
  'Nina Sri Mulyaningsih': '6741759659300002',
  'Resti Maulinda': '9043776677230183'
};
function namaPolos(nama) { return String(nama || '').split(',')[0].trim(); }
function rosterBerita() {
  const dariServer = (staffOptions || []).filter(p => p && p.nama)
    .map(p => [p.nama, p.jabatan || 'Guru Kelas']);
  return dariServer.length ? dariServer : ROSTER_BERITA;
}
function isiPilihanBerita() {
  const opts = rosterBerita().map((g, i) =>
    '<option value="' + i + '">' + esc(g[0]) + '</option>').join('');
  if ($('baPilihGuru')) $('baPilihGuru').innerHTML = opts;
  if ($('baNotulis')) {
    const sekarang = $('baNotulis').value;
    $('baNotulis').innerHTML = opts;
    if (sekarang !== '') $('baNotulis').value = sekarang;
    if ($('baNotulis').selectedIndex < 0) $('baNotulis').selectedIndex = 1;
  }
}
function gambarDaftarHadirForm() {
  $('baDaftarHadirList').innerHTML = baHadir.length
    ? baHadir.map((g, i) => '<div class="anak-baris"><span>' + (i + 1) + '. <b>' + esc(g.nama) +
      '</b> — ' + esc(g.jabatan) + '</span><span class="anak-aksi"><button type="button" data-ba-hapus="' +
      i + '">Hapus</button></span></div>').join('')
    : 'Belum ada yang ditambahkan ke daftar hadir.';
  document.querySelectorAll('[data-ba-hapus]').forEach(b => b.onclick = () => {
    baHadir.splice(Number(b.dataset.baHapus), 1); gambarDaftarHadirForm(); gambarPreviewSurat();
  });
}
function terapkanJenisSurat() {
  const cfg = JENIS_SURAT[jenisSurat];
  $('skJenisBtn').textContent = cfg.label + ' ▾';
  document.querySelectorAll('[data-jenis-surat]').forEach(b =>
    b.classList.toggle('aktif', b.dataset.jenisSurat === jenisSurat));
  const berita = jenisSurat === 'berita', pernyataan = jenisSurat === 'pernyataan';
  $('skNomorWrap').classList.toggle('tersembunyi', berita || pernyataan);
  $('skTujuanWrap').classList.toggle('tersembunyi', berita || pernyataan);
  $('skPerihalWrap').classList.toggle('tersembunyi', berita || pernyataan);
  $('skBeritaPanel').classList.toggle('tersembunyi', !berita);
  $('btnTemplateUndangan').classList.toggle('tersembunyi', berita);
  $('skIsiWrap').classList.toggle('tersembunyi', berita);
  $('skTanggalLabel').textContent = berita ? 'Tanggal Kegiatan' : 'Tanggal Surat';
  $('btnTemplateUndangan').textContent = '📨 Pakai Template ' + cfg.label;
  if (cfg.perihal && !$('skPerihal').value.trim()) $('skPerihal').value = cfg.perihal;
  if (berita) isiPilihanBerita();
  gambarPreviewSurat();
}
$('skJenisBtn').onclick = () => {
  const list = $('skJenisList');
  list.classList.toggle('tersembunyi');
  $('skJenisBtn').setAttribute('aria-expanded', String(!list.classList.contains('tersembunyi')));
};
document.querySelectorAll('[data-jenis-surat]').forEach(b => b.onclick = () => {
  jenisSurat = b.dataset.jenisSurat;
  $('skJenisList').classList.add('tersembunyi');
  $('skJenisBtn').setAttribute('aria-expanded', 'false');
  const cfg = JENIS_SURAT[jenisSurat];
  if (cfg.perihal) $('skPerihal').value = cfg.perihal;
  terapkanJenisSurat();
});
$('btnTemplateUndangan').onclick = () => {
  $('skIsi').value = JENIS_SURAT[jenisSurat].template; gambarPreviewSurat();
};
$('btnBaTambahGuru').onclick = () => {
  const g = rosterBerita()[Number($('baPilihGuru').value)];
  if (!g) return;
  if (baHadir.some(x => x.nama === g[0])) return pesan('arsipPesan', g[0] + ' sudah ada di daftar hadir.', false);
  baHadir.push({ nama: g[0], jabatan: g[1] });
  gambarDaftarHadirForm(); gambarPreviewSurat();
};
$('btnBaTambahManual').onclick = () => {
  const nama = $('baManualNama').value.trim();
  if (!nama) return pesan('arsipPesan', 'Isi nama manualnya dulu ya.', false);
  baHadir.push({ nama, jabatan: $('baManualJabatan').value.trim() || '-' });
  $('baManualNama').value = ''; $('baManualJabatan').value = '';
  gambarDaftarHadirForm(); gambarPreviewSurat();
};
$('btnTemplateResume').onclick = () => {
  $('baResumeA').value = 'Rapat dibuka oleh Kepala TK BKOW Purwaasih dengan bacaan basmallah.';
  if (!$('baResumeB').value.trim()) $('baResumeB').value = '[poin materi 1]\n[poin materi 2]';
  $('baResumeC').value = 'Rapat ditutup dan diakhiri dengan bacaan do\'a.';
  gambarPreviewSurat();
};
document.querySelectorAll('.ba-foto').forEach((input, i) => input.onchange = () => {
  const file = input.files && input.files[0];
  if (!file) { baFoto[i] = ''; gambarPreviewSurat(); return; }
  const r = new FileReader();
  r.onload = () => { baFoto[i] = String(r.result || ''); gambarPreviewSurat(); };
  r.readAsDataURL(file);
});
async function ambilSpesimenNotulis(nama) {
  const kunci = namaPolos(nama);
  if (!NUPTK_NOTULIS[kunci]) return '';
  if (spesimenNotulisCache[kunci] !== undefined) return spesimenNotulisCache[kunci];
  try {
    const hasil = await api('arsip.spesimenNotulis', { nama: kunci });
    const url = typeof hasil === 'string' ? hasil : (hasil && hasil.dataUrl) || '';
    spesimenNotulisCache[kunci] = /^data:image\//.test(url) ? url : '';
  } catch (e) { spesimenNotulisCache[kunci] = ''; }
  return spesimenNotulisCache[kunci];
}
function terbilang(n) {
  n = Number(n) || 0;
  const satuan = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
  if (n < 12) return satuan[n];
  if (n < 20) return terbilang(n - 10) + ' belas';
  if (n < 100) return terbilang(Math.floor(n / 10)) + ' puluh' + (n % 10 ? ' ' + terbilang(n % 10) : '');
  if (n < 200) return 'seratus' + (n % 100 ? ' ' + terbilang(n % 100) : '');
  if (n < 1000) return terbilang(Math.floor(n / 100)) + ' ratus' + (n % 100 ? ' ' + terbilang(n % 100) : '');
  if (n < 2000) return 'seribu' + (n % 1000 ? ' ' + terbilang(n % 1000) : '');
  return terbilang(Math.floor(n / 1000)) + ' ribu' + (n % 1000 ? ' ' + terbilang(n % 1000) : '');
}
function kapitalAwal(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
function kopBeritaHtml() {
  return '<div class="kop"><div class="kop-baris">' +
    '<img src="logo-kabupaten.png" alt="Logo Kabupaten Tasikmalaya">' +
    '<div><h3>PEMERINTAH DAERAH KABUPATEN TASIKMALAYA</h3>' +
    '<p><b>DINAS PENDIDIKAN DAN KEBUDAYAAN</b></p>' +
    '<h2>TAMAN KANAK-KANAK BKOW PURWAASIH</h2>' +
    '<p style="text-decoration:underline">Jl. Kusnadi Belanegara Ciawi-Tasikmalaya Kode Pos 46156</p></div>' +
    '<img src="logo-tk.png" alt="Logo TK BKOW Purwaasih"></div>' +
    '<hr style="border-top:3px solid #000;border-bottom:0"></div>';
}
async function htmlBeritaAcara(spesimen) {
  const s = pengaturanSesi();
  const judul = $('baJudul').value.trim() || '[judul kegiatan]';
  const tahunAjaran = $('baTahunAjaran').value.trim();
  const tanggalIso = $('skTanggal').value || hariIni();
  const p = tanggalIso.split('-').map(Number);
  const hari = HARI[new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay()];
  const notulis = rosterBerita()[Number($('baNotulis').value)] || ROSTER_BERITA[1];
  const nuptk = NUPTK_NOTULIS[namaPolos(notulis[0])] || '';
  const spesimenNotulis = spesimen ? await ambilSpesimenNotulis(notulis[0]) : '';
  const barisHadir = baHadir.length ? baHadir.map((g, i) =>
    '<tr><td>' + (i + 1) + '</td><td>' + esc(g.nama) + '</td><td>' + esc(g.jabatan) +
    '</td><td>' + (i + 1) + '.</td></tr>').join('')
    : '<tr><td colspan="4">Belum ada daftar hadir.</td></tr>';
  const poinMateri = $('baResumeB').value.split('\n').map(x => x.trim()).filter(Boolean);
  const fotoHtml = baFoto.map((f, i) => '<figure>' + (f
    ? '<img src="' + f + '" alt="Dokumentasi foto ' + (i + 1) + '">'
    : 'Foto ' + (i + 1)) + '</figure>').join('');
  const judulBesar = '<h3 class="judul-berita">' + esc(judul) + '</h3>' +
    (tahunAjaran ? '<p style="text-align:center;margin:2px 0"><b>TAHUN AJARAN ' + esc(tahunAjaran) + '</b></p>' : '');
  return '<div class="halaman-berita">' + kopBeritaHtml() +
    '<h3 class="judul-berita">Daftar Hadir ' + esc(judul) + '</h3>' +
    (tahunAjaran ? '<p style="text-align:center;margin:2px 0"><b>TAHUN AJARAN ' + esc(tahunAjaran) + '</b></p>' : '') +
    '<p>HARI : ' + esc(hari) + ' &nbsp; TANGGAL : ' + esc(tanggalIndo(tanggalIso)) + '</p>' +
    '<table class="tabel-berita"><thead><tr><th>NO</th><th>NAMA</th><th>JABATAN</th><th>TANDA TANGAN</th></tr></thead><tbody>' +
    barisHadir + '</tbody></table>' +
    ttdHtml(tanggalIso, s.namaKepalaSekolah, s.nipKepalaSekolah, spesimen, 'Kepala TK BKOW Purwaasih') + '</div>' +
    '<div class="halaman-berita">' + kopBeritaHtml() +
    '<h3 class="judul-berita">Berita Acara ' + esc(judul) + '</h3>' +
    (tahunAjaran ? '<p style="text-align:center;margin:2px 0"><b>TAHUN AJARAN ' + esc(tahunAjaran) + '</b></p>' : '') +
    '<p style="line-height:1.7;text-align:justify">Pada hari ini ' + esc(hari) + ' tanggal ' +
    esc(kapitalAwal(terbilang(p[2]))) + ' bulan ' + esc(BULAN[p[1] - 1]) + ' Tahun ' +
    esc(kapitalAwal(terbilang(p[0]))) + ', telah dilaksanakan ' + esc(judul) + ' yang dilaksanakan:</p>' +
    '<table style="width:auto"><tr><td>Tempat</td><td>: ' + esc($('baTempat').value) + '</td></tr>' +
    '<tr><td>Waktu</td><td>: ' + esc($('baWaktu').value) + '</td></tr>' +
    '<tr><td>Yang Hadir</td><td>: ' + baHadir.length + ' Orang</td></tr></table>' +
    '<p><b>Resume :</b></p>' +
    '<p style="line-height:1.7;text-align:justify"><b>A. Pembukaan</b><br>' +
    esc($('baResumeA').value).replace(/\n/g, '<br>') + '</p>' +
    '<p style="line-height:1.7"><b>B. Materi rapat</b></p><ol style="line-height:1.7;text-align:justify">' +
    poinMateri.map(x => '<li>' + esc(x) + '</li>').join('') + '</ol>' +
    '<p style="line-height:1.7;text-align:justify"><b>C. Penutup</b><br>' +
    esc($('baResumeC').value).replace(/\n/g, '<br>') + '</p>' +
    '<p style="line-height:1.7;text-align:justify">Demikian berita acara ini dibuat dan disahkan dengan penuh tanggung jawab agar dapat dipergunakan sebagaimana mestinya.</p>' +
    '<p style="text-align:right">Ciawi, ' + esc(tanggalIndo(tanggalIso)) + '</p>' +
    '<div class="ttd-dua"><div class="ttd"><p>Kepala TK BKOW Purwaasih</p>' +
    (spesimen ? '<img src="' + spesimen + '" alt="Spesimen tanda tangan dan cap kepala sekolah">' : '<div style="height:110px"></div>') +
    '<p class="nama-ttd">' + esc(s.namaKepalaSekolah || '(........................................)') + '</p>' +
    (s.nipKepalaSekolah ? '<p class="nip-ttd">NIP. ' + esc(s.nipKepalaSekolah) + '</p>' : '') + '</div>' +
    '<div class="ttd"><p>Notulis,</p>' +
    (spesimenNotulis ? '<img src="' + spesimenNotulis + '" alt="Spesimen tanda tangan notulis">' : '<div style="height:110px"></div>') +
    '<p class="nama-ttd">' + esc(notulis[0]) + '</p>' +
    (nuptk ? '<p class="nip-ttd">NUPTK. ' + esc(nuptk) + '</p>' : '') + '</div></div></div>' +
    '<div class="halaman-berita">' + kopBeritaHtml() +
    '<h3 class="judul-berita">Dokumentasi ' + esc(judul) + '</h3>' +
    (tahunAjaran ? '<p style="text-align:center;margin:2px 0"><b>TAHUN AJARAN ' + esc(tahunAjaran) + '</b></p>' : '') +
    '<div class="grid-dokumentasi">' + fotoHtml + '</div></div>';
}
async function htmlSuratKeluar() {
  const s = pengaturanSesi();
  const spesimen = $('skSpesimen').checked ? await ambilSpesimen() : '';
  if (jenisSurat === 'berita') return htmlBeritaAcara(spesimen);
  const isi = esc($('skIsi').value).replace(/\n/g, '<br>');
  if (jenisSurat === 'pernyataan') {
    return kopHtml('surat') + '<h3 class="judul-pernyataan">SURAT PERNYATAAN</h3>' +
      '<div style="line-height:1.7;text-align:justify">' + isi + '</div>' +
      ttdHtml($('skTanggal').value || hariIni(), s.namaKepalaSekolah, s.nipKepalaSekolah, spesimen, 'Yang menyatakan,');
  }
  return kopHtml('surat') +
    '<table style="width:auto"><tr><td>Nomor</td><td>: ' + esc($('skNomor').value) + '</td></tr>' +
    '<tr><td>Perihal</td><td>: ' + esc($('skPerihal').value) + '</td></tr>' +
    '<tr><td>Kepada</td><td>: ' + esc($('skTujuan').value) + '</td></tr></table>' +
    '<div style="height:28px"></div><div style="line-height:1.7;text-align:justify">' + isi + '</div>' +
    ttdHtml($('skTanggal').value || hariIni(), s.namaKepalaSekolah, s.nipKepalaSekolah, spesimen);
}
async function gambarPreviewSurat() {
  try { $('skPreview').innerHTML = await htmlSuratKeluar(); }
  catch (e) { pesan('arsipPesan', e.message, false); }
}
['skNomor','skTanggal','skTujuan','skPerihal','skIsi','skSpesimen',
 'baJudul','baTahunAjaran','baTempat','baWaktu','baNotulis',
 'baResumeA','baResumeB','baResumeC'].forEach(id =>
  $(id).addEventListener('input', gambarPreviewSurat));
function cetakHtml(html, judul, jenis) {
  const w = window.open('', '_blank');
  if (!w) { pesan('pesan', 'Jendela cetak diblokir browser. Izinkan pop-up untuk situs ini.', false); return; }
  const dasar = location.href.replace(/[^/]*$/, '');
  // Font/margin persis CERDAS lama V8.9: surat serif padding 18mm 20mm,
  // rekap system-ui tabel 12,5px padding 14mm, kartu system-ui/Arial.
  const gayaBadan = jenis === 'rekap'
    ? 'padding:14mm;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:14px'
    : jenis === 'kartu'
    ? 'padding:8mm;font-family:system-ui,Arial,sans-serif'
    : 'padding:18mm 20mm;font-family:serif;font-size:16px';
  w.document.write('<!doctype html><html lang="id"><head><meta charset="utf-8"><title>' +
    esc(judul) + '</title><base href="' + dasar + '">' +
    '<style>@page{size:A4;margin:0}body{margin:0;color:#000;' + gayaBadan + '}' +
    '.kop{text-align:center}.kop-baris{display:flex;align-items:center;justify-content:space-between;gap:14px}' +
    '.kop img{width:74px;height:auto}.kop h3{margin:2px 0;font-size:17px;font-weight:700}' +
    '.kop h2{margin:2px 0;font-size:21px;font-weight:800}.kop p{margin:2px 0;font-size:13px}' +
    '.kop p:last-child{font-size:12px}' +
    '.kop hr{border:0;border-top:3px solid #000;border-bottom:1px solid #000;height:3px}' +
    'table{border-collapse:collapse;width:100%}' +
    (jenis === 'rekap'
      ? 'table{font-size:12.5px}th,td{padding:5px 6px;border-bottom:1px solid #999;text-align:left}' +
        'h3{font-size:16px;margin:14px 0 8px}p{margin:6px 0}'
      : 'th,td{padding:2px 8px 2px 0;text-align:left}') +
    '.ttd-wrap{margin-top:28px;page-break-inside:avoid}' +
    '.ttd{width:300px;max-width:80%;margin-left:auto;text-align:center;font-size:14px}' +
    '.ttd p{margin:2px 0}' +
    '.ttd img{display:block;width:190px;max-width:80%;height:auto;margin:2px auto -18px}' +
    '.ttd .nama-ttd{font-weight:700;text-decoration:underline}' +
    '.ttd .nip-ttd{font-weight:400;text-decoration:none}' +
    '.halaman-berita{page-break-after:always}.halaman-berita:last-child{page-break-after:auto}' +
    '.judul-berita{text-align:center;text-transform:uppercase;margin:16px 0 4px}' +
    '.judul-pernyataan{text-align:center;text-decoration:underline;margin:18px 0}' +
    '.tabel-berita th,.tabel-berita td{border:1px solid #000;padding:6px 8px}' +
    '.ttd-dua{display:flex;justify-content:space-between;gap:24px;margin-top:28px;page-break-inside:avoid}' +
    '.ttd-dua .ttd{margin-left:0;width:46%}' +
    '.grid-dokumentasi{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:14px}' +
    '.grid-dokumentasi figure{margin:0;aspect-ratio:4/3;border:1px solid #999;display:flex;align-items:center;justify-content:center;overflow:hidden}' +
    '.grid-dokumentasi img{width:100%;height:100%;object-fit:cover;display:block}' +
    '</style></head><body>' +
    html + '<script>window.onload=function(){setTimeout(function(){window.print()},350)}<\/script></body></html>');
  w.document.close();
}
$('btnUnduhSurat').onclick = async () => {
  try { cetakHtml(await htmlSuratKeluar(), JENIS_SURAT[jenisSurat].label + ' TK BKOW Purwaasih', 'surat'); }
  catch (e) { pesan('arsipPesan', e.message, false); }
};
$('btnSimpanSuratKeluar').onclick = async () => {
  try {
    await api('arsip.suratKeluar', {
      nomor: jenisSurat === 'berita' || jenisSurat === 'pernyataan' ? '-' : $('skNomor').value.trim(),
      tanggal: $('skTanggal').value,
      tujuan: jenisSurat === 'berita' ? ($('baJudul').value.trim() || 'Berita Acara')
        : jenisSurat === 'pernyataan' ? '-' : $('skTujuan').value.trim(),
      perihal: jenisSurat === 'berita' ? 'Berita Acara ' + $('baJudul').value.trim()
        : jenisSurat === 'pernyataan' ? 'Surat Pernyataan' : $('skPerihal').value.trim(),
      namaFile: '', pdfBase64: '' });
    pesan('arsipPesan', 'Surat keluar tersimpan di arsip. PDF diunduh lewat tombol Unduh PDF Surat.', true);
    tampilSukses('Surat Tersimpan', 'Surat keluar masuk Arsip Surat, siap diunduh PDF berkop.');
    muatArsip();
  } catch (e) { pesan('arsipPesan', e.message, false); }
};
async function spesimenJikaDicentang(panel) {
  const c = document.querySelector('[data-arsip-panel="' + panel + '"] .centang-spesimen');
  return c && c.checked ? ambilSpesimen() : '';
}
async function muatRekapGuru() {
  try {
    rekapGuruData = await api('arsip.rekapGuru', { bulan: $('rekapGuruBulan').value || bulanIni() });
    const d = rekapGuruData;
    const bp = String(d.bulan).split('-');
    const spesimen = await spesimenJikaDicentang('rekapguru');
    $('rekapGuruArea').innerHTML = kopHtml() +
      '<h3 style="text-align:center">Rekap Kehadiran Guru &amp; Staf — ' +
      BULAN[Number(bp[1]) - 1] + ' ' + bp[0] + '</h3>' +
      '<p>Hari kerja: ' + esc(d.hariKerja) + ' hari (' + esc(d.hariKerjaSetting) +
      ') · Jam masuk ' + esc(d.jamMasuk) + ' · Jam pulang ' + esc(d.jamPulang) + '</p>' +
      '<table><thead><tr><th>No</th><th>Nama</th><th>Hadir</th><th>Terlambat</th><th>Pulang Cepat</th>' +
      '<th>Izin</th><th>Sakit</th><th>Cuti</th><th>Alfa</th></tr></thead><tbody>' +
      (d.rows || []).map((r, i) => '<tr><td>' + (i + 1) + '</td><td><b>' + esc(r.nama) + '</b>' +
        (r.jabatan ? '<br><span class="catatan">' + esc(r.jabatan) + '</span>' : '') +
        '</td><td>' + esc(r.totalHadir) + '</td><td>' + esc(r.terlambat) + '</td><td>' +
        esc(r.pulangCepat) + '</td><td>' + esc(r.izin) + '</td><td>' + esc(r.sakit) +
        '</td><td>' + esc(r.cuti) + '</td><td>' + esc(r.alfa) + '</td></tr>').join('') +
      '</tbody></table>' + ttdHtml(hariIni(), d.namaKepalaSekolah, d.nipKepalaSekolah, spesimen);
  } catch (e) { pesan('arsipPesan', e.message, false); }
}
async function muatRekapMurid() {
  try {
    const bulan = $('rekapMuridBulan').value || bulanIni();
    rekapMuridData = await api('arsip.rekapMurid', { bulan });
    const d = rekapMuridData;
    const kelas = $('rekapMuridKelas').value;
    const rows = (d.rows || []).filter(r => !kelas || r.kelas === kelas);
    const bp = bulan.split('-');
    const spesimen = await spesimenJikaDicentang('rekapmurid');
    $('rekapMuridArea').innerHTML = kopHtml() +
      '<h3 style="text-align:center">Rekap Kehadiran Murid' + (kelas ? ' ' + esc(kelas) : '') +
      ' — ' + BULAN[Number(bp[1]) - 1] + ' ' + bp[0] + '</h3>' +
      '<table><thead><tr><th>No</th><th>Nama Anak</th><th>Kelas</th><th>Hadir</th><th>Izin</th><th>Sakit</th><th>Alfa</th></tr></thead><tbody>' +
      rows.map((r, i) => '<tr><td>' + (i + 1) + '</td><td><b>' + esc(r.nama) + '</b></td><td>' +
        esc(r.kelas) + '</td><td>' + esc(r.hadir) + '</td><td>' + esc(r.izin) + '</td><td>' +
        esc(r.sakit) + '</td><td>' + esc(r.alfa) + '</td></tr>').join('') +
      '</tbody></table>' + ttdHtml(hariIni(), d.namaKepalaSekolah, d.nipKepalaSekolah, spesimen);
  } catch (e) { pesan('arsipPesan', e.message, false); }
}
$('btnRekapGuru').onclick = muatRekapGuru;
$('btnRekapMurid').onclick = muatRekapMurid;
$('rekapMuridKelas').onchange = muatRekapMurid;
document.querySelectorAll('.centang-spesimen').forEach(c => c.onchange = () => {
  muatRekapGuru(); muatRekapMurid();
});
$('btnCetakRekapGuru').onclick = () => cetakHtml($('rekapGuruArea').innerHTML, 'Rekap Guru TK BKOW Purwaasih', 'rekap');
$('btnCetakRekapMurid').onclick = () => cetakHtml($('rekapMuridArea').innerHTML, 'Rekap Murid TK BKOW Purwaasih', 'rekap');


/* ===== Angka naik dashboard ===== */
function angkaNaik(wadah) {
  if (!wadah) return;
  wadah.querySelectorAll('[data-angka]').forEach(el => {
    const target = Number(el.dataset.angka) || 0;
    const akhir = el.dataset.akhiran || '';
    const mulai = performance.now(), durasi = 900;
    function langkah(t) {
      const p = Math.min(1, (t - mulai) / durasi);
      const e = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(target * e) + akhir;
      if (p < 1) requestAnimationFrame(langkah);
    }
    requestAnimationFrame(langkah);
  });
  wadah.querySelectorAll('[data-tinggi]').forEach(el => {
    el.style.height = '0px';
    requestAnimationFrame(() => requestAnimationFrame(() => {
      el.style.height = el.dataset.tinggi + 'px';
    }));
  });
  wadah.querySelectorAll('[data-lebar]').forEach(el => {
    el.style.width = '0%';
    requestAnimationFrame(() => requestAnimationFrame(() => {
      el.style.width = el.dataset.lebar + '%';
    }));
  });
}
function kartuAngka(list) {
  return list.map(x => '<div class="kartu-stat"><strong data-angka="' +
    esc(x[1] == null ? 0 : x[1]) + '">0</strong>' + esc(x[0]) + '</div>').join('');
}
function trenHtml(tren, judul) {
  if (!tren.length) return '';
  const maks = Math.max(1, ...tren.map(t => Number(t.hadir || 0)));
  return '<h4>' + esc(judul) + '</h4><div class="tren">' +
    tren.map(t => '<div><span data-angka="' + esc(t.hadir) + '">0</span>' +
      '<i data-tinggi="' + Math.round(70 * Number(t.hadir || 0) / maks) + '"></i><small>' +
      esc(t.hari || String(t.tanggal).slice(5)) + '</small></div>').join('') + '</div>';
}


/* ===== Pop-up pengajuan izin masuk meluncur dari atas =====
   Hanya kepala sekolah / operator / Admin Aplikasi (peran.admin).
   Data asli dari admin.pengajuanList (backend V8.15, tidak berubah).
   Pop-up hanya untuk pengajuan Menunggu yang belum pernah ditampilkan
   di sesi tab ini; angka merah di lonceng tetap sampai diperiksa.
   Cek awal ditunda sesudah Beranda tergambar (anti-freeze), lalu
   dicek berkala 2 menit selama aplikasi terbuka. */
let jumlahPengajuanMenunggu = 0, cekPengajuanJanji = null, daftarPengajuanMenunggu = [];
function perbaruiBadgePengajuan(jumlah) {
  const badge = $('badgePengajuan'); if (!badge) return;
  const naik = jumlah > jumlahPengajuanMenunggu;
  jumlahPengajuanMenunggu = jumlah;
  badge.textContent = jumlah > 99 ? '99+' : String(jumlah);
  badge.classList.toggle('tersembunyi', !jumlah);
  /* Lonceng goyang berkala + angka merah berdenyut selama ada
     pengajuan menunggu, biar tetap kelihatan walau pop-up kelewat. */
  const lonceng = $('btnLonceng');
  if (lonceng) lonceng.classList.toggle('ada-pengajuan', !!jumlah);
  if (naik && jumlah) {
    badge.classList.remove('goyang'); void badge.offsetWidth;
    badge.classList.add('goyang');
  }
}
function kunciPengajuanTerlihat() {
  return 'CERDAS_PENGAJUAN_TERLIHAT_' + ((sesi && sesi.identitas.id) || '');
}
function pengajuanTerlihat() {
  try { return JSON.parse(sessionStorage.getItem(kunciPengajuanTerlihat()) || '[]'); }
  catch (e) { return []; }
}
function tandaiPengajuanTerlihat(rows) {
  try {
    const gabung = [...new Set([...pengajuanTerlihat(),
      ...rows.map(r => String(r.idPengajuan))])];
    sessionStorage.setItem(kunciPengajuanTerlihat(), JSON.stringify(gabung));
  } catch (e) {}
}
function sembunyiPopupPengajuan() {
  const pop = $('popupPengajuan'); if (!pop) return;
  pop.classList.add('tersembunyi'); pop.classList.remove('tampil');
}
function tampilPopupPengajuan(rows, terbaru) {
  const pop = $('popupPengajuan'); if (!pop) return;
  $('popupPengajuanJudul').textContent = rows.length > 1
    ? rows.length + ' pengajuan izin menunggu persetujuan'
    : 'Pengajuan izin baru masuk';
  $('popupPengajuanDetail').textContent =
    (terbaru.nama || 'Guru') + ' mengajukan ' + (terbaru.jenis || 'izin') +
    ' tanggal ' + (terbaru.mulai || '-') +
    (terbaru.selesai && terbaru.selesai !== terbaru.mulai
      ? ' s.d. ' + terbaru.selesai : '') +
    (terbaru.alasan ? '. Alasan: ' + terbaru.alasan : '') + '.';
  pop.classList.remove('tersembunyi', 'tampil');
  void pop.offsetWidth;
  pop.classList.add('tampil');
}
async function cekPengajuanMasuk() {
  if (!sesi || !(sesi.identitas.peran || {}).admin) return;
  if (cekPengajuanJanji) return cekPengajuanJanji;
  const gen = generasiSesi;
  cekPengajuanJanji = (async () => {
    try {
      const rows = await api('admin.pengajuanList', {});
      if (!sesi || gen !== generasiSesi) return; // sudah Keluar
      const menunggu = (rows || []).filter(r => r.status === 'Menunggu');
      daftarPengajuanMenunggu = menunggu;
      perbaruiBadgePengajuan(menunggu.length);
      const terlihat = pengajuanTerlihat();
      const baru = menunggu.filter(r => !terlihat.includes(String(r.idPengajuan)));
      if (baru.length) {
        tampilPopupPengajuan(menunggu, baru[baru.length - 1]);
        tandaiPengajuanTerlihat(menunggu);
      }
    } catch (e) { /* diam saja: pop-up tidak boleh mengganggu aplikasi */ }
    finally { cekPengajuanJanji = null; }
  })();
  return cekPengajuanJanji;
}
setInterval(() => { if (sesi && !document.hidden) cekPengajuanMasuk(); }, 120000);
$('btnNantiPengajuan').onclick = sembunyiPopupPengajuan;
$('btnLihatPengajuan').onclick = () => {
  sembunyiPopupPengajuan();
  bukaPortal('admin');
  const tombol = document.querySelector('[data-admin="pengajuan"]');
  if (tombol) tombol.click();
};

/* ===== Portal Admin ===== */
function muatAdmin() { muatAdminPanel('dashboard'); }
function muatAdminPanel(p) {
  if (p === 'dashboard') muatDashAdmin();
  if (p === 'pengajuan') muatPengajuanAdmin();
  if (p === 'murid') muatMuridAdmin();
  if (p === 'guru') muatGuruAdmin();
  if (p === 'libur') muatLibur();
  if (p === 'pengaturan') muatPengaturan();
}
let modeDashAdmin = 'guru';
function setModeDashAdmin(mode) {
  modeDashAdmin = mode;
  $('btnDashGuru').classList.toggle('aktif', mode === 'guru');
  $('btnDashMurid').classList.toggle('aktif', mode === 'murid');
  $('dashGuruArea').classList.toggle('tersembunyi', mode !== 'guru');
  $('dashMuridArea').classList.toggle('tersembunyi', mode !== 'murid');
  muatDashAdmin();
}
$('btnDashGuru').onclick = () => setModeDashAdmin('guru');
$('btnDashMurid').onclick = () => setModeDashAdmin('murid');
async function muatDashAdmin() {
  if (modeDashAdmin === 'murid') return muatDashMurid();
  const gen = generasiSesi;
  tampilSkeleton('dashStatistik', skeletonKartu(8));
  tampilSkeleton('dashDaftar', skeletonDaftar(7));
  try {
    const a = await api('admin.dashboard', { tanggal: $('dashTanggal').value || hariIni() });
    if (!sesi || gen !== generasiSesi) return;
    const r = a.ringkasan || {};
    $('dashStatistik').innerHTML = kartuAngka(
      [['Total Guru', r.total], ['Hadir', r.hadir], ['Terlambat', r.terlambat],
       ['Izin/Sakit/Cuti', r.izinSakitCuti], ['Belum Absen', r.belum], ['Alfa', r.alfa],
       ['Persentase Hadir %', r.persenHadir], ['Pengajuan Menunggu', a.pengajuanMenunggu]]);
    $('dashTrend').innerHTML = trenHtml(a.tren || [], 'Tren 7 Hari Kerja');
    $('dashDaftar').innerHTML = await kartuGuruMembal(a.rows || [], a.keteranganLibur);
    if (!sesi || gen !== generasiSesi) return;
    angkaNaik($('dashGuruArea'));
  } catch (e) { pesan('adminPesan', e.message, false); }
}
async function muatDashMurid() {
  const gen = generasiSesi;
  tampilSkeleton('dashMuridStatistik', skeletonKartu(6));
  tampilSkeleton('dashMuridBelum', skeletonDaftar(5));
  try {
    const a = await api('admin.dashboardMurid', { tanggal: $('dashTanggal').value || hariIni() });
    if (!sesi || gen !== generasiSesi) return;
    const r = a.ringkasan || {};
    $('dashMuridStatistik').innerHTML = kartuAngka(
      [['Anak Hadir', r.hadir], ['Belum Datang', r.belumDatang],
       ['Izin/Sakit', r.izinSakit], ['Sudah Pulang', r.sudahPulang],
       ['Total Anak', r.total], ['Persentase Hadir %', r.persenHadir]]);
    const ikon = { 'Kelas Semangka': '🍉', 'Kelas Ceri': '🍒', 'Kelas Anggur': '🍇' };
    $('dashMuridKelas').innerHTML = '<h4>Kehadiran per Kelas</h4>' +
      (a.perKelas || []).map(c =>
        '<div class="kelas-bar"><div class="kelas-bar-atas"><b>' +
        esc(ikon[c.kelas] || '🧒') + ' ' + esc(c.kelas) + '</b><span>' +
        esc(c.hadir) + ' dari ' + esc(c.total) + ' anak · <b data-angka="' +
        esc(c.persen) + '" data-akhiran="%">0%</b></span></div>' +
        '<div class="kelas-bar-rel"><i data-lebar="' + esc(c.persen) + '"></i></div></div>'
      ).join('');
    const belum = a.belumDatang || [];
    $('dashMuridBelum').innerHTML = '<h4>Daftar Anak Belum Datang (' + belum.length + ')</h4>' +
      (a.keteranganLibur ? '<p class="pill">' + esc(a.keteranganLibur) + '</p>' : '') +
      (belum.length
        ? '<table><thead><tr><th>Nama Anak</th><th>Kelas</th><th>Status</th></tr></thead><tbody>' +
          belum.map(m => '<tr><td><b>' + esc(m.nama) + '</b></td><td>' + esc(m.kelas) +
            '</td><td><span class="pill">Belum datang</span></td></tr>').join('') + '</tbody></table>'
        : '<p class="catatan">Semua anak sudah datang atau izin/sakit. 🎉</p>');
    $('dashMuridTrend').innerHTML = trenHtml(a.tren || [], 'Grafik Anak Hadir 7 Hari Kerja');
    angkaNaik($('dashMuridArea'));
  } catch (e) { pesan('adminPesan', e.message, false); }
}
$('btnDash').onclick = muatDashAdmin;
async function muatPengajuanAdmin() {
  tampilSkeleton('adminPengajuanList', skeletonDaftar(4));
  try {
    const rows = await api('admin.pengajuanList', {});
    const menungguAdmin = (rows || []).filter(r => r.status === 'Menunggu');
    daftarPengajuanMenunggu = menungguAdmin;
    perbaruiBadgePengajuan(menungguAdmin.length);
    tandaiPengajuanTerlihat(menungguAdmin);
    $('adminPengajuanList').innerHTML = rows.length
      ? '<table><thead><tr><th>Nama</th><th>Jenis</th><th>Tanggal</th><th>Alasan</th><th>Status</th><th>Keputusan</th></tr></thead><tbody>' +
        rows.map(r => '<tr><td><b>' + esc(r.nama) + '</b></td><td>' + esc(r.jenis) + '</td><td>' +
          esc(r.mulai) + ' s.d. ' + esc(r.selesai) + '</td><td>' + esc(r.alasan) +
          '</td><td><span class="pill">' + esc(r.status) + '</span></td><td>' +
          (r.status === 'Menunggu'
            ? '<button type="button" class="sekunder" data-proses="' + esc(r.idPengajuan) +
              '" data-keputusan="Setujui">✅ Setujui</button> ' +
              '<button type="button" class="sekunder" data-proses="' + esc(r.idPengajuan) +
              '" data-keputusan="Tolak">❌ Tolak</button>' : '-') +
          '</td></tr>').join('') + '</tbody></table>'
      : '<p class="catatan">Belum ada pengajuan.</p>';
    document.querySelectorAll('[data-proses]').forEach(b => b.onclick = async () => {
      const catatan = prompt('Catatan keputusan (boleh kosong):', '') || '';
      try {
        const hasil = await api('admin.pengajuanProses',
          { idPengajuan: b.dataset.proses, keputusan: b.dataset.keputusan, catatan });
        pesan('adminPesan', (hasil && hasil.pesan) || 'Pengajuan diproses.', true);
        muatPengajuanAdmin();
      } catch (e) { pesan('adminPesan', e.message, false); }
    });
  } catch (e) { pesan('adminPesan', e.message, false); }
}
$('btnMuatPengajuan').onclick = muatPengajuanAdmin;
$('btnKorMuat').onclick = async () => {
  try {
    const r = await api('admin.koreksiData', { tanggal: $('korTanggal').value, id: $('korNama').value });
    $('korMasuk').value = r.jamMasuk || '';
    $('korPulang').value = r.jamPulang || '';
    if (r.status) $('korStatus').value = r.status;
    $('korKeterangan').value = r.keterangan || '';
    pesan('adminPesan', r.adaData ? 'Data ' + r.nama + ' termuat.' : 'Belum ada data tanggal itu; isi lalu simpan koreksi.', true);
  } catch (e) { pesan('adminPesan', e.message, false); }
};
$('btnKorSimpan').onclick = async () => {
  if (!$('korAlasan').value.trim()) return pesan('adminPesan', 'Alasan koreksi wajib diisi.', false);
  try {
    const hasil = await api('admin.koreksi', { tanggal: $('korTanggal').value, id: $('korNama').value,
      jamMasuk: $('korMasuk').value, jamPulang: $('korPulang').value, status: $('korStatus').value,
      keterangan: $('korKeterangan').value.trim(), alasan: $('korAlasan').value.trim() });
    pesan('adminPesan', (hasil && hasil.pesan) || 'Koreksi tersimpan.', true);
    $('korAlasan').value = '';
  } catch (e) { pesan('adminPesan', e.message, false); }
};
$('btnCatatSimpan').onclick = async () => {
  try {
    await api('admin.catatStatus', { tanggal: $('catatTanggal').value, id: $('catatNama').value,
      status: $('catatStatus').value, keterangan: $('catatKeterangan').value.trim() });
    pesan('adminPesan', 'Status tersimpan.', true);
  } catch (e) { pesan('adminPesan', e.message, false); }
};
async function muatMuridAdmin() {
  tampilSkeleton('muridList', skeletonDaftar(6));
  try {
    muridRows = await api('admin.muridList', {});
    const urutKelas = { 'Kelas Semangka': 1, 'Kelas Ceri': 2, 'Kelas Anggur': 3 };
    muridRows.sort((a, b) =>
      ((urutKelas[a.kelas] || 9) - (urutKelas[b.kelas] || 9)) ||
      (Number(String(a.id).replace(/\D/g, '')) - Number(String(b.id).replace(/\D/g, ''))) ||
      String(a.nama).localeCompare(String(b.nama)));
    $('muridList').innerHTML = muridRows.length
      ? '<table><thead><tr><th>ID</th><th>Nama Anak</th><th>Kelas</th><th>Wali</th><th>WA Wali</th><th>Aktif</th><th>Aksi</th></tr></thead><tbody>' +
        muridRows.map((m, i) => '<tr><td>' + esc(m.id) + '</td><td><b>' + esc(m.nama) +
          '</b></td><td>' + esc(m.kelas) + '</td><td>' + esc(m.wali || '-') + '</td><td>' +
          esc(m.waWali || 'Belum ada') + '</td><td>' + (m.aktif ? 'Ya' : 'Tidak') +
          '</td><td><div class="aksi-murid"><button type="button" class="sekunder" data-edit-murid="' + i + '">✏️ Edit</button>' +
          '<button type="button" class="sekunder hapus-murid" data-hapus-murid="' + i + '">🗑️ Hapus</button></div></td></tr>').join('') +
        '</tbody></table>'
      : '<p class="catatan">Belum ada data murid.</p>';
    document.querySelectorAll('[data-edit-murid]').forEach(b => b.onclick = () => {
      const m = muridRows[Number(b.dataset.editMurid)];
      editMuridId = m.id;
      $('muridNama').value = m.nama; $('muridKelas').value = m.kelas;
      $('muridWali').value = m.wali || ''; $('muridWa').value = m.waWali || '';
      $('muridAktif').checked = !!m.aktif;
      $('muridFormJudul').textContent = 'Edit Murid ' + m.id;
      $('btnSimpanMurid').textContent = '💾 Simpan Perubahan Murid';
      $('btnBatalMurid').classList.remove('tersembunyi');
      $('muridFormJudul').scrollIntoView({ behavior: 'smooth', block: 'center' });
      $('muridNama').focus({ preventScroll: true });
    });
    document.querySelectorAll('[data-hapus-murid]').forEach(b => b.onclick = async () => {
      const m = muridRows[Number(b.dataset.hapusMurid)];
      if (!m) return;
      const yakin = confirm('Hapus data anak ini?\n\n' + m.nama + ' (' + m.id + ')\n' +
        m.kelas + '\n\nData anak dihapus permanen dari Data Murid dan kartu QR-nya ' +
        'tidak bisa dipakai lagi. Riwayat absensi lama tetap tersimpan.\n\n' +
        'Klik OK untuk menghapus, Batal untuk membatalkan.');
      if (!yakin) return;
      b.disabled = true;
      const teksAwal = b.textContent;
      b.textContent = '⏳ Menghapus…';
      try {
        const hasil = await api('admin.muridHapus', { id: m.id });
        if (editMuridId === m.id) $('btnBatalMurid').click();
        pesan('adminPesan', (hasil && hasil.pesan) ||
          ('Data anak ' + m.nama + ' (' + m.id + ') sudah dihapus.'), true);
        muatMuridAdmin();
      } catch (e) {
        b.disabled = false;
        b.textContent = teksAwal;
        pesan('adminPesan', e.message, false);
      }
    });
  } catch (e) { pesan('adminPesan', e.message, false); }
}
$('btnKodeKelasMurid').onclick = async () => {
  const yakin = confirm('Rapikan kode QR anak lama per kelas?\n\n' +
    '🍉 Semangka menjadi SMK001, SMK002, ...\n' +
    '🍒 Ceri menjadi CRI001, CRI002, ...\n' +
    '🍇 Anggur menjadi ANG001, ANG002, ...\n\n' +
    'Kode yang sudah benar tidak diubah. Kartu lama yang kodenya berubah ' +
    'harus dicetak ulang. Riwayat absensi lama tetap nyambung.\n\n' +
    'Klik OK untuk merapikan, Batal untuk membatalkan.');
  if (!yakin) return;
  const btn = $('btnKodeKelasMurid');
  btn.disabled = true;
  const teksAwal = btn.textContent;
  btn.textContent = '⏳ Merapikan kode…';
  try {
    const hasil = await api('admin.muridKodeKelas', {});
    pesan('adminPesan', (hasil && hasil.pesan) || 'Kode anak sudah dirapikan per kelas.', true);
    muatMuridAdmin();
  } catch (e) {
    pesan('adminPesan', e.message, false);
  } finally {
    btn.disabled = false;
    btn.textContent = teksAwal;
  }
};
$('btnBatalMurid').onclick = () => {
  editMuridId = ''; $('muridNama').value = ''; $('muridWali').value = ''; $('muridWa').value = '';
  $('muridFormJudul').textContent = 'Tambah Murid';
  $('btnSimpanMurid').textContent = '➕ Tambah Murid';
  $('btnBatalMurid').classList.add('tersembunyi');
};
$('btnSimpanMurid').onclick = async () => {
  try {
    const hasil = await api('admin.muridSave', { murid: { id: editMuridId,
      nama: $('muridNama').value.trim(), kelas: $('muridKelas').value,
      wali: $('muridWali').value.trim(), waWali: $('muridWa').value.trim(),
      aktif: $('muridAktif').checked } });
    pesan('adminPesan', 'Data murid tersimpan (' + hasil.id + ').' +
      (hasil.kodeBerubah && hasil.idLama
        ? ' Kode QR berubah dari ' + hasil.idLama + ' menjadi ' + hasil.id +
          ', cetak ulang kartunya ya.' : '') +
      ($('muridWa').value.trim() ? ''
        : ' Nomor WA orang tua masih kosong (opsional) — bisa diisi nanti lewat Edit.'), true);
    $('btnBatalMurid').click();
    muatMuridAdmin();
  } catch (e) { pesan('adminPesan', e.message, false); }
};
function cetakKartu(kelas) {
  const anak = muridRows.filter(m => m.aktif && (!kelas || m.kelas === kelas));
  if (!anak.length) return pesan('adminPesan', 'Tidak ada murid aktif untuk dicetak kartunya.', false);
  const html = '<div style="display:flex;flex-wrap:wrap;gap:6mm">' + anak.map(m => {
    const isi = endpoint() + '?portal=kelas&kode=' + encodeURIComponent(m.id);
    const qr = 'https://api.qrserver.com/v1/create-qr-code/?size=360x360&margin=8&data=' + encodeURIComponent(isi);
    return '<div style="width:78mm;border:2px solid #d9b45b;border-radius:6mm;background:#fffbf0;' +
      'text-align:center;padding:6mm 5mm;page-break-inside:avoid;font-family:system-ui,Arial,sans-serif">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:3mm">' +
      '<img src="logo-tk.png" style="width:14mm;height:14mm;object-fit:contain">' +
      '<div><div style="font-size:22pt;font-weight:800;letter-spacing:.14em;color:#0b4f4a;line-height:1">CERDAS</div>' +
      '<div style="font-size:7.5pt;color:#8a6d3b;line-height:1.35;margin-top:1mm">Catatan Elektronik Rekap Data Administrasi Sekolah</div></div>' +
      '<img src="logo-kabupaten.png" style="width:14mm;height:14mm;object-fit:contain"></div>' +
      '<div style="font-size:11pt;font-weight:700;margin-top:3mm;border-top:1px solid #d9b45b;padding-top:2mm">TK BKOW Purwaasih</div>' +
      '<img src="' + qr + '" style="width:42mm;height:42mm;margin-top:3mm;background:#fff;border:1px solid #cfdedb;border-radius:3mm">' +
      '<div style="font-size:14pt;font-weight:800;margin-top:3mm;text-transform:uppercase">' + esc(m.nama) + '</div>' +
      '<div style="font-size:10pt;color:#5b6b68;margin-top:1mm">' + esc(m.kelas) + ' · ' + esc(m.id) + '</div>' +
      '<div style="display:inline-block;background:#0b4f4a;color:#fff;font-weight:700;font-size:9pt;' +
      'border-radius:999px;padding:1.5mm 5mm;margin-top:3mm">KARTU ABSENSI</div>' +
      '<div style="font-size:7.5pt;color:#5b6b68;margin-top:2mm">Pindai kartu ini saat datang dan pulang</div></div>';
  }).join('') + '</div>';
  cetakHtml(html, 'Kartu QR ' + (kelas || 'Semua Kelas'), 'kartu');
}
document.querySelectorAll('[data-cetak-kartu]').forEach(b =>
  b.onclick = () => cetakKartu(b.dataset.cetakKartu));
$('btnCetakKartuSemua').onclick = () => cetakKartu('');
async function muatGuruAdmin() {
  tampilSkeleton('guruList', skeletonDaftar(6));
  try {
    guruRows = await api('admin.guruList', {});
    $('guruList').innerHTML = guruRows.length
      ? '<table><thead><tr><th>Foto</th><th>Nama</th><th>Jabatan</th><th>Urutan</th><th>Aktif</th><th></th></tr></thead><tbody>' +
        guruRows.map((g, i) => '<tr><td>' + (g.foto ? '<img class="foto-kecil" src="' + esc(g.foto) + '">' : '-') +
          '</td><td><b>' + esc(g.nama) + '</b></td><td>' + esc(g.jabatan) + '</td><td>' +
          esc(g.urutan || '-') + '</td><td>' + (g.aktif ? 'Ya' : 'Tidak') +
          '</td><td><button type="button" class="sekunder" data-edit-guru="' + i + '">✏️ Edit</button> ' +
          '<label class="sekunder" style="display:inline-block">🖼️ Foto<input type="file" accept="image/*" hidden data-foto-guru="' + i + '"></label></td></tr>').join('') +
        '</tbody></table>'
      : '<p class="catatan">Belum ada data guru.</p>';
    document.querySelectorAll('[data-edit-guru]').forEach(b => b.onclick = () => {
      const g = guruRows[Number(b.dataset.editGuru)];
      editGuruId = g.id;
      $('guruNama').value = g.nama; $('guruJabatan').value = g.jabatan;
      $('guruPin').value = ''; $('guruUrutan').value = g.urutan || '';
      $('guruAktif').checked = !!g.aktif;
      $('guruFormJudul').textContent = 'Edit ' + g.nama;
      $('btnSimpanGuru').textContent = '💾 Simpan Perubahan Guru';
      $('btnBatalGuru').classList.remove('tersembunyi');
    });
    document.querySelectorAll('[data-foto-guru]').forEach(inp => inp.onchange = () => {
      const g = guruRows[Number(inp.dataset.fotoGuru)];
      bacaFotoResmi(inp.files[0], 'adminPesan', async base64 => {
        await api('admin.guruFoto', { idGuru: g.id, fotoBase64: base64 });
        pesan('adminPesan', 'Foto ' + g.nama + ' tersimpan.', true);
        muatGuruAdmin();
      });
    });
  } catch (e) { pesan('adminPesan', e.message, false); }
}
$('btnBatalGuru').onclick = () => {
  editGuruId = ''; $('guruNama').value = ''; $('guruJabatan').value = '';
  $('guruPin').value = ''; $('guruUrutan').value = '';
  $('guruFormJudul').textContent = 'Tambah Guru/Staf';
  $('btnSimpanGuru').textContent = '➕ Tambah Guru/Staf';
  $('btnBatalGuru').classList.add('tersembunyi');
};
$('btnSimpanGuru').onclick = async () => {
  try {
    await api('admin.guruSave', { person: { id: editGuruId, nama: $('guruNama').value.trim(),
      jabatan: $('guruJabatan').value.trim(), pin: $('guruPin').value.trim(),
      aktif: $('guruAktif').checked, urutan: $('guruUrutan').value } });
    pesan('adminPesan', 'Data guru tersimpan.', true);
    $('btnBatalGuru').click();
    muatGuruAdmin(); muatBootstrap();
  } catch (e) { pesan('adminPesan', e.message, false); }
};
async function muatLibur() {
  try {
    const rows = await api('admin.liburList', {});
    $('liburList').innerHTML = rows.length
      ? '<table><thead><tr><th>Tanggal</th><th>Keterangan</th><th>Jenis</th><th></th></tr></thead><tbody>' +
        rows.map(r => '<tr><td>' + esc(tanggalIndo(r.tanggal)) + '</td><td>' + esc(r.keterangan) +
          '</td><td>' + (r.otomatis ? 'Otomatis' : 'Manual') + '</td><td>' +
          (r.otomatis ? '-' : '<button type="button" class="sekunder" data-hapus-libur="' +
            esc(r.tanggal) + '">🗑️ Hapus</button>') + '</td></tr>').join('') + '</tbody></table>'
      : '<p class="catatan">Belum ada hari libur.</p>';
    document.querySelectorAll('[data-hapus-libur]').forEach(b => b.onclick = async () => {
      try {
        await api('admin.liburHapus', { tanggal: b.dataset.hapusLibur });
        pesan('adminPesan', 'Hari libur dihapus.', true);
        muatLibur();
      } catch (e) { pesan('adminPesan', e.message, false); }
    });
  } catch (e) { pesan('adminPesan', e.message, false); }
}
$('btnTambahLibur').onclick = async () => {
  try {
    await api('admin.liburTambah', { tanggal: $('liburTanggal').value,
      keterangan: $('liburKeterangan').value.trim() });
    pesan('adminPesan', 'Hari libur tersimpan.', true);
    muatLibur();
  } catch (e) { pesan('adminPesan', e.message, false); }
};
$('btnLiburRentang').onclick = async () => {
  try {
    const hasil = await api('admin.liburRentang', { mulai: $('liburMulai').value,
      selesai: $('liburSelesai').value, keterangan: 'Libur semester' });
    pesan('adminPesan', 'Libur semester masuk: ' + (hasil.ditambah || 0) + ' hari kerja.', true);
    muatLibur();
  } catch (e) { pesan('adminPesan', e.message, false); }
};
async function muatPengaturan() {
  try {
    const s = await api('admin.pengaturanGet', {});
    $('setNamaSekolah').value = s.NamaSekolah || '';
    $('setJamMasuk').value = s.JamMasuk || '07:30';
    $('setJamPulang').value = s.JamPulang || '12:30';
    $('setToleransi').value = s.ToleransiTerlambatMenit || '10';
    $('setGPS').value = String(s.WajibGPS || 'TIDAK').toUpperCase() === 'YA' ? 'YA' : 'TIDAK';
    $('setLat').value = s.LatitudeSekolah || '';
    $('setLng').value = s.LongitudeSekolah || '';
    $('setRadius').value = s.RadiusMeter || '50';
    $('setSelfie').value = String(s.WajibSelfie || 'TIDAK').toUpperCase() === 'YA' ? 'YA' : 'TIDAK';
    $('setHariKerja').value = s.HariKerja || 'Senin-Jumat';
    $('setKepala').value = s.NamaKepalaSekolah || '';
    $('setNipKepala').value = s.NIPKepalaSekolah || '';
    const ai = await api('admin.aiStatus', {});
    $('aiStatus').textContent = 'Status kunci AI: ' + (ai.aktif ? 'sudah terpasang' : 'belum terpasang') + '.';
  } catch (e) { pesan('adminPesan', e.message, false); }
}
$('btnSimpanPengaturan').onclick = async () => {
  try {
    await api('admin.pengaturanSave', { updates: {
      NamaSekolah: $('setNamaSekolah').value.trim(), JamMasuk: $('setJamMasuk').value,
      JamPulang: $('setJamPulang').value, ToleransiTerlambatMenit: $('setToleransi').value,
      WajibGPS: $('setGPS').value, LatitudeSekolah: $('setLat').value.trim(),
      LongitudeSekolah: $('setLng').value.trim(), RadiusMeter: $('setRadius').value,
      WajibSelfie: $('setSelfie').value, HariKerja: $('setHariKerja').value,
      NamaKepalaSekolah: $('setKepala').value.trim(), NIPKepalaSekolah: $('setNipKepala').value.trim() } });
    pesan('adminPesan', 'Pengaturan tersimpan.', true);
  } catch (e) { pesan('adminPesan', e.message, false); }
};
$('btnSimpanKunciAI').onclick = async () => {
  try {
    const hasil = await api('admin.aiSimpan', { kunci: $('aiKunci').value.trim() });
    $('aiKunci').value = '';
    pesan('adminPesan', hasil.pesan || 'Kunci AI tersimpan.', true);
    muatPengaturan();
  } catch (e) { pesan('adminPesan', e.message, false); }
};
$('btnTesAI').onclick = async () => {
  try {
    const hasil = await api('admin.aiTes', {});
    pesan('adminPesan', hasil.pesan || 'AI menjawab.', !!hasil.ok);
  } catch (e) { pesan('adminPesan', e.message, false); }
};

/* ===== Profil & Arsip Kepegawaian (V16) =====
   Menu Profil paling bawah untuk semua user. Guru hanya profil
   sendiri; Kepala Sekolah dan Admin Aplikasi bisa melihat arsip
   semua guru (dicek ulang di server). Upload KTP/KK/foto latar
   merah/SK Yayasan wajib di bawah 1 MB. */
let profilData = null, profilTargetId = '';
const PROFIL_DOK = { ktp: 'KTP', kk: 'KK', foto: 'Foto Latar Merah', sk: 'SK Yayasan' };
function hitungSelisihTanggal(dariStr) {
  if (!dariStr) return '';
  const dari = new Date(dariStr + 'T00:00:00');
  if (isNaN(dari)) return '';
  const kini = new Date();
  let tahun = kini.getFullYear() - dari.getFullYear();
  let bulan = kini.getMonth() - dari.getMonth();
  if (kini.getDate() < dari.getDate()) bulan--;
  if (bulan < 0) { tahun--; bulan += 12; }
  if (tahun < 0) return '';
  if (tahun === 0 && bulan === 0) return 'kurang dari 1 bulan';
  return (tahun ? tahun + ' tahun' : '') + (tahun && bulan ? ' ' : '') + (bulan ? bulan + ' bulan' : '');
}
function perbaruiMasaKerjaProfil() {
  const masa = hitungSelisihTanggal($('profilMulaiKerja').value);
  $('profilMasaKerja').value = masa || '';
  $('profilMasaChip').textContent = masa ? 'Masa kerja: ' + masa : 'Masa kerja otomatis';
  const umur = hitungSelisihTanggal($('profilTanggalLahir').value);
  $('profilUmur').textContent = umur ? 'Umur: ' + umur + ' (otomatis dari tanggal lahir).' : '';
}
function ukuranFileTeks(n) {
  n = Number(n) || 0;
  if (n < 1024) return n + ' byte';
  if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
  return (n / (1024 * 1024)).toFixed(2) + ' MB';
}
function gambarDokumenProfil() {
  const dok = (profilData && profilData.dokumen) || {};
  Object.keys(PROFIL_DOK).forEach(jenis => {
    const d = dok[jenis] || {};
    const status = $('profilDokStatus-' + jenis);
    status.textContent = d.ada
      ? '✅ ' + (d.nama || PROFIL_DOK[jenis]) + ' · ' + ukuranFileTeks(d.ukuran) +
        (d.diperbarui ? ' · ' + d.diperbarui : '')
      : 'Belum ada file ' + PROFIL_DOK[jenis] + '.';
    status.classList.toggle('profil-dok-ada', !!d.ada);
    $('profilDokLihat-' + jenis).classList.toggle('tersembunyi', !d.ada);
  });
}
function gambarProfil(d) {
  profilData = d;
  profilTargetId = d.idTarget || '';
  const p = d.profil || {};
  $('profilNamaTampil').textContent = p.nama || 'Profil';
  $('profilJabatanTampil').textContent = p.jabatan || '';
  $('profilInisial').textContent = String(p.nama || '?').split(/\s+/).filter(Boolean)
    .slice(0, 2).map(k => k[0].toUpperCase()).join('') || '?';
  /* Foto profil: foto latar merah di arsip Profil yang paling baru;
     kalau belum ada, foto resmi lama (Portal Guru/Admin) yang sudah
     tersimpan dipakai. Backend V8.21 mengirimnya sebagai
     profil.fotoProfil; cadangan sesi untuk backend lama. */
  const fotoProfil = p.fotoProfil ||
    (sesi && profilTargetId === sesi.identitas.id ? (sesi.identitas.foto || '') : '');
  const imgProfil = $('profilFoto');
  imgProfil.onerror = () => {
    imgProfil.classList.add('tersembunyi');
    $('profilInisial').classList.remove('tersembunyi');
  };
  if (fotoProfil) {
    imgProfil.src = fotoProfil;
    imgProfil.alt = 'Foto profil ' + (p.nama || '');
    imgProfil.classList.remove('tersembunyi');
    $('profilInisial').classList.add('tersembunyi');
    if (sesi && profilTargetId === sesi.identitas.id) {
      $('fotoResmiSaya').src = fotoProfil;
      $('fotoResmiSaya').classList.remove('tersembunyi');
    }
  } else {
    imgProfil.removeAttribute('src');
    imgProfil.classList.add('tersembunyi');
    $('profilInisial').classList.remove('tersembunyi');
  }
  const kelas = p.kelasPegangan || '';
  $('profilKelasChip').textContent = kelas === 'Semua kelas' ? '👑 Semua Kelas'
    : kelas ? ({ 'Kelas Semangka': '🍉 ', 'Kelas Ceri': '🍒 ', 'Kelas Anggur': '🍇 ' }[kelas] || '') + kelas
    : 'Kelas belum diatur';
  $('profilNama').value = p.nama || '';
  $('profilJabatan').value = p.jabatan || '';
  $('profilKelas').value = kelas || 'Belum diatur';
  $('profilTempatLahir').value = p.tempatLahir || '';
  $('profilTanggalLahir').value = p.tanggalLahir || '';
  $('profilAgama').value = p.agama || '';
  $('profilStatusNikah').value = p.statusNikah || '';
  $('profilGolDarah').value = p.golonganDarah || '';
  $('profilPendidikan').value = p.pendidikan || '';
  $('profilNip').value = p.nip || '';
  $('profilNuptk').value = p.nuptk || '';
  $('profilPangkatWrap').classList.toggle('tersembunyi', !p.kepalaSekolah);
  $('profilPangkat').value = p.kepalaSekolah ? (p.pangkatGolongan || '') : '';
  $('profilStatusPegawai').value = p.statusKepegawaian || '';
  $('profilMulaiKerja').value = p.tanggalMulaiKerja || '';
  $('profilAlamat').value = p.alamat || '';
  $('profilHp').value = p.hp || '';
  $('profilEmail').value = p.email || '';
  $('profilKontakDarurat').value = p.kontakDarurat || '';
  $('profilHpDarurat').value = p.hpDarurat || '';
  const bisaSemua = !!d.bisaLihatSemua;
  $('profilPilihPanel').classList.toggle('tersembunyi', !bisaSemua);
  if (bisaSemua && Array.isArray(d.daftarProfil)) {
    $('profilPilih').innerHTML = d.daftarProfil.map(x =>
      '<option value="' + esc(x.id) + '">' + esc(x.nama) +
      (x.jabatan ? ' — ' + esc(x.jabatan) : '') + '</option>').join('');
    $('profilPilih').value = profilTargetId;
  }
  /* Ganti PIN hanya untuk profil sendiri dan bukan Admin Aplikasi. */
  const milikSendiri = sesi && profilTargetId === sesi.identitas.id;
  $('profilAkunPanel').classList.toggle('tersembunyi',
    !(milikSendiri && !(sesi && sesi.identitas.adminAplikasi)));
  gambarDokumenProfil();
  perbaruiMasaKerjaProfil();
}
async function muatProfil(idTarget) {
  try {
    const d = await api('profil.data', { idTarget: idTarget || profilTargetId || '' });
    if (!sesi || halaman !== 'profil') return;
    gambarProfil(d);
    pesan('profilPesan', '', true);
  } catch (e) { pesan('profilPesan', e.message, false); }
}
$('btnKembaliProfil').onclick = () => bukaPortal('beranda');
$('profilPilih').onchange = e => muatProfil(e.target.value);
$('profilMulaiKerja').addEventListener('change', perbaruiMasaKerjaProfil);
$('profilTanggalLahir').addEventListener('change', perbaruiMasaKerjaProfil);
$('btnProfilGantiPin').onclick = () => {
  bukaPortal('guru');
  const tab = document.querySelector('[data-guru="akun"]');
  if (tab) tab.click();
};
$('btnSimpanProfil').onclick = async () => {
  const tombol = $('btnSimpanProfil');
  tombol.disabled = true;
  try {
    const d = await api('profil.simpan', { idTarget: profilTargetId, profil: {
      tempatLahir: $('profilTempatLahir').value.trim(),
      tanggalLahir: $('profilTanggalLahir').value,
      agama: $('profilAgama').value,
      statusNikah: $('profilStatusNikah').value,
      golonganDarah: $('profilGolDarah').value,
      pendidikan: $('profilPendidikan').value.trim(),
      nip: $('profilNip').value.trim(),
      nuptk: $('profilNuptk').value.trim(),
      pangkatGolongan: $('profilPangkat').value.trim(),
      statusKepegawaian: $('profilStatusPegawai').value,
      tanggalMulaiKerja: $('profilMulaiKerja').value,
      alamat: $('profilAlamat').value.trim(),
      hp: $('profilHp').value.trim(),
      email: $('profilEmail').value.trim(),
      kontakDarurat: $('profilKontakDarurat').value.trim(),
      hpDarurat: $('profilHpDarurat').value.trim()
    } });
    gambarProfil(d);
    pesan('profilPesan', 'Profil tersimpan. Terima kasih!', true);
  } catch (e) { pesan('profilPesan', e.message, false); }
  tombol.disabled = false;
};
function bacaFileBase64(file) {
  return new Promise((selesai, gagal) => {
    const r = new FileReader();
    r.onload = () => selesai(String(r.result || '').split(',')[1] || '');
    r.onerror = () => gagal(new Error('File tidak bisa dibaca. Coba file lain ya.'));
    r.readAsDataURL(file);
  });
}
async function uploadDokumenProfil(jenis, file) {
  if (!file) return;
  const label = PROFIL_DOK[jenis];
  if (file.size >= 1024 * 1024) {
    pesan('profilDokPesan', 'File ' + label + ' ditolak: ukurannya ' + ukuranFileTeks(file.size) +
      ', wajib di bawah 1 MB. Kecilkan dulu ya.', false);
    return;
  }
  const mimeOk = jenis === 'foto'
    ? ['image/jpeg', 'image/png']
    : ['image/jpeg', 'image/png', 'application/pdf'];
  if (mimeOk.indexOf(file.type) < 0) {
    pesan('profilDokPesan', 'Format file ' + label + ' tidak diterima. Pakai ' +
      (jenis === 'foto' ? 'JPG atau PNG.' : 'JPG, PNG, atau PDF.'), false);
    return;
  }
  if (jenis === 'foto') {
    const merah = await new Promise(selesai => {
      const img = new Image();
      img.onload = () => { const ok = latarMerah(img); URL.revokeObjectURL(img.src); selesai(ok); };
      img.onerror = () => selesai(false);
      img.src = URL.createObjectURL(file);
    });
    if (!merah) {
      pesan('profilDokPesan', 'Foto ditolak: latar belakangnya bukan merah polos. Pakai foto resmi berlatar merah ya.', false);
      return;
    }
  }
  pesan('profilDokPesan', 'Mengunggah ' + label + '…', true);
  try {
    const base64 = await bacaFileBase64(file);
    const d = await api('profil.dokumenUpload', { idTarget: profilTargetId, jenis,
      namaFile: file.name, mime: file.type, base64 });
    gambarProfil(d);
    pesan('profilDokPesan', label + ' tersimpan di arsip kepegawaian.', true);
  } catch (e) { pesan('profilDokPesan', e.message, false); }
}
Object.keys(PROFIL_DOK).forEach(jenis => {
  $('profilDokFile-' + jenis).onchange = e => {
    uploadDokumenProfil(jenis, e.target.files[0]);
    e.target.value = '';
  };
  $('profilDokLihat-' + jenis).onclick = async () => {
    pesan('profilDokPesan', 'Membuka ' + PROFIL_DOK[jenis] + '…', true);
    try {
      const d = await api('profil.dokumenLihat', { idTarget: profilTargetId, jenis });
      const biner = atob(d.base64 || '');
      const bytes = new Uint8Array(biner.length);
      for (let i = 0; i < biner.length; i++) bytes[i] = biner.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: d.mime || 'application/octet-stream' }));
      const a = document.createElement('a');
      a.href = url; a.download = d.namaFile || (PROFIL_DOK[jenis] + '.pdf');
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      pesan('profilDokPesan', PROFIL_DOK[jenis] + ' dibuka/diunduh.', true);
    } catch (e) { pesan('profilDokPesan', e.message, false); }
  };
});


/* ===== Panduan ===== */
const PANDUAN = [
  ['📸','Absen Selfie Guru','Portal Guru → Absen Masuk/Pulang → Buka Kamera Selfie → Jepret Selfie → Kirim Absen. Selfie wajib kamera live, GPS harus di area sekolah, foto bertimemark bisa diunduh.',
    ['Masuk Portal Guru, pilih Absen Masuk atau Absen Pulang.','Ketuk Buka Kamera Selfie, izinkan kamera dan GPS.','Posisikan wajah di kamera live, lalu ketuk Jepret Selfie.','Periksa foto bertimemark dan keterangan jarak GPS.','Ketuk Kirim Absen. Foto bisa diunduh atau diambil ulang sebelum dikirim.']],
  ['🔳','QR Anak Datang & Pulang','Portal Kelas → guru langsung kelasnya sendiri (Semangka: Bu Resti & Bu Ai Rina, Ceri: Bu Tenti & Bu Rania, Anggur: Bu Nina & Bu Niswa), Kepala Sekolah bisa semua kelas → Anak Datang atau Anak Pulang → Pindai QR. Kode kartu per kelas: Semangka SMK001, Ceri CRI001, Anggur ANG001, nomornya urut di kelas masing-masing. Nama anak muncul, HP getar dan bip. Anak beda kelas ditolak.',
    ['Masuk Portal Kelas. Guru hanya melihat kelasnya sendiri; Kepala Sekolah memilih Semangka, Ceri, atau Anggur.','Pilih mode Anak Datang atau Anak Pulang.','Isi nama penjemput bila anak pulang, boleh dikosongkan.','Ketuk Pindai QR dan arahkan kamera ke kartu anak. Kode Semangka diawali SMK, Ceri CRI, Anggur ANG.','Nama anak muncul, HP getar dan bip. Anak beda kelas ditolak.']],
  ['💬','WA Orang Tua','Nomor WA orang tua opsional, boleh dikosongkan dulu saat input data anak. Kalau nomornya sudah diisi, sesudah QR anak tercatat tombol Kirim WA ke Orang Tua muncul. Ketuk tombol hijau, WhatsApp terbuka dengan pesan siap, lalu ketuk kirim di WhatsApp. Selama nomornya kosong, tombol WA tidak ditampilkan.',
    ['Pindai QR anak sampai namanya muncul dan tercatat.','Ketuk tombol hijau Kirim WA ke Orang Tua.','WhatsApp terbuka dengan pesan yang sudah terisi.','Periksa nama anak dan isi pesan.','Ketuk kirim di WhatsApp.']],
  ['📝','Pengajuan Izin Guru & Anak','Guru: Portal Guru → Pengajuan → jenis, tanggal, alasan → Kirim. Anak: orang tua izin lewat WA, guru catat di Portal Kelas → Pengajuan Izin Anak, kelas terisi otomatis terkunci.',
    ['Guru: Portal Guru → Pengajuan, pilih jenis izin, tanggal, dan isi alasan, lalu Kirim.','Anak: orang tua menyampaikan izin lewat WA ke guru.','Guru membuka Portal Kelas → Pengajuan Izin Anak.','Pilih nama anak, kelas terisi otomatis dan terkunci.','Isi tanggal, jenis Izin/Sakit, dan alasan, lalu simpan.']],
  ['📥','Surat Masuk','Manajemen Arsip → Surat Masuk → nomor, tanggal, pengirim, perihal, upload PDF → Simpan. Daftar surat bisa dilihat dan dihapus dengan centang.',
    ['Masuk Portal Manajemen Arsip, ketuk Surat Masuk.','Isi nomor surat, tanggal surat, pengirim, dan perihal.','Upload file PDF suratnya.','Ketuk Simpan, waktu input tercatat otomatis.','Daftar surat bisa dibuka dengan Lihat Surat, dihapus dengan centang.']],
  ['📤','Surat Keluar','Manajemen Arsip → Surat Keluar → klik kotak kecil pilihan surat (Undangan, Berita Acara, Permohonan Pembicara, Peminjaman Tempat, Pemberitahuan, Pernyataan), isi kolomnya, pakai template bila perlu. Kop terkunci. Centang spesimen ttd+cap bila perlu, lalu Unduh PDF dan Simpan ke Arsip.',
    ['Masuk Portal Manajemen Arsip, ketuk Surat Keluar.','Klik kotak kecil di atas Nomor Surat, pilih jenis suratnya.','Isi kolomnya; tombol Pakai Template mengisi isi surat otomatis. Berita acara: daftar hadir, resume, dokumentasi 4 foto.','Kop surat terkunci sesuai format sekolah. Centang spesimen ttd dan cap bila perlu.','Periksa preview, Unduh PDF, lalu Simpan ke Arsip.']],
  ['📊','Rekap Guru & Murid','Manajemen Arsip → Rekap Guru atau Rekap Murid → pilih bulan (murid bisa per kelas) → tampilkan → Cetak / Unduh PDF. Centang spesimen bila perlu.',
    ['Masuk Portal Manajemen Arsip.','Pilih Rekap Guru atau Rekap Murid.','Pilih bulan, untuk murid bisa pilih kelas.','Centang spesimen ttd dan cap bila perlu.','Ketuk Cetak / Unduh PDF, matikan header dan footer browser bila masih muncul.']],
  ['🔑','Ganti PIN & Foto Resmi','Portal Guru → PIN & Foto Resmi. PIN baru angka 4-8 digit dua kali, sesudah itu login pakai PIN baru. Foto resmi wajib latar merah polos.',
    ['Masuk Portal Guru, buka PIN & Foto Resmi.','Isi PIN baru angka 4 sampai 8 digit, ulangi sekali lagi.','Simpan, sesudah itu login memakai PIN baru.','Upload foto resmi latar belakang merah polos.','Wajah menghadap kamera, jelas dari dada ke atas, tanpa masker.']],
  ['🚪','Masuk, Keluar & Refresh','Halaman awal → Lanjutkan → pilih nama → PIN → Masuk. Keluar selalu kembali halaman awal dan wajib login lagi. Refresh tetap di menu yang sama.',
    ['Di Server Pusat ketuk TK BKOW Purwaasih.','Di layar pembuka ketuk Masuk CERDAS.','Di halaman awal ketuk Lanjutkan.','Pilih nama, masukkan PIN, ketuk Masuk.','Keluar selalu kembali halaman awal dan wajib login lagi.','Refresh tetap di menu yang sama, tidak login lagi.']],
  ['👤','Profil & Arsip Kepegawaian','Menu Profil paling bawah untuk semua user. Isi data diri dan kepegawaian, status kepegawaian dipilih dari list, masa kerja terhitung otomatis dari tanggal mulai kerja. Upload KTP, KK, foto latar merah, dan SK Yayasan, semuanya wajib di bawah 1 MB. Foto latar merah otomatis tampil jadi foto profil; foto resmi lama yang sudah ada juga langsung tampil. Pangkat/golongan hanya untuk Kepala Sekolah.',
    ['Ketuk menu Profil paling bawah.','Isi data diri, kepegawaian, dan kontak. Status kepegawaian dipilih dari list.','Masa kerja muncul otomatis sesudah tanggal mulai kerja diisi.','Upload KTP, KK, foto latar merah, dan SK Yayasan, tiap file di bawah 1 MB.','Ketuk Simpan Profil. Dokumen hanya bisa dilihat pemilik profil, Kepala Sekolah, dan Admin Aplikasi.','Tombol ⬅ Kembali di atas Profil untuk balik ke Beranda.']],
  ['🤖','Asisten CERDAS','Tombol Asisten CERDAS kanan bawah untuk bertanya. Panduan ini di kiri bawah, lonceng pengingat di kanan atas.',
    ['Ketuk tombol Asisten CERDAS di kanan bawah.','Tulis pertanyaan, misalnya absensi hari ini.','Ketuk kirim dan tunggu titik-titik berjalan.','Jawaban muncul di panel Asisten.','Tutup panel dengan tombol X di kanan atas.']]
];
function gambarPanduan(kata) {
  const k = String(kata || '').toLowerCase();
  $('panduanCari').style.display = '';
  $('panduanIsi').innerHTML = PANDUAN
    .map((p, i) => ({ p, i }))
    .filter(x => !k || (x.p[1] + ' ' + x.p[2] + ' ' + x.p[3].join(' ')).toLowerCase().includes(k))
    .map(x => '<button type="button" class="panduan-kartu panduan-klik" data-panduan="' + x.i + '"><span class="panduan-ikon">' + x.p[0] + '</span><span class="panduan-teks"><strong>' + esc(x.p[1]) + '</strong><small>Ketuk untuk lihat langkah-langkahnya</small></span><span class="panduan-panah">›</span></button>')
    .join('') || '<p class="catatan">Panduan tidak ditemukan.</p>';
  $('panduanIsi').querySelectorAll('[data-panduan]').forEach(b => b.onclick = () => bukaPanduan(Number(b.dataset.panduan)));
}
function bukaPanduan(i) {
  const p = PANDUAN[i];
  if (!p) return;
  $('panduanCari').style.display = 'none';
  $('panduanIsi').innerHTML =
    '<button type="button" class="panduan-kembali" id="panduanKembali">‹ Kembali ke daftar panduan</button>' +
    '<div class="panduan-detail"><div class="panduan-detail-kepala"><span class="panduan-ikon">' + p[0] + '</span><strong>' + esc(p[1]) + '</strong></div>' +
    '<ol class="panduan-langkah">' + p[3].map(s => '<li>' + esc(s) + '</li>').join('') + '</ol>' +
    '<p class="catatan">' + esc(p[2]) + '</p></div>';
  $('panduanKembali').onclick = () => gambarPanduan($('panduanCari').value);
  $('kotakPanduan').scrollTop = 0;
}
gambarPanduan('');
$('panduanCari').oninput = e => gambarPanduan(e.target.value);
$('btnPanduan').onclick = () => {
  gambarPanduan($('panduanCari').value);
  ['kotakAsisten','kotakLonceng'].forEach(id => $(id).classList.add('tersembunyi'));
  $('kotakPanduan').classList.remove('tersembunyi');
  $('btnPanduan').setAttribute('aria-expanded', 'true');
};
document.querySelectorAll('[data-tutup]').forEach(b => b.onclick = () => {
  $(b.dataset.tutup).classList.add('tersembunyi');
});

/* ===== Asisten CERDAS ===== */
function gelembung(teks, siapa) {
  const d = document.createElement('div');
  d.className = 'gelembung ' + siapa;
  d.textContent = teks;
  $('chatIsi').appendChild(d);
  $('chatIsi').scrollTop = $('chatIsi').scrollHeight;
  return d;
}
$('btnAsisten').onclick = () => {
  ['kotakPanduan','kotakLonceng'].forEach(id => $(id).classList.add('tersembunyi'));
  $('kotakAsisten').classList.remove('tersembunyi');
  $('btnAsisten').setAttribute('aria-expanded', 'true');
  if (!$('chatIsi').children.length) {
    gelembung('Halo Bu Guru, saya Asisten CERDAS. Mau tanya absensi, pengajuan, portal kelas, arsip, atau pengaturan?', 'ai');
  }
  $('chatInput').focus();
};
$('formAsisten').onsubmit = async e => {
  e.preventDefault();
  const tanya = $('chatInput').value.trim();
  if (!tanya || chatSibuk) return;
  chatSibuk = true;
  $('chatInput').value = '';
  gelembung(tanya, 'guru');
  const tunggu = document.createElement('div');
  tunggu.className = 'gelembung ai';
  tunggu.innerHTML = '<span class="titik-tunggu" aria-label="Asisten sedang menjawab"><i></i><i></i><i></i></span>';
  $('chatIsi').appendChild(tunggu);
  $('chatIsi').scrollTop = $('chatIsi').scrollHeight;
  try {
    const hasil = await api('asisten.chat', { pertanyaan: tanya });
    tunggu.remove();
    gelembung((hasil && (hasil.jawaban || hasil.pesan)) || 'Maaf, jawaban kosong. Coba tanya lagi ya.', 'ai');
  } catch (err) {
    tunggu.remove();
    gelembung(err.message, 'ai');
  }
  chatSibuk = false;
};

/* ===== Lonceng pengingat web ===== */
function bacaIngat() {
  try { return JSON.parse(localStorage.getItem(KUNCI_INGAT)) || {}; } catch (e) { return {}; }
}
function gambarNotifikasiLonceng() {
  const wadah = $('notifikasiPengajuan'); if (!wadah) return;
  const berhak = !!(sesi && (sesi.identitas.peran || {}).admin);
  if (!berhak) { wadah.classList.add('tersembunyi'); wadah.innerHTML = ''; return; }
  wadah.classList.remove('tersembunyi');
  if (!daftarPengajuanMenunggu.length) {
    wadah.innerHTML = '<p class="catatan">Tidak ada pengajuan guru yang menunggu. 🎉</p>';
    return;
  }
  wadah.innerHTML = '<p class="notifikasi-judul">📝 Guru tidak masuk — ' +
    daftarPengajuanMenunggu.length + ' pengajuan menunggu keputusan</p>' +
    daftarPengajuanMenunggu.map(r =>
      '<button type="button" class="notifikasi-item" data-notifikasi-pengajuan="' +
      esc(r.idPengajuan) + '"><b>' + esc(r.nama || 'Guru') + '</b>' +
      '<span>' + esc(r.jenis || 'Izin') + ' · ' + esc(r.mulai || '-') +
      (r.selesai && r.selesai !== r.mulai ? ' s.d. ' + esc(r.selesai) : '') +
      (r.alasan ? ' · ' + esc(r.alasan) : '') + '</span>' +
      '<em>Menunggu keputusan — ketuk untuk membuka Pengajuan</em></button>').join('');
  wadah.querySelectorAll('[data-notifikasi-pengajuan]').forEach(b => {
    b.onclick = () => {
      $('kotakLonceng').classList.add('tersembunyi');
      bukaPortal('admin');
      const tombol = document.querySelector('[data-admin="pengajuan"]');
      if (tombol) tombol.click();
    };
  });
}
$('btnLonceng').onclick = () => {
  gambarNotifikasiLonceng();
  if (sesi && (sesi.identitas.peran || {}).admin) {
    cekPengajuanMasuk().then(gambarNotifikasiLonceng).catch(() => {});
  }
  const s = bacaIngat();
  $('ingatAktif').checked = !!s.aktif;
  $('ingatMasuk').value = s.masuk || '07:15';
  $('ingatPulang').value = s.pulang || '14:05';
  ['kotakPanduan','kotakAsisten'].forEach(id => $(id).classList.add('tersembunyi'));
  $('kotakLonceng').classList.remove('tersembunyi');
};
$('btnSimpanIngat').onclick = async () => {
  const s = { aktif: $('ingatAktif').checked, masuk: $('ingatMasuk').value, pulang: $('ingatPulang').value };
  localStorage.setItem(KUNCI_INGAT, JSON.stringify(s));
  if (s.aktif && 'Notification' in window && Notification.permission === 'default') {
    await Notification.requestPermission().catch(() => {});
  }
  pesan('ingatPesan', s.aktif
    ? 'Pengingat aktif di browser ini selama halaman CERDAS terbuka.'
    : 'Pengingat dimatikan di browser ini.', true);
};
let ingatTerakhir = '';
function mulaiPengingat() {
  setInterval(() => {
    if (!sesi) return;
    const s = bacaIngat();
    if (!s.aktif) return;
    const sekarang = jamWib().slice(0, 5);
    const hari = new Date().toLocaleDateString('en-US', { timeZone: 'Asia/Jakarta', weekday: 'short' });
    if (hari === 'Sat' || hari === 'Sun') return;
    const jenis = sekarang === s.masuk ? 'masuk' : sekarang === s.pulang ? 'pulang' : '';
    if (!jenis) return;
    const kunci = hariIni() + jenis;
    if (ingatTerakhir === kunci) return;
    ingatTerakhir = kunci;
    const teks = jenis === 'masuk'
      ? 'Waktunya absen masuk CERDAS ya, Bu Guru.'
      : 'Waktunya absen pulang CERDAS ya, Bu Guru.';
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification('CERDAS TK BKOW Purwaasih', { body: teks });
    }
    pesan('pesan', '🔔 ' + teks, true);
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  }, 20000);
}

/* ===== Mulai: refresh tetap menu, idle >10 menit login lagi ===== */
function isiTanggalAwal() {
  const t = hariIni(), b = bulanIni();
  ['pengajuanMulai','pengajuanSelesai','paTanggal','smTanggal','skTanggal',
   'dashTanggal','korTanggal','catatTanggal','liburTanggal','liburMulai','liburSelesai']
    .forEach(id => { if ($(id)) $(id).value = t; });
  ['riwayatBulan','rekapGuruBulan','rekapMuridBulan']
    .forEach(id => { if ($(id)) $(id).value = b; });
}
isiTanggalAwal();
muatBootstrap();
(function pulihkanSesi() {
  try {
    if (sessionStorage.getItem(KUNCI_KELUAR)) {
      sessionStorage.removeItem(KUNCI_SESI);
      sessionStorage.removeItem(KUNCI_AKTIVITAS);
      sessionStorage.removeItem('CERDAS_PREMIUM_HALAMAN');
      $('serverPusat').classList.add('tersembunyi');
      $('pembuka').classList.add('tersembunyi');
      tampilkanAwal();
      return;
    }
    const mentah = sessionStorage.getItem(KUNCI_SESI);
    if (!mentah) return;
    const aktivitas = Number(sessionStorage.getItem(KUNCI_AKTIVITAS) || 0);
    if (aktivitas && Date.now() - aktivitas > 10 * 60 * 1000) {
      sessionStorage.removeItem(KUNCI_SESI);
      sessionStorage.removeItem(KUNCI_AKTIVITAS);
      sessionStorage.removeItem('CERDAS_PREMIUM_HALAMAN');
      tampilServerPusat('mundur');
      return;
    }
    sesi = JSON.parse(mentah);
    masukAplikasi();
    const genPulih = generasiSesi;
    api('me', {}).then(hasil => {
      if (!sesi || genPulih !== generasiSesi || sessionStorage.getItem(KUNCI_KELUAR)) return;
      sesi.identitas = hasil.identitas;
      sesi.settings = hasil.settings;
      sessionStorage.setItem(KUNCI_SESI, JSON.stringify(sesi));
      masukAplikasi();
    }).catch(() => {
      if (genPulih !== generasiSesi) return;
      sesi = null;
      sessionStorage.removeItem(KUNCI_SESI);
      $('aplikasi').classList.add('tersembunyi');
      ['btnPanduan','btnAsisten'].forEach(id => $(id).classList.add('tersembunyi'));
      tampilServerPusat('mundur');
    });
  } catch (e) { sesi = null; }
})();

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!$('layarSelfie').classList.contains('tersembunyi')) $('btnBatalSelfie').click();
  else if (!$('layarScan').classList.contains('tersembunyi')) berhentiScan();
});
