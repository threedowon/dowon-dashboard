(() => {
  const key = 'workspace.homeGraphic';
  const root = document.documentElement;
  const tool = document.currentScript.dataset.tool;
  if (tool) {
    root.dataset.cardTool = tool;
    if (window.top === window.self) root.dataset.cardStandalone = '';
  }
  // Both presentations use the same destinations and the same live desktop controls.
  function populateDesktop() {
    const catalog = document.getElementById('pixelCatalog');
    const icons = document.createDocumentFragment();
    for (const file of document.querySelectorAll('.index-stack a.index-row')) {
      const link = file.cloneNode(false);
      link.className = 'catalog-card object-card';
      link.removeAttribute('style');
      const symbol = document.createElement('div');
      symbol.className = 'catalog-symbol';
      const image = file.querySelector('.home-pixel-icon').cloneNode();
      image.removeAttribute('class');
      symbol.append(image);
      const caption = document.createElement('div');
      caption.className = 'catalog-card-head';
      const title = document.createElement('h2');
      title.textContent = file.querySelector('.index-tab > span').textContent;
      caption.append(title);
      link.append(symbol, caption);
      icons.append(link);
    }
    catalog.prepend(icons);
  }

  let displayed;
  const noteOpen = {card:false, pixel:true};
  function arrangeDesktop(graphic) {
    if (graphic === displayed) return;
    const pixel = graphic === 'pixel';
    const byId = id => document.getElementById(id);
    const card = byId('cardHome'), footer = card.querySelector('.index-tools');
    const accessories = byId('pixelAccessories'), statusBar = byId('pixelStatusBar');
    const computer = byId('retroComputer'), note = byId('retroNote'), status = byId('retroHomeStatus');
    if (displayed) noteOpen[displayed] = !note.hidden;
    displayed = graphic;
    byId('homePage').setAttribute('aria-labelledby', pixel ? 'pixelHomeTitle' : 'homeTitle');
    byId('retroMainWindow').hidden = false;
    byId('homePage').classList.remove('retro-maximized');
    document.querySelectorAll('[data-retro-action="maximize"]').forEach(el => el.setAttribute('aria-pressed','false'));
    byId('retroStartMenu').hidden = true;
    byId('retroStart').setAttribute('aria-expanded','false');
    computer.classList.toggle('retro-desktop-icon', pixel);
    computer.querySelector('span').textContent = pixel ? 'My Computer' : 'GitHub sync';
    computer.title = pixel ? 'Open Workspace · Double-click to sync with GitHub' : 'Sync with GitHub or sign in';
    note.classList.toggle('retro-window', pixel);
    note.classList.toggle('retro-note', pixel);
    note.querySelector('header').classList.toggle('retro-titlebar', pixel);
    note.querySelector('button').classList.toggle('retro-control', pixel);
    note.querySelector('button').setAttribute('aria-label','Close Quick Note');
    note.querySelector('button').textContent = pixel ? '×' : 'Close note';
    note.hidden = !noteOpen[graphic];
    if (pixel) {
      accessories.prepend(computer, note);
      statusBar.append(status, byId('dashboardSession'));
    } else {
      footer.prepend(status);
      footer.append(byId('dashboardSession'), computer);
      card.append(note);
    }
    const ready = byId('pixelCatalog').querySelectorAll('a').length + ' tools ready';
    if (!status.textContent || status.textContent === ready) status.textContent = pixel ? ready : '';
  }

  const apply = value => {
    const graphic = value === 'pixel' ? 'pixel' : 'card';
    root.dataset.homeGraphic = graphic;
    const radio = document.querySelector('.home-graphic-picker input[value="' + graphic + '"]');
    if (radio) {
      radio.checked = true;
      arrangeDesktop(graphic);
    }
  };

  let saved;
  try { saved = localStorage.getItem(key); } catch {}
  apply(saved);
  function addFileTabs(section, title, href) {
    const tabs = document.createElement('nav');
    tabs.className = 'card-page-tabs';
    tabs.setAttribute('aria-label', '파일 탐색');
    const home = document.createElement('a');
    home.href = href;
    home.textContent = 'Home';
    if (section.dataset.screen === 'memo') home.className = 'memo-home';
    const current = document.createElement('span');
    current.setAttribute('aria-current','page');
    current.textContent = title;
    tabs.append(home, current);
    section.append(tabs);
  }

  function initialize() {
    if (tool) {
      if (window.top === window.self) {
        const hardware = tool === 'hardware';
        addFileTabs(document.body, hardware ? 'Hardware Sheet' : 'Signal Tester', hardware ? '../#home' : '../../#home');
      }
      return;
    }
    populateDesktop();
    apply(root.dataset.homeGraphic);
    // Reuse the index labels for the file tabs, including the tester's separate window.
    for (const file of document.querySelectorAll('.index-stack a.index-row')) {
      const screen = file.dataset.toolScreen || file.hash.slice(1);
      const section = document.getElementById(screen + 'Page');
      if (section) addFileTabs(section, file.querySelector('.index-tab > span').textContent, '#home');
    }
    document.querySelector('.home-graphic-picker').addEventListener('change', event => {
      const value = event.target.value;
      apply(value);
      try { localStorage.setItem(key, value); } catch {}
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize);
  else initialize();
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) apply(event.newValue);
  });
})();
