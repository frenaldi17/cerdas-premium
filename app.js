'use strict';
const $ = id => document.getElementById(id);
const KUNCI_SESI = 'CERDAS_PREMIUM_SESI';
const KUNCI_ENDPOINT = 'CERDAS_PREMIUM_ENDPOINT';
let sesi = null;
let jenisAbsen = 'masuk';
let fotoBase64 = '';
let fotoDataUrl = '';
let posisi = null;
let streamKamera = null;
let aktivitasTerakhir = Date.now();

function endpoint() {
  return localStorage.getItem(KUNCI_ENDPOINT) || (window.CERDAS_CONFIG && window.CERDAS_CONFIG.endpoint) || '';
}
function pesan(teks, sukses) {
  ['pesan','loginPesan'].forEach(id => { const el=$(id); if(el){el.textContent=teks||''; el.className='pesan'+(sukses?' sukses':'');} });
}
async function api(aksi, data) {
  const url = endpoint();
  if (!url || url.includes('GANTI_DENGAN')) throw new Error('Alamat sambungan belum diatur. Klik Atur alamat sambungan dan tempel URL deployment Apps Script berakhiran /exec.');
  const respons = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ aksi, token: sesi && sesi.token || '', data: data || {} }),
    redirect: 'follow'
  });
  const teks = await respons.text();
  let hasil;
  try { hasil = JSON.parse(teks); } catch (_) { throw new Error('Jawaban server tidak terbaca. Periksa deployment Apps Script dan aksesnya.'); }
  if (!hasil.ok) throw new Error(hasil.pesan || 'Permintaan gagal.');
  return hasil.data;
}
function simpanSesi() {
  if (sesi) sessionStorage.setItem(KUNCI_SESI, JSON.stringify({ token:sesi.token, identitas:sesi.identitas, settings:sesi.settings, aktivitas:aktivitasTerakhir }));
}
function pulihkanSesi() {
  try {
    const raw = sessionStorage.getItem(KUNCI_SESI);
    if (!raw) return false;
    const data = JSON.parse(raw);
    if (!data.token || Date.now() - Number(data.aktivitas || 0) > 10*60*1000) { sessionStorage.removeItem(KUNCI_SESI); return false; }
    sesi = data; aktivitasTerakhir = Number(data.aktivitas || Date.now());
    return true;
  } catch (_) { return false; }
}
['click','keydown','touchstart'].forEach(nama => document.addEventListener(nama, () => { aktivitasTerakhir=Date.now(); simpanSesi(); }, {passive:true}));

async function muatBootstrap() {
  const data = await api('bootstrap');
  const select = $('pilihanNama');
  select.innerHTML = '<option value="">Pilih nama…</option>' + (data.staff||[]).map(p =>
    `<option value="${escapeHtml(p.id)}">${escapeHtml(p.nama)} — ${escapeHtml(p.jabatan)}</option>`).join('');
}
function escapeHtml(s){return String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}

