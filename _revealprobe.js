/* Временный тест reveal + контрольный IntersectionObserver */
window.addEventListener('load', function () {
  var ctrl = [];
  var scrollEvents = 0;
  window.addEventListener('scroll', function () { scrollEvents++; }, { passive: true });

  var about = document.getElementById('about');
  var control = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      ctrl.push({ t: Math.round(performance.now()), isInt: e.isIntersecting, ratio: Math.round(e.intersectionRatio * 100) / 100 });
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
  control.observe(about);

  function snap() {
    return Array.prototype.map.call(document.querySelectorAll('.reveal'), function (el) {
      return {
        cls: el.className.replace(/\breveal\b/, '').replace(/\bis-in\b/, '').trim() || '(root)',
        inClass: el.classList.contains('is-in'),
        op: getComputedStyle(el).opacity
      };
    });
  }

  var out = { vh: window.innerHeight, steps: [] };

  setTimeout(function () {
    out.steps.push({ at: 'top', scrollY: Math.round(scrollY), items: snap() });
    var y = Math.round(about.getBoundingClientRect().top + scrollY - 30);
    window.scrollTo({ top: y, left: 0, behavior: 'instant' });

    setTimeout(function () {
      out.steps.push({ at: 'about', scrollY: Math.round(scrollY), items: snap() });
      out.controlEntries = ctrl;
      out.scrollEvents = scrollEvents;
      var r = about.getBoundingClientRect();
      out.aboutRect = Math.round(r.top) + '..' + Math.round(r.bottom);

      var pre = document.getElementById('probe') || document.createElement('pre');
      pre.id = 'probe';
      pre.textContent = JSON.stringify(out);
      document.body.appendChild(pre);
    }, 1000);
  }, 400);
});
