/* =========================================================
   НОВОГОДНИЙ СЛОЙ (декоративный, необязательный)
   ---------------------------------------------------------
   Снег на canvas + золотая снежинка в первом экране + подпись
   в подвале. Работает только с 1 декабря по 15 января
   включительно (см. SEASON_FROM / SEASON_TO ниже).
   Полностью удаляется: убрать <link> на newyear.css,
   <script> на newyear.js и сами файлы.
   ========================================================= */
(function () {
  'use strict';

  /* ---------- сезонное окно ----------
     Слой живёт с 1 декабря по 15 января включительно по московскому
     времени (как и часы работы кафе — не по часам посетителя).
     16 января и позже скрипт выходит сразу: класс .ny не ставится,
     снег, снежинка и подпись не создаются, а правила из newyear.css
     остаются невостребованными. Руками ничего удалять не нужно.
     Чтобы слой был всегда, достаточно вернуть true в inSeason(). */
  var SEASON_FROM = { month: 12, day: 1 };
  var SEASON_TO = { month: 1, day: 15 };

  /* сегодняшняя дата в Москве; если Intl не умеет часовой пояс — по часам устройства */
  function cafeDate() {
    try {
      var parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Europe/Moscow', month: 'numeric', day: 'numeric'
      }).formatToParts(new Date());
      var map = {};
      parts.forEach(function (p) { map[p.type] = p.value; });
      var m = parseInt(map.month, 10);
      var d = parseInt(map.day, 10);
      if (isNaN(m) || isNaN(d)) throw new Error('unsupported');
      return { month: m, day: d };
    } catch (e) {
      var now = new Date();
      return { month: now.getMonth() + 1, day: now.getDate() };
    }
  }

  /* окно переходит через год: декабрь — с 1-го числа, январь — по 15-е */
  function inSeason(today) {
    if (today.month === SEASON_FROM.month) return today.day >= SEASON_FROM.day;
    if (today.month === SEASON_TO.month) return today.day <= SEASON_TO.day;
    return false;
  }

  if (!inSeason(cafeDate())) return;

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var FLAKE_SVG =
    '<svg viewBox="-50 -50 100 100" aria-hidden="true" focusable="false">' +
      '<path d="M0 -46V46M23 39.84L-23 -39.84M-23 39.84L23 -39.84"/>' +
      '<path d="M41.47 8.03L30 0L41.47 -8.03"/>' +
      '<path d="M13.78 39.93L15 25.98L27.69 31.9"/>' +
      '<path d="M-27.69 31.9L-15 25.98L-13.78 39.93"/>' +
      '<path d="M-41.47 -8.03L-30 0L-41.47 8.03"/>' +
      '<path d="M-13.78 -39.93L-15 -25.98L-27.69 -31.9"/>' +
      '<path d="M27.69 -31.9L15 -25.98L13.78 -39.93"/>' +
    '</svg>';

  document.documentElement.classList.add('ny');

  /* --- снежинка в первом экране --- */
  var hero = document.querySelector('.hero');
  if (hero) {
    var flake = document.createElement('div');
    flake.className = 'ny-flake';
    flake.setAttribute('aria-hidden', 'true');
    flake.innerHTML = FLAKE_SVG;
    hero.appendChild(flake);
  }

  /* --- подпись в подвале --- */
  var legal = document.querySelector('.footer__legal');
  if (legal) {
    var note = document.createElement('p');
    note.className = 'ny-note';
    note.innerHTML = FLAKE_SVG + '<span>С Новым годом!</span>';
    legal.appendChild(note);
  }

  /* --- снег --- */
  if (reduce) return;

  var canvas = document.createElement('canvas');
  canvas.className = 'ny-snow';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);

  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var W = 0, H = 0, dpr = 1;
  var flakes = [];
  var raf = null;
  var last = 0;

  function rand(min, max) { return min + Math.random() * (max - min); }

  function makeFlake(anywhere) {
    var r = rand(0.8, 2.4);
    return {
      x: rand(0, W),
      y: anywhere ? rand(0, H) : rand(-H * 0.25, -10),
      r: r,
      vy: r * rand(7, 13),          /* крупные падают быстрее */
      sway: rand(8, 26),
      phase: rand(0, Math.PI * 2),
      speed: rand(0.3, 0.75),
      alpha: rand(0.25, 0.75)
    };
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var target = Math.round(Math.min(110, Math.max(34, W / 15)));
    if (flakes.length > target) flakes.length = target;
    while (flakes.length < target) flakes.push(makeFlake(true));
  }

  function draw(t) {
    var dt = last ? Math.min((t - last) / 1000, 0.05) : 0.016;
    last = t;
    ctx.clearRect(0, 0, W, H);

    /* общий ветер: медленно меняется во времени */
    var wind = Math.sin(t / 5200) * 16 + 6;

    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      f.y += f.vy * dt;
      f.phase += f.speed * dt;
      f.x += (Math.sin(f.phase) * f.sway + wind) * dt;

      if (f.y - f.r > H + 6) {
        flakes[i] = makeFlake(false);
        continue;
      }
      if (f.x < -12) f.x = W + 10;
      if (f.x > W + 12) f.x = -10;

      /* тонкий контур: белая снежинка читается и на кремовых секциях,
         но не превращается в серое пятно */
      ctx.globalAlpha = f.alpha * 0.45;
      ctx.strokeStyle = '#5d1a2b';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r + 0.6, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = f.alpha;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    raf = requestAnimationFrame(draw);
  }

  function start() {
    if (raf) return;
    last = 0;
    raf = requestAnimationFrame(draw);
  }
  function stop() {
    if (!raf) return;
    cancelAnimationFrame(raf);
    raf = null;
  }

  resize();
  start();

  var resizeTimer;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      canvas.width = canvas.width; /* сброс буфера под новый размер */
      resize();
    }, 180);
  }, { passive: true });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stop(); else start();
  });
})();
