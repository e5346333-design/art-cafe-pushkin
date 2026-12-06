/* Временный тест: скроллим к блоку «О кафе» и снимаем состояние картинок */
window.addEventListener('load', function () {
  setTimeout(function () {
    var about = document.getElementById('about');
    about.scrollIntoView();
    setTimeout(function () {
      var out = Array.prototype.map.call(document.images, function (im) {
        var r = im.getBoundingClientRect();
        var holder = im.closest('.reveal');
        return {
          src: im.getAttribute('src').slice(0, 30),
          complete: im.complete,
          natW: im.naturalWidth,
          visible: r.width > 0 && r.height > 0,
          top: Math.round(r.top),
          opacity: holder ? getComputedStyle(holder).opacity : 'none',
          holderClass: holder ? holder.className : '-'
        };
      });
      var reveals = Array.prototype.map.call(document.querySelectorAll('.reveal'), function (el) {
        return el.className.replace('reveal', '').trim() + ' => ' + getComputedStyle(el).opacity;
      });
      var pre = document.getElementById('probe') || document.createElement('pre');
      pre.id = 'probe';
      pre.textContent = JSON.stringify({ imgs: out, reveals: reveals, scrollY: window.scrollY }, null, 1);
      document.body.appendChild(pre);
    }, 1200);
  }, 700);
});
