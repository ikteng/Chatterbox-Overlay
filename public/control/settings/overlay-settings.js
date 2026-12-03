const chatForm = document.getElementById('chat-settings');
const chatNote = document.getElementById('save-note');
const chatPreview = document.getElementById('preview-frame');
const chatGallery = document.getElementById('theme-gallery');
const templateFile = document.getElementById('template-file-input');
const chatMode = document.getElementById('opt-mode');
const chatPosition = document.getElementById('opt-name-layout');
const chatLimit = document.getElementById('opt-max');
const chatLifetime = document.getElementById('opt-lifetime');
const sampleChatButton = document.getElementById('btn-sample-chat');
const setChatPlaybackAvailable = createPreviewPlayback(
  document.getElementById('btn-pause-chat'), addChatSample, 2000
);
let templates = [];
let selectedTemplate = 'pill';
let savedTemplate = 'pill';
let chatSampleIndex = 0;
let templateRequestPending = false;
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
    templateId: selectedTemplate,
    max: chatLimit.valueAsNumber || 20,
    lifetime: (chatLifetime.valueAsNumber || 0) * 1000,
    nameOnTop: chatPosition.value === 'top',
    displayMode: chatMode.value,
  };
}

function updateChatPreview() {
  chatPosition.disabled = chatMode.value === 'scroll';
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
  chatPreview.src = '/templates/' + encodeURIComponent(selectedTemplate) + '/index.html?preview=1';
}

function renderChatTemplates() {
  renderThemeGallery(chatGallery, templates, selectedTemplate, (template) => {
    if (template.id === selectedTemplate || templateRequestPending) return;
    selectedTemplate = template.id;
    markChatChanged();
    renderChatTemplates();
    const selectedButton = chatGallery.querySelector('[aria-pressed="true"]');
    selectedButton?.focus();
    showChatTemplate();
  }, (template) => {
    const tools = document.createElement('div');
    tools.className = 'theme-card-tools';
    const reveal = templateTool('↗', 'Open folder for ' + template.name);
    reveal.addEventListener('click', () => runTemplateRequest(async () => {
      await requestJson('/api/templates/' + encodeURIComponent(template.id) + '/reveal', { method: 'POST' });
    }));
    tools.append(reveal);
    if (template.id !== selectedTemplate && template.id !== savedTemplate) {
      const remove = templateTool('×', 'Delete ' + template.name);
      remove.addEventListener('click', () => {
        if (templateRequestPending || !confirm('Delete template "' + template.name + '"?')) return;
        runTemplateRequest(async () => {
          await requestJson('/api/templates/' + encodeURIComponent(template.id), { method: 'DELETE' });
          await refreshChatTemplates();
        });
      });
      tools.append(remove);
    }
    return tools;
  });
}

function templateTool(text, label) {
  const tool = document.createElement('button');
  tool.type = 'button';
  tool.className = 'secondary';
  tool.textContent = text;
  tool.title = label;
  tool.setAttribute('aria-label', label);
  return tool;
}

async function refreshChatTemplates() {
  const styleOrder = new Map(builtInStyles.map((style, index) => [style.id, index]));
  const order = (id) => styleOrder.get(id) ?? builtInStyles.length;
  templates = (await requestJson('/api/templates')).map((template) => ({
    ...template,
    description: builtInStyles.find((style) => style.id === template.id)?.description,
  })).sort((a, b) => order(a.id) - order(b.id));
  if (!templates.some((template) => template.id === selectedTemplate)) {
    selectedTemplate = templates[0]?.id || 'pill';
  }
  renderChatTemplates();
}

async function runTemplateRequest(action) {
  if (templateRequestPending) return;
  templateRequestPending = true;
  try {
    await action();
  } catch (error) {
    setNote(chatNote, error.message, true);
  } finally {
    templateRequestPending = false;
  }
}

function importChatTemplate(file) {
  if (!file) return;
  runTemplateRequest(async () => {
    if (!file.name.toLowerCase().endsWith('.zip')) throw new Error('Choose a ZIP template.');
    const body = new FormData();
    body.append('file', file);
    const template = await requestJson('/api/templates', { method: 'POST', body });
    selectedTemplate = template.id;
    await refreshChatTemplates();
    showChatTemplate();
    markChatChanged();
    if (template.warning) setNote(chatNote, template.warning);
  });
}

document.getElementById('btn-import-template').addEventListener('click', () => templateFile.click());
templateFile.addEventListener('change', () => {
  importChatTemplate(templateFile.files[0]);
  templateFile.value = '';
});
chatGallery.addEventListener('dragover', (event) => {
  event.preventDefault();
  chatGallery.classList.add('drag-over');
});
chatGallery.addEventListener('dragleave', (event) => {
  if (!chatGallery.contains(event.relatedTarget)) chatGallery.classList.remove('drag-over');
});
chatGallery.addEventListener('drop', (event) => {
  event.preventDefault();
  chatGallery.classList.remove('drag-over');
  importChatTemplate(event.dataTransfer.files[0]);
});
chatForm.addEventListener('input', updateChatPreview);
chatPreview.addEventListener('load', () => {
  updateChatPreview();
  sampleChatButton.disabled = typeof chatPreview.contentWindow?.previewMessage !== 'function';
  setChatPlaybackAvailable(!sampleChatButton.disabled && !chatForm.closest('.tab-panel').hidden);
});
sampleChatButton.addEventListener('click', addChatSample);

chatForm.addEventListener('settings-saved', (event) => {
  savedTemplate = event.detail.overlay.templateId;
  renderChatTemplates();
});

const markChatChanged = wireSettingsForm(chatForm, chatNote, () => ({ overlay: readChatSettings() }), async (settings) => {
  const overlay = settings.overlay || {};
  selectedTemplate = savedTemplate = overlay.templateId || 'pill';
  chatMode.value = overlay.displayMode === 'scroll' ? 'scroll' : 'stacked';
  chatPosition.value = overlay.nameOnTop ? 'top' : 'inline';
  chatLimit.value = overlay.max ?? 20;
  chatLifetime.value = (overlay.lifetime ?? 0) / 1000;
  await refreshChatTemplates();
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
