const pages = new Map(Array.from(document.querySelectorAll('.tab-panel'), panel => [panel.dataset.tab, panel]));
const navLinks = Array.from(document.querySelectorAll('.tab-btn[data-tab]'));
const menuButton = document.getElementById('menu-button');
const sidebar = document.getElementById('sidebar');
const pageLabel = document.getElementById('page-label');

function setMenuOpen(open) {
  sidebar.classList.toggle('open', open);
  menuButton.setAttribute('aria-expanded', String(open));
}

function showPage() {
  const hash = location.hash.slice(1);
  const page = pages.has(hash) ? hash : 'overview';
  pages.forEach((panel, key) => {
    const hidden = key !== page;
    if (panel.hidden === hidden) return;
    panel.hidden = hidden;
    panel.dispatchEvent(new Event('panel-visibility'));
  });
  for (const link of navLinks) {
    if (link.dataset.tab === page) {
      link.setAttribute('aria-current', 'page');
      pageLabel.textContent = link.textContent.trim();
    } else {
      link.removeAttribute('aria-current');
    }
  }
  setMenuOpen(false);
  if (hash === 'obs') {
    document.getElementById('obs').focus();
  } else {
    window.scrollTo(0, 0);
  }
}

menuButton.addEventListener('click', () => setMenuOpen(!sidebar.classList.contains('open')));
sidebar.addEventListener('click', (event) => {
  if (event.target.closest('a')) setMenuOpen(false);
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && sidebar.classList.contains('open')) {
    setMenuOpen(false);
    menuButton.focus();
  }
});
window.addEventListener('hashchange', showPage);
showPage();
