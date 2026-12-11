const statsForm = document.getElementById('stats-settings');
const statsPreview = document.getElementById('stats-preview-frame');
const statsPlatform = document.getElementById('opt-stats-platform');
const statsTotal = document.getElementById('opt-stats-total');
const statsTitle = document.getElementById('opt-stats-title');

wireSettingsForm(statsForm, document.getElementById('apply-status'), () => ({
  stats: { platform: statsPlatform.value, total: statsTotal.checked, title: statsTitle.checked },
}), (settings) => {
  const stats = settings.stats || {};
  statsPlatform.value = stats.platform || 'all';
  statsTotal.checked = Boolean(stats.total);
  statsTitle.checked = Boolean(stats.title);
});

// The preview is the real overlay, so it follows saved settings by itself. It
// only connects while this page is open, which also keeps viewer counts fresh.
watchPanel(statsForm, (visible) => {
  if (visible) statsPreview.src = '/overlay/stats/index.html?preview=1';
  else statsPreview.removeAttribute('src');
});
