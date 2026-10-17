// Dev-only helpers for poking at the game from the browser console (only loaded by `vite dev`).
export function installDevTools(game) {
  const g = game;
  const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code.replace('Key', '').toLowerCase() }));
  const dev = {
    keyDown: (code) => key('keydown', code),
    keyUp: (code) => key('keyup', code),
    tap(code) { key('keydown', code); key('keyup', code); },
    typeCode(s) { for (const ch of s) this.tap('Key' + ch); },
    mouse(btn, down) {
      const ev = new MouseEvent(down ? 'mousedown' : 'mouseup', { button: btn, bubbles: true });
      (down ? g.renderer.domElement : window).dispatchEvent(ev);
    },
    /** advance the simulation deterministically (works even when the tab is hidden) */
    step(n, fn) {
      for (let i = 0; i < n; i++) {
        if (fn) fn(i);
        g.update(g.timeScale / 60, 1 / 60);
        g.input.endFrame();
      }
      g.render();
    },
    aimAt(pos, yOff = 1.2) {
      const p = g.player.pos;
      const dx = pos.x - p.x, dz = pos.z - p.z;
      g.rig.yaw = Math.atan2(-dx, -dz);
      g.rig.pitch = Math.atan2(pos.y + yOff - (p.y + 1.6), Math.hypot(dx, dz));
    },
    teleport(x, z) { g.player.pos.set(x, g.city.groundHeight(x, z), z); },
    policeLog(secs) {
      const p = g.player, log = [];
      for (let s = 0; s < secs; s++) {
        this.step(60);
        const pp = p.vehicle ? p.vehicle.pos : p.pos;
        const cars = g.vehicles.filter((v) => v.isPolice && v.ai && (v.ai.mode === 'police' || v.ai.mode === 'deployed'));
        const cops = g.peds.filter((c) => c.isCop && !c.vehicle && !c.dead);
        log.push(`${s + 1}s cars=[${cars.map((v) => `${v.pos.distanceTo(pp).toFixed(0)}:${v.ai.mode[0]}:${v.speed.toFixed(0)}${v.ai.direct ? 'D' : ''}`).join(' ')}] foot=[${cops.map((c) => c.pos.distanceTo(pp).toFixed(0) + c.state[0]).join(' ')}] hp=${p.health.toFixed(0)} w=${g.wanted.level}${g.wanted.searching ? 's' : ''}${p.busted ? ' BUSTED' : ''}${p.dead ? ' DEAD' : ''}`);
      }
      return log.join('\n');
    },
    /** spawn a row of characters in front of the player and frame them with a still camera */
    async lineup(specs, opts = {}) {
      const { Ped } = await import('./entities/ped.js');
      (this._line || []).forEach((q) => g.removePed(q));
      const p = g.player, base = p.pos.clone();
      this._line = specs.map((s, i) => {
        const q = new Ped(g, s);
        q.pos.set(base.x - ((specs.length - 1) * 1.3) / 2 + i * 1.3, base.y, base.z - 4);
        q.heading = opts.heading ?? 0;
        q.state = 'idle'; q.stateDur = 1e9; q.idleKind = s.idle || 'look';
        q.sync(); g.peds.push(q);
        return q;
      });
      this.step(opts.frames ?? 40);
      g.state = 'inspect';
      p.model.root.visible = false;
      document.getElementById('hud').style.display = 'none';
      g.camera.fov = opts.fov ?? 40; g.camera.updateProjectionMatrix();
      g.camera.position.set(base.x + (opts.cx ?? 0), base.y + (opts.cy ?? 1.35), base.z - 4 + (opts.dist ?? 4.6));
      g.camera.lookAt(base.x + (opts.cx ?? 0), base.y + (opts.ly ?? 0.95), base.z - 4);
      g.render();
      return this._line;
    },
    /** advance the lineup's animation and re-render the still camera */
    pose(frames, fn) {
      for (let i = 0; i < frames; i++) { if (fn) fn(i); for (const q of this._line) q.update(1 / 60); g.time += 1 / 60; }
      g.scene.updateMatrixWorld(true);
      g.render();
    },
    fps(ms = 2000) {
      return new Promise((r) => {
        let n = 0; const t0 = performance.now();
        const f = () => { n++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else r(Math.round((n * 1000) / ms)); };
        requestAnimationFrame(f);
      });
    },
  };
  window.dev = dev;
}
