const statsForm = document.getElementById('stats-settings');
const statsPreview = document.getElementById('stats-preview-frame');
const statsPlatform = document.getElementById('opt-stats-platform');
const statsTotal = document.getElementById('opt-stats-total');
const statItems = [...statsForm.querySelectorAll('[data-stat-item]')];
const statsUrl = new URL('/overlay/stats/index.html', location.origin).href;

wireSettingsForm(statsForm, document.getElementById('apply-status'), () => ({
  stats: {
    platform: statsPlatform.value,
    total: statsTotal.checked,
    show: Object.fromEntries(statItems.map((box) => [box.dataset.statItem, box.checked])),
  },
}), (settings) => {
  const stats = settings.stats || {};
  statsPlatform.value = stats.platform || 'all';
  statsTotal.checked = Boolean(stats.total);
  for (const box of statItems) box.checked = Boolean((stats.show || {})[box.dataset.statItem]);
});

// Each item can also be its own OBS source: the same overlay with ?only=<item>.
for (const button of statsForm.querySelectorAll('.btn-copy-item')) {
  button.addEventListener('click', async () => {
    const url = statsUrl + '?only=' + button.dataset.only;
    try {
      await navigator.clipboard.writeText(url);
      button.textContent = 'Copied!';
    } catch {
      prompt('Copy this OBS URL:', url);
    }
    setTimeout(() => { button.textContent = 'Copy URL'; }, 2000);
  });
}

// The preview is the real overlay, so it follows saved settings by itself. It
// only connects while this page is open, which also keeps viewer counts fresh.
watchPanel(statsForm, (visible) => {
  if (visible) statsPreview.src = '/overlay/stats/index.html?preview=1';
  else statsPreview.removeAttribute('src');
});
