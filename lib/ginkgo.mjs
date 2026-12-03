export function initGinkgo() {
  const invite = document.getElementById('ginkgo-invite');
  const preference = document.getElementById('ginkgo-visits');
  const visitsToggle = document.getElementById('ginkgo-visits-toggle');
  const preview = document.getElementById('ginkgo-show-now');
  const perches = [...document.querySelectorAll('.ginkgo-perch')];
  const portrait = 'data:image/png;base64,' + document.getElementById('ginkgo-portrait').textContent.trim();
  const artwork = [portrait, ...JSON.parse(document.getElementById('ginkgo-artwork').textContent)];
  // Keep screen-edge visits outside the plot canvas and its exported images.
  for (const edge of ['top', 'right', 'bottom', 'left']) {
    for (const position of [20, 50, 80]) {
      const perch = document.createElement('div');
      perch.className = 'ginkgo-perch ginkgo-screen-perch';
      perch.dataset.edge = edge;
      perch.style.setProperty('--ginkgo-position', `${position}%`);
      perch.setAttribute('aria-hidden', 'true');
      perch.innerHTML = '<span><img class="ginkgo-portrait" alt="" draggable="false"></span>';
      document.body.append(perch);
      perches.push(perch);
    }
  }
  for (const image of document.querySelectorAll('.ginkgo-portrait')) image.src = portrait;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const preferenceKey = 'ginkgoplot.ginkgo-visits';
  let enabled = true;
  let visitTimer;
  let hideTimer;
  let active = null;
  let lastPerch = null;
  let lastArtwork = null;
  let lastInteraction = -Infinity;
  try {
    enabled = localStorage.getItem(preferenceKey) !== 'off';
  } catch {}
  function reflectPreference() {
    preference.checked = enabled;
    visitsToggle.setAttribute('aria-checked', String(enabled));
    visitsToggle.title = `Turn ${enabled ? 'off' : 'on'} automatic Ginkgo visits`;
    invite.classList.toggle('is-muted', !enabled);
  }
  reflectPreference();

  function tuckAway() {
    clearTimeout(hideTimer);
    active?.classList.remove('is-peeking');
    active = null;
  }

  function schedule(delay = 55000 + Math.random() * 40000) {
    clearTimeout(visitTimer);
    if (enabled && !reducedMotion.matches && !document.hidden) {
      visitTimer = setTimeout(() => visit(), delay);
    }
  }

  function visit(requested = false) {
    if (document.hidden || (!requested && (!enabled || reducedMotion.matches))) return false;
    const busy = document.querySelector('dialog[open], .is-moving, .is-drop-target')
      || [...document.querySelectorAll('.dropdown')].some(menu => !menu.hidden)
      || performance.now() - lastInteraction < 1800;
    if (!requested && busy) {
      schedule(8000);
      return false;
    }
    tuckAway();
    const headerBottom = document.querySelector('.topbar').getBoundingClientRect().bottom;
    const visiblePerches = perches.filter(perch => {
      if (perch.dataset.edge === 'top') perch.style.top = `${Math.max(0, headerBottom) + 8}px`;
      const box = perch.getBoundingClientRect();
      return box.width > 0 && box.height > 0 && box.top >= Math.max(0, headerBottom)
        && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth;
    });
    if (!visiblePerches.length) {
      schedule();
      return false;
    }
    const choices = visiblePerches.length > 1 ? visiblePerches.filter(perch => perch !== lastPerch) : visiblePerches;
    active = choices[Math.floor(Math.random() * choices.length)];
    lastPerch = active;
    const images = artwork.filter(source => source !== lastArtwork);
    lastArtwork = images[Math.floor(Math.random() * images.length)] || portrait;
    active.querySelector('img').src = lastArtwork;
    active.classList.add('is-peeking');
    hideTimer = setTimeout(tuckAway, 6500);
    schedule();
    return true;
  }

  function setEnabled(value) {
    enabled = value;
    reflectPreference();
    try {
      localStorage.setItem(preferenceKey, enabled ? 'on' : 'off');
    } catch {}
    tuckAway();
    schedule(enabled ? 1800 : undefined);
  }
  invite.addEventListener('click', () => visit(true));
  visitsToggle.addEventListener('click', () => setEnabled(!enabled));
  preview.addEventListener('click', () => visit(true));
  preference.addEventListener('change', () => setEnabled(preference.checked));
  function interaction(event) {
    if (invite.contains(event.target) || preview.contains(event.target)) return;
    lastInteraction = performance.now();
    tuckAway();
  }
  document.addEventListener('pointerdown', interaction, { capture: true, passive: true });
  document.addEventListener('keydown', interaction, { capture: true });
  document.addEventListener('wheel', interaction, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    tuckAway();
    schedule();
  });
  window.addEventListener('resize', tuckAway);
  reducedMotion.addEventListener('change', () => {
    tuckAway();
    schedule();
  });
  schedule(5000);
}
