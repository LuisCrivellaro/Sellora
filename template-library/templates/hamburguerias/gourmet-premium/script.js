document.documentElement.classList.add('js');

(function () {
  var topo = document.querySelector('.topo');
  var botao = document.querySelector('.menu-botao');
  var menu = document.getElementById('menu-principal');

  var marcarTopo = function () { if (topo) topo.classList.toggle('is-solido', !!(menu && menu.classList.contains('is-aberto'))); };
  marcarTopo();

  if (botao && menu) {
    var fechar = function () { menu.classList.remove('is-aberto'); botao.setAttribute('aria-expanded', 'false'); marcarTopo(); };
    botao.addEventListener('click', function () {
      var aberto = menu.classList.toggle('is-aberto');
      botao.setAttribute('aria-expanded', aberto ? 'true' : 'false');
      marcarTopo();
    });
    menu.addEventListener('click', function (event) { if (event.target.closest('a')) fechar(); });
    document.addEventListener('keydown', function (event) { if (event.key === 'Escape') fechar(); });
  }

  var alvos = document.querySelectorAll('.revelar');
  if (!('IntersectionObserver' in window)) {
    alvos.forEach(function (el) { el.classList.add('is-visivel'); });
    return;
  }
  var observador = new IntersectionObserver(function (entradas) {
    entradas.forEach(function (entrada) {
      if (entrada.isIntersecting) { entrada.target.classList.add('is-visivel'); observador.unobserve(entrada.target); }
    });
  }, { rootMargin: '0px 0px -10% 0px', threshold: 0.1 });
  alvos.forEach(function (el) { observador.observe(el); });
})();
