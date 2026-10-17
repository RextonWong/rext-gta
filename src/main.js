import { Game } from './game.js';
import { loadCharacters } from './entities/character.js';

const container = document.getElementById('game');
const menu = document.getElementById('menu');
const playBtn = document.getElementById('play-btn');
const loading = document.getElementById('loading');
const hudEl = document.getElementById('hud');
const consoleEl = document.getElementById('cheat-console');
const consoleInput = document.getElementById('cheat-input');

playBtn.disabled = true;
let game;

// let the "building the city" text paint before the heavy generation work
setTimeout(boot, 50);

async function boot() {
  loading.textContent = 'Loading characters…';
  try {
    await loadCharacters((msg) => { loading.textContent = msg + '…'; });
  } catch (e) {
    console.warn('Character models failed to load, using procedural bodies instead.', e);
  }
  loading.textContent = 'Building the city…';
  await new Promise((r) => setTimeout(r, 30));
  const t0 = performance.now();
  game = new Game(container);
  window.game = game; // handy for poking around in devtools
  if (import.meta.env.DEV) import('./dev.js').then((m) => m.installDevTools(game));
  loading.textContent = `City generated in ${Math.round(performance.now() - t0)} ms`;
  playBtn.disabled = false;

  game.input.onLockChange = (locked) => {
    if (!locked && game.state === 'play' && !consoleOpen) pause();
  };
  // browsers refuse to re-lock the mouse for a moment after Esc; any click on the game retries
  game.renderer.domElement.addEventListener('click', () => {
    if (game.state === 'play' && !game.input.locked) game.input.lock();
  });

  let last = performance.now();
  function frame(now) {
    const realDt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (game.state === 'play') {
      game.update(realDt * game.timeScale, realDt);
    } else if (game.state === 'menu') {
      // slow orbit around the player behind the menu
      game.rig.yaw += realDt * 0.08;
      game.sky.update(realDt * 0.2, game.player.pos);
      game.city.setNight(game.sky.night);
      game.props.setNight(game.sky.night);
      game.rig.update(realDt);
    }
    game.render();
    game.input.endFrame();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

function start() {
  if (!game) return;
  game.audio.init();
  game.input.lock();
  menu.classList.add('hidden');
  hudEl.classList.remove('hidden');
  if (game.state === 'menu') {
    game.hud.notice('Welcome to <b>San Claudio</b>.<br>Steal a car with <b>F</b>, shoot with <b>LMB</b>.<br>Type <b>HESOYAM</b> or <b>LXGIWYL</b> any time.', 7000);
  }
  game.state = 'play';
  if (game.player.vehicle) game.audio.setRadio(true);
}

function pause() {
  game.state = 'paused';
  menu.classList.remove('hidden');
  menu.classList.add('ingame');
  playBtn.textContent = 'RESUME';
  game.audio.setRadio(false);
  game.audio.updateEngine(false, 0, 0);
  game.audio.updateScreech(0);
  game.audio.updateSiren(0);
  game.audio.updateHeli(0);
}

playBtn.addEventListener('click', start);

// ---------------------------------------------------------------- cheat console
let consoleOpen = false;
function openConsole() {
  consoleOpen = true;
  game.input.enabled = false;
  game.input.keys.clear();
  consoleEl.classList.remove('hidden');
  consoleInput.value = '';
  setTimeout(() => consoleInput.focus(), 0);
}
function closeConsole() {
  consoleOpen = false;
  consoleEl.classList.add('hidden');
  consoleInput.blur();
  game.input.enabled = true;
}
consoleInput.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') {
    game.cheats.submit(consoleInput.value);
    closeConsole();
  } else if (e.key === 'Escape') closeConsole();
});

window.addEventListener('keydown', (e) => {
  if (!game || game.state !== 'play') return;
  if (!consoleOpen && (e.code === 'Backquote' || e.code === 'Enter')) {
    e.preventDefault();
    openConsole();
    return;
  }
  if (e.code === 'F9') {
    e.preventDefault();
    game.hud.notice(game.audio.toggleMute() ? 'Sound muted' : 'Sound on', 1500);
  }
});
