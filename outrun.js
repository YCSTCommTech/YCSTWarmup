// =====================================================================
// Outrun the Sandworm — whole-class review game, played on the board.
// The teacher calls on students one at a time and marks each answer.
// Right answers fly the helicopter toward the safe zone and pull away
// from the sandworm; misses let the worm close in. Every 3 in a row
// earns an upgrade the class picks. Nothing is saved: it runs entirely
// in the teacher's browser (the warm-up session just marks it open).
// Plays Multiple choice decks and Vocabulary decks.
// Uses helpers from index.html (q, sb, esc, toast, store, Teacher...).
// =====================================================================
'use strict';

const Outrun = {
  // ---------- tuning ----------
  START_GAP: 3,       // how far ahead of the worm the helicopter starts (0 = caught)
  MAX_GAP: 6,
  STREAK_FOR_UPGRADE: 3,
  MAX_TRAY: 3,
  UPGRADES: {
    shield:     { name: 'Deflector Shield', icon: '\uD83D\uDEE1\uFE0F', text: 'Blocks the next wrong answer.' },
    afterburner:{ name: 'Afterburner',      icon: '\uD83D\uDD25',       text: '+2 distance right now.' },
    decoy:      { name: 'Sonic Decoy',      icon: '\uD83D\uDCE1',       text: 'Lures the worm away: +2 lead.' }
  },

  shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; },

  // ---------- questions from a deck ----------
  buildQuestions(kind, items) {
    if (kind === 'mcq') {
      return items.map(it => {
        const d = it.data || {};
        const wrong = (d.wrong || []).filter(Boolean);
        return { q: d.question || it.prompt, right: d.correct || it.answer, choices: [d.correct || it.answer].concat(wrong), explain: d.explanation || '', image: d.image || '' };
      }).filter(x => x.q && x.right && x.choices.length >= 2);
    }
    // Vocabulary: "What does ___ mean?" with the definition and near-misses
    return items.map(it => {
      const d = it.data || {};
      const own = (d.wrong_def || []).filter(Boolean);
      const others = this.shuffle(items.filter(o => o.id !== it.id).map(o => o.answer)).filter(x => x && x !== it.answer);
      const wrong = [...new Set(own.concat(others))].slice(0, 3);
      return { q: `What does \u201C${it.prompt}\u201D mean?`, right: it.answer, choices: [it.answer].concat(wrong), explain: d.sentence || '' };
    }).filter(x => x.choices.length >= 2);
  },

  // ===================================================================
  // HOST
  // ===================================================================
  async host(s) {
    const [unit, items, roster] = await Promise.all([
      q(sb.from('units').select('id,name,kind').eq('id', s.unit_id).single()),
      q(sb.from('questions').select('id,prompt,answer,data').eq('unit_id', s.unit_id).order('sort')),
      q(sb.from('students').select('id,name').eq('class_id', s.class_id).order('name'))
    ]);
    const live = s.live || {};
    this.cfg = { goal: Math.max(3, live.goal || 15), useRoster: live.roster !== false && roster.length > 0 };
    this.S = { s, unit, bank: this.buildQuestions(unit.kind, items), roster };
    this.muted = !!store.get('outrunMute');
    this.reset();
    this.drawPage();
  },

  reset() {
    const S = this.S;
    S.pool = this.shuffle(S.bank.map((_, i) => i));
    S.order = this.shuffle(S.roster.map(r => r.id));
    S.absent = new Set();
    S.g = { phase: 'ready', dist: 0, gap: this.START_GAP, streak: 0, best: 0, right: 0, asked: 0,
      shield: false, tray: [], qi: null, choices: [], marked: null, picked: null, turn: 0, pendingUpgrade: false };
    S.undo = [];
  },

  snapshot() { const g = this.S.g; return JSON.parse(JSON.stringify(Object.assign({}, g, { tray: g.tray.slice() }))); },

  student() {
    const S = this.S;
    if (!this.cfg.useRoster) return null;
    const here = S.order.filter(id => !S.absent.has(id));
    if (!here.length) return null;
    const id = here[S.g.turn % here.length];
    return S.roster.find(r => r.id === id);
  },

  nextQuestion() {
    const S = this.S, g = S.g;
    if (!S.pool.length) S.pool = this.shuffle(S.bank.map((_, i) => i));
    g.qi = S.pool.shift();
    const Q = S.bank[g.qi];
    g.choices = this.shuffle(Q.choices);
    g.marked = null; g.picked = null;
    g.phase = 'question';
  },

  start() {
    this.reset();
    this.nextQuestion();
    this.sound('start');
    this.render();
  },

  mark(correct, picked) {
    const S = this.S, g = S.g;
    if (g.phase !== 'question') return;
    S.undo.push(this.snapshot());
    g.asked++; g.marked = correct ? 'right' : 'wrong'; g.picked = picked == null ? null : picked;
    if (correct) {
      g.right++; g.streak++; g.best = Math.max(g.best, g.streak);
      g.dist = Math.min(this.cfg.goal, g.dist + 1);
      g.gap = Math.min(this.MAX_GAP, g.gap + 1);
      this.scene.react('boost'); this.sound('right');
      if (g.streak % this.STREAK_FOR_UPGRADE === 0) g.pendingUpgrade = true;
    } else {
      g.streak = 0;
      if (g.shield) { g.shield = false; this.scene.react('shield'); this.sound('shield'); }
      else { g.gap = Math.max(0, g.gap - 1); this.scene.react('lunge'); this.sound('wrong'); }
    }
    if (g.dist >= this.cfg.goal) { g.phase = 'win'; this.scene.react('win'); this.sound('win'); }
    else if (g.gap <= 0) { g.phase = 'lose'; this.scene.react('caught'); this.sound('lose'); }
    else g.phase = 'marked';
    this.render();
  },

  advance() {
    const g = this.S.g;
    if (g.phase !== 'marked') return;
    g.turn++;
    if (g.pendingUpgrade) { g.pendingUpgrade = false; g.phase = 'upgrade'; this.sound('upgrade'); this.render(); return; }
    this.nextQuestion();
    this.render();
  },

  chooseUpgrade(key) {
    const g = this.S.g;
    if (g.tray.length < this.MAX_TRAY) g.tray.push(key);
    this.nextQuestion();
    this.render();
  },

  useUpgrade(i) {
    const S = this.S, g = S.g;
    const key = g.tray[i];
    if (!key || !['question', 'marked'].includes(g.phase)) return;
    S.undo.push(this.snapshot());
    g.tray.splice(i, 1);
    if (key === 'shield') { g.shield = true; this.scene.react('shieldOn'); }
    if (key === 'afterburner') { g.dist = Math.min(this.cfg.goal, g.dist + 2); this.scene.react('afterburner'); }
    if (key === 'decoy') { g.gap = Math.min(this.MAX_GAP, g.gap + 2); this.scene.react('decoy'); }
    this.sound('upgrade');
    if (g.dist >= this.cfg.goal) { g.phase = 'win'; this.scene.react('win'); this.sound('win'); }
    this.render();
  },

  skip() { const g = this.S.g; g.turn++; this.render(); },
  absent() { const st = this.student(); if (st) this.S.absent.add(st.id); this.render(); },

  undoLast() {
    const S = this.S;
    if (!S.undo.length) return;
    S.g = S.undo.pop();
    this.scene.react('reset');
    this.render();
  },

  async end() {
    if (!confirm('End Outrun the Sandworm for today?')) return;
    try {
      await q(sb.from('sessions').update({ status: 'closed', closed_at: new Date().toISOString() }).eq('id', this.S.s.id));
      this.scene.stop(); this.S = null;
      location.hash = '#/teacher';
    } catch (e) { fail(e); }
  },

  // ===================================================================
  // PAGE
  // ===================================================================
  drawPage() {
    const S = this.S;
    Teacher.shell('', `
      <p class="small"><a href="#/teacher">\u2190 Run</a> \u00B7 ${esc(S.s.classes?.name || '')} \u00B7 ${esc(S.unit.name)}</p>
      <div class="or-wrap" id="or-wrap">
        <div class="or-hud" id="or-hud"></div>
        <div class="or-stage"><canvas id="or-canvas"></canvas><div class="or-overlay" id="or-overlay"></div></div>
        <div class="or-panel" id="or-panel"></div>
      </div>
      <div class="row" style="margin-top:10px">
        <button class="btn" data-act="undo" title="Undo (U)">\u21B6 Undo</button>
        <button class="btn" data-act="mute" id="or-mute">${this.muted ? '\uD83D\uDD07 Sound off' : '\uD83D\uDD0A Sound on'}</button>
        <span class="spacer"></span>
        <button class="btn" data-act="full">\u26F6 Full screen</button>
        <button class="btn danger" data-act="end">End game</button>
      </div>
      <p class="small muted">Keys: <b>1\u20134</b> pick the answer the student gave \u00B7 <b>C</b> correct \u00B7 <b>X</b> incorrect \u00B7 <b>N</b> / Space next \u00B7 <b>S</b> skip student \u00B7 <b>U</b> undo. Nothing here is saved.</p>
    `, {
      start: () => this.start(),
      pick: el => { const g = this.S.g; if (g.phase !== 'question') return; const c = g.choices[+el.dataset.i]; this.mark(c === this.S.bank[g.qi].right, +el.dataset.i); },
      right: () => this.mark(true),
      wrong: () => this.mark(false),
      next: () => this.advance(),
      upg: el => this.chooseUpgrade(el.dataset.k),
      use: el => this.useUpgrade(+el.dataset.i),
      skip: () => this.skip(),
      absent: () => this.absent(),
      undo: () => this.undoLast(),
      again: () => this.start(),
      end: () => this.end(),
      mute: el => { this.muted = !this.muted; store.set('outrunMute', this.muted); el.textContent = this.muted ? '\uD83D\uDD07 Sound off' : '\uD83D\uDD0A Sound on'; },
      full: () => { const el = document.getElementById('or-wrap'); if (document.fullscreenElement) document.exitFullscreen(); else if (el.requestFullscreen) el.requestFullscreen(); }
    }, true);
    keyHandler = e => {
      if (!this.S || e.target.matches('input, textarea')) return;
      const g = this.S.g, k = e.key.toLowerCase();
      if (g.phase === 'question' && ['1', '2', '3', '4'].includes(k)) { const i = +k - 1; if (g.choices[i] != null) this.mark(g.choices[i] === this.S.bank[g.qi].right, i); }
      else if (k === 'c') this.mark(true);
      else if (k === 'x') this.mark(false);
      else if ((k === 'n' || k === ' ') && g.phase === 'marked') { e.preventDefault(); this.advance(); }
      else if (k === 's' && g.phase === 'question') this.skip();
      else if (k === 'u') this.undoLast();
    };
    this.scene.start(document.getElementById('or-canvas'), () => this.S && Object.assign({ goal: this.cfg.goal }, this.S.g));
    this.render();
  },

  render() {
    const S = this.S; if (!S) return;
    const g = S.g, hud = document.getElementById('or-hud'), panel = document.getElementById('or-panel'), ov = document.getElementById('or-overlay');
    if (!hud) return;
    const pct = Math.round(100 * g.dist / this.cfg.goal);
    hud.innerHTML = `
      <div class="or-meter grow"><span>Escape</span><div class="or-track"><div class="or-fill" style="width:${pct}%"></div><span class="or-flag">\uD83C\uDFC1</span></div><b>${g.dist}/${this.cfg.goal}</b></div>
      <div class="or-meter"><span>Lead</span><div class="or-pips">${Array.from({ length: this.MAX_GAP }, (_, i) => `<i class="${i < g.gap ? (g.gap <= 1 ? 'on danger' : 'on') : ''}"></i>`).join('')}</div></div>
      <div class="or-meter"><span>Streak</span><b>${g.streak}${g.streak ? ' \uD83D\uDD25' : ''}</b></div>
      <div class="or-tray">${g.shield ? '<span class="or-active" title="Shield is up">\uD83D\uDEE1\uFE0F on</span>' : ''}
        ${g.tray.map((k, i) => `<button class="or-chip" data-act="use" data-i="${i}" title="${esc(this.UPGRADES[k].text)}">${this.UPGRADES[k].icon} ${esc(this.UPGRADES[k].name)}</button>`).join('')}
        ${!g.tray.length && !g.shield ? `<span class="or-hint">Upgrades: ${this.STREAK_FOR_UPGRADE} in a row</span>` : ''}</div>`;

    ov.innerHTML = '';
    if (g.phase === 'ready') {
      ov.innerHTML = `<div class="or-card"><h2>Outrun the Sandworm</h2>
        <p>Answer right to fly toward the safe zone. Miss, and the worm closes in. ${this.STREAK_FOR_UPGRADE} in a row earns an upgrade.</p>
        <p class="small">${S.bank.length} questions from <b>${esc(S.unit.name)}</b> \u00B7 ${this.cfg.goal} correct to escape${this.cfg.useRoster ? ` \u00B7 ${S.roster.length} students take turns` : ''}</p>
        ${S.bank.length ? '<button class="btn big primary" data-act="start">\uD83D\uDE81 Take off</button>' : '<p class="error">This deck has no usable questions.</p>'}</div>`;
    } else if (g.phase === 'upgrade') {
      ov.innerHTML = `<div class="or-card"><h2>${g.streak} in a row! Pick an upgrade</h2>
        <div class="or-upgrades">${Object.entries(this.UPGRADES).map(([k, u]) => `<button class="or-up" data-act="upg" data-k="${k}"><span>${u.icon}</span><b>${esc(u.name)}</b><small>${esc(u.text)}</small></button>`).join('')}</div>
        ${g.tray.length >= this.MAX_TRAY ? '<p class="small">Your tray is full \u2014 use one first, or pick to skip.</p>' : '<p class="small">It goes in the tray. Use it any time.</p>'}</div>`;
    } else if (g.phase === 'win' || g.phase === 'lose') {
      const win = g.phase === 'win';
      ov.innerHTML = `<div class="or-card ${win ? 'win' : 'lose'}"><h2>${win ? '\uD83C\uDF89 You escaped!' : '\uD83E\uDEB1 The sandworm got you!'}</h2>
        <p>${g.right} correct of ${g.asked} \u00B7 best streak ${g.best}${win ? '' : ` \u00B7 made it ${g.dist} of ${this.cfg.goal}`}</p>
        <div class="row" style="justify-content:center"><button class="btn big primary" data-act="again">${win ? 'Play again' : 'Try again'}</button></div></div>`;
    }

    if (['question', 'marked'].includes(g.phase)) {
      const Q = S.bank[g.qi], st = this.student(), done = g.phase === 'marked';
      panel.innerHTML = `
        <div class="or-who">${st ? `<span>Up now:</span> <b>${esc(st.name)}</b>` : '<span>Next student</span>'}
          ${!done && st ? '<button class="link" data-act="skip">Skip</button><button class="link" data-act="absent">Absent</button>' : ''}</div>
        <div class="or-q">${esc(Q.q)}</div>
        <div class="or-choices">${g.choices.map((c, i) => {
          let cls = '';
          if (done) cls = c === Q.right ? 'right' : (g.picked === i ? 'wrong' : 'dim');
          return `<button class="or-choice ${cls}" data-act="pick" data-i="${i}" ${done ? 'disabled' : ''}><span class="k">${'ABCD'[i]}</span>${esc(c)}</button>`;
        }).join('')}</div>
        <div class="or-actions">${done
          ? `<div class="or-result ${g.marked}">${g.marked === 'right' ? '\u2713 Correct!' : '\u2717 Not quite'}${Q.explain && g.marked === 'wrong' ? ` <span>${esc(Q.explain)}</span>` : ''}</div>
             <button class="btn big primary" data-act="next" id="or-next">${g.pendingUpgrade ? 'Pick an upgrade \u2192' : 'Next \u2192'}</button>`
          : `<button class="btn big or-right" data-act="right">\u2713 Correct <kbd>C</kbd></button><button class="btn big or-wrong" data-act="wrong">\u2717 Incorrect <kbd>X</kbd></button>`}</div>`;
    } else panel.innerHTML = '';
  },

  // ===================================================================
  // SOUND (Web Audio, no files)
  // ===================================================================
  sound(kind) {
    if (this.muted) return;
    try {
      const A = this.ac || (this.ac = new (window.AudioContext || window.webkitAudioContext)());
      const t = A.currentTime;
      const tone = (f, s, d, type, v) => { const o = A.createOscillator(), gn = A.createGain(); o.type = type || 'sine'; o.frequency.setValueAtTime(f, t + s);
        gn.gain.setValueAtTime(0.0001, t + s); gn.gain.exponentialRampToValueAtTime(v || 0.18, t + s + 0.02); gn.gain.exponentialRampToValueAtTime(0.0001, t + s + d);
        o.connect(gn).connect(A.destination); o.start(t + s); o.stop(t + s + d + 0.05); return o; };
      if (kind === 'right') { tone(523, 0, .15, 'triangle'); tone(784, .09, .22, 'triangle'); }
      if (kind === 'wrong') { const o = tone(160, 0, .45, 'sawtooth', .14); o.frequency.exponentialRampToValueAtTime(60, t + .45); }
      if (kind === 'shield') { tone(880, 0, .12, 'square', .08); tone(660, .1, .2, 'square', .08); }
      if (kind === 'upgrade') { [660, 880, 1100].forEach((f, i) => tone(f, i * .07, .18, 'triangle', .14)); }
      if (kind === 'start') { const o = tone(220, 0, .6, 'sawtooth', .08); o.frequency.exponentialRampToValueAtTime(440, t + .6); }
      if (kind === 'win') { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * .12, .3, 'triangle', .16)); }
      if (kind === 'lose') { const o = tone(120, 0, 1.2, 'sawtooth', .18); o.frequency.exponentialRampToValueAtTime(40, t + 1.2); }
    } catch (e) { /* sound is optional */ }
  },

  // ===================================================================
  // SCENE (canvas): desert dusk, futuristic helicopter, sandworm
  // ===================================================================
  scene: {
    start(canvas, getState) {
      this.stop();
      this.c = canvas; this.ctx = canvas.getContext('2d'); this.get = getState;
      this.t0 = performance.now(); this.scroll = 0; this.fx = { boost: 0, lunge: 0, shake: 0, shieldHit: 0, decoy: 0, burn: 0 };
      this.hx = null; this.wx = null; this.parts = []; this.end = null;
      const loop = now => {
        if (!this.c || !this.c.isConnected) { this.raf = null; return; }
        this.frame(now); this.raf = requestAnimationFrame(loop);
      };
      this.raf = requestAnimationFrame(loop);
    },
    stop() { if (this.raf) cancelAnimationFrame(this.raf); this.raf = null; },
    react(kind) {
      const f = this.fx; if (!f) return;
      if (kind === 'boost') f.boost = 1;
      if (kind === 'lunge') { f.lunge = 1; f.shake = 1; }
      if (kind === 'shield') f.shieldHit = 1;
      if (kind === 'afterburner') { f.burn = 1.6; f.boost = 1; }
      if (kind === 'decoy') f.decoy = 1;
      if (kind === 'win') this.end = { kind: 'win', t: 0 };
      if (kind === 'caught') { this.end = { kind: 'caught', t: 0 }; f.shake = 1.5; }
      if (kind === 'reset') this.end = null;
    },

    frame(now) {
      const c = this.c, ctx = this.ctx, dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = c.clientWidth, H = c.clientHeight;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const t = (now - this.t0) / 1000, dt = Math.min(0.05, (now - (this.last || now)) / 1000); this.last = now;
      const g = this.get() || { gap: 3, dist: 0, shield: false, phase: 'ready' };
      const f = this.fx;
      for (const k in f) f[k] = Math.max(0, f[k] - dt * (k === 'shake' ? 2.5 : 1.4));
      if (this.end) this.end.t += dt;

      const speed = g.phase === 'ready' ? 40 : 140 + f.boost * 260 + f.burn * 200;
      this.scroll += speed * dt;
      const ground = H * 0.76, unit = W * 0.075;
      let hxT = W * 0.64 + f.boost * W * 0.03, wxT = hxT - (W * 0.13 + g.gap * unit) + f.lunge * unit * 0.9 - f.decoy * unit;
      if (this.end && this.end.kind === 'win') hxT = W * 0.64 + this.end.t * W * 0.5;
      if (this.end && this.end.kind === 'caught') wxT = hxT - W * 0.02;
      this.hx = this.hx == null ? hxT : this.hx + (hxT - this.hx) * Math.min(1, dt * 4);
      this.wx = this.wx == null ? wxT : this.wx + (wxT - this.wx) * Math.min(1, dt * (f.lunge > 0 ? 9 : 3));

      ctx.save();
      if (f.shake) ctx.translate((Math.random() - .5) * 14 * f.shake, (Math.random() - .5) * 10 * f.shake);
      this.sky(ctx, W, H, t);
      this.dunes(ctx, W, H, ground);
      if (g.dist >= (g.goal || 9999) - 2 || (this.end && this.end.kind === 'win')) this.outpost(ctx, W, H, ground, t);
      const danger = 1 - Math.min(1, g.gap / 4);
      const headY = ground - H * (0.2 + 0.12 * danger) - f.lunge * H * 0.12 + Math.sin(t * 2.2) * H * 0.015;
      this.worm(ctx, this.wx, headY, ground, H, t, 0.35 + f.lunge * 0.65 + danger * 0.2 + (this.end && this.end.kind === 'caught' ? 1 : 0));
      const caught = this.end && this.end.kind === 'caught' && this.end.t > 0.35;
      if (!caught) {
        const hy = H * 0.36 + Math.sin(t * 3) * H * 0.02 - f.boost * H * 0.02;
        this.heli(ctx, this.hx, hy, Math.max(0.55, Math.min(1.4, W / 900)), t, g.shield, f);
      }
      this.particles(ctx, dt, ground);
      if (danger > 0.5 && !this.end) { ctx.fillStyle = `rgba(200,40,20,${0.10 * (danger - 0.5) * 2 * (0.6 + 0.4 * Math.sin(t * 6))})`; ctx.fillRect(0, 0, W, H); }
      ctx.restore();
    },

    sky(ctx, W, H, t) {
      const gr = ctx.createLinearGradient(0, 0, 0, H * 0.8);
      gr.addColorStop(0, '#2b1748'); gr.addColorStop(0.45, '#9c3d5a'); gr.addColorStop(0.8, '#f08a4b'); gr.addColorStop(1, '#ffc27a');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
      const sx = W * 0.2, sy = H * 0.5, r = H * 0.16;
      const sg = ctx.createRadialGradient(sx, sy, r * 0.2, sx, sy, r * 2.4);
      sg.addColorStop(0, 'rgba(255,236,180,.95)'); sg.addColorStop(0.35, 'rgba(255,190,110,.35)'); sg.addColorStop(1, 'rgba(255,160,90,0)');
      ctx.fillStyle = sg; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#ffe9b8'; ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.7)';
      for (let i = 0; i < 26; i++) { const x = (i * 137.5) % W, y = ((i * 71) % (H * 0.3)); ctx.globalAlpha = 0.25 + 0.25 * Math.sin(t * 1.5 + i); ctx.fillRect(x, y, 2, 2); }
      ctx.globalAlpha = 1;
    },

    dunes(ctx, W, H, ground) {
      const layers = [
        { y: ground - H * 0.20, amp: H * 0.05, col: '#7a3b4a', k: 0.15, f: 0.004 },
        { y: ground - H * 0.10, amp: H * 0.045, col: '#b5603f', k: 0.35, f: 0.006 },
        { y: ground - H * 0.02, amp: H * 0.03, col: '#d98b4d', k: 0.7, f: 0.009 }
      ];
      layers.forEach(L => {
        ctx.fillStyle = L.col; ctx.beginPath(); ctx.moveTo(0, H);
        for (let x = 0; x <= W + 10; x += 10) {
          const u = x + this.scroll * L.k;
          ctx.lineTo(x, L.y + Math.sin(u * L.f) * L.amp + Math.sin(u * L.f * 2.7 + 1.3) * L.amp * 0.4);
        }
        ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
      });
      const gg = ctx.createLinearGradient(0, ground, 0, H); gg.addColorStop(0, '#e9a95e'); gg.addColorStop(1, '#c97c3f');
      ctx.fillStyle = gg; ctx.fillRect(0, ground, W, H - ground);
      ctx.strokeStyle = 'rgba(120,60,30,.25)'; ctx.lineWidth = 2;
      for (let i = 0; i < 8; i++) {
        const y = ground + 10 + i * (H - ground) / 8, off = (this.scroll * (1 + i * 0.25)) % 120;
        ctx.beginPath(); for (let x = -120; x < W + 120; x += 60) { ctx.moveTo(x - off, y); ctx.quadraticCurveTo(x - off + 15, y - 4, x - off + 30, y); } ctx.stroke();
      }
    },

    outpost(ctx, W, H, ground, t) {
      const x = W * 0.93, h = H * 0.42;
      ctx.fillStyle = '#3b2a3f';
      ctx.beginPath(); ctx.moveTo(x - 26, ground); ctx.lineTo(x - 12, ground - h); ctx.lineTo(x + 12, ground - h); ctx.lineTo(x + 26, ground); ctx.fill();
      ctx.fillRect(x - 40, ground - h - 14, 80, 16);
      const b = 0.5 + 0.5 * Math.sin(t * 5);
      const bg = ctx.createRadialGradient(x, ground - h - 26, 2, x, ground - h - 26, 40);
      bg.addColorStop(0, `rgba(120,255,210,${0.9 * b + 0.1})`); bg.addColorStop(1, 'rgba(120,255,210,0)');
      ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(x, ground - h - 26, 40, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e6fff7'; ctx.font = `700 ${Math.max(11, H * 0.035)}px system-ui, sans-serif`; ctx.textAlign = 'center';
      ctx.fillText('SAFE ZONE', x, ground - h - 46);
    },

    worm(ctx, hx, hy, ground, H, t, open) {
      const R = H * 0.11;
      const baseX = hx - R * 3.4, baseY = ground + R * 0.6;
      const n = 13, pts = [];
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        const x = baseX + (hx - baseX) * u;
        const y = baseY + (hy - baseY) * Math.sin(u * Math.PI / 2) + Math.sin(u * 6 + t * 4) * R * 0.08 * (1 - u);
        pts.push({ x, y, r: R * (1.05 - 0.15 * u) });
      }
      pts.forEach((p, i) => {
        if (p.y - p.r > ground + R) return;
        const gr = ctx.createRadialGradient(p.x - p.r * .3, p.y - p.r * .4, p.r * .2, p.x, p.y, p.r);
        gr.addColorStop(0, '#e9b97f'); gr.addColorStop(1, '#9a5d32');
        ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(90,45,20,.55)'; ctx.lineWidth = Math.max(2, R * 0.07);
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 0.92, -Math.PI * 0.75, Math.PI * 0.25); ctx.stroke();
      });
      // mouth (facing right)
      const mx = hx + R * 0.55, my = hy, mr = R * (0.55 + 0.45 * Math.min(1, open));
      ctx.fillStyle = '#4a1d14'; ctx.beginPath(); ctx.ellipse(mx, my, mr * 0.55, mr, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff7b5c'; ctx.beginPath(); ctx.ellipse(mx + mr * 0.08, my, mr * 0.3, mr * 0.62, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff3dc';
      const teeth = 14;
      for (let i = 0; i < teeth; i++) {
        const a = (i / teeth) * Math.PI * 2 + t * 0.6;
        const ex = mx + Math.cos(a) * mr * 0.55, ey = my + Math.sin(a) * mr;
        const ix = mx + Math.cos(a) * mr * 0.33, iy = my + Math.sin(a) * mr * 0.62;
        const px = -Math.sin(a) * R * 0.06, py = Math.cos(a) * R * 0.06;
        ctx.beginPath(); ctx.moveTo(ex + px, ey + py); ctx.lineTo(ex - px, ey - py); ctx.lineTo(ix, iy); ctx.closePath(); ctx.fill();
      }
      // sand spray where the worm breaks the surface
      if (Math.random() < 0.6) this.parts.push({ x: baseX + R * (Math.random() * 2 - 0.5), y: ground, vx: -60 - Math.random() * 80, vy: -120 - Math.random() * 160, life: 1, r: 2 + Math.random() * 4 });
    },

    heli(ctx, x, y, s, t, shield, f) {
      ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.rotate(-0.06 - f.boost * 0.08);
      // thrust glow
      const th = 0.5 + f.boost + f.burn;
      const tg = ctx.createRadialGradient(-62, 12, 2, -62, 12, 40 * th + 10);
      tg.addColorStop(0, 'rgba(140,255,240,.95)'); tg.addColorStop(0.4, 'rgba(60,200,255,.45)'); tg.addColorStop(1, 'rgba(60,200,255,0)');
      ctx.fillStyle = tg; ctx.beginPath(); ctx.ellipse(-70 - 14 * th, 12, 30 * th + 10, 10 + 4 * th, 0, 0, Math.PI * 2); ctx.fill();
      // tail boom + fin + ducted tail fan
      ctx.fillStyle = '#c9d4dc';
      ctx.beginPath(); ctx.moveTo(-20, -6); ctx.lineTo(-92, -12); ctx.lineTo(-92, -2); ctx.lineTo(-20, 8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#16a3a0'; ctx.beginPath(); ctx.moveTo(-84, -12); ctx.lineTo(-104, -34); ctx.lineTo(-94, -34); ctx.lineTo(-74, -11); ctx.fill();
      ctx.strokeStyle = '#2b3a46'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(-96, -6, 11, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(200,240,255,.6)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-96 + Math.cos(t * 50) * 9, -6 + Math.sin(t * 50) * 9); ctx.lineTo(-96 - Math.cos(t * 50) * 9, -6 - Math.sin(t * 50) * 9); ctx.stroke();
      // engine pod
      ctx.fillStyle = '#3a4a57'; ctx.beginPath(); ctx.roundRect(-58, 2, 62, 20, 10); ctx.fill();
      ctx.fillStyle = '#7ff7ea'; ctx.beginPath(); ctx.roundRect(-60, 6, 8, 12, 4); ctx.fill();
      // body
      const bg = ctx.createLinearGradient(0, -26, 0, 26); bg.addColorStop(0, '#f4f8fb'); bg.addColorStop(1, '#9fb0bd');
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.moveTo(-34, -18); ctx.quadraticCurveTo(10, -30, 44, -12); ctx.quadraticCurveTo(66, -2, 60, 10);
      ctx.quadraticCurveTo(40, 24, -10, 20); ctx.quadraticCurveTo(-40, 16, -34, -18); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#16a3a0'; ctx.beginPath(); ctx.moveTo(-30, 4); ctx.lineTo(50, 2); ctx.lineTo(52, 7); ctx.lineTo(-28, 10); ctx.fill();
      // cockpit glass
      const cg = ctx.createLinearGradient(20, -22, 56, 4); cg.addColorStop(0, '#9ff3ff'); cg.addColorStop(1, '#1b6b8f');
      ctx.fillStyle = cg; ctx.beginPath(); ctx.moveTo(16, -18); ctx.quadraticCurveTo(44, -20, 58, -2); ctx.lineTo(24, -2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.beginPath(); ctx.moveTo(24, -15); ctx.quadraticCurveTo(38, -16, 46, -9); ctx.lineTo(30, -9); ctx.closePath(); ctx.fill();
      // side wing stub with nav light
      ctx.fillStyle = '#2b3a46'; ctx.beginPath(); ctx.moveTo(-4, 10); ctx.lineTo(26, 12); ctx.lineTo(18, 22); ctx.lineTo(-10, 20); ctx.fill();
      ctx.fillStyle = Math.sin(t * 8) > 0 ? '#ff5a5a' : '#5a1a1a'; ctx.beginPath(); ctx.arc(22, 17, 3, 0, Math.PI * 2); ctx.fill();
      // rotor mast + spinning blades
      ctx.fillStyle = '#2b3a46'; ctx.fillRect(2, -36, 8, 12);
      ctx.fillStyle = 'rgba(220,240,255,.16)'; ctx.beginPath(); ctx.ellipse(6, -37, 78, 7, 0, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 2; i++) {
        const a = t * 30 + i * Math.PI;
        const w = Math.cos(a) * 78;
        ctx.strokeStyle = 'rgba(40,55,66,.8)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(6 - w, -37 + Math.sin(a) * 3); ctx.lineTo(6 + w, -37 - Math.sin(a) * 3); ctx.stroke();
      }
      ctx.fillStyle = '#16a3a0'; ctx.beginPath(); ctx.arc(6, -38, 5, 0, Math.PI * 2); ctx.fill();
      // shield bubble
      if (shield || f.shieldHit) {
        const a = shield ? 0.35 + 0.1 * Math.sin(t * 4) : f.shieldHit * 0.8;
        ctx.strokeStyle = `rgba(120,240,255,${a + 0.2})`; ctx.lineWidth = 4;
        ctx.fillStyle = `rgba(120,240,255,${a * 0.3})`;
        ctx.beginPath(); ctx.ellipse(-12, -4, 118 + f.shieldHit * 20, 58 + f.shieldHit * 10, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ctx.restore();
      if (f.decoy > 0) {
        ctx.strokeStyle = `rgba(255,240,140,${f.decoy})`; ctx.lineWidth = 3;
        for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(x - 160 * s, y + 120 * s, (1 - f.decoy) * 140 * s + i * 30 * s, 0, Math.PI * 2); ctx.stroke(); }
      }
    },

    particles(ctx, dt, ground) {
      ctx.fillStyle = '#f0c07e';
      this.parts = this.parts.filter(p => (p.life -= dt * 1.2) > 0);
      this.parts.forEach(p => {
        p.vy += 420 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.y > ground + 10) p.life = 0;
        ctx.globalAlpha = Math.max(0, p.life); ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      });
      ctx.globalAlpha = 1;
      if (this.parts.length > 260) this.parts.splice(0, this.parts.length - 260);
    }
  }
};
