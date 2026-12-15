(() => {
  const home = document.getElementById('homePage');
  const intro = document.getElementById('folioIntro');
  const sheet = document.getElementById('retroMainWindow');
  const heading = document.getElementById('homeTitle');
  const cover = intro.querySelector('.folio-object');
  const canvas = intro.querySelector('canvas');
  const context = canvas.getContext('2d');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const tabs = home.querySelector('.folio-tabs');

  for (const card of sheet.querySelectorAll('.catalog-card')) {
    const link = document.createElement('a');
    link.href = card.getAttribute('href');
    link.target = card.target;
    link.rel = card.rel;
    link.textContent = card.querySelector('h2').textContent;
    tabs.append(link);
  }

  // Canvas coordinates are fixed to the upper eyelet on the outer face.
  // Morph a loop around the second eyelet into a loose tail toward the seam.
  function drawCord(progress) {
    if (!context) return;
    const mix = (tied, loose) => tied + (loose - tied) * progress;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = '#232220';
    context.lineWidth = 2.8;
    context.lineCap = 'round';
    context.shadowColor = '#0006';
    context.shadowBlur = 1.5;
    context.shadowOffsetY = 2;
    context.beginPath();
    context.moveTo(230, 43);
    context.bezierCurveTo(mix(230, 223), mix(112, 62), mix(263, 245), mix(210, 83),
      mix(264, 244), mix(264, 105));
    context.bezierCurveTo(mix(267, 244), mix(298, 122), mix(210, 223), mix(300, 128),
      mix(216, 224), mix(262, 147));
    context.bezierCurveTo(mix(220, 224), mix(210, 158), mix(255, 233), mix(110, 179),
      mix(252, 231), mix(48, 208));
    context.stroke();
  }

  let frame;
  let animations = [];
  function stopMotion() {
    cancelAnimationFrame(frame);
    for (const animation of animations) animation.cancel();
    animations = [];
  }

  function showIndex() {
    const shouldFocus = document.activeElement === intro && !home.hidden;
    home.dataset.folio = 'open';
    intro.hidden = true;
    sheet.inert = false;
    stopMotion();
    if (shouldFocus) heading.focus({preventScroll: true});
  }

  function showCover(focus = false) {
    stopMotion();
    home.dataset.folio = 'closed';
    sheet.inert = true;
    intro.hidden = false;
    drawCord(0);
    if (focus) {
      window.scrollTo(0, 0);
      intro.focus({preventScroll: true});
    }
  }

  // Both directions use the same poses and timing, measured from the closed cover.
  const duration = 3000;
  const cordDuration = 500;

  function turnFolder(opening) {
    const expected = opening ? 'closed' : 'open';
    if (home.dataset.folio !== expected) return;
    const finish = opening ? showIndex : () => showCover(!home.hidden);
    if (motion.matches || !cover.animate) {
      finish();
      return;
    }

    home.dataset.folio = opening ? 'turning' : 'closing';
    intro.hidden = false;
    sheet.inert = true;
    const start = performance.now();

    function animate(element, keyframes, length, offset) {
      const animation = element.animate(keyframes, {
        duration: length,
        delay: opening ? offset : duration - offset - length,
        direction: opening ? 'normal' : 'reverse',
        fill: 'both',
        easing: 'cubic-bezier(.35,0,.15,1)'
      });
      animations.push(animation);
    }

    function updateCord(now) {
      const elapsed = Math.min(now - start, duration);
      const time = opening ? elapsed : duration - elapsed;
      drawCord(Math.min(1, Math.max(0, time / cordDuration)));
      if (elapsed < duration) frame = requestAnimationFrame(updateCord);
      else finish();
    }
    drawCord(opening ? 0 : 1);
    frame = requestAnimationFrame(updateCord);
    animate(cover, [
      { transform: 'translate(-50%, -50%) rotate(0deg)' },
      { transform: 'translate(-50%, -50%) rotate(90deg)' }
    ], 820, 320);

    // In portrait coordinates the upper flap extends DOWN from its hinge
    // (+Y), so positive rotateX lifts its free edge toward the viewer (+Z).
    // The lower flap extends up (-Y) and needs the opposite rotation.
    function hinge(selector, degrees, offset) {
      const flap = cover.querySelector(selector);
      animate(flap, [
        {transform: 'rotateX(0deg)'},
        {transform: 'rotateX(' + degrees + 'deg)'}
      ], 850, offset);
      animate(flap.querySelector('.folio-outside'), [
        {filter: 'brightness(1)'},
        {filter: 'brightness(.76)', offset: .52},
        {filter: 'brightness(.94)'}
      ], 850, offset);
    }
    hinge('.folio-lower', -174, 1150);
    hinge('.folio-upper', 174, 1710);

    // Register the live page to the rotated cover's footprint. Keep it there
    // until BOTH lids have cleared it, then bring the open workspace forward.
    const page = sheet.getBoundingClientRect();
    const viewport = intro.getBoundingClientRect();
    const centerX = viewport.left + viewport.width / 2;
    const centerY = viewport.top + viewport.height * .48;
    const dx = centerX - (page.left + page.width / 2);
    const dy = centerY - (page.top + page.height / 2);
    const sx = cover.offsetHeight / page.width;
    const sy = cover.offsetWidth / page.height;
    const fitted = 'translate(' + dx + 'px,' + dy + 'px) scale(' + sx + ',' + sy + ')';
    // Separate opacity from the camera move: the page is already present
    // when the hinge starts. The paper block yields beneath the closed lids.
    animate(sheet, [{opacity: 0}, {opacity: 1}], 100, 1040);
    animate(cover.querySelector('.folio-paper-block'), [
      {opacity: 1}, {opacity: 0}
    ], 100, 1040);
    const zoomStart = 2570;
    animate(sheet, [{transform: fitted}, {transform: 'none'}], duration - zoomStart, zoomStart);
    // Move the physical hinges along with the page during the last camera move.
    // The cover's own rotation stays on transform; translate/scale act in screen space.
    const camera = intro.querySelector('.folio-camera');
    animate(camera, [
      {translate: '0px 0px', scale: '1 1'},
      {translate: -dx + 'px ' + -dy + 'px', scale: (1 / sx) + ' ' + (1 / sy)}
    ], duration - zoomStart, zoomStart);
    // Fade the overlay as a whole only after the hinge motion is complete.
    animate(intro, [{opacity: 1}, {opacity: 0}], 220, duration - 220);
  }

  intro.addEventListener('click', () => turnFolder(true));
  for (const button of sheet.querySelectorAll('[data-folio-close]')) {
    button.hidden = false;
    button.addEventListener('click', () => turnFolder(false));
  }
  motion.addEventListener('change', () => {
    if (!motion.matches) return;
    if (home.dataset.folio === 'turning') showIndex();
    if (home.dataset.folio === 'closing') showCover(!home.hidden);
  });
  window.addEventListener('hashchange', () => {
    if (home.hidden && home.dataset.folio === 'turning') showIndex();
    if (home.hidden && home.dataset.folio === 'closing') showCover();
    if (!home.hidden && home.dataset.folio === 'closed') intro.focus({preventScroll: true});
  });
  showCover();
})();
