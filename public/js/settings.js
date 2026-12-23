(async () => {
  const { api, toast, h } = ES;
  const user = await ES.initShell('settings');
  if (!user) { location.href = '/login'; return; }
  const $ = (id) => document.getElementById(id);

  try {
    const s = await api('/api/settings');
    $('savePhoto').checked = s.save_photo;
  } catch (e) { toast(e.message, 'err'); }

  $('savePhoto').addEventListener('change', async (e) => {
    const want = e.target.checked;
    try {
      await api('/api/settings', { method: 'PUT', json: { save_photo: want } });
      toast(want ? 'Foto berikutnya akan disimpan di server.' : 'Foto tidak lagi disimpan, hanya hasil analisis.', 'ok');
    } catch (err) {
      e.target.checked = !want;
      toast(err.message, 'err');
    }
  });

  $('pwForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('pwMsg');
    msg.className = 'form-error';
    msg.textContent = '';
    const current = $('curPw').value;
    const next = $('newPw').value;
    if (next.length < 8) { msg.textContent = 'Password baru minimal 8 karakter.'; return; }
    try {
      await api('/api/settings/password', { method: 'PUT', json: { current, next } });
      $('pwForm').reset();
      msg.className = 'form-ok';
      msg.textContent = 'Password berhasil diubah.';
    } catch (err) { msg.textContent = err.message; }
  });

  $('wipe').addEventListener('click', async () => {
    if (!confirm('Hapus SEMUA riwayat analisis, chat, dan foto milikmu? Tindakan ini tidak bisa dibatalkan.')) return;
    try {
      await api('/api/settings/data', { method: 'DELETE' });
      toast('Semua datamu sudah dihapus.', 'ok');
    } catch (err) { toast(err.message, 'err'); }
  });

  // ---------- Pengaturan AI / Ollama ----------
  async function loadAI() {
    try {
      const r = await api('/api/settings/ai');
      $('aiStatus').textContent = `${r.status.enabled ? 'Aktif' : 'Nonaktif'} — ${r.status.label || r.status.provider} (model: ${r.status.model || '-'})`;
      $('ollamaModel').value = r.config.ollama.model;
      $('ollamaUrl').value = r.config.ollama.baseUrl;
      $('aiTimeout').value = r.config.timeoutMs;
      const list = $('ollamaModelList');
      list.replaceChildren();
      (r.ollamaModels || []).forEach((m) => list.append(h('option', { value: m })));
      $('modelListMsg').textContent = r.ollamaError
        ? `Model Ollama tidak bisa dicek: ${r.ollamaError}`
        : (r.ollamaModels.length
          ? `Model tersedia: ${r.ollamaModels.join(', ')}`
          : 'Belum ada model terpasang. Jalankan "ollama pull llama3.2" di komputer ini.');
    } catch (err) {
      $('aiStatus').textContent = err.message;
    }
  }

  $('aiTest').addEventListener('click', () => loadAI());
  $('aiSave').addEventListener('click', async () => {
    const msg = $('aiMsg');
    msg.className = 'form-error';
    msg.textContent = '';
    try {
      await api('/api/settings/ai', {
        method: 'PUT',
        json: {
          ollamaModel: $('ollamaModel').value,
          ollamaUrl: $('ollamaUrl').value,
          timeoutMs: $('aiTimeout').value,
        },
      });
      toast('Pengaturan AI disimpan.', 'ok');
      await loadAI();
    } catch (err) { msg.textContent = err.message; }
  });
  await loadAI();
})();
