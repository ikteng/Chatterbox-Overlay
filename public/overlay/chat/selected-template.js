const templateFrame = document.querySelector('iframe');
let shownTemplate;

function showSelectedTemplate(templateId) {
  const id = templateId || 'default';
  if (shownTemplate === id) return;
  shownTemplate = id;
  templateFrame.src = '/templates/' + encodeURIComponent(id) + '/index.html' + location.search;
}

connectReconnectingWs((data) => {
  if (data.type === 'settings') {
    showSelectedTemplate(data.overlay?.templateId);
  }
}, 2000, { path: '/ws?view=template' });
