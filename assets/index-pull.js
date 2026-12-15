(() => {
  const files = document.querySelector('.index-stack nav');
  if (!files) return;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let pending = null;

  files.addEventListener('click', async event => {
    const link = event.target.closest('a.index-row');
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey || link.target || !link.getAttribute('href').startsWith('#') ||
        reduceMotion.matches || !Element.prototype.animate) return;
    event.preventDefault();
    if (pending) return;

    const tab = link.querySelector('.index-tab');
    const label = tab.getBoundingClientRect();
    const row = link.getBoundingClientRect();
    const sheet = document.createElement('div');
    sheet.className = 'index-curtain';
    sheet.setAttribute('aria-hidden', 'true');
    sheet.style.inset = '0';
    const tag = tab.cloneNode(true);
    Object.assign(tag.style, {top: -label.height + 2 + 'px', left: label.left - row.left + 'px',
      width: label.width + 'px', height: label.height + 'px', transform:'none'});
    sheet.append(tag);
    document.body.append(sheet);
    pending = sheet;
    const from = {
      top: label.bottom - 2 + 'px', left: row.left + 'px',
      right: document.documentElement.clientWidth - row.right + 'px',
      bottom: Math.max(0, innerHeight - Math.max(label.bottom + 2, row.bottom)) + 'px'
    };
    const startHash = location.hash;
    const stop = () => sheet.getAnimations().forEach(animation => animation.cancel());
    window.addEventListener('hashchange', stop);
    try {
      await sheet.animate([from,{top:'-2px',left:'-2px',right:'-2px',bottom:'-2px'}],
        {duration:310,easing:'cubic-bezier(.25,.78,.2,1)',fill:'forwards'}).finished;
      if (location.hash !== startHash) return;
      window.removeEventListener('hashchange', stop);
      location.hash = link.hash;
      await sheet.animate([{opacity:1},{opacity:0}],{duration:140,fill:'forwards'}).finished;
    } catch (error) {
      if (error.name !== 'AbortError') throw error;
    } finally {
      window.removeEventListener('hashchange', stop);
      sheet.remove();
      pending = null;
    }
  });
})();
