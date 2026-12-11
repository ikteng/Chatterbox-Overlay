const alertForm = document.getElementById('alert-settings');
const alertNote = document.getElementById('save-note-alerts');
const alertPreview = document.getElementById('alert-preview-frame');
const testAlert = document.getElementById('btn-test-alert');
const alertsEnabled = document.getElementById('opt-alerts-enabled');
const alertDuration = document.getElementById('opt-alerts-duration');
const alertSound = document.getElementById('opt-alerts-sound');
const alertVolume = document.getElementById('opt-alerts-volume');
const alertVolumeLabel = document.getElementById('alert-volume-label');
const alertTypeBoxes = [...document.querySelectorAll('#alert-types [data-alert-types]')];
const chatMilestone = document.getElementById('opt-alerts-chat-milestone');
const viewerMilestone = document.getElementById('opt-alerts-viewer-milestone');
// Milestones are switched by their own numbers, so they always stay in `types`.
const milestoneTypes = ['chatMilestone', 'viewerMilestone'];

const setAlertPlaybackAvailable = createPreviewPlayback(
  document.getElementById('btn-pause-alert'), () => playAlertSample(true), 2200
);
const alertSamples = [
  { platform: 'twitch', eventType: 'sub', author: 'NightOwl', data: {} },
  { platform: 'twitch', eventType: 'raid', author: 'RaidLeader', data: { raidFromChannel: 'RaidLeader', raidViewerCount: 42 } },
  { platform: 'youtube', eventType: 'membership', author: 'PixelPilot', data: {} },
  { platform: 'youtube', eventType: 'paidSticker', author: 'Maple', amount: '$5.00', data: {} },
  { platform: 'youtube', eventType: 'superchat', author: 'Juniper', amount: '$10.00', message: 'Love the stream!', data: {} },
  { platform: 'twitch', eventType: 'cheer', author: 'BitBard', amount: '500 Bits', message: 'Cheer500 GG!', data: {} },
  { platform: 'twitch', eventType: 'firstChatter', author: 'NewFace', message: 'hi! first time here', data: {} },
  { platform: '', eventType: 'chatMilestone', author: '', data: { count: 1000 } },
  { platform: '', eventType: 'viewerMilestone', author: '', data: { count: 250 } },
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
    types: alertTypeBoxes.filter(box => box.checked).flatMap(box => box.dataset.alertTypes.split(',')).concat(milestoneTypes),
    chatMilestone: Math.max(0, Math.round(chatMilestone.valueAsNumber || 0)),
    viewerMilestone: Math.max(0, Math.round(viewerMilestone.valueAsNumber || 0)),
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
  // Only cycle through samples of the alert types that are switched on.
  const settings = readAlertSettings();
  const samples = alertSamples.filter(sample => settings.types.includes(sample.eventType)
    && (!milestoneTypes.includes(sample.eventType) || settings[sample.eventType] > 0));
  if (!samples.length) return;
  const sample = samples[alertSampleIndex % samples.length];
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
  for (const box of alertTypeBoxes) {
    box.checked = !Array.isArray(alerts.types) || box.dataset.alertTypes.split(',').some(type => alerts.types.includes(type));
  }
  chatMilestone.value = alerts.chatMilestone ?? 0;
  viewerMilestone.value = alerts.viewerMilestone ?? 0;
  await alertTemplates.load(alerts.templateId);
  updateAlertPreview();
  alertEditorReady = true;
  showAlertPreview(!alertForm.closest('.tab-panel').hidden);
});

watchPanel(alertForm, showAlertPreview);
