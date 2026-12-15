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

  // The seam is y=100. The studs sit 34 units above and below it.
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
    context.moveTo(232, 78);
    context.bezierCurveTo(mix(229, 236), mix(94, 86), mix(218, 251), mix(113, 88),
      mix(217, 266), mix(132, 80));
    context.bezierCurveTo(mix(216, 281), mix(159, 71), mix(264, 293), mix(161, 66),
      mix(263, 310), mix(133, 73));
    context.bezierCurveTo(mix(262, 324), mix(116, 80), mix(253, 335), mix(94, 87),
      mix(249, 351), mix(78, 82));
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
    function hinge(side, wing, degrees, offset) {
      const flap = cover.querySelector('.folio-' + side);
      // Each lifted flap hands off to its matching clickable inside cover.
      animate(wing, [{opacity: 0}, {opacity: 1}], 220, duration - 220);
      animate(flap, [
        {transform: 'rotateX(0deg)'},
        {transform: 'rotateX(' + degrees + 'deg)'}
      ], 850, offset);
      // Project the moving board onto the paper under a broad upper-left light.
      animate(cover.querySelector('.folio-shadow-' + side), [
        {transform: 'translate(0,0) scaleY(1)', filter: 'blur(1px)', opacity: 0},
        {transform: 'translate(5%, -4%) scaleY(.76)', filter: 'blur(5px)', opacity: .23, offset: .28},
        {transform: 'translate(9%, -8%) scaleY(.08)', filter: 'blur(12px)', opacity: .16, offset: .50},
        {transform: 'translate(3%, -3%) scaleY(-.94)', filter: 'blur(5px)', opacity: .09, offset: .85},
        {transform: 'translate(1%, -1%) scaleY(-1)', filter: 'blur(2px)', opacity: 0}
      ], 850, offset);
      animate(flap.querySelector('.folio-outside'), [
        {filter: 'brightness(1)'},
        {filter: 'brightness(.76)', offset: .52},
        {filter: 'brightness(.94)'}
      ], 850, offset);
    }
    const leftWing = sheet.querySelector('.folio-left');
    const rightWing = sheet.querySelector('.folio-right');
    hinge('lower', leftWing, -174, 1150);
    hinge('upper', rightWing, 174, 1710);
    animate(tabs, [{opacity: 0}, {opacity: 1}], 400, 2060);

    // Register the live page to the rotated cover's footprint. Keep it there
    // until BOTH lids have cleared it, then bring the open workspace forward.
    const spread = sheet.getBoundingClientRect();
    const page = sheet.querySelector('.folio-sheet').getBoundingClientRect();
    const viewport = intro.getBoundingClientRect();
    const centerX = viewport.left + viewport.width / 2;
    const centerY = viewport.top + viewport.height * .48;
    const sx = cover.offsetHeight / page.width;
    const sy = cover.offsetWidth / page.height;
    const spreadX = spread.left + spread.width / 2;
    const spreadY = spread.top + spread.height / 2;
    const dx = centerX - spreadX - sx * (page.left + page.width / 2 - spreadX);
    const dy = centerY - spreadY - sy * (page.top + page.height / 2 - spreadY);
    const fitted = 'translate(' + dx + 'px,' + dy + 'px) scale(' + sx + ',' + sy + ')';
    // Separate opacity from the camera move: the page is already present
    // when the hinge starts. The paper block yields beneath the closed lids.
    animate(sheet, [{opacity: 0}, {opacity: 1}], 100, 1040);
    animate(cover.querySelector('.folio-paper-block'), [
      {opacity: 1}, {opacity: 0}
    ], 100, 1040);
    const zoomStart = 2570;
    animate(sheet, [{transform: fitted}, {transform: 'none'}], duration - zoomStart, zoomStart);
    // At full zoom the visible widths follow the index's responsive margins.
    for (const [side, wing] of [['lower', leftWing], ['upper', rightWing]]) {
      const flap = cover.querySelector('.folio-' + side);
      const widthRatio = wing.offsetWidth * sx / flap.offsetHeight;
      animate(flap, [{scale: '1 1'}, {scale: '1 ' + widthRatio}], duration - zoomStart, zoomStart);
    }
    // Move the physical hinges along with the page during the last camera move.
    // The cover's own rotation stays on transform; translate/scale act in screen space.
    const camera = intro.querySelector('.folio-camera');
    animate(camera, [
      {translate: '0px 0px', scale: '1 1'},
      {translate: (page.left + page.width / 2 - centerX) + 'px ' + (page.top + page.height / 2 - centerY) + 'px', scale: (1 / sx) + ' ' + (1 / sy)}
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
