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

/* ===== Efek premium (tampilan saja, tidak menyentuh data/aturan) =====
   1) Ripple + membal + glow emas tombol utama & kartu portal.
   2) Transisi halaman meluncur halus + kartu masuk berurutan.
   3) Centang sukses hanya sesudah server menyatakan berhasil. */
const SELEKTOR_EFEK_TOMBOL = '.btn-masuk-pembuka,.btn-lanjut,.btn-dengarkan,.btn,.utama,.sekunder,' +
  '.keluar-atas,#menuPortal button,.grid-portal button,.subnav button,.pilih-jenis button,' +
  '.pilih-kelas,.melayang,button.panduan-kartu,.panduan-kembali,.btn-jepret,.btn-batal-kamera,#btnWaOrangTua';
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
  const kartu = el.querySelectorAll(
    ':scope .panel,:scope .card,:scope .kartu-stat,:scope .grid-portal button,:scope .pembuka-kartu');
  kartu.forEach((k, i) => {
    if (k.classList.contains('tersembunyi')) return;
    k.style.setProperty('--urutan', Math.min(i, 8));
    k.classList.remove('kartu-masuk'); void k.offsetWidth; k.classList.add('kartu-masuk');
    setTimeout(() => k.classList.remove('kartu-masuk'), 900);
  });
}

let suksesTimer = null;
document.addEventListener('DOMContentLoaded', () => {
  const b = $('btnSuksesTutup'); if (b) b.onclick = tutupSukses;
  const ov = $('suksesOverlay'); if (ov) ov.addEventListener('click', e => { if (e.target === ov) tutupSukses(); });
});
if (document.readyState !== 'loading') {
  const b = $('btnSuksesTutup'); if (b) b.onclick = tutupSukses;
}
function tampilSukses(judul, detail, tanpaBlok) {
  const ov = $('suksesOverlay'); if (!ov) return;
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
}

function jamWib(d = new Date()) {
  return new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit',
    minute: '2-digit', second: '2-digit', hour12: false }).format(d).replace(/\./g, ':');
}
function tanggalWib(d = new Date()) {
  return new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long',
    day: 'numeric', month: 'long', year: 'numeric' }).format(d);
}
function jamWibAngka() { return Number(jamWib().slice(0, 2)); }
function sapaanJam() {
  const j = jamWibAngka();
  if (j < 10) return '☀️ Selamat pagi, Bu Guru!';
  if (j < 15) return '🌤️ Selamat siang, Bu Guru!';
  if (j < 18) return '🌇 Selamat sore, Bu Guru!';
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
  const waktu=j<10?'pagi':j<15?'siang':j<18?'sore':'malam';
  try{
    if(audioSapaan){audioSapaan.pause();audioSapaan.currentTime=0;}
    audioSapaan=new Audio('sapaan/'+slug+'-'+waktu+'.mp3?v=20261229-sapaan-sore-malam');
    audioSapaan.play().catch(()=>{});
  }catch(e){}
}
function hentikanSapaanUser(){
  try{if(audioSapaan){audioSapaan.pause();audioSapaan.currentTime=0;}}catch(e){}
}
async function sinkronHariLiburApk(){
  try{
    const rows=await api('liburList',{});
    const tanggal=(rows||[]).map(r=>r.tanggal).filter(Boolean).join(',');
    if(window.CerdasAndroid&&CerdasAndroid.simpanHariLibur)CerdasAndroid.simpanHariLibur(tanggal);
  }catch(e){/* backend lama: APK tetap pakai tanggal merah bawaan */}
}

