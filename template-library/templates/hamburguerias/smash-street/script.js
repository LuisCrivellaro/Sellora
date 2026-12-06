document.documentElement.classList.add('js');

(function () {
  var botao = document.querySelector('.menu-botao');
  var menu = document.getElementById('menu-principal');
  if (botao && menu) {
    var fechar = function () { menu.classList.remove('is-aberto'); botao.setAttribute('aria-expanded', 'false'); };
    botao.addEventListener('click', function () {
      var aberto = menu.classList.toggle('is-aberto');
      botao.setAttribute('aria-expanded', aberto ? 'true' : 'false');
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
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
  alvos.forEach(function (el) { observador.observe(el); });
})();
