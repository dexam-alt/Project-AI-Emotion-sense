(async () => {
  const { h, api, EMOTIONS, EMO, dot } = ES;
  const user = await ES.initShell('dashboard');
  if (!user) { location.href = '/login'; return; }
  const $ = (id) => document.getElementById(id);
  const state = { page: 1, emotion: '', days: 7, charts: {}, dist: null, trend: null };

  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  function statCard(label, valueNode) {
    return h('div', { class: 'stat glass' }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, valueNode));
  }

  async function loadSummary() {
    const s = await api('/api/dashboard/summary');
    const top = s.topEmotion ? h('span', { class: 'emo-cell' }, dot(EMO[s.topEmotion].color), EMO[s.topEmotion].label) : '-';
    $('summary').replaceChildren(
      statCard('Total analisis', String(s.total)),
      statCard('Emosi paling sering', top),
      statCard('Rata-rata confidence', `${s.avgConfidence.toFixed(1)}%`),
      statCard('Analisis hari ini', String(s.today)));
  }

  function chartDefaults() {
    Chart.defaults.color = css('--muted');
    Chart.defaults.borderColor = 'rgba(127,127,127,.2)';
    Chart.defaults.font.family = css('--font');
  }

  function drawDonut() {
    const counts = state.dist;
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    $('donutEmpty').classList.toggle('hidden', total > 0);
    $('donut').parentElement.classList.toggle('hidden', total === 0);
    if (state.charts.donut) state.charts.donut.destroy();
    if (!total) return;
    chartDefaults();
    state.charts.donut = new Chart($('donut'), {
      type: 'doughnut',
      data: { labels: EMOTIONS.map((e) => e.label), datasets: [{ data: EMOTIONS.map((e) => counts[e.key]), backgroundColor: EMOTIONS.map((e) => e.color), borderWidth: 0 }] },
      options: { maintainAspectRatio: false, cutout: '62%', plugins: { legend: { position: 'bottom' } } },
    });
  }

  function drawTrend() {
    const t = state.trend;
    if (state.charts.trend) state.charts.trend.destroy();
    chartDefaults();
    const labels = t.labels.map((d) => d.slice(5).replace('-', '/'));
    state.charts.trend = new Chart($('trend'), {
      type: 'line',
      data: { labels, datasets: EMOTIONS.map((e) => ({ label: e.label, data: t.series[e.key], borderColor: e.color, backgroundColor: e.color, tension: 0.3, pointRadius: t.days === 7 ? 3 : 1.5, borderWidth: 2 })) },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } }, plugins: { legend: { position: 'bottom' } } },
    });
  }

  async function loadCharts() {
    state.dist = (await api('/api/dashboard/distribution')).counts;
    state.trend = await api(`/api/dashboard/trend?days=${state.days}`);
    drawDonut();
    drawTrend();
  }

  document.querySelectorAll('#range button').forEach((btn) => btn.addEventListener('click', async () => {
    document.querySelectorAll('#range button').forEach((b) => b.classList.toggle('on', b === btn));
    state.days = Number(btn.dataset.days);
    state.trend = await api(`/api/dashboard/trend?days=${state.days}`);
    drawTrend();
  }));
  document.addEventListener('es-theme', () => { if (state.dist) { drawDonut(); drawTrend(); } });

  // ----- Riwayat -----
  const filter = $('filter');
  filter.append(h('option', { value: '' }, 'Semua emosi'), ...EMOTIONS.map((e) => h('option', { value: e.key }, e.label)));
  filter.addEventListener('change', () => { state.emotion = filter.value; state.page = 1; loadHistory(); });
  $('prev').addEventListener('click', () => { state.page -= 1; loadHistory(); });
  $('next').addEventListener('click', () => { state.page += 1; loadHistory(); });

  function row(it) {
    const thumb = it.hasPhoto
      ? h('img', { class: 'thumb', src: `/api/chat/photo/${it.id}`, alt: 'Foto analisis', loading: 'lazy' })
      : h('div', { class: 'thumb empty' }, 'Tidak disimpan');
    const del = h('button', { class: 'btn small danger', type: 'button', onclick: async () => {
      if (!confirm('Hapus analisis ini? Pesan chat terkait ikut terhapus.')) return;
      try {
        await api(`/api/dashboard/history/${it.id}`, { method: 'DELETE' });
        ES.toast('Analisis dihapus.', 'ok');
        await Promise.all([loadHistory(), loadSummary(), loadCharts()]);
      } catch (e) { ES.toast(e.message, 'err'); }
    } }, 'Hapus');
    const joke = h('td', { class: 'joke', title: it.joke }, it.joke.length > 140 ? `${it.joke.slice(0, 140)}...` : it.joke);
    return h('tr', null,
      h('td', null, thumb),
      h('td', null, ES.fmtDateTime(it.createdAt)),
      h('td', null, h('span', { class: 'emo-cell' }, dot(EMO[it.emotion].color), EMO[it.emotion].label, it.faceCount > 1 ? ` (${it.faceCount} wajah)` : '')),
      h('td', null, `${it.confidence.toFixed(1)}%`),
      joke,
      h('td', null, del));
  }

  async function loadHistory() {
    const r = await api(`/api/dashboard/history?page=${state.page}${state.emotion ? `&emotion=${state.emotion}` : ''}`);
    if (state.page > r.pages) { state.page = r.pages; return loadHistory(); }
    $('rows').replaceChildren(...r.items.map(row));
    $('rowsEmpty').classList.toggle('hidden', r.items.length > 0);
    $('pageInfo').textContent = `Halaman ${r.page} dari ${r.pages} (${r.total} data)`;
    $('prev').disabled = r.page <= 1;
    $('next').disabled = r.page >= r.pages;
    return null;
  }

  // ----- Admin -----
  async function loadAdmin() {
    const r = await api('/api/dashboard/admin');
    const s = r.stats;
    const topKey = Object.entries(s.distribution).sort((a, b) => b[1] - a[1])[0];
    const panel = $('adminPanel');
    panel.classList.remove('hidden');
    panel.replaceChildren(
      h('h2', { class: 'page-title' }, 'Panel admin'),
      h('div', { class: 'cards' },
        statCard('Jumlah pengguna', String(s.users)),
        statCard('Total analisis (global)', String(s.analyses)),
        statCard('Rata-rata confidence', `${s.avgConfidence.toFixed(1)}%`),
        statCard('Analisis hari ini', String(s.today)),
        statCard('Emosi terbanyak', topKey && topKey[1] > 0 ? h('span', { class: 'emo-cell' }, dot(EMO[topKey[0]].color), EMO[topKey[0]].label) : '-')),
      h('section', { class: 'section glass' },
        h('div', { class: 'section-head' }, h('h2', null, 'Daftar pengguna')),
        h('div', { class: 'table-wrap' }, h('table', null,
          h('thead', null, h('tr', null, ['ID', 'Username', 'Email', 'Role', 'Bergabung', 'Analisis'].map((t) => h('th', null, t)))),
          h('tbody', null, r.users.map((u) => h('tr', null,
            h('td', null, String(u.id)), h('td', null, u.username), h('td', null, u.email), h('td', null, u.role),
            h('td', null, ES.fmtDateTime(u.created_at)), h('td', null, String(u.analyses)))))))));
  }

  try {
    await Promise.all([loadSummary(), loadCharts(), loadHistory()]);
    if (user.role === 'admin') await loadAdmin();
  } catch (e) { ES.toast(e.message, 'err'); }
})();