function perbaruiJam() {
  const t = tanggalWib(), j = jamWib() + ' WIB';
  /* Tahun footer otomatis tahun berjalan (WIB); minimal 2027 atas
     permintaan Feby 29 Des 2026, sesudah itu berganti sendiri tiap tahun. */
  const tahunWib = Number(new Intl.DateTimeFormat('en-CA',
    { timeZone: 'Asia/Jakarta', year: 'numeric' }).format(new Date()));
  if ($('tahunFooter')) $('tahunFooter').textContent = String(Math.max(2027, tahunWib));
  ['splashTanggal','loginTanggal','sampingTanggal'].forEach(id => { if ($(id)) $(id).textContent = t; });
  ['splashJam','loginJam','sampingJam'].forEach(id => { if ($(id)) $(id).textContent = j; });
  document.querySelectorAll('[data-sapaan]').forEach(el => el.textContent = sapaanJam());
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
$('btnMasukPembuka').onclick = () => {
  $('pembuka').classList.add('tersembunyi');
  tampilkanAwal('maju');
  suaraSudah = false; perbaruiJam(); mainkanSuara();
};
$('btnDengarkan').onclick = () => { suaraSudah = false; mainkanSuara(); };
$('awal').addEventListener('pointerdown', e => {
  if (e.target.id !== 'btnDengarkan' && e.target.id !== 'btnLanjut') mainkanSuara();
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
  const id = $('pilihanNama').value, pin = $('pin').value.trim();
  if (!id || !pin) return pesan('loginPesan', 'Pilih nama dan isi PIN dulu ya.', false);
  $('btnLogin').disabled = true;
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
  } catch (e) { pesan('loginPesan', e.message, false); }
  $('btnLogin').disabled = false;
};
$('pin').addEventListener('keydown', e => { if (e.key === 'Enter') $('btnLogin').click(); });

function masukAplikasi(dariLoginBaru) {
  $('pembuka').classList.add('tersembunyi');
  $('awal').classList.add('tersembunyi');
  $('login').classList.add('tersembunyi');
  $('aplikasi').classList.remove('tersembunyi');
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
  if (dariLoginBaru) transisiMasuk($('aplikasi'), 'maju');
  mulaiPengingat();
  sinkronHariLiburApk();
  if(dariLoginBaru)bunyikanSapaanUser();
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
  } catch (e) {}
  ['pembuka','aplikasi','login','btnPanduan','btnAsisten','kotakPanduan','kotakAsisten',
   'kotakLonceng','layarSelfie','layarScan'].forEach(id => {
    const el = $(id); if (el) el.classList.add('tersembunyi');
  });
  document.body.classList.remove('kamera-terbuka');
  tutupSukses();
  tampilkanAwal('mundur');
  // Bersih-bersih sesudah UI pindah, semuanya dijaga try/catch.
  try {
    spesimenCache = ''; kelasData = null; kelasPilihan = '';
    fotoDataUrl = ''; fotoMentah = null; posisi = null;
    arsipRows = []; muridRows = []; guruRows = []; pilihanAnak = [];
    rekapGuruData = null; rekapMuridData = null; chatSibuk = false;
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
  if (!sesi) { $('aplikasi').classList.add('tersembunyi'); $('pembuka').classList.add('tersembunyi'); tampilkanAwal('mundur'); return; }
  const urutanPortal = ['beranda','guru','kelas','arsip','admin'];
  const arahPortal = urutanPortal.indexOf(nama) < urutanPortal.indexOf(halaman) ? 'mundur' : 'maju';
  const portalBerubah = nama !== halaman;
  const peran = (sesi && sesi.identitas.peran) || {};
  if ((nama === 'arsip' && !peran.arsip) || (nama === 'admin' && !peran.admin) ||
      (nama === 'guru' && !peran.guru) || (nama === 'kelas' && !peran.kelas)) nama = 'beranda';
  halaman = nama;
  sessionStorage.setItem('CERDAS_PREMIUM_HALAMAN', nama);
  ['beranda','guru','kelas','arsip','admin'].forEach(p =>
    $('halaman-' + p).classList.toggle('tersembunyi', p !== nama));
  document.querySelectorAll('#menuPortal button').forEach(b =>
    b.classList.toggle('aktif', b.dataset.portal === nama));
  $('judulHalaman').textContent = { beranda: 'Beranda', guru: 'Portal Guru', kelas: 'Portal Kelas',
    arsip: 'Manajemen Arsip', admin: 'Portal Admin' }[nama];
  pesan('pesan', '', true);
  ['kotakPanduan','kotakAsisten','kotakLonceng'].forEach(id => $(id).classList.add('tersembunyi'));
  if (nama !== 'guru') pesan('absenPesan', '', true);
  if (nama !== 'kelas') berhentiScan();
  if (nama === 'beranda') muatDashboard();
  if (nama === 'guru') { perbaruiHintAbsen(); perbaruiStatusKirim(); }
  if (nama === 'kelas') muatKelas();
  if (nama === 'arsip') muatArsip();
  if (nama === 'admin') muatAdmin();
  if (!tanpaTransisi && portalBerubah) transisiMasuk($('halaman-' + nama), arahPortal);
  window.scrollTo(0, 0);
}
document.querySelectorAll('#menuPortal button').forEach(b => b.onclick = () => bukaPortal(b.dataset.portal));
document.querySelectorAll('[data-buka]').forEach(b => b.onclick = () => bukaPortal(b.dataset.buka));
$('btnSegarkan').onclick = () => bukaPortal(halaman);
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

/* ===== Beranda / dashboard ===== */
async function muatDashboard() {
  const gen = generasiSesi;
  try {
    const d = await api('dashboard', {});
    if (!sesi || gen !== generasiSesi) return; // sudah Keluar saat data dimuat
    sesi.settings = d.settings || sesi.settings;
    const a = d.admin;
    if (a) {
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
  } catch (e) { pesan('pesan', e.message, false); }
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
      ((sesi && sesi.identitas.nama) || '') + ' · ' + tanggalWib() + ' pukul ' + jamWib() + ' WIB');
    fotoDataUrl = ''; fotoMentah = null;
    $('fotoSelfie').classList.add('tersembunyi');
    $('btnFotoUlang').classList.add('tersembunyi');
    $('btnUnduhFoto').classList.add('tersembunyi');
  } catch (e) { pesan('absenPesan', e.message, false); }
  perbaruiStatusKirim();
};

