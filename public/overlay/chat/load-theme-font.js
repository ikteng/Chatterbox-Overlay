// Optional web fonts for themes that declare one in their manifest.
(async () => {
  if (new URLSearchParams(location.search).get('fonts') !== '1') return;
  try {
    const res = await fetch('manifest.json');
    const manifest = await res.json();
    if (manifest && manifest.font) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = `https://fonts.googleapis.com/css2?family=${manifest.font}&display=swap`;
      document.head.appendChild(link);
    }
  } catch {
    // no font declared / manifest unreachable — fall back to style.css's own font-family stack
  }
})();
