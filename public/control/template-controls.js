function createTemplateControls({ form, editor, endpoint, section, defaultName, onChange, onPreview }) {
  const gallery = editor.querySelector('.theme-gallery');
  const dropzone = editor.querySelector('.template-dropzone');
  const picker = editor.querySelector('input[type="file"]');
  const browse = dropzone.querySelector('button');
  const note = editor.querySelector('.template-import-note');
  const saveButton = form.querySelector('.btn-save');
  let templates = [];
  let selectedId = 'default';
  let savedId = 'default';
  let busy = false;

  function actionButton(text, label, action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.textContent = text;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', action);
    return button;
  }

  function render() {
    renderThemeGallery(gallery, templates, selectedId, (template) => {
      if (busy || template.id === selectedId) return;
      selectedId = template.id;
      onChange();
      render();
      gallery.querySelector('[aria-pressed="true"]')?.focus();
      onPreview();
    }, (template) => {
      if (template.id === 'default') return;
      const tools = document.createElement('div');
      tools.className = 'theme-card-tools';
      const url = endpoint + '/' + encodeURIComponent(template.id);
      const reveal = actionButton('Open folder', 'Open folder for ' + template.name,
        () => run(() => requestJson(url + '/reveal', { method: 'POST' })));
      const remove = actionButton('Delete', 'Delete ' + template.name,
        () => deleteTemplate(template, url));
      remove.classList.add('template-delete');
      tools.append(reveal, remove);
      return tools;
    });
  }

  async function refresh() {
    templates = await requestJson(endpoint);
    if (!templates.some((item) => item.id === selectedId)) selectedId = 'default';
    render();
  }

  async function run(action) {
    if (busy) return;
    busy = true;
    browse.disabled = true;
    try {
      await action();
    } catch (error) {
      setNote(note, error.message, true);
    } finally {
      busy = false;
      browse.disabled = false;
    }
  }

  function deleteTemplate(template, url) {
    if (busy) return;
    if (saveButton.disabled) {
      setNote(note, 'Wait for the settings to finish saving.');
      return;
    }
    const fallback = template.id === savedId ? ` OBS will switch to ${defaultName}.` : '';
    if (!confirm(`Delete "${template.name}"?` + fallback)) return;
    run(async () => {
      saveButton.disabled = true;
      try {
        const result = await requestJson(url, { method: 'DELETE' });
        savedId = result.templateId;
        const replacePreview = selectedId === template.id;
        if (replacePreview) selectedId = savedId;
        await refresh();
        if (replacePreview) onPreview();
        gallery.querySelector('[aria-pressed="true"]')?.focus();
        setNote(note, `Deleted "${template.name}".` + (result.switched ? ` OBS switched to ${defaultName}.` : ''));
      } finally {
        saveButton.disabled = false;
      }
    });
  }

  function importFiles(files) {
    if (!files.length || busy) return;
    if (browse.disabled) {
      setNote(note, 'Wait for the template list to load, then try again.');
      return;
    }
    run(async () => {
      let imported = 0;
      let latest;
      let failed = false;
      const issues = [];
      for (const [index, file] of files.entries()) {
        setNote(note, `Importing file ${index + 1} of ${files.length}…`);
        try {
          if (!/\.(zip|css)$/i.test(file.name)) throw new Error('Choose a ZIP or CSS file.');
          const body = new FormData();
          body.append('file', file);
          latest = await requestJson(endpoint, { method: 'POST', body });
          imported++;
          if (latest.warning) issues.push(`${file.name}: ${latest.warning}`);
        } catch (error) {
          failed = true;
          issues.push(`${file.name}: ${error.message}`);
        }
      }
      if (latest) {
        selectedId = latest.id;
        await refresh();
        onChange();
        onPreview();
      }
      const summary = imported === 1 ? 'Imported 1 template.' : `Imported ${imported} templates.`;
      setNote(note, [summary, ...issues].join(' '), failed);
    });
  }

  browse.addEventListener('click', () => picker.click());
  picker.addEventListener('input', (event) => event.stopPropagation());
  picker.addEventListener('change', () => {
    importFiles(Array.from(picker.files));
    picker.value = '';
  });
  for (const target of [dropzone, gallery]) {
    target.addEventListener('dragover', (event) => {
      if (!isTemplateFileDrag(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = browse.disabled ? 'none' : 'copy';
      dropzone.classList.toggle('drag-over', !browse.disabled);
    });
    target.addEventListener('dragleave', (event) => {
      if (!target.contains(event.relatedTarget)) dropzone.classList.remove('drag-over');
    });
    target.addEventListener('drop', (event) => {
      if (!isTemplateFileDrag(event)) return;
      event.preventDefault();
      dropzone.classList.remove('drag-over');
      importFiles(Array.from(event.dataTransfer.files));
    });
  }

  form.addEventListener('settings-saved', (event) => {
    savedId = event.detail[section].templateId;
    render();
  });

  return {
    get selectedId() { return selectedId; },
    async load(templateId) {
      selectedId = savedId = templateId || 'default';
      await refresh();
      browse.disabled = false;
    },
  };
}

function isTemplateFileDrag(event) {
  return event.dataTransfer?.types.includes('Files');
}

// Keep a missed file drop from navigating away from the control panel.
for (const type of ['dragover', 'drop']) {
  window.addEventListener(type, (event) => {
    if (!isTemplateFileDrag(event) || event.defaultPrevented) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'none';
  });
}
