(() => {
  const home = document.getElementById('homePage');
  const intro = document.getElementById('folioIntro');
  const sheet = document.getElementById('retroMainWindow');
  const heading = document.getElementById('homeTitle');
  const cover = intro.querySelector('.folio-object');
  const camera = cover.parentElement;
  const stage = sheet.querySelector('.folio-stage');
  const paper = sheet.querySelector('.folio-sheet');
  const canvas = cover.querySelector('canvas');
  const context = canvas.getContext('2d');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const tabs = home.querySelector('.folio-tabs');

  for (const card of sheet.querySelectorAll('[data-folio-tab]')) {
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

  function fitCoverToPaper() {
    if (!stage.offsetWidth || !cover.offsetWidth) return;
    camera.style.setProperty('--cover-scale-x', stage.offsetWidth / cover.offsetHeight);
    camera.style.setProperty('--cover-scale-y', stage.offsetHeight / cover.offsetWidth);
  }

  const paperResize = new ResizeObserver(() => {
    if (home.dataset.folio === 'open') fitCoverToPaper();
  });
  paperResize.observe(stage);
  paperResize.observe(cover);

  function showIndex() {
    const shouldFocus = document.activeElement === intro && !home.hidden;
    home.dataset.folio = 'open';
    stage.append(camera);
    intro.hidden = true;
    sheet.inert = false;
    stopMotion();
    fitCoverToPaper();
    if (shouldFocus) heading.focus({preventScroll: true});
  }

  function showCover(focus = false) {
    stopMotion();
    home.dataset.folio = 'closed';
    sheet.inert = true;
    intro.hidden = false;
    intro.prepend(camera);
    drawCord(0);
    if (focus) {
      window.scrollTo(0, 0);
      intro.focus({preventScroll: true});
    }
  }

  // Both directions use the same poses and timing, measured from the closed cover.
  const turnStart = 320;
  const turnDuration = 820;
  const hingeDuration = 850;
  const rightHingeStart = 1710;
  const hingeEnd = rightHingeStart + hingeDuration;
  const duration = hingeEnd + 790;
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
    stage.append(camera);
    fitCoverToPaper();
    const start = performance.now();

    function animate(element, keyframes, length, offset, easing = 'cubic-bezier(.35,0,.15,1)') {
      const animation = element.animate(keyframes, {
        duration: length,
        delay: opening ? offset : duration - offset - length,
        direction: opening ? 'normal' : 'reverse',
        fill: 'both',
        easing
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
    ], turnDuration, turnStart);

    // In portrait coordinates the upper flap extends DOWN from its hinge
    // (+Y), so positive rotateX lifts its free edge toward the viewer (+Z).
    // The lower flap extends up (-Y) and needs the opposite rotation.
    function hinge(side, degrees, offset) {
      const flap = cover.querySelector('.folio-' + side);
      animate(flap, [
        {transform: 'rotateX(0deg)'},
        {transform: 'rotateX(' + degrees + 'deg)'}
      ], hingeDuration, offset);
      // Project the moving board onto the paper under a broad upper-left light.
      animate(cover.querySelector('.folio-shadow-' + side), [
        {transform: 'translate(0,0) scaleY(1)', filter: 'blur(1px)', opacity: 0},
        {transform: 'translate(5%, -4%) scaleY(.76)', filter: 'blur(5px)', opacity: .23, offset: .28},
        {transform: 'translate(9%, -8%) scaleY(.08)', filter: 'blur(12px)', opacity: .16, offset: .50},
        {transform: 'translate(3%, -3%) scaleY(-.94)', filter: 'blur(5px)', opacity: .09, offset: .85},
        {transform: 'translate(1%, -1%) scaleY(-1)', filter: 'blur(2px)', opacity: 0}
      ], hingeDuration, offset);
      animate(flap.querySelector('.folio-outside'), [
        {filter: 'brightness(1)'},
        {filter: 'brightness(.76)', offset: .52},
        {filter: 'brightness(.94)'}
      ], hingeDuration, offset);
    }
    hinge('lower', -174, 1150);
    hinge('upper', 174, rightHingeStart);
    animate(tabs, [{opacity: 0}, {opacity: 1}], 400, 2060);

    // Register the live page to the rotated cover's footprint. Keep it there
    // until BOTH lids have cleared it, then bring the open workspace forward.
    const spread = sheet.getBoundingClientRect();
    const page = paper.getBoundingClientRect();
    const viewport = intro.getBoundingClientRect();
    const centerX = viewport.left + viewport.width / 2;
    const centerY = viewport.top + viewport.height * .48;
    const scale = Math.min(cover.offsetHeight / page.width, cover.offsetWidth / page.height);
    const spreadX = spread.left + spread.width / 2;
    const spreadY = spread.top + spread.height / 2;
    const dx = centerX - spreadX - scale * (page.left + page.width / 2 - spreadX);
    const dy = centerY - spreadY - scale * (page.top + page.height / 2 - spreadY);
    // The open folder spans two paper widths. The longer right flap shifts
    // its midpoint 17% of a paper width to the right of the page center.
    const openScale = Math.min(scale, viewport.width * .79 / (2 * page.width));
    const openX = dx - .17 * page.width * openScale;
    const fitted = 'translate(' + dx + 'px,' + dy + 'px) rotate(0deg) scale(' + scale + ')';
    const tilted = 'translate(' + openX + 'px,' + dy + 'px) rotate(-6deg) scale(' + openScale + ')';
    // Separate opacity from the camera move: the page is already present
    // when the hinge starts. The paper block yields beneath the closed lids.
    animate(camera, [
      {transform: 'scale(' + (1 / scale) + ')'},
      {transform: 'scale(var(--cover-scale-x), var(--cover-scale-y))'}
    ], turnDuration, turnStart);
    animate(paper, [{opacity: 0}, {opacity: 1}], 100, 1040);
    animate(cover.querySelector('.folio-paper-block'), [
      {opacity: 1}, {opacity: 0}
    ], 100, 1040);
    // Hold the whole scene at -6 degrees until the right hinge has settled.
    animate(sheet, [
      {transform: fitted, offset: 0},
      {transform: fitted, offset: turnStart / duration, easing: 'cubic-bezier(.35,0,.25,1)'},
      {transform: tilted, offset: (turnStart + turnDuration) / duration},
      {transform: tilted, offset: hingeEnd / duration, easing: 'cubic-bezier(.42,0,.28,1)'},
      {transform: 'translate(0px,0px) rotate(0deg) scale(1)', offset: 1}
    ], duration, 0, 'linear');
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
