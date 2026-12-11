const filterForm = document.getElementById('filter-settings');
const filterNote = document.getElementById('apply-status');
const filterFileInput = document.getElementById('file-import');
const filterFields = {
  ngwords: document.getElementById('opt-ngwords'),
  ngusers: document.getElementById('opt-ngusers'),
};
let filterImportTarget;

function filterLines(text) {
  return text.split('\n').map((line) => line.trim()).filter(Boolean);
}

for (const button of filterForm.querySelectorAll('.btn-import')) {
  button.addEventListener('click', () => {
    filterImportTarget = button.dataset.target;
    filterFileInput.click();
  });
}

filterFileInput.addEventListener('change', async () => {
  const file = filterFileInput.files[0];
  const field = filterFields[filterImportTarget];
  filterFileInput.value = '';
  if (!file || !field) return;
  try {
    const imported = filterLines(await file.text());
    field.value = Array.from(new Set([...filterLines(field.value), ...imported])).join('\n');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  } catch (error) {
    setNote(filterNote, 'Could not read the filter list. ' + error.message, true);
  }
});

for (const button of filterForm.querySelectorAll('.btn-export')) {
  button.addEventListener('click', () => {
    const file = new Blob([filterFields[button.dataset.target].value], { type: 'text/plain' });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = button.dataset.target + '.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

filterForm.dataset.appliedText = 'Filters saved';
wireSettingsForm(filterForm, filterNote, () => ({
  ngWords: filterLines(filterFields.ngwords.value),
  ngUsers: filterLines(filterFields.ngusers.value),
}), (settings) => {
  filterFields.ngwords.value = (settings.ngWords || []).join('\n');
  filterFields.ngusers.value = (settings.ngUsers || []).join('\n');
});