/* ===== Portal Guru: pengajuan, riwayat, PIN, foto resmi ===== */
async function muatPengajuanSaya() {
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
$('formPengajuan').onsubmit = async e => {
  e.preventDefault();
  try {
    const hasil = await api('guru.pengajuan', { jenis: $('pengajuanJenis').value,
      mulai: $('pengajuanMulai').value, selesai: $('pengajuanSelesai').value,
      alasan: $('pengajuanAlasan').value.trim() });
    pesan('pengajuanPesan', (hasil && hasil.pesan) || 'Pengajuan terkirim, menunggu persetujuan kepala sekolah.', true);
    $('pengajuanAlasan').value = '';
    muatPengajuanSaya();
  } catch (err) { pesan('pengajuanPesan', err.message, false); }
};
async function muatRiwayat() {
  const bulan = $('riwayatBulan').value || bulanIni();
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
  try {
    kelasData = await api('kelas.data', {});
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
  Object.keys(jml).forEach(k => {
    const anak = anakKelas(k);
    const hadir = anak.filter(m => m.jamDatang).length;
    $(jml[k]).textContent = anak.length + ' anak · ' + hadir + ' sudah datang';
  });
}
document.querySelectorAll('[data-kelas]').forEach(b => b.onclick = () => {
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
  const wa = normalWa(hasil.waWali);
  const btn = $('btnWaOrangTua');
  if (wa) {
    const jamWa = String(jam || '').slice(0, 5);
    const teks = mode === 'pulang'
      ? 'Assalamu’alaikum Bapak/Ibu ' + (hasil.wali || '') + ', Ananda ' + hasil.nama +
        ' (' + hasil.kelas + ') sudah pulang dari TK BKOW Purwaasih pukul ' + jamWa +
        (hasil.penjemput ? ', dijemput oleh ' + hasil.penjemput : '') + '. Terima kasih.'
      : 'Assalamu’alaikum Bapak/Ibu ' + (hasil.wali || '') + ', Ananda ' + hasil.nama +
        ' (' + hasil.kelas + ') sudah tiba di TK BKOW Purwaasih pukul ' + jamWa + '. Terima kasih.';
    btn.href = 'https://wa.me/' + wa + '?text=' + encodeURIComponent(teks);
    btn.innerHTML = labelWa(hasil.nama);
    btn.classList.remove('tersembunyi');
    btn.scrollIntoView({behavior:'smooth', block:'nearest'});
  } else btn.classList.add('tersembunyi');
  requestAnimationFrame(() => { gambarPilihKelas(); gambarKelas(); });
}
function popupAnak(teks, sukses) {
  const pop = $('popupTerbaca');
  pop.textContent = teks;
  pop.classList.toggle('gagal', !sukses);
  pop.classList.add('tampil');
  clearTimeout(popupAnak._t);
  popupAnak._t = setTimeout(() => pop.classList.remove('tampil'), sukses ? 3200 : 4500);
}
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
    popupAnak(mode === 'pulang' ? '👋 Sampai jumpa, ' + anak.nama
      : '🎒 Selamat datang, ' + anak.nama, true);
  } else if (!anak) {
    popupAnak('⏳ Memproses kartu…', true);
  }
  try {
    const hasil = await api('kelas.scan', { kode, mode,
      penjemput: $('penjemputInput').value.trim(), kelasDipilih: kelasPilihan });
    popupAnak(mode === 'pulang' ? '👋 Sampai jumpa, ' + hasil.nama
      : '🎒 Selamat datang, ' + hasil.nama, true);
    tampilHasilAnak(hasil, mode);
    tampilSukses(mode === 'pulang' ? 'Sampai Jumpa, ' + hasil.nama + '!'
        : 'Selamat Datang, ' + hasil.nama + '!',
      hasil.nama + ' · ' + hasil.kelas + ' tercatat ' +
      (mode === 'pulang' ? 'pulang' : 'datang') + '. WA orang tua siap dikirim.', true);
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
      popupAnak(kelasMode === 'pulang' ? '👋 Sampai jumpa, ' + hasil.nama
        : '🎒 Selamat datang, ' + hasil.nama, true);
      tampilHasilAnak(hasil, kelasMode);
      tampilSukses(kelasMode === 'pulang' ? 'Sampai Jumpa, ' + hasil.nama + '!'
          : 'Selamat Datang, ' + hasil.nama + '!',
        hasil.nama + ' tercatat Hadir. WA orang tua siap dikirim.', true);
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
    let terakhirCek = 0, deteksiJalan = false;
    const putaran = () => {
      if (!streamScan) return;
      const kini = Date.now();
      if (v.readyState === v.HAVE_ENOUGH_DATA && v.videoWidth && kini - terakhirCek >= 60 && !deteksiJalan) {
        terakhirCek = kini;
        const skala = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
        canvas.width = Math.round(v.videoWidth * skala);
        canvas.height = Math.round(v.videoHeight * skala);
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
            setTimeout(berhentiScan, 1600);
          }
        }
        };
        if (detektor) {
          deteksiJalan = true;
          detektor.detect(canvas).then(hasil => {
            deteksiJalan = false;
            if (hasil && hasil[0] && hasil[0].rawValue) proses(hasil[0].rawValue);
            else {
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
function ttdHtml(tanggalIso, nama, nip, spesimen) {
  return '<div class="ttd-wrap"><div class="ttd">' +
    '<p>Ciawi, ' + esc(tanggalIndo(tanggalIso || hariIni())) + '</p>' +
    '<p>Kepala Sekolah,</p>' +
    (spesimen ? '<img src="' + spesimen + '" alt="Spesimen tanda tangan dan cap">' : '<div style="height:110px"></div>') +
    '<p class="nama-ttd">' + esc(nama || '(........................................)') + '</p>' +
    (nip ? '<p class="nip-ttd">NIP. ' + esc(nip) + '</p>' : '') + '</div></div>';
}
async function muatArsip() {
  const gen = generasiSesi;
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
$('btnTemplateUndangan').onclick = () => { $('skIsi').value = TEMPLATE_UNDANGAN; gambarPreviewSurat(); };
async function htmlSuratKeluar() {
  const s = pengaturanSesi();
  const spesimen = $('skSpesimen').checked ? await ambilSpesimen() : '';
  const isi = esc($('skIsi').value).replace(/\n/g, '<br>');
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
['skNomor','skTanggal','skTujuan','skPerihal','skIsi','skSpesimen'].forEach(id =>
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
    '</style></head><body>' +
    html + '<script>window.onload=function(){setTimeout(function(){window.print()},350)}<\/script></body></html>');
  w.document.close();
}
$('btnUnduhSurat').onclick = async () => {
  try { cetakHtml(await htmlSuratKeluar(), 'Surat Keluar TK BKOW Purwaasih', 'surat'); }
  catch (e) { pesan('arsipPesan', e.message, false); }
};
$('btnSimpanSuratKeluar').onclick = async () => {
  try {
    await api('arsip.suratKeluar', { nomor: $('skNomor').value.trim(),
      tanggal: $('skTanggal').value, tujuan: $('skTujuan').value.trim(),
      perihal: $('skPerihal').value.trim(), namaFile: '', pdfBase64: '' });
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
  try {
    const a = await api('admin.dashboard', { tanggal: $('dashTanggal').value || hariIni() });
    if (!sesi || gen !== generasiSesi) return;
    const r = a.ringkasan || {};
    $('dashStatistik').innerHTML = kartuAngka(
      [['Total Guru', r.total], ['Hadir', r.hadir], ['Terlambat', r.terlambat],
       ['Izin/Sakit/Cuti', r.izinSakitCuti], ['Belum Absen', r.belum], ['Alfa', r.alfa],
       ['Persentase Hadir %', r.persenHadir], ['Pengajuan Menunggu', a.pengajuanMenunggu]]);
    $('dashTrend').innerHTML = trenHtml(a.tren || [], 'Tren 7 Hari Kerja');
    $('dashDaftar').innerHTML = tabelGuruHariIni(a.rows || [], a.keteranganLibur);
    angkaNaik($('dashGuruArea'));
  } catch (e) { pesan('adminPesan', e.message, false); }
}
async function muatDashMurid() {
  const gen = generasiSesi;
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
  try {
    const rows = await api('admin.pengajuanList', {});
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
  try {
    muridRows = await api('admin.muridList', {});
    $('muridList').innerHTML = muridRows.length
      ? '<table><thead><tr><th>ID</th><th>Nama Anak</th><th>Kelas</th><th>Wali</th><th>WA Wali</th><th>Aktif</th><th></th></tr></thead><tbody>' +
        muridRows.map((m, i) => '<tr><td>' + esc(m.id) + '</td><td><b>' + esc(m.nama) +
          '</b></td><td>' + esc(m.kelas) + '</td><td>' + esc(m.wali || '-') + '</td><td>' +
          esc(m.waWali || '-') + '</td><td>' + (m.aktif ? 'Ya' : 'Tidak') +
          '</td><td><button type="button" class="sekunder" data-edit-murid="' + i + '">✏️ Edit</button></td></tr>').join('') +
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
    });
  } catch (e) { pesan('adminPesan', e.message, false); }
}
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
    pesan('adminPesan', 'Data murid tersimpan (' + hasil.id + ').', true);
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

/* ===== Panduan ===== */
const PANDUAN = [
  ['📸','Absen Selfie Guru','Portal Guru → Absen Masuk/Pulang → Buka Kamera Selfie → Jepret Selfie → Kirim Absen. Selfie wajib kamera live, GPS harus di area sekolah, foto bertimemark bisa diunduh.',
    ['Masuk Portal Guru, pilih Absen Masuk atau Absen Pulang.','Ketuk Buka Kamera Selfie, izinkan kamera dan GPS.','Posisikan wajah di kamera live, lalu ketuk Jepret Selfie.','Periksa foto bertimemark dan keterangan jarak GPS.','Ketuk Kirim Absen. Foto bisa diunduh atau diambil ulang sebelum dikirim.']],
  ['🔳','QR Anak Datang & Pulang','Portal Kelas → pilih kelas Semangka/Ceri/Anggur → Anak Datang atau Anak Pulang → Pindai QR. Nama anak muncul, HP getar dan bip. Anak beda kelas ditolak.',
    ['Masuk Portal Kelas, pilih kelas Semangka, Ceri, atau Anggur.','Pilih mode Anak Datang atau Anak Pulang.','Isi nama penjemput bila anak pulang, boleh dikosongkan.','Ketuk Pindai QR dan arahkan kamera ke kartu anak.','Nama anak muncul, HP getar dan bip. Anak beda kelas ditolak.']],
  ['💬','WA Orang Tua','Sesudah QR anak tercatat, tombol Kirim WA ke Orang Tua muncul. Ketuk tombol hijau, WhatsApp terbuka dengan pesan siap, lalu ketuk kirim di WhatsApp.',
    ['Pindai QR anak sampai namanya muncul dan tercatat.','Ketuk tombol hijau Kirim WA ke Orang Tua.','WhatsApp terbuka dengan pesan yang sudah terisi.','Periksa nama anak dan isi pesan.','Ketuk kirim di WhatsApp.']],
  ['📝','Pengajuan Izin Guru & Anak','Guru: Portal Guru → Pengajuan → jenis, tanggal, alasan → Kirim. Anak: orang tua izin lewat WA, guru catat di Portal Kelas → Pengajuan Izin Anak, kelas terisi otomatis terkunci.',
    ['Guru: Portal Guru → Pengajuan, pilih jenis izin, tanggal, dan isi alasan, lalu Kirim.','Anak: orang tua menyampaikan izin lewat WA ke guru.','Guru membuka Portal Kelas → Pengajuan Izin Anak.','Pilih nama anak, kelas terisi otomatis dan terkunci.','Isi tanggal, jenis Izin/Sakit, dan alasan, lalu simpan.']],
  ['📥','Surat Masuk','Manajemen Arsip → Surat Masuk → nomor, tanggal, pengirim, perihal, upload PDF → Simpan. Daftar surat bisa dilihat dan dihapus dengan centang.',
    ['Masuk Portal Manajemen Arsip, ketuk Surat Masuk.','Isi nomor surat, tanggal surat, pengirim, dan perihal.','Upload file PDF suratnya.','Ketuk Simpan, waktu input tercatat otomatis.','Daftar surat bisa dibuka dengan Lihat Surat, dihapus dengan centang.']],
  ['📤','Surat Keluar','Manajemen Arsip → Surat Keluar → isi nomor, tujuan, perihal, isi surat. Kop terkunci. Centang spesimen ttd+cap bila perlu, lalu Unduh PDF dan Simpan ke Arsip.',
    ['Masuk Portal Manajemen Arsip, ketuk Surat Keluar.','Isi nomor surat, tanggal, tujuan, perihal, dan isi surat.','Kop surat terkunci sesuai format sekolah.','Centang spesimen ttd dan cap bila perlu.','Periksa preview, Unduh PDF, lalu Simpan ke Arsip.']],
  ['📊','Rekap Guru & Murid','Manajemen Arsip → Rekap Guru atau Rekap Murid → pilih bulan (murid bisa per kelas) → tampilkan → Cetak / Unduh PDF. Centang spesimen bila perlu.',
    ['Masuk Portal Manajemen Arsip.','Pilih Rekap Guru atau Rekap Murid.','Pilih bulan, untuk murid bisa pilih kelas.','Centang spesimen ttd dan cap bila perlu.','Ketuk Cetak / Unduh PDF, matikan header dan footer browser bila masih muncul.']],
  ['🔑','Ganti PIN & Foto Resmi','Portal Guru → PIN & Foto Resmi. PIN baru angka 4-8 digit dua kali, sesudah itu login pakai PIN baru. Foto resmi wajib latar merah polos.',
    ['Masuk Portal Guru, buka PIN & Foto Resmi.','Isi PIN baru angka 4 sampai 8 digit, ulangi sekali lagi.','Simpan, sesudah itu login memakai PIN baru.','Upload foto resmi latar belakang merah polos.','Wajah menghadap kamera, jelas dari dada ke atas, tanpa masker.']],
  ['🚪','Masuk, Keluar & Refresh','Halaman awal → Lanjutkan → pilih nama → PIN → Masuk. Keluar selalu kembali halaman awal dan wajib login lagi. Refresh tetap di menu yang sama.',
    ['Di layar pembuka ketuk Masuk CERDAS.','Di halaman awal ketuk Lanjutkan.','Pilih nama, masukkan PIN, ketuk Masuk.','Keluar selalu kembali halaman awal dan wajib login lagi.','Refresh tetap di menu yang sama, tidak login lagi.']],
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
$('btnLonceng').onclick = () => {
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
      $('awal').classList.add('tersembunyi');
      $('pembuka').classList.remove('tersembunyi');
    });
  } catch (e) { sesi = null; }
})();

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!$('layarSelfie').classList.contains('tersembunyi')) $('btnBatalSelfie').click();
  else if (!$('layarScan').classList.contains('tersembunyi')) berhentiScan();
});
