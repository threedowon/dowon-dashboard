(() => {
  const files = document.querySelector('.index-stack nav');
  if (!files) return;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const fullPage = {top:'-2px', left:'-2px', right:'-2px', bottom:'-2px'};
  let current = null;

  function clear(sheet) {
    if (!sheet) return;
    for (const animation of sheet.getAnimations()) animation.cancel();
    sheet.remove();
    if (current === sheet) current = null;
  }

  // Measure the live tab each time. The user may have resized or rotated the screen.
  function paperAt(link) {
    clear(current);
    const tab = link.querySelector('.index-tab');
    const label = tab.getBoundingClientRect();
    const row = link.getBoundingClientRect();
    const sheet = document.createElement('div');
    sheet.className = 'index-curtain';
    sheet.setAttribute('aria-hidden', 'true');
    sheet.style.inset = '0';
    document.body.append(sheet);
    const tag = tab.cloneNode(true);
    Object.assign(tag.style, {top: -label.height + 2 - sheet.clientTop + 'px', left: label.left - row.left - sheet.clientLeft + 'px',
      width: label.width + 'px', height: label.height + 'px', transform:'none'});
    sheet.append(tag);
    current = sheet;
    const slot = {
      top: label.bottom - 2 + 'px', left: row.left + 'px',
      right: document.documentElement.clientWidth - row.right + 'px',
      bottom: Math.max(0, innerHeight - Math.max(label.bottom + 2, row.bottom)) + 'px'
    };
    return {sheet, slot};
  }

  files.addEventListener('click', async event => {
    const link = event.target.closest('a.index-row');
    if (document.documentElement.dataset.homeGraphic === 'pixel' || !link || link.hash === '#memo' || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey || link.target || !link.getAttribute('href').startsWith('#') ||
        reduceMotion.matches || !Element.prototype.animate) return;
    event.preventDefault();
    const {sheet, slot} = paperAt(link);
    const startHash = location.hash;
    try {
      await sheet.animate([slot,fullPage], {duration:310,easing:'cubic-bezier(.25,.78,.2,1)',fill:'forwards'}).finished;
      if (location.hash !== startHash || sheet !== current) return;
      sheet.dataset.destination = link.hash;
      location.hash = link.hash;
      await sheet.animate([{opacity:1},{opacity:0}],{duration:140,fill:'forwards'}).finished;
    } catch (error) {
      if (error.name !== 'AbortError') throw error;
    } finally {
      clear(sheet);
    }
  });

  // The dashboard router has already laid out the home screen when this handler runs.
  window.addEventListener('hashchange', async event => {
    const destination = new URL(event.newURL).hash;
    if (destination !== location.hash || current?.dataset.destination === destination) return;
    clear(current);
    if (document.documentElement.dataset.homeGraphic === 'pixel' || (destination && destination !== '#home') || reduceMotion.matches || !Element.prototype.animate) return;
    const previous = new URL(event.oldURL).hash.split('/')[0];
    if (previous === '#memo') return;
    const link = [...files.querySelectorAll('a.index-row[href^="#"]')].find(item => item.hash === previous);
    if (!link || !link.getClientRects().length) return;

    link.focus({preventScroll:true});
    const rect = link.getBoundingClientRect();
    if (rect.top < 0 || rect.bottom > innerHeight) link.scrollIntoView({block:'center',behavior:'instant'});
    link.classList.add('is-refiling');
    const {sheet, slot} = paperAt(link);
    sheet.classList.add('index-curtain-return');
    try {
      await sheet.animate([fullPage,slot], {duration:370,easing:'cubic-bezier(.4,.04,.23,1)',fill:'forwards'}).finished;
    } catch (error) {
      if (error.name !== 'AbortError') throw error;
    } finally {
      clear(sheet);
      link.classList.remove('is-refiling');
    }
  });
  window.addEventListener('pagehide', () => clear(current));
})();
