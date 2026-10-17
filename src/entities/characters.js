// One entry point for character bodies: real rigged models when they loaded, procedural ones otherwise.
import * as Proc from './humanoid.js';
import { charactersReady, createCharacter, animateCharacter, disposeCharacter } from './character.js';

export { randomLook, copLook, soldierLook, playerLook } from './humanoid.js';

export function createHumanoid(look) {
  return charactersReady() ? createCharacter(look) : Proc.createHumanoid(look);
}

export function animateHumanoid(h, dt, o) {
  if (h.real) { animateCharacter(h, dt, o); return; }
  Proc.animateHumanoid(h, dt, o);
  if (o.state === 'drive' && o.dead) { h.b.head.rotation.x = 0.7; h.b.chest.rotation.z = 0.25; }
}

export function disposeHumanoid(h) {
  if (h.real) disposeCharacter(h); else Proc.disposeHumanoid(h);
}

export function flinch(h, side = 0, amount = 1) {
  h.flinch = Math.min(1, h.flinch + amount);
  h.flinchSide = side;
}