let suaraAwalSudah=false;
let suaraAwalSedangDiputar=false;
function audioSelamatDatang(){ return $('audioSelamatDatang'); }
async function suaraSelamatDatang(paksa){
  const audio=audioSelamatDatang();
  if(!audio || $('awal').classList.contains('tersembunyi')) return false;
  if(!paksa && (suaraAwalSudah || suaraAwalSedangDiputar || !audio.paused)) return false;
  try{
    if(paksa || audio.ended) audio.currentTime=0;
    suaraAwalSedangDiputar=true;
    await audio.play();
    suaraAwalSudah=true;
    return true;
  }catch(_){
    // Autoplay dapat ditolak sebelum ada sentuhan. Jangan tandai sudah,
    // supaya sentuhan pertama atau tombol Dengarkan tetap bisa memutarnya.
    suaraAwalSudah=false;
    return false;
  }finally{
    suaraAwalSedangDiputar=false;
  }
}
function hentikanSuaraSelamatDatang(){
  const audio=audioSelamatDatang();
  if(!audio) return;
  try{ audio.pause(); audio.currentTime=0; }catch(_){}
}
function tampilAwal() {
  $('login').classList.add('tersembunyi'); $('aplikasi').classList.add('tersembunyi'); $('awal').classList.remove('tersembunyi');
  $('btnPanduan').classList.add('tersembunyi'); $('btnAsisten').classList.add('tersembunyi');
  $('kotakPanduan').classList.add('tersembunyi'); $('kotakAsisten').classList.add('tersembunyi');
  suaraAwalSudah=false;
  hentikanSuaraSelamatDatang();
  setTimeout(()=>suaraSelamatDatang(false),150);
}
function tampilLogin() {
  hentikanSuaraSelamatDatang();
  $('awal').classList.add('tersembunyi'); $('aplikasi').classList.add('tersembunyi'); $('login').classList.remove('tersembunyi');
  $('btnPanduan').classList.add('tersembunyi'); $('btnAsisten').classList.add('tersembunyi');
  muatBootstrap().catch(e=>pesan(e.message));
}
async function tampilAplikasi() {
  hentikanSuaraSelamatDatang();
  $('awal').classList.add('tersembunyi'); $('login').classList.add('tersembunyi'); $('aplikasi').classList.remove('tersembunyi');
  $('btnPanduan').classList.remove('tersembunyi'); $('btnAsisten').classList.remove('tersembunyi');
  $('sapaan').textContent = sesi.identitas.nama + ' • ' + sesi.identitas.jabatan;
  aturHakPortal();
  const portalTerakhir = sessionStorage.getItem('CERDAS_PREMIUM_PORTAL') || 'beranda';
  bukaPortal(['beranda','guru','kelas','arsip','admin'].includes(portalTerakhir) ? portalTerakhir : 'beranda');
  await segarkanDashboard();
}
function aturHakPortal() {
  const peran = sesi.identitas.peran || {};
  document.querySelectorAll('[data-portal]').forEach(btn => {
    const p=btn.dataset.portal;
    if (p==='arsip' || p==='admin') btn.classList.toggle('tersembunyi', !peran[p]);
  });
  document.querySelectorAll('[data-buka]').forEach(btn => {
    const p=btn.dataset.buka;
    if (p==='arsip' || p==='admin') btn.classList.toggle('tersembunyi', !peran[p]);
  });
  isiHalamanBelumTersambung();
}
function isiHalamanBelumTersambung() {
  const lama = (window.CERDAS_CONFIG && window.CERDAS_CONFIG.cerdasLamaUrl) || '#';
  const buat = (judul, isi) => `<div class="panel"><h3>${judul}</h3><p>${isi}</p><p><strong>Belum disambungkan di baju premium tahap 1.</strong> Fitur aslinya tetap jalan di CERDAS lama, tidak diubah.</p><a class="utama" style="display:inline-block;text-decoration:none" href="${escapeHtml(lama)}" target="_blank" rel="noopener">Buka CERDAS Lama</a></div>`;
  $('halaman-kelas').innerHTML = buat('Portal Kelas','Pilih kelas Semangka/Ceri/Anggur, pindai QR anak, Terbaca, getar+bip, penjemput, absensi manual, Pengajuan Izin Anak, dan WA orang tua.');
  $('halaman-arsip').innerHTML = buat('Manajemen Arsip','Surat Masuk, Surat Keluar berkop terkunci, spesimen ttd+cap, Rekap Guru, dan Rekap Murid.');
  $('halaman-admin').innerHTML = buat('Portal Admin','Dashboard asli ringkas tampil di Beranda untuk yang berhak. Koreksi, data guru/murid, hari libur, dan pengaturan tetap di CERDAS lama pada tahap 1.');
}
function bukaPortal(nama) {
  document.querySelectorAll('.halaman').forEach(el=>el.classList.add('tersembunyi'));
  $('halaman-'+nama).classList.remove('tersembunyi');
  document.querySelectorAll('[data-portal]').forEach(b=>b.classList.toggle('aktif',b.dataset.portal===nama));
  $('judulHalaman').textContent = {beranda:'Beranda',guru:'Portal Guru',kelas:'Portal Kelas',arsip:'Manajemen Arsip',admin:'Portal Admin'}[nama];
  sessionStorage.setItem('CERDAS_PREMIUM_PORTAL', nama);
  aktivitasTerakhir=Date.now(); simpanSesi();
}
async function segarkanDashboard() {
  pesan('Memuat data asli…', true);
  const d = await api('dashboard');
  sesi.settings = d.settings; simpanSesi();
  const r = d.admin && d.admin.ringkasan;
  const hari = d.hariIni;
  const kartu = r ? [
    ['Guru Hadir', r.hadir+'/'+r.total],['Terlambat',r.terlambat],['Belum Absen',r.belum],['Pengajuan Menunggu',d.admin.pengajuanMenunggu]
  ] : [
    ['Status Saya', hari ? hari.status : '-'],['Jam Masuk', hari && hari.jamMasuk || '-'],['Jam Pulang', hari && hari.jamPulang || '-'],['Tanggal', d.tanggal]
  ];
  $('kartuStatistik').innerHTML = kartu.map(x=>`<article><span>${escapeHtml(x[0])}</span><strong>${escapeHtml(x[1])}</strong></article>`).join('');
  let html = '';
  if (hari) html += `<p><strong>${escapeHtml(sesi.identitas.nama)}</strong>: ${escapeHtml(hari.status)} • masuk ${escapeHtml(hari.jamMasuk||'-')} • pulang ${escapeHtml(hari.jamPulang||'-')}</p>`;
  if (d.admin) {
    html += '<table><thead><tr><th>Nama</th><th>Status</th><th>Masuk</th><th>Pulang</th></tr></thead><tbody>' +
      d.admin.rows.map(x=>`<tr><td>${escapeHtml(x.nama)}</td><td>${escapeHtml(x.status)}</td><td>${escapeHtml(x.jamMasuk||'-')}</td><td>${escapeHtml(x.jamPulang||'-')}</td></tr>`).join('') + '</tbody></table>';
  }
  $('ringkasanHariIni').innerHTML = html || 'Belum ada catatan hari ini.';
  if (!sesi.identitas.adminAplikasi) await muatRiwayat();
  pesan('Data asli berhasil dimuat.', true);
}
async function muatRiwayat() {
  const bulan = new Date().toISOString().slice(0,7);
  const d = await api('guru.riwayat',{bulan});
  $('riwayatGuru').innerHTML = '<table><thead><tr><th>Tanggal</th><th>Masuk</th><th>Pulang</th><th>Status</th></tr></thead><tbody>' +
    d.rows.filter(r=>r.status!=='-'&&r.status!=='Libur').slice(-10).reverse().map(r=>`<tr><td>${r.tanggal}</td><td>${escapeHtml(r.jamMasuk||'-')}</td><td>${escapeHtml(r.jamPulang||'-')}</td><td>${escapeHtml(r.status)}</td></tr>`).join('') + '</tbody></table>';
}

