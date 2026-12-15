(() => {
  const machine = document.querySelector('.cabinet-machine');
  if (!machine) return;

  const drawers = [...machine.querySelectorAll('.cab-drawer')];
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let active = null;
  let requested = null;
  let progress = 0;
  let animation = 0;
  let previousTime = 0;

  function phase(start, end) {
    const t = Math.min(1, Math.max(0, (progress - start) / (end - start)));
    return t * t * (3 - 2 * t);
  }

  function render() {
    machine.style.setProperty('--slide', phase(.12, .73));
    machine.style.setProperty('--look', phase(.73, 1));
    if (active) active.querySelector('.cab-tray').inert = active !== requested || progress < .73;
  }

  function tick(time) {
    const elapsed = Math.min(64, time - previousTime);
    previousTime = time;
    if (active && active !== requested) {
      progress = reducedMotion.matches ? 0 : Math.max(0, progress - elapsed / 720);
      if (progress === 0) {
        active.removeAttribute('data-selected');
        active = null;
      }
    }
    if (!active && requested) {
      active = requested;
      active.setAttribute('data-selected', '');
      machine.style.setProperty('--below', drawers.length - 1 - drawers.indexOf(active));
    }
    if (active && active === requested) {
      progress = reducedMotion.matches ? 1 : Math.min(1, progress + elapsed / 1650);
    }
    render();
    animation = active !== requested || (active && progress < 1)
      ? requestAnimationFrame(tick) : 0;
  }

  function select(drawer) {
    requested = drawer;
    for (const item of drawers) {
      item.querySelector('.cab-front').setAttribute('aria-expanded', String(item === requested));
      if (item !== requested) item.querySelector('.cab-tray').inert = true;
    }
    if (!animation) {
      previousTime = performance.now();
      tick(previousTime);
    }
  }

  for (const drawer of drawers) {
    drawer.querySelector('.cab-front').addEventListener('click', () => {
      select(requested === drawer ? null : drawer);
    });
  }
  machine.addEventListener('keydown', event => {
    if (event.key === 'Escape' && requested) {
      requested.querySelector('.cab-front').focus({ preventScroll: true });
      select(null);
    }
  });
})();
