const chatForm = document.getElementById('chat-settings');
const chatNote = document.getElementById('apply-status');
const chatPreview = document.getElementById('preview-frame');
const chatLimit = document.getElementById('opt-max');
const chatLifetime = document.getElementById('opt-lifetime');
const sampleChatButton = document.getElementById('btn-sample-chat');
const chatPreviewHint = document.getElementById('chat-preview-hint');
// Live chat replaces the samples; they come back after this long without any.
const LIVE_QUIET_MS = 20000;
let lastLiveChat = 0;
const setChatPlaybackAvailable = createPreviewPlayback(
  document.getElementById('btn-pause-chat'), playAutoSample, 2000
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

function playAutoSample() {
  if (Date.now() - lastLiveChat < LIVE_QUIET_MS) return;
  chatPreviewHint.textContent = 'Sample messages play automatically.';
  addChatSample();
}

// Show real chat in the preview, so a template can be judged on live messages.
window.addEventListener('chatterbox-live', ({ detail }) => {
  const preview = chatPreview.contentWindow;
  if (!preview?.previewMessage) return;
  lastLiveChat = Date.now();
  chatPreviewHint.textContent = 'Showing your live chat.';
  if (detail.type === 'chat') preview.previewMessage(detail.message);
  else preview.previewEvent?.(detail.event);
});

function fitChatPreviewToTemplate() {
  const previewDocument = chatPreview.contentDocument;
  if (!previewDocument?.body || chatForm.closest('.tab-panel').hidden) return;

  const { documentElement, body, defaultView } = previewDocument;
  const list = body.querySelector('#cs-list, .cs-list');
  const candidates = [documentElement, body, list].filter((element) => {
    const height = element?.computedStyleMap?.().get('height');
    return height?.unit === 'px' && height.value > 0;
  });
  if (!candidates.length) return;

  // A viewport-relative height can also resolve to pixels. Check how the
  // template responds to a viewport change before choosing a fixed height.
  const heights = candidates.map((element) => element.getBoundingClientRect().height);
  chatPreview.style.height = `${chatPreview.clientHeight + 2}px`;
  const fixed = candidates.find((element, index) => element.getBoundingClientRect().height === heights[index]);
  chatPreview.style.removeProperty('height');
  if (!fixed) return;

  const style = fixed.computedStyleMap();
  const anchoredToBottom = style.get('top').toString() === 'auto' && style.get('bottom').toString() !== 'auto';
  const inset = anchoredToBottom ? parseFloat(defaultView.getComputedStyle(fixed).bottom) : fixed.offsetTop;
  chatPreview.style.height = `${fixed.offsetHeight + Math.max(0, inset)}px`;
}

function showChatTemplate() {
  if (chatForm.closest('.tab-panel').hidden) return;
  chatPreview.style.removeProperty('height');
  setChatPlaybackAvailable(false);
  sampleChatButton.disabled = true;
  chatPreview.src = '/templates/' + encodeURIComponent(chatTemplates.selectedId) + '/index.html?preview=1';
}

chatForm.addEventListener('input', updateChatPreview);
chatPreview.addEventListener('load', () => {
  fitChatPreviewToTemplate();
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
    chatPreview.style.removeProperty('height');
  }
});