function bacaGPS() {
  return new Promise((resolve,reject)=>{
    if(!navigator.geolocation) return reject(new Error('GPS tidak tersedia di browser ini.'));
    navigator.geolocation.getCurrentPosition(p=>{
      posisi={lat:p.coords.latitude,lng:p.coords.longitude,akurasi:Math.round(p.coords.accuracy||0)};
      $('statusGPS').textContent=`GPS terbaca: ${posisi.lat.toFixed(6)}, ${posisi.lng.toFixed(6)} • akurasi ±${posisi.akurasi} m`;
      perbaruiTombolAbsen(); resolve(posisi);
    },()=>reject(new Error('Izin lokasi ditolak. Izinkan lokasi untuk absen.')),{enableHighAccuracy:true,timeout:15000,maximumAge:0});
  });
}
async function bukaKamera() {
  pesan('');
  try {
    streamKamera = await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'},audio:false});
    const video=$('videoSelfie'); video.srcObject=streamKamera; video.classList.remove('tersembunyi');
    $('fotoSelfie').classList.add('tersembunyi'); $('btnJepret').classList.remove('tersembunyi');
    await bacaGPS().catch(e=>pesan(e.message));
  } catch (_) {
    pesan('Izin kamera langsung ditolak browser/aplikasi pembuka. Pakai tombol Pakai Kamera HP.');
  }
}
function hentikanKamera(){ if(streamKamera){streamKamera.getTracks().forEach(t=>t.stop());streamKamera=null;} $('videoSelfie').classList.add('tersembunyi'); $('btnJepret').classList.add('tersembunyi'); }
function buatTimemark(sumber, lebar, tinggi) {
  const canvas=$('canvasSelfie'); const skala=Math.min(1,900/lebar); canvas.width=Math.round(lebar*skala); canvas.height=Math.round(tinggi*skala);
  const ctx=canvas.getContext('2d'); ctx.drawImage(sumber,0,0,canvas.width,canvas.height);
  const tinggiBar=Math.max(74,canvas.height*0.16); ctx.fillStyle='rgba(8,63,59,.92)'; ctx.fillRect(0,canvas.height-tinggiBar,canvas.width,tinggiBar);
  ctx.fillStyle='#d9a441'; ctx.fillRect(0,canvas.height-tinggiBar,canvas.width,4); ctx.fillStyle='white';
  const sekarang=new Date(); const tanggal=sekarang.toLocaleString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',timeZone:'Asia/Jakarta'})+' WIB';
  ctx.font=`800 ${Math.max(17,canvas.width*.032)}px system-ui`; ctx.fillText('CERDAS • TK BKOW Purwaasih',16,canvas.height-tinggiBar+30);
  ctx.font=`600 ${Math.max(13,canvas.width*.024)}px system-ui`;
  ctx.fillText('Catatan Elektronik Rekap Data Administrasi Sekolah',16,canvas.height-tinggiBar+54);
  ctx.fillText(`${sesi.identitas.nama} • Absen ${jenisAbsen==='masuk'?'Masuk':'Pulang'} • ${tanggal}`,16,canvas.height-16);
  if(posisi) ctx.fillText(`${posisi.lat.toFixed(6)}, ${posisi.lng.toFixed(6)}`,canvas.width-230,canvas.height-16);
  fotoDataUrl=canvas.toDataURL('image/jpeg',.86); fotoBase64=fotoDataUrl.split(',')[1];
  const img=$('fotoSelfie'); img.src=fotoDataUrl; img.classList.remove('tersembunyi');
  $('btnFotoUlang').classList.remove('tersembunyi'); $('btnUnduhFoto').classList.remove('tersembunyi'); perbaruiTombolAbsen();
}
async function jepret() {
  if(!posisi) await bacaGPS().catch(e=>pesan(e.message));
  const v=$('videoSelfie'); buatTimemark(v,v.videoWidth,v.videoHeight); hentikanKamera();
}
function fotoDariFile(file) {
  const img=new Image(); img.onload=async()=>{ if(!posisi) await bacaGPS().catch(e=>pesan(e.message)); buatTimemark(img,img.naturalWidth,img.naturalHeight); URL.revokeObjectURL(img.src); };
  img.src=URL.createObjectURL(file);
}
function perbaruiTombolAbsen(){ $('btnKirimAbsen').disabled=!(fotoBase64&&posisi); $('btnKirimAbsen').textContent='Kirim Absen '+(jenisAbsen==='masuk'?'Masuk':'Pulang'); }

