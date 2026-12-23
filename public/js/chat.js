// Halaman chat: unggah/ambil foto, analisis di browser, tampilkan hasil.
(async () => {
  const { h, api, EMOTIONS, EMO, toast, dot, icon } = ES;
  const user = await ES.initShell('chat');
  if (!user) { location.href = '/login'; return; }

  const $ = (id) => document.getElementById(id);
  const els = {
    messages: $('messages'), form: $('composer'), text: $('textInput'), send: $('sendBtn'), pick: $('pickBtn'), cam: $('camBtn'),
    file: $('fileInput'), camFallback: $('camFallback'), preview: $('preview'), panel: $('chatPanel'), status: $('modelStatus'),
    modal: $('camModal'), video: $('camVideo'), snap: $('snapBtn'), closeCam: $('closeCamBtn'), quick: $('quick'),
    mode: $('modeSelect'), selectBtn: $('selectBtn'), selectBar: $('selectBar'), selCount: $('selCount'), alsoWrap: $('alsoWrap'),
    also: $('alsoAnalyses'), selAll: $('selAll'), selCancel: $('selCancel'), selDelete: $('selDelete'),
    delModal: $('delModal'), delText: $('delText'), delCancel: $('delCancel'), delConfirm: $('delConfirm'),
    searchToggle: $('searchToggle'), searchBar: $('searchBar'), searchInput: $('searchInput'), searchBtn: $('searchBtn'),
    searchClear: $('searchClear'), searchResults: $('searchResults'),
  };
  const PHOTO = '__PHOTO__';
  const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];
  const MAX_BYTES = 5 * 1024 * 1024;
  const BOX_COLORS = ['#3b82f6', '#f59e0b', '#10b981', '#ef4444', '#a855f7', '#06b6d4', '#ec4899', '#84cc16'];
  const state = { pending: null, pendingUrl: null, busy: false, savePhoto: false, oldest: null, hasMore: false, stream: null, selecting: false, selected: new Set() };

  els.pick.append(icon('image'));
  els.cam.append(icon('camera'));
  els.send.append(icon('send'));

  // ---------- Model & pengaturan ----------
  function setStatus(text, cls = '') { els.status.textContent = text; els.status.className = `status ${cls}`; }
  FaceDetect.init()
    .then(() => setStatus('Model siap', 'ok'))
    .catch((e) => { setStatus('Model gagal dimuat', 'err'); toast(e.message, 'err'); });
  api('/api/settings').then((s) => { state.savePhoto = !!s.save_photo; }).catch(() => {});

  // ---------- Render pesan ----------
  const scrollDown = () => { els.messages.scrollTop = els.messages.scrollHeight; };

  function textBubble(text) {
    return h('div', { class: 'bubble' }, String(text).split('\n').map((line) => h('p', null, line)));
  }

  function photoBubble(m, live) {
    const box = h('div', { class: 'bubble photo' });
    if (live) box.append(h('img', { src: live.url, alt: 'Foto yang dikirim' }));
    else if (m.analysis && m.analysis.hasPhoto) box.append(h('img', { src: `/api/chat/photo/${m.analysis.id}`, alt: 'Foto yang dikirim', loading: 'lazy' }));
    else box.append(h('p', null, 'Foto dikirim'));
    return box;
  }

  function drawBoxes(ctx, faces, W, H) {
    const base = Math.max(W, H);
    const lw = Math.max(2, Math.round(base / 300));
    const fs = Math.max(13, Math.round(base / 45));
    ctx.lineWidth = lw;
    ctx.font = `600 ${fs}px system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    faces.forEach((f, i) => {
      const c = BOX_COLORS[i % BOX_COLORS.length];
      const { x, y, w, h: bh } = f.box;
      ctx.strokeStyle = c;
      ctx.strokeRect(x, y, w, bh);
      const label = `Wajah ${f.index}: ${EMO[f.dominant].label}`;
      const tw = ctx.measureText(label).width + fs * 0.8;
      const th = fs * 1.5;
      const ty = y - th >= 0 ? y - th : y;
      const tx = Math.max(0, Math.min(x, W - tw));
      ctx.fillStyle = c;
      ctx.fillRect(tx, ty, tw, th);
      ctx.fillStyle = '#fff';
      ctx.fillText(label, tx + fs * 0.4, ty + th / 2);
    });
  }

  function downloadCanvas(canvas) {
    canvas.toBlob((blob) => {
      const url = URL.createObjectURL(blob);
      const a = h('a', { href: url, download: 'emotion-sense-hasil.png' });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }, 'image/png');
  }

  function buildPanels(a, live) {
    const resCanvas = document.createElement('canvas');
    const paint = (img) => {
      const W = img.naturalWidth || img.width;
      const H = img.naturalHeight || img.height;
      resCanvas.width = W;
      resCanvas.height = H;
      const ctx = resCanvas.getContext('2d');
      ctx.drawImage(img, 0, 0, W, H);
      drawBoxes(ctx, a.faces, W, H);
    };
    const origBox = h('div', { class: 'imgbox' });
    if (live) {
      origBox.append(h('img', { src: live.url, alt: 'Foto asli' }));
      paint(live.canvas);
    } else if (a.hasPhoto) {
      const img = new Image();
      img.onload = () => paint(img);
      img.alt = 'Foto asli';
      img.src = `/api/chat/photo/${a.id}`;
      origBox.append(img);
    } else {
      return h('div', { class: 'nophoto' }, 'Foto tidak disimpan di server (sesuai pengaturan privasi), jadi pratinjau tidak tersedia. Hasil analisis tetap tercatat.');
    }
    const download = h('a', { class: 'link', href: '#', onclick: (e) => { e.preventDefault(); downloadCanvas(resCanvas); } }, 'Unduh Hasil Ini');
    return h('div', { class: 'panels' },
      h('div', { class: 'panel' }, h('header', null, 'Foto Asli', h('span', { class: 'muted' }, 'Input')), origBox, h('footer', null, 'Foto sebelum diproses oleh model deteksi')),
      h('div', { class: 'panel' }, h('header', null, 'Hasil Deteksi & Emosi', h('span', { class: 'muted' }, 'Kotak + label')), h('div', { class: 'imgbox' }, resCanvas), h('footer', null, 'Ditandai kotak dan label emosi - ', download))
    );
  }

  // Kartu satu wajah: ringkasan emosi dominan di kiri, daftar 7 emosi (urut dari terbesar) di kanan.
  function faceBlock(f) {
    const b = f.box;
    const top = EMO[f.dominant];
    const rows = EMOTIONS.map((e) => ({ e, v: f.emotions[e.key] || 0 }))
      .sort((p, q) => q.v - p.v)
      .map(({ e, v }) => {
        const fill = h('i');
        fill.style.width = `${v > 0 ? Math.max(v, 1.5) : 0}%`;
        fill.style.background = e.color;
        return h('div', { class: `erow${e.key === f.dominant ? ' top' : ''}${v < 0.05 ? ' zero' : ''}` },
          h('span', { class: 'elabel' }, dot(e.color), e.label),
          h('span', { class: 'track' }, fill),
          h('span', { class: 'epct' }, `${v.toFixed(1)}%`));
      });
    return h('div', { class: 'face-block' },
      h('div', { class: 'face-top' },
        h('span', { class: 'badge' }, `Wajah #${f.index}`),
        h('span', { class: 'coords' }, `x ${b.x} · y ${b.y} · ${b.w}×${b.h}`)),
      h('div', { class: 'face-main' },
        h('div', { class: 'face-emoji', 'aria-hidden': 'true' }, top.emoji),
        h('div', { class: 'face-who' },
          h('strong', { class: 'face-name' }, top.label),
          h('span', { class: 'face-conf' }, `${f.confidence.toFixed(1)}% yakin`))),
      h('div', { class: 'bars' }, rows));
  }

  // Catatan ringkas: tiap wajah = penjelasan ekspresi, lalu komentar (miring, abu-abu) di baris bawahnya.
  // Data lama tanpa explain/quip tetap tampil.
  function noteCard(a) {
    const multi = a.faces.length > 1;
    const body = h('div', { class: 'note-body' });
    if (multi && a.summary) body.append(h('p', { class: 'summary' }, a.summary));
    a.faces.forEach((f) => {
      const c = f.comment || {};
      const explain = c.explain || [c.look, c.note].filter(Boolean).join(' ') || c.text || '';
      body.append(h('div', { class: `face-note${multi ? '' : ' solo'}` },
        multi ? h('span', { class: 'who', title: `Wajah ${f.index}` }, String(f.index)) : null,
        h('div', { class: 'txt' },
          explain ? h('span', { class: 'explain' }, explain) : null,
          c.quip ? h('span', { class: 'quip' }, c.quip) : null)));
    });
    return h('div', { class: 'note' },
      h('div', { class: 'note-head' }, h('span', null, 'Catatan'), h('span', null, 'Hiburan, hanya perkiraan')),
      body);
  }

  function resultCard(a, live) {
    const n = a.faces.length;
    const names = [...new Set(a.faces.map((f) => `${EMO[f.dominant].emoji} ${EMO[f.dominant].label}`))];
    return h('div', { class: 'result' },
      h('div', { class: 'banner' },
        h('div', null, h('strong', null, `Berhasil! Sistem mendeteksi sebanyak ${n} wajah pada gambar.`), h('small', null, 'Kotak penanda dan ekspresi wajah dianalisis ke dalam 7 kelas emosi.')),
        h('div', { class: 'banner-pills' }, h('span', { class: 'pill solid' }, `${n} Wajah`), h('span', { class: 'pill' }, `Ekspresi: ${names.join(', ')}`))),
      buildPanels(a, live),
      a.faces.map(faceBlock),
      noteCard(a));
  }

  // Pesan yang sudah punya id di database bisa dipilih untuk dihapus. Catatan lokal (sapaan, galat) tidak.
  function makeSelectable(el, m) {
    if (!m || !m.id || el.dataset.id) return;
    el.dataset.id = String(m.id);
    el.dataset.analysis = m.analysis && m.analysis.id ? String(m.analysis.id) : '';
    el.prepend(h('input', { type: 'checkbox', class: 'sel', 'aria-label': 'Pilih pesan ini' }));
  }

  function renderMessage(m, live) {
    const isUser = m.sender === 'user';
    let body;
    if (isUser && m.content === PHOTO) body = photoBubble(m, live);
    else if (!isUser && m.analysis && m.analysis.faces.length) body = h('div', { class: 'bubble wide' }, resultCard(m.analysis, live));
    else body = textBubble(m.content);
    const el = h('div', { class: `msg ${isUser ? 'user' : 'bot'}` }, body, h('span', { class: 'time' }, ES.fmtTime(m.createdAt)));
    makeSelectable(el, m);
    return el;
  }

  function typingBubble(label, onCancel) {
    const labelNode = document.createTextNode(` ${label}`);
    const bubble = h('div', { class: 'bubble' }, h('span', { class: 'dots' }, h('i'), h('i'), h('i')), labelNode);
    if (onCancel) bubble.append(h('button', { class: 'btn small cancel-ai', type: 'button', onclick: onCancel }, 'Batal'));
    const el = h('div', { class: 'msg bot' }, bubble);
    el.setLabel = (text) => { labelNode.nodeValue = ` ${text}`; };
    el.streamText = (piece) => {
      const dots = bubble.querySelector('.dots');
      if (dots) dots.remove();
      labelNode.nodeValue += piece;
      scrollDown();
    };
    return el;
  }

  const add = (node) => { els.messages.append(node); scrollDown(); };
  const botNote = (text) => renderMessage({ sender: 'bot', content: text, createdAt: ES.nowSql(), analysis: null });

  // ---------- Riwayat ----------
  const loadMoreBtn = h('button', { class: 'btn small load-more hidden', type: 'button', onclick: () => loadHistory(state.oldest) }, 'Muat pesan sebelumnya');
  els.messages.append(loadMoreBtn);

  async function loadHistory(before) {
    const r = await api(`/api/chat/history?limit=40${before ? `&before=${before}` : ''}`);
    const prevHeight = els.messages.scrollHeight;
    const frag = document.createDocumentFragment();
    r.messages.forEach((m) => frag.append(renderMessage(m)));
    els.messages.insertBefore(frag, loadMoreBtn.nextSibling);
    if (r.messages.length) state.oldest = r.messages[0].id;
    state.hasMore = r.hasMore;
    loadMoreBtn.classList.toggle('hidden', !r.hasMore);
    if (before) els.messages.scrollTop += els.messages.scrollHeight - prevHeight;
    else scrollDown();
    return r.messages.length;
  }

  try {
    const count = await loadHistory(null);
    if (!count) add(botNote(`Halo, ${user.username}. Kirim foto wajahmu (satu atau beberapa orang), nanti aku baca ekspresinya.`));
  } catch (e) { toast(e.message, 'err'); }

  // ---------- Pencarian riwayat ----------
  let searchQuery = '';
  let searchOldest = null;
  const searchMoreBtn = h('button', { class: 'btn small load-more', type: 'button' }, 'Muat hasil lain');
  searchMoreBtn.addEventListener('click', () => doSearch(searchQuery, searchOldest));

  function openSearch() {
    els.searchBar.classList.remove('hidden');
    els.searchToggle.setAttribute('aria-pressed', 'true');
    els.searchToggle.textContent = 'Tutup Cari';
    els.messages.classList.add('hidden');
    els.searchResults.classList.remove('hidden');
    els.searchInput.focus();
  }

  function closeSearch() {
    searchQuery = '';
    els.searchBar.classList.add('hidden');
    els.searchToggle.setAttribute('aria-pressed', 'false');
    els.searchToggle.textContent = 'Cari';
    els.searchResults.classList.add('hidden');
    els.messages.classList.remove('hidden');
  }

  async function doSearch(q, before) {
    q = String(q || '').trim();
    if (!q) { closeSearch(); return; }
    openSearch();
    searchQuery = q;
    if (!before) {
      els.searchResults.replaceChildren(h('p', { class: 'muted' }, 'Mencari...'));
      searchMoreBtn.remove();
    }
    try {
      const r = await api(`/api/chat/history?limit=40&q=${encodeURIComponent(q)}${before ? `&before=${before}` : ''}`);
      if (searchQuery !== q) return;
      const frag = document.createDocumentFragment();
      r.messages.forEach((m) => frag.append(renderMessage(m)));
      if (!before) {
        els.searchResults.replaceChildren(h('p', { class: 'muted' }, `Hasil untuk "${q}"`));
        if (!r.messages.length) els.searchResults.append(h('p', { class: 'muted' }, 'Tidak ada pesan yang cocok.'));
        els.searchResults.append(frag);
      } else {
        searchMoreBtn.remove();
        els.searchResults.append(frag);
      }
      searchOldest = r.messages.length ? r.messages[0].id : null;
      if (r.hasMore) els.searchResults.append(searchMoreBtn);
      els.searchResults.scrollTop = 0;
    } catch (e) { toast(e.message, 'err'); }
  }

  els.searchToggle.addEventListener('click', () => {
    if (els.searchBar.classList.contains('hidden')) openSearch();
    else closeSearch();
  });
  els.searchBtn.addEventListener('click', () => doSearch(els.searchInput.value));
  els.searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); doSearch(els.searchInput.value); }
  });
  els.searchClear.addEventListener('click', closeSearch);

  ['Halo', 'Bantuan'].forEach((label) => els.quick.append(h('button', { class: 'chip', type: 'button', onclick: () => sendText(label) }, label)));

  // ---------- Asisten AI (opsional, diatur di file .env server) ----------
  // Bila aktif, pertanyaan lanjutan tentang hasil pemindaian dijawab AI. Yang dikirim ke penyedia AI hanya teks
  // (hasil emosi dalam angka dan pertanyaan), foto tidak pernah dikirim.
  state.ai = false;
  try {
    const st = await api('/api/chat/ai-status', { noRedirect: true });
    if (st && st.enabled) {
      state.ai = true;
      const badge = $('aiBadge');
      badge.textContent = `AI: ${st.label}`;
      badge.title = `Pertanyaan dan hasil emosi (angka) dikirim ke ${st.label} (model ${st.model || 'bawaan'}). Foto tidak dikirim.`;
      badge.classList.remove('hidden');
      els.text.placeholder = 'Tanya soal hasilnya, mis. "bagaimana ekspresi wajah 1?"';
      ['Jelaskan hasil terakhir', 'Apa yang mungkin dirasakan?', 'Beri saran singkat'].forEach((label) =>
        els.quick.append(h('button', { class: 'chip ai', type: 'button', onclick: () => sendText(label) }, label)));
    }
  } catch { /* AI tidak aktif atau server lama: abaikan */ }

  // ---------- Pilih & hapus pesan (sebagian, bukan seluruh chat) ----------
  const selectable = () => [...els.messages.querySelectorAll('.msg[data-id]')];
  const pickedEls = () => selectable().filter((n) => state.selected.has(Number(n.dataset.id)));

  function updateSelectBar() {
    const picked = pickedEls();
    const anyAnalysis = picked.some((n) => n.dataset.analysis);
    els.selCount.textContent = `${picked.length} dipilih`;
    els.selDelete.disabled = picked.length === 0;
    els.alsoWrap.classList.toggle('hidden', !anyAnalysis);
    els.selAll.textContent = picked.length && picked.length === selectable().length ? 'Batalkan semua' : 'Pilih semua';
  }

  function setPicked(el, on) {
    const id = Number(el.dataset.id);
    if (on) state.selected.add(id); else state.selected.delete(id);
    el.classList.toggle('picked', on);
    const box = el.querySelector('.sel');
    if (box) box.checked = on;
  }

  function setSelecting(on) {
    state.selecting = on;
    state.selected.clear();
    selectable().forEach((n) => setPicked(n, false));
    els.also.checked = false;
    els.panel.classList.toggle('selecting', on);
    els.selectBar.classList.toggle('hidden', !on);
    els.selectBtn.setAttribute('aria-pressed', String(on));
    els.selectBtn.textContent = on ? 'Selesai' : 'Pilih pesan';
    updateSelectBar();
  }

  els.selectBtn.addEventListener('click', () => setSelecting(!state.selecting));
  els.selCancel.addEventListener('click', () => setSelecting(false));
  els.selAll.addEventListener('click', () => {
    const all = selectable();
    const everyPicked = all.length > 0 && all.every((n) => state.selected.has(Number(n.dataset.id)));
    all.forEach((n) => setPicked(n, !everyPicked));
    updateSelectBar();
  });

  // Klik di mana saja pada pesan (kecuali tautan/tombol) memilih atau melepas pilihan
  els.messages.addEventListener('click', (e) => {
    if (!state.selecting) return;
    const el = e.target.closest('.msg[data-id]');
    if (!el) return;
    if (e.target.closest('a, button')) return;
    if (e.target.classList && e.target.classList.contains('sel')) setPicked(el, e.target.checked);
    else setPicked(el, !state.selected.has(Number(el.dataset.id)));
    updateSelectBar();
  });

  function closeConfirm() { els.delModal.classList.add('hidden'); els.delConfirm.disabled = false; }

  function openConfirm() {
    const picked = pickedEls();
    if (!picked.length) return;
    const anyAnalysis = picked.some((n) => n.dataset.analysis);
    const also = anyAnalysis && els.also.checked;
    els.delText.textContent = `Hapus ${picked.length} pesan terpilih dari chat? Tindakan ini tidak bisa dibatalkan.` +
      (anyAnalysis ? (also
        ? ' Data analisis dan foto tersimpan yang terkait di Dashboard juga ikut terhapus, termasuk pesan pasangannya (foto dan hasilnya).'
        : ' Data analisisnya di Dashboard tidak ikut terhapus.') : '');
    els.delModal.classList.remove('hidden');
    els.delConfirm.focus();
  }

  async function confirmDelete() {
    const picked = pickedEls();
    if (!picked.length) { closeConfirm(); return; }
    const alsoAnalyses = picked.some((n) => n.dataset.analysis) && els.also.checked;
    els.delConfirm.disabled = true;
    try {
      const r = await api('/api/chat/messages', { method: 'DELETE', json: { ids: picked.map((n) => Number(n.dataset.id)), alsoAnalyses } });
      const gone = new Set(r.deletedIds);
      selectable().filter((n) => gone.has(Number(n.dataset.id))).forEach((n) => n.remove());
      closeConfirm();
      setSelecting(false);
      toast(`${r.deletedIds.length} pesan dihapus.`, 'ok');
      if (!els.messages.querySelector('.msg')) add(botNote('Chat sudah bersih. Kirim foto wajah kapan saja, satu orang atau banyak orang.'));
    } catch (e) {
      closeConfirm();
      toast(e.message, 'err');
    }
  }

  els.selDelete.addEventListener('click', openConfirm);
  els.delCancel.addEventListener('click', closeConfirm);
  els.delConfirm.addEventListener('click', confirmDelete);
  els.delModal.addEventListener('click', (e) => { if (e.target === els.delModal) closeConfirm(); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!els.delModal.classList.contains('hidden')) closeConfirm();
    else if (!els.searchBar.classList.contains('hidden')) closeSearch();
    else if (state.selecting) setSelecting(false);
  });

  // ---------- Mode deteksi (Ketat / Seimbang / Sensitif) ----------
  els.mode.value = FaceDetect.getMode();
  els.mode.addEventListener('change', () => {
    FaceDetect.setMode(els.mode.value);
    toast(`Mode deteksi: ${FaceDetect.MODES[FaceDetect.getMode()].label}. Berlaku untuk foto berikutnya.`, 'ok');
  });

  // ---------- Foto: pilih, validasi, pratinjau ----------
  function validateFile(file) {
    if (!ALLOWED.includes(file.type)) return 'Format foto harus JPG, PNG, atau WEBP.';
    if (file.size > MAX_BYTES) return 'Ukuran foto maksimal 5 MB.';
    if (file.size === 0) return 'File foto kosong.';
    return null;
  }

  function clearPending(revoke = true) {
    if (revoke && state.pendingUrl) URL.revokeObjectURL(state.pendingUrl);
    state.pending = null;
    state.pendingUrl = null;
    els.preview.replaceChildren();
  }

  function setPending(file) {
    const problem = validateFile(file);
    if (problem) { toast(problem, 'err'); return; }
    clearPending();
    state.pending = file;
    state.pendingUrl = URL.createObjectURL(file);
    els.preview.replaceChildren(h('div', { class: 'preview' },
      h('img', { src: state.pendingUrl, alt: 'Pratinjau foto' }),
      h('div', { class: 'info' }, h('b', null, file.name || 'foto'), h('span', { class: 'muted' }, `${(file.size / 1024).toFixed(0)} KB - siap dianalisis`)),
      h('button', { class: 'btn small', type: 'button', onclick: () => clearPending() }, 'Batal'),
      h('button', { class: 'btn small primary', type: 'button', onclick: sendPhoto }, 'Analisis')));
  }

  els.pick.addEventListener('click', () => els.file.click());
  els.file.addEventListener('change', () => { if (els.file.files[0]) setPending(els.file.files[0]); els.file.value = ''; });
  els.camFallback.addEventListener('change', () => { if (els.camFallback.files[0]) setPending(els.camFallback.files[0]); els.camFallback.value = ''; });

  els.panel.addEventListener('dragover', (e) => { e.preventDefault(); els.panel.classList.add('drag'); });
  els.panel.addEventListener('dragleave', (e) => { if (e.target === els.panel) els.panel.classList.remove('drag'); });
  els.panel.addEventListener('drop', (e) => {
    e.preventDefault();
    els.panel.classList.remove('drag');
    const f = [...e.dataTransfer.files][0];
    if (f) setPending(f);
  });
  document.addEventListener('paste', (e) => {
    const f = [...(e.clipboardData ? e.clipboardData.files : [])].find((x) => x.type.startsWith('image/'));
    if (f) setPending(f);
  });

  // ---------- Kamera: satu jepretan ----------
  function stopCamera() {
    if (state.stream) state.stream.getTracks().forEach((t) => t.stop());
    state.stream = null;
    els.video.srcObject = null;
    els.modal.classList.add('hidden');
  }

  els.cam.addEventListener('click', async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('Kamera tidak tersedia di browser ini. Pilih foto dari galeri.', 'err'); els.camFallback.click(); return; }
    try {
      state.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 } }, audio: false });
      els.video.srcObject = state.stream;
      els.modal.classList.remove('hidden');
    } catch {
      toast('Izin kamera ditolak atau kamera tidak ditemukan. Aktifkan izin kamera di browser, atau pilih foto dari galeri.', 'err');
      els.camFallback.click();
    }
  });
  els.closeCam.addEventListener('click', stopCamera);
  els.snap.addEventListener('click', () => {
    const v = els.video;
    if (!v.videoWidth) { toast('Kamera belum siap, coba lagi sebentar.', 'err'); return; }
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    stopCamera();
    c.toBlob((blob) => { if (blob) setPending(new File([blob], 'kamera.jpg', { type: 'image/jpeg' })); }, 'image/jpeg', 0.92);
  });

  // ---------- Kirim ----------
  function setBusy(b) {
    state.busy = b;
    [els.send, els.pick, els.cam, els.text, els.selectBtn, els.mode].forEach((el) => { el.disabled = b; });
  }

  async function sendPhoto() {
    const file = state.pending;
    if (!file || state.busy) return;
    const url = state.pendingUrl;
    clearPending(false);
    setBusy(true);
    const userEl = renderMessage({ sender: 'user', content: PHOTO, createdAt: ES.nowSql(), analysis: null }, { url });
    add(userEl);
    const typing = typingBubble('Sedang menganalisis...');
    add(typing);
    try {
      const det = await FaceDetect.analyze(file, {
        onProgress: ({ stage, done, total }) => typing.setLabel(stage === 'scan' ? `Memindai foto (${done + 1}/${total})...` : `Memeriksa wajah (${done + 1}/${total})...`),
      });
      const fd = new FormData();
      fd.append('result', JSON.stringify({ imageWidth: det.width, imageHeight: det.height, faces: det.faces }));
      if (state.savePhoto && det.faces.length) {
        const blob = await new Promise((resolve) => det.canvas.toBlob(resolve, 'image/jpeg', 0.9));
        if (blob) fd.append('photo', blob, 'foto.jpg');
      }
      const res = await api('/api/chat/analyze', { method: 'POST', form: fd });
      typing.remove();
      makeSelectable(userEl, res.userMessage);
      add(renderMessage(res.botMessage, { url, canvas: det.canvas }));
    } catch (e) {
      typing.remove();
      add(botNote(`Analisis gagal: ${e.message}`));
    } finally {
      setBusy(false);
      els.text.focus();
    }
  }

  async function sendText(text) {
    text = String(text || '').trim();
    if (!text || state.busy) return;
    setBusy(true);
    const userEl = renderMessage({ sender: 'user', content: text, createdAt: ES.nowSql(), analysis: null });
    add(userEl);
    const ctrl = new AbortController();
    let cancelled = false;
    const typing = typingBubble(state.ai ? 'AI sedang menyiapkan jawaban...' : 'Mengetik...',
      state.ai ? () => { cancelled = true; ctrl.abort(); } : null);
    add(typing);
    try {
      if (!state.ai) {
        const res = await api('/api/chat/text', { method: 'POST', json: { text } });
        typing.remove();
        makeSelectable(userEl, res.userMessage);
        add(renderMessage(res.botMessage));
        return;
      }
      const res = await fetch('/api/chat/text/stream', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
        body: JSON.stringify({ text }), signal: ctrl.signal,
      });
      if (res.status === 401) { location.href = '/login'; throw new Error('Sesi berakhir, silakan login lagi.'); }
      if (!res.ok) {
        let msg = `Permintaan gagal (${res.status}).`;
        try { const d = await res.json(); if (d && d.error) msg = d.error; } catch { /* abaikan */ }
        throw new Error(msg);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let donePayload = null;
      let streamError = '';
      const handlePart = (part) => {
        const line = part.split(/\r?\n/).find((l) => l.startsWith('data:'));
        if (!line) return;
        let ev;
        try { ev = JSON.parse(line.slice(5).trim()); } catch { return; }
        if (ev.type === 'token') typing.streamText(ev.text);
        else if (ev.type === 'done') donePayload = ev;
        else if (ev.type === 'error') streamError = ev.error || 'AI gagal menjawab.';
      };
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const parts = buf.split('\n\n');
        buf = parts.pop() || '';
        parts.forEach(handlePart);
      }
      buf += decoder.decode();
      if (buf.trim()) handlePart(buf);
      typing.remove();
      if (donePayload) {
        makeSelectable(userEl, donePayload.userMessage);
        add(renderMessage(donePayload.botMessage));
      } else if (streamError) {
        add(botNote(streamError));
      } else {
        add(botNote('Jawaban AI tidak lengkap. Coba lagi.'));
      }
    } catch (e) {
      typing.remove();
      if (cancelled || (e && e.name === 'AbortError')) {
        userEl.remove();
        toast('Jawaban AI dibatalkan.');
      } else {
        add(botNote(e.message));
      }
    } finally {
      setBusy(false);
      els.text.focus();
    }
  }

  els.form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (state.pending) { sendPhoto(); return; }
    const t = els.text.value;
    els.text.value = '';
    sendText(t);
  });
})();
