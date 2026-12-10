// =====================================================================
// Which One? — self-paced image game.
// Each round names a technique and shows 4 images; students tap the one
// that shows it. The server picks the images and checks the answer, so the
// tags never reach the device.
// Uses helpers from index.html (render, rpc, esc, toast, store, Student...).
// =====================================================================
'use strict';

const WhichOne = {
  imgUrl(v) {
    v = String(v || '').trim();
    if (/^https?:\/\//i.test(v)) return v;
    return 'images/' + v.replace(/^\/+/, '').replace(/^images\//, '');
  },

  student(token) {
    clearTimers();
    this.W = { token, s: null, key: '' };
    render(`<div class="wrap center"><p class="muted">Joining…</p></div>`);
    this.fetch('io_state');
    every(4000, () => this.fetch('io_state', null, true));   // notices the teacher closing it / time limit
  },

  async fetch(fn, args, quiet) {
    const W = this.W;
    if (!W) return;
    try {
      const s = await rpc(fn, Object.assign({ p_token: W.token }, args || {}));
      if (this.W !== W) return;
      if (s.error === 'bad_token') { store.del('token'); clearTimers(); return Student.start(); }
      W.s = s;
      const key = JSON.stringify([s.status, s.finished, s.cur && [s.cur.n, s.cur.chosen]]);
      if (key !== W.key) { W.key = key; this.draw(); }
      if (s.status === 'closed' || s.finished) clearTimers();
    } catch (e) { console.warn(e); if (!quiet) toast('Couldn’t reach the server. Check your Wi-Fi.'); }
  },

  draw() {
    const W = this.W, s = W.s;
    const top = `<div class="hud"><span class="who">${esc(s.student_name)}</span>
      <span class="chip">✓ ${s.correct_total}${s.goal ? ' / ' + s.goal : ''}</span></div>`;
    let body;
    if (s.status === 'closed' || s.finished) {
      const head = s.finish_reason === 'target' ? ['🎉', 'You hit the goal!'] : s.finish_reason === 'time' ? ['⏱️', 'Time’s up!'] : ['✅', 'That’s it for today'];
      const acc = s.answered_total ? Math.round(100 * s.correct_total / s.answered_total) + '%' : '—';
      body = `<div class="center"><div class="big-emoji">${head[0]}</div><h1>${head[1]}</h1>
        <div class="stats"><div class="stat"><b>${s.correct_total}</b><span>Correct</span></div><div class="stat"><b>${acc}</b><span>Accuracy</span></div></div>
        ${s.status === 'closed' ? '<button class="btn big" data-act="exit">Done</button>' : '<p class="muted">Nice work. Hang tight until your teacher wraps up.</p>'}</div>`;
    } else if (s.empty || !s.cur) {
      body = `<div class="card center"><h2>No rounds to play</h2><p class="muted">This image set doesn’t have enough tagged images yet. Let your teacher know.</p></div>`;
    } else {
      const c = s.cur, done = c.chosen != null;
      const tiles = c.options.map(o => {
        let cls = '';
        if (done) cls = o.id === c.answer ? 'right' : o.id === c.chosen ? 'wrong' : 'dim';
        return `<button class="io-tile ${cls}" data-act="pick" data-id="${esc(o.id)}" ${done ? 'disabled' : ''} aria-label="Image ${c.options.indexOf(o) + 1}">
          <img src="${esc(this.imgUrl(o.image))}" alt="" loading="eager" onerror="this.closest('.io-tile').classList.add('broken')">
          ${done && o.id === c.answer ? '<span class="io-badge">✓</span>' : ''}${done && o.id === c.chosen && o.id !== c.answer ? '<span class="io-badge bad">✗</span>' : ''}</button>`;
      }).join('');
      const fb = !done ? '<p class="small muted center" style="margin:10px 0 0">Tap the image that shows it.</p>'
        : `<div class="feedback ${c.correct ? 'good' : 'bad'}" style="margin-top:12px"><div class="head">${c.correct ? '✓ Nice eye!' : 'Not that one'}</div>
            ${c.explanation ? `<div>${esc(c.explanation)}</div>` : ''}${c.credit ? `<div class="small muted" style="margin-top:4px">Image: ${esc(c.credit)}</div>` : ''}
            <button class="btn big primary" data-act="next" id="io-next">Next →</button></div>`;
      body = `<div class="card">
        <div class="kicker">Round ${c.n}${s.time_left != null ? ` · ${Math.ceil(s.time_left / 60)} min left` : ''}</div>
        <h2 class="io-prompt">Which one shows <span>${esc(c.label)}</span>?</h2>
        <div class="io-grid">${tiles}</div>${fb}</div>`;
    }
    render(`<div class="wrap">${top}${body}</div>`, {
      pick: el => { if (!this.W.s.cur.chosen) this.fetch('io_answer', { p_choice: el.dataset.id }); },
      next: () => this.fetch('io_next'),
      exit: () => { store.del('token'); this.W = null; clearTimers(); Student.start(); }
    }, e => { if (e.key === 'Enter' && document.getElementById('io-next')) this.fetch('io_next'); });
    const nb = document.getElementById('io-next'); if (nb) nb.focus({ preventScroll: true });
  }
};