$('tanggalAwal').textContent=new Date().toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Jakarta'});
$('btnDengarkan').addEventListener('click',e=>{e.preventDefault();e.stopPropagation();suaraSelamatDatang(true);});
$('btnLanjut').addEventListener('click',e=>{e.preventDefault();hentikanSuaraSelamatDatang();tampilLogin();});
function cobaSuaraDariSentuhan(e){
  if($('awal').classList.contains('tersembunyi')) return;
  if(e.target && e.target.closest && e.target.closest('#btnLanjut')) return;
  suaraSelamatDatang(false);
}
document.addEventListener('pointerdown',cobaSuaraDariSentuhan,{passive:true});
document.addEventListener('keydown',cobaSuaraDariSentuhan);
window.addEventListener('load',()=>suaraSelamatDatang(false),{once:true});
setTimeout(()=>suaraSelamatDatang(false),150);
$('btnEndpoint').onclick=()=>{const v=prompt('Tempel URL deployment Apps Script berakhiran /exec',endpoint()); if(v){localStorage.setItem(KUNCI_ENDPOINT,v.trim()); pesan('Alamat sambungan disimpan di browser ini.',true); muatBootstrap().catch(e=>pesan(e.message));}};
$('btnLogin').onclick=async()=>{try{pesan('Memeriksa PIN…',true); const d=await api('login',{id:$('pilihanNama').value,pin:$('pin').value}); sesi=d; $('pin').value=''; aktivitasTerakhir=Date.now(); simpanSesi(); await tampilAplikasi();}catch(e){pesan(e.message);}};
$('pin').addEventListener('keydown',e=>{if(e.key==='Enter')$('btnLogin').click();});
$('btnKeluar').onclick=async()=>{try{await api('logout');}catch(_){} sesi=null; sessionStorage.removeItem(KUNCI_SESI); sessionStorage.removeItem('CERDAS_PREMIUM_PORTAL'); hentikanKamera(); riwayatChat=[]; sapaanAsistenSudah=false; $('chatIsi').innerHTML=''; $('kotakAsisten').classList.add('tersembunyi'); tampilAwal();};
document.querySelectorAll('[data-portal]').forEach(b=>b.onclick=()=>bukaPortal(b.dataset.portal));
document.querySelectorAll('[data-buka]').forEach(b=>b.onclick=()=>bukaPortal(b.dataset.buka));
$('btnSegarkan').onclick=()=>segarkanDashboard().catch(e=>pesan(e.message));
$('jenisMasuk').onclick=()=>{jenisAbsen='masuk';$('jenisMasuk').classList.add('aktif');$('jenisPulang').classList.remove('aktif');perbaruiTombolAbsen();};
$('jenisPulang').onclick=()=>{jenisAbsen='pulang';$('jenisPulang').classList.add('aktif');$('jenisMasuk').classList.remove('aktif');perbaruiTombolAbsen();};
$('btnKamera').onclick=bukaKamera; $('btnJepret').onclick=jepret;
$('fileKamera').onchange=e=>{if(e.target.files[0])fotoDariFile(e.target.files[0]);};
$('btnFotoUlang').onclick=()=>{fotoBase64='';fotoDataUrl='';$('fotoSelfie').classList.add('tersembunyi');perbaruiTombolAbsen();bukaKamera();};
$('btnUnduhFoto').onclick=()=>{const a=document.createElement('a');a.href=fotoDataUrl;a.download='Selfie_CERDAS_'+jenisAbsen+'.jpg';a.click();};
$('btnKirimAbsen').onclick=async()=>{try{pesan('Mengirim absen ke CERDAS asli…',true); const d=await api('guru.absen',{jenis:jenisAbsen,lat:posisi.lat,lng:posisi.lng,fotoBase64}); pesan(d.pesan,true); await segarkanDashboard();}catch(e){pesan(e.message);}};
$('formPengajuan').onsubmit=async e=>{e.preventDefault();try{const d=await api('guru.pengajuan',{jenis:$('pengajuanJenis').value,mulai:$('pengajuanMulai').value,selesai:$('pengajuanSelesai').value,alasan:$('pengajuanAlasan').value}); pesan(d.pesan||'Pengajuan terkirim.',true); e.target.reset();}catch(err){pesan(err.message);}};
$('btnPanduan').addEventListener('click',e=>{
  e.preventDefault(); e.stopPropagation();
  const panel=$('kotakPanduan');
  panel.classList.remove('tersembunyi');
  $('btnPanduan').setAttribute('aria-expanded','true');
});
$('kotakPanduan').addEventListener('click',e=>e.stopPropagation());
let riwayatChat=[]; let sapaanAsistenSudah=false; let chatSedangKirim=false;
function tambahChat(dari,teks){
  const el=document.createElement('div');
  el.className='gelembung '+(dari==='ai'?'ai':'saya');
  el.textContent=teks;
  $('chatIsi').appendChild(el);
  $('chatIsi').scrollTop=$('chatIsi').scrollHeight;
  return el;
}
function bukaAsisten(e){
  if(e){ e.preventDefault(); e.stopPropagation(); }
  const panel=$('kotakAsisten');
  // Sengaja bukan toggle: klik/ketuk yang terkirim dua kali tidak boleh
  // membuka lalu langsung menutup panel. Panel hanya ditutup tombol X.
  panel.classList.remove('tersembunyi');
  $('btnAsisten').setAttribute('aria-expanded','true');
  if(!sapaanAsistenSudah){
    sapaanAsistenSudah=true;
    tambahChat('ai','Halo Bu Guru! Saya Asisten CERDAS. Mau tanya absensi, pengajuan, murid, atau cara pakai CERDAS? Tanya saja ya.');
  }
  setTimeout(()=>{ try{ $('chatInput').focus({preventScroll:true}); }catch(_){ $('chatInput').focus(); } },50);
}
function tutupAsisten(e){
  if(e){ e.preventDefault(); e.stopPropagation(); }
  $('kotakAsisten').classList.add('tersembunyi');
  $('btnAsisten').setAttribute('aria-expanded','false');
}
$('btnAsisten').addEventListener('click',bukaAsisten);
$('kotakAsisten').addEventListener('click',e=>e.stopPropagation());
$('formAsisten').onsubmit=async e=>{
  e.preventDefault(); e.stopPropagation();
  $('kotakAsisten').classList.remove('tersembunyi');
  const pertanyaan=$('chatInput').value.trim();
  if(!pertanyaan||chatSedangKirim) return;
  if(!sesi){ tambahChat('ai','Silakan login dulu ya, baru saya bisa membantu.'); return; }
  chatSedangKirim=true; $('btnKirimChat').disabled=true; $('chatInput').value='';
  tambahChat('saya',pertanyaan);
  const menunggu=tambahChat('ai','Sebentar ya, lagi mikir…');
  try{
    const d=await api('asisten.chat',{pertanyaan,riwayat:riwayatChat.slice(-12)});
    menunggu.textContent=d.jawaban||'Maaf, saya belum bisa menjawab. Coba tanya lagi ya.';
    riwayatChat.push({dari:'user',teks:pertanyaan},{dari:'ai',teks:menunggu.textContent});
    riwayatChat=riwayatChat.slice(-12);
  }catch(err){ menunggu.textContent=err.message; }
  chatSedangKirim=false; $('btnKirimChat').disabled=false;
  $('kotakAsisten').classList.remove('tersembunyi');
  try{ $('chatInput').focus({preventScroll:true}); }catch(_){ $('chatInput').focus(); }
  $('chatIsi').scrollTop=$('chatIsi').scrollHeight;
};
document.querySelectorAll('[data-tutup]').forEach(b=>b.addEventListener('click',e=>{
  e.preventDefault(); e.stopPropagation();
  if(b.dataset.tutup==='kotakAsisten') tutupAsisten(e);
  else {
    $(b.dataset.tutup).classList.add('tersembunyi');
    if(b.dataset.tutup==='kotakPanduan') $('btnPanduan').setAttribute('aria-expanded','false');
  }
}));

if (pulihkanSesi()) {
  tampilAplikasi().catch(()=>{sesi=null;sessionStorage.removeItem(KUNCI_SESI);tampilLogin();});
}
