const alertForm = document.getElementById('alert-settings');
const alertNote = document.getElementById('save-note-alerts');
const alertPreview = document.getElementById('alert-preview-frame');
const testAlert = document.getElementById('btn-test-alert');
const alertsEnabled = document.getElementById('opt-alerts-enabled');
const alertDuration = document.getElementById('opt-alerts-duration');
const alertSound = document.getElementById('opt-alerts-sound');
const alertVolume = document.getElementById('opt-alerts-volume');
const alertVolumeLabel = document.getElementById('alert-volume-label');

const setAlertPlaybackAvailable = createPreviewPlayback(
  document.getElementById('btn-pause-alert'), () => playAlertSample(true), 2200
);
const alertSamples = [
  { platform: 'twitch', eventType: 'sub', author: 'NightOwl', data: {} },
  { platform: 'twitch', eventType: 'raid', author: 'RaidLeader', data: { raidFromChannel: 'RaidLeader', raidViewerCount: 42 } },
  { platform: 'youtube', eventType: 'membership', author: 'PixelPilot', data: {} },
  { platform: 'youtube', eventType: 'paidSticker', author: 'Maple', amount: '$5.00', data: {} },
];
let alertSampleIndex = 0;
let alertEditorReady = false;

function showAlertPreview(visible) {
  if (visible && alertEditorReady) {
    alertPreview.src = '/overlay/alerts/index.html?preview=1';
  } else if (!visible) {
    setAlertPlaybackAvailable(false);
    testAlert.disabled = true;
    alertPreview.removeAttribute('src');
  }
}

function readAlertSettings() {
  return {
    templateId: alertTemplates.selectedId,
    enabled: alertsEnabled.checked,
    duration: Math.round((alertDuration.valueAsNumber || 6) * 1000),
    sound: alertSound.checked,
    volume: alertVolume.valueAsNumber,
  };
}

function updateAlertPreview() {
  alertVolume.disabled = !alertSound.checked;
  alertVolumeLabel.value = Math.round(alertVolume.valueAsNumber * 100) + '%';
  testAlert.disabled = !alertsEnabled.checked || typeof alertPreview.contentWindow?.previewAlertEvent !== 'function';
  alertPreview.contentWindow?.applyPreviewConfig?.(readAlertSettings());
  setAlertPlaybackAvailable(!testAlert.disabled && !alertForm.closest('.tab-panel').hidden);
}

alertForm.addEventListener('input', updateAlertPreview);
alertPreview.addEventListener('load', updateAlertPreview);

function playAlertSample(silent) {
  const sample = alertSamples[alertSampleIndex % alertSamples.length];
  const accepted = alertPreview.contentWindow?.previewAlertEvent?.({
    ...sample, id: 'sample-alert-' + alertSampleIndex, timestamp: Date.now(),
  }, { silent });
  if (accepted) alertSampleIndex++;
}

testAlert.addEventListener('click', () => playAlertSample(false));

const alertTemplates = createTemplateControls({
  form: alertForm,
  editor: document.getElementById('alert-template-editor'),
  endpoint: '/api/alert-templates',
  section: 'alerts',
  defaultName: 'Default alerts',
  onChange: () => markAlertsChanged(),
  onPreview: updateAlertPreview,
});

const markAlertsChanged = wireSettingsForm(alertForm, alertNote, () => ({ alerts: readAlertSettings() }), async (settings) => {
  const alerts = settings.alerts || {};
  alertsEnabled.checked = alerts.enabled !== false;
  alertDuration.value = (alerts.duration ?? 6000) / 1000;
  alertSound.checked = alerts.sound !== false;
  alertVolume.value = alerts.volume ?? 0.5;
  await alertTemplates.load(alerts.templateId);
  updateAlertPreview();
  alertEditorReady = true;
  showAlertPreview(!alertForm.closest('.tab-panel').hidden);
});

watchPanel(alertForm, showAlertPreview);
