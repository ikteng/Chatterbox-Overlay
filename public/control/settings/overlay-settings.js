const chatForm = document.getElementById('chat-settings');
const chatNote = document.getElementById('save-note');
const chatPreview = document.getElementById('preview-frame');
const chatLimit = document.getElementById('opt-max');
const chatLifetime = document.getElementById('opt-lifetime');
const sampleChatButton = document.getElementById('btn-sample-chat');
const setChatPlaybackAvailable = createPreviewPlayback(
  document.getElementById('btn-pause-chat'), addChatSample, 2000
);
let chatSampleIndex = 0;
let chatEditorReady = false;

const chatSamples = [
  { platform: 'twitch', author: 'night_owl', message: 'Hey chat! How’s everyone doing?', color: '#c6a6ff' },
  { platform: 'youtube', author: 'PixelPilot', message: 'Hello from YouTube!', isMember: true },
  { platform: 'twitch', author: 'Nova', message: 'That was close! 😂', isModerator: true, color: '#78e5b4' },
  { platform: 'youtube', author: 'Maple', message: 'Great stream!', isPaid: true, amount: '$5.00', paidColors: { background: '#00e5ff', text: '#161623' } },
  { platform: 'twitch', author: 'astrocat', message: 'This is the perfect game to put on after a long day. Glad I caught the stream!', color: '#ffad9c' },
  { platform: 'youtube', author: 'Sora', message: 'こんばんは！', isFirstTime: true },
];

function readChatSettings() {
  return {
    templateId: chatTemplates.selectedId,
    max: chatLimit.valueAsNumber || 20,
    lifetime: (chatLifetime.valueAsNumber || 0) * 1000,
  };
}

function updateChatPreview() {
  chatPreview.contentWindow?.applyPreviewConfig?.(readChatSettings());
}

function addChatSample() {
  const sample = chatSamples[chatSampleIndex++ % chatSamples.length];
  chatPreview.contentWindow?.previewMessage?.({ ...sample, id: 'sample-chat-' + chatSampleIndex });
}

function showChatTemplate() {
  if (chatForm.closest('.tab-panel').hidden) return;
  setChatPlaybackAvailable(false);
  sampleChatButton.disabled = true;
  chatPreview.src = '/templates/' + encodeURIComponent(chatTemplates.selectedId) + '/index.html?preview=1';
}

chatForm.addEventListener('input', updateChatPreview);
chatPreview.addEventListener('load', () => {
  updateChatPreview();
  sampleChatButton.disabled = typeof chatPreview.contentWindow?.previewMessage !== 'function';
  setChatPlaybackAvailable(!sampleChatButton.disabled && !chatForm.closest('.tab-panel').hidden);
});
sampleChatButton.addEventListener('click', addChatSample);

const chatTemplates = createTemplateControls({
  form: chatForm,
  editor: document.getElementById('chat-template-editor'),
  endpoint: '/api/templates',
  section: 'overlay',
  defaultName: 'Default chat',
  onChange: () => markChatChanged(),
  onPreview: showChatTemplate,
});
const markChatChanged = wireSettingsForm(chatForm, chatNote, () => ({ overlay: readChatSettings() }), async (settings) => {
  const overlay = settings.overlay || {};
  chatLimit.value = overlay.max ?? 20;
  chatLifetime.value = (overlay.lifetime ?? 0) / 1000;
  await chatTemplates.load(overlay.templateId);
  chatEditorReady = true;
  showChatTemplate();
  updateChatPreview();
});

watchPanel(chatForm, (visible) => {
  if (visible && chatEditorReady) showChatTemplate();
  if (!visible) {
    setChatPlaybackAvailable(false);
    sampleChatButton.disabled = true;
    chatPreview.removeAttribute('src');
  }
});
