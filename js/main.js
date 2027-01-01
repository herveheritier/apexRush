/* APEX RUSH — démarrage */
(function () {
  'use strict';
  const AR = window.AR;
  const byId = (id) => document.getElementById(id);

  function fail(message) {
    const loader = byId('loader'); if (loader) loader.classList.add('done');
    const fatal = byId('fatal'); if (fatal) fatal.classList.remove('hidden');
    const txt = byId('fatal-text'); if (txt) txt.textContent = message;
  }

  try {
    if (!window.WebGL2RenderingContext) throw new Error("Ce navigateur ne fournit pas WebGL2. Utilisez une version récente de Chrome, Edge, Firefox ou Safari.");
    const track = new AR.Track();
    const canvas = byId('gl');
    const renderer = new AR.Renderer(canvas, track);
    const input = new AR.Input();
    const audio = new AR.AudioEngine();
    const ui = new AR.UI(track);
    ui.showScreen('menu');
    const game = new AR.Game({ renderer, track, input, audio, ui });
    // Exposé pour le débogage et les tests automatisés (aucune dépendance externe)
    window.__apex = { game, renderer, track, input, audio, ui };

    window.addEventListener('resize', () => { game.resize(); });
    window.addEventListener('orientationchange', () => { setTimeout(() => game.resize(), 120); });
    // Pause automatique si l'onglet perd le focus pendant une course.
    // On ne suspend pas le contexte audio nous-mêmes : certains navigateurs intégrés
    // refusent ensuite de le relancer sans nouvelle interaction.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (game.state === 'racing' || game.state === 'countdown') game.pauseGame();
      } else if (game._audioTried) {
        try { audio.kick(); } catch (err) { /* ignore */ }
      }
    });

    game.resize();
    const loader = byId('loader'); if (loader) loader.classList.add('done');
    game.start();
  } catch (err) {
    console.error(err);
    fail((err && err.message) ? err.message : String(err));
  }
})();
