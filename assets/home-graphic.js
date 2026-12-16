(() => {
  const key = 'workspace.homeGraphic';
  const root = document.documentElement;
  const apply = value => {
    const graphic = value === 'pixel' ? 'pixel' : 'card';
    root.dataset.homeGraphic = graphic;
    const radio = document.querySelector('.home-graphic-picker input[value="' + graphic + '"]');
    if (radio) radio.checked = true;
  };

  let saved;
  try { saved = localStorage.getItem(key); } catch {}
  apply(saved);
  document.addEventListener('DOMContentLoaded', () => {
    apply(root.dataset.homeGraphic);
    document.querySelector('.home-graphic-picker').addEventListener('change', event => {
      const value = event.target.value;
      apply(value);
      try { localStorage.setItem(key, value); } catch {}
    });
  });
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) apply(event.newValue);
  });
})();
