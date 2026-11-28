// Aperio lesson player. One custom player for every lecture:
//   youtube  the YouTube IFrame API with YouTube's own controls, keyboard and links switched off,
//            the title bar cropped away and a click shield over the video
//   file     a private R2 video file in a plain <video> tag with no download option
//   bunny    Bunny Stream's signed iframe (its own controls), with the same watermark and heartbeat
// On top of every source: a moving watermark that cannot be removed without pausing the video,
// a heartbeat to the server every 15 seconds (one screen at a time, progress, access re-check),
// and resume from where the student stopped.
(function () {
  const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
  const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const svg = (p) => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const IC = {
    play: svg('<path d="M7 4l13 8-13 8z"/>'), pause: svg('<path d="M7 4h4v16H7zM13 4h4v16h-4z"/>'),
    full: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'), vol: svg('<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9a4 4 0 0 1 0 6"/>'),
    mute: svg('<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l4 6M21 9l-4 6"/>'), back: svg('<path d="M11 6l-6 6 6 6M5 12h14"/>'),
  };

  // Loads the YouTube IFrame API once.
  let ytReady;
  function loadYT() {
    if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
    if (ytReady) return ytReady;
    ytReady = new Promise((resolve, reject) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { prev && prev(); resolve(window.YT); };
      const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.onerror = () => { ytReady = null; reject(new Error('yt')); };
      document.head.appendChild(s);
    });
    return ytReady;
  }

  // ── adapters: the same small interface for every source ──
  function youtubeAdapter(host, data, ev) {
    const box = el('div', 'crop'); const mount = el('div'); box.appendChild(mount); host.appendChild(box);
    let p, ready = false;
    const api = {
      kind: 'youtube',
      play: () => ready && p.playVideo(), pause: () => ready && p.pauseVideo(),
      seek: (t) => ready && p.seekTo(t, true), time: () => (ready ? p.getCurrentTime() || 0 : 0),
      duration: () => (ready ? p.getDuration() || 0 : 0), playing: () => ready && p.getPlayerState() === 1,
      rate: (r) => ready && p.setPlaybackRate(r), mute: (m) => ready && (m ? p.mute() : p.unMute()), muted: () => ready && p.isMuted(),
      qualities: () => (ready && p.getAvailableQualityLevels ? p.getAvailableQualityLevels() : []).filter((q) => q !== 'auto'),
      quality: (q) => ready && p.setPlaybackQuality && p.setPlaybackQuality(q),
      destroy: () => { try { p && p.destroy(); } catch {} box.remove(); },
    };
    loadYT().then((YT) => {
      p = new YT.Player(mount, {
        videoId: data.video, host: 'https://www.youtube-nocookie.com', width: '100%', height: '100%',
        playerVars: { controls: 0, disablekb: 1, rel: 0, iv_load_policy: 3, fs: 0, playsinline: 1, modestbranding: 1,
          cc_load_policy: 0, autoplay: 0, start: Math.floor(data.resume_at || 0), origin: location.origin },
        events: {
          onReady: () => { ready = true; ev.ready(); },
          onStateChange: (e) => ev.state(e.data === 1 ? 'playing' : e.data === 0 ? 'ended' : e.data === 3 ? 'buffering' : 'paused'),
          onError: () => ev.error(),
        },
      });
    }).catch(() => ev.error());
    return api;
  }
  function fileAdapter(host, data, ev) {
    const v = el('video'); v.src = data.url; v.preload = 'metadata'; v.playsInline = true; v.disablePictureInPicture = true;
    v.setAttribute('controlsList', 'nodownload noplaybackrate noremoteplayback'); v.setAttribute('disableRemotePlayback', '');
    v.addEventListener('loadedmetadata', () => { if (data.resume_at) v.currentTime = data.resume_at; ev.ready(); }, { once: true });
    v.addEventListener('play', () => ev.state('playing')); v.addEventListener('pause', () => ev.state(v.ended ? 'ended' : 'paused'));
    v.addEventListener('ended', () => ev.state('ended')); v.addEventListener('waiting', () => ev.state('buffering')); v.addEventListener('error', () => ev.error());
    host.appendChild(v);
    return { kind: 'file', play: () => v.play().catch(() => {}), pause: () => v.pause(), seek: (t) => { v.currentTime = t; }, time: () => v.currentTime || 0,
      duration: () => v.duration || 0, playing: () => !v.paused && !v.ended, rate: (r) => { v.playbackRate = r; }, mute: (m) => { v.muted = m; }, muted: () => v.muted,
      qualities: () => [], quality: () => {}, destroy: () => { v.pause(); v.removeAttribute('src'); v.load(); v.remove(); } };
  }
  function bunnyAdapter(host, data, ev) {
    // Bunny's player keeps its own controls. Watch time is counted while the page is visible.
    const f = el('iframe'); f.src = data.url; f.title = 'Lecture video'; f.allow = 'autoplay; encrypted-media; picture-in-picture';
    f.referrerPolicy = 'strict-origin-when-cross-origin'; host.appendChild(f); setTimeout(() => ev.ready(), 0);
    let t = 0, last = Date.now(); const tick = setInterval(() => { const n = Date.now(); if (!document.hidden) t += (n - last) / 1000; last = n; }, 1000);
    return { kind: 'bunny', own: true, play() {}, pause() {}, seek() {}, time: () => t, duration: () => 0, playing: () => !document.hidden,
      rate() {}, mute() {}, muted: () => false, qualities: () => [], quality() {}, destroy: () => { clearInterval(tick); f.remove(); } };
  }

  // ── the player ──
  // data:  answer from the video-play server function
  // hooks: beat(play, position, watched, duration) -> {ok, reason, percent}, end(play), stopped(reason), progress(percent), notice(text)
  function mount(wrap, data, hooks) {
    wrap.innerHTML = ''; wrap.classList.add('player'); wrap.tabIndex = 0;
    const stage = el('div', 'stage'); wrap.appendChild(stage);
    const shield = el('div', 'shield'); wrap.appendChild(shield);                       // eats clicks meant for YouTube
    const cover = el('button', 'pcover', `<span class="big">${IC.play}</span>`); cover.setAttribute('aria-label', 'Play'); wrap.appendChild(cover);
    const endScr = el('div', 'endscr', `<div><b>Lecture finished</b><p>Well done. Your progress is saved.</p><div class="row"><button class="btn" data-p="replay">Watch again</button><button class="btn ghost" data-p="back">${IC.back} Back to course</button></div></div>`);
    endScr.hidden = true; wrap.appendChild(endScr);
    const stopScr = el('div', 'endscr stop', ''); stopScr.hidden = true; wrap.appendChild(stopScr);
    const bar = el('div', 'pbar', `
      <button class="pb" data-p="toggle" aria-label="Play">${IC.play}</button>
      <span class="pt" data-p="time">0:00</span>
      <input type="range" class="seek" min="0" max="1000" value="0" step="1" aria-label="Seek">
      <span class="pt" data-p="dur">0:00</span>
      <button class="pb" data-p="mute" aria-label="Mute">${IC.vol}</button>
      <select class="psel" data-p="speed" aria-label="Speed">${SPEEDS.map((s) => `<option value="${s}" ${s === 1 ? 'selected' : ''}>${s}x</option>`).join('')}</select>
      <select class="psel" data-p="quality" aria-label="Quality" hidden></select>
      <button class="pb" data-p="full" aria-label="Full screen">${IC.full}</button>`);
    wrap.appendChild(bar);
    const q = (s) => bar.querySelector(`[data-p="${s}"]`), seek = bar.querySelector('.seek');

    let state = 'paused', dead = false, watched = 0, lastT = null, dragging = false;
    const ev = {
      ready() { if (dead) return; wrap.classList.add('ready'); fillQuality(); if (data.resume_at > 5) hooks.notice && hooks.notice(`Resuming from ${fmt(data.resume_at)}`); },
      state(s) { if (dead) return; state = s; wrap.classList.toggle('playing', s === 'playing'); cover.hidden = s === 'playing' || s === 'buffering';
        q('toggle').innerHTML = s === 'playing' ? IC.pause : IC.play; endScr.hidden = s !== 'ended'; if (s === 'ended') { beat(); } if (s === 'paused') beat(); },
      error() { if (!dead) stop('error'); },
    };
    const make = data.source === 'youtube' ? youtubeAdapter : data.source === 'file' ? fileAdapter : bunnyAdapter;
    const v = make(stage, data, ev);
    if (v.own) { wrap.classList.add('own'); bar.hidden = true; cover.hidden = true; shield.hidden = true; }

    function fillQuality() {
      const levels = v.qualities(); const sel = q('quality'); if (!levels.length) return;
      const names = { hd1080: '1080p', hd720: '720p', large: '480p', medium: '360p', small: '240p', tiny: '144p' };
      sel.innerHTML = '<option value="auto">Auto</option>' + levels.map((l) => `<option value="${l}">${names[l] || l}</option>`).join(''); sel.hidden = false;
    }
    const toggle = () => { if (dead) return; endScr.hidden = true; v.playing() ? v.pause() : v.play(); };
    const full = () => { const d = document; if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
      else (wrap.requestFullscreen || wrap.webkitRequestFullscreen || (() => {})).call(wrap); };

    cover.addEventListener('click', toggle); shield.addEventListener('click', toggle); shield.addEventListener('dblclick', full);
    bar.addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (!b) return;
      if (b.dataset.p === 'toggle') toggle(); if (b.dataset.p === 'full') full();
      if (b.dataset.p === 'mute') { const m = !v.muted(); v.mute(m); b.innerHTML = m ? IC.mute : IC.vol; } });
    q('speed').addEventListener('change', (e) => v.rate(Number(e.target.value)));
    q('quality').addEventListener('change', (e) => v.quality(e.target.value));
    seek.addEventListener('input', () => { dragging = true; q('time').textContent = fmt((seek.value / 1000) * v.duration()); });
    seek.addEventListener('change', () => { dragging = false; v.seek((seek.value / 1000) * v.duration()); lastT = null; });
    endScr.addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (!b) return;
      if (b.dataset.p === 'replay') { endScr.hidden = true; v.seek(0); v.play(); } else hooks.back && hooks.back(); });
    wrap.addEventListener('keydown', (e) => {
      if (e.target.closest('select,input')) return;
      if (e.key === ' ' || e.key === 'k') { e.preventDefault(); toggle(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); v.seek(v.time() + 10); lastT = null; }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); v.seek(Math.max(0, v.time() - 10)); lastT = null; }
      else if (e.key === 'f') full();
    });

    // ── once a second: clock, seek bar and real watch time (seeking does not count as watching) ──
    const clock = setInterval(() => {
      if (dead) return;
      const t = v.time(), d = v.duration();
      if (v.playing() && lastT != null) { const dt = t - lastT; if (dt > 0 && dt < 3) watched += dt; }
      lastT = v.playing() ? t : null;
      if (v.own) return;
      if (!dragging) { q('time').textContent = fmt(t); if (d) seek.value = String(Math.round((t / d) * 1000)); }
      q('dur').textContent = fmt(d);
    }, 1000);

    // ── PART 4: watermark that moves, and pauses the video if someone hides it ──
    const markText = `${data.watermark}  ·  ${data.email || ''}  ·  ${new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`;
    let wm, corner;
    const makeMarks = () => {
      wm && wm.remove(); corner && corner.remove();
      wm = el('div', 'wm'); wm.textContent = markText; wm.setAttribute('aria-hidden', 'true');
      corner = el('div', 'wm2'); corner.textContent = data.email || data.watermark; corner.setAttribute('aria-hidden', 'true');
      wrap.appendChild(wm); wrap.appendChild(corner); place();
    };
    const place = () => { if (!wm) return; wm.style.left = (4 + Math.random() * 52) + '%'; wm.style.top = (6 + Math.random() * 72) + '%'; };
    let moveT; const mover = () => { place(); moveT = setTimeout(mover, 10000 + Math.random() * 10000); };
    makeMarks(); moveT = setTimeout(mover, 10000 + Math.random() * 10000);
    const visible = (n) => { if (!n || !wrap.contains(n) || n.textContent.trim() === '') return false;
      const cs = getComputedStyle(n), r = n.getBoundingClientRect();
      return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) >= 0.15 && r.width > 20 && r.height > 6 && !n.hidden; };
    let strikes = 0;
    const guard = () => {
      if (dead) return;
      if (visible(wm) && visible(corner) && wm.textContent === markText) return;
      strikes++; v.pause(); makeMarks();
      hooks.notice && hooks.notice('The name on the video is required. The video was paused.');
      if (strikes >= 3) stop('tamper');
    };
    const mo = new MutationObserver(() => setTimeout(guard, 0));
    mo.observe(wrap, { childList: true, subtree: true, attributes: true, characterData: true });
    const guardT = setInterval(guard, 2000);

    // ── PARTS 5 and 7: heartbeat ──
    let beating = false;
    async function beat() {
      if (dead || beating || !data.play_id) return; beating = true;
      try {
        const r = await hooks.beat(data.play_id, Math.floor(v.time()), Math.floor(watched), Math.floor(v.duration()) || null);
        if (r && r.ok === false) stop(r.reason || 'closed');
        else if (r && r.percent != null && hooks.progress) hooks.progress(r.percent, r.completed);
      } catch { /* network blip: try again next beat */ }
      beating = false;
    }
    const beatT = setInterval(beat, (data.beat_seconds || 15) * 1000);

    function stop(reason) {
      if (dead) return;
      v.pause();
      const msg = { replaced: ['Playing on another screen', 'This lecture started on another device or tab. Only one screen can play at a time.'],
        expired: ['Paused for too long', 'Tap below to carry on from where you stopped.'],
        no_access: ['Access ended', 'Your access to this lecture has ended. Please contact your teacher.'],
        tamper: ['Video stopped', 'The video stopped because the name on it was hidden.'],
        error: ['Could not load the video', 'Check your internet and try again.'],
        closed: ['Video closed', 'Tap below to open it again.'] }[reason] || ['Video stopped', 'Tap below to open it again.'];
      stopScr.innerHTML = `<div><b>${msg[0]}</b><p>${msg[1]}</p>${reason === 'no_access' ? '' : '<button class="btn" data-p="reload">Play again</button>'}</div>`;
      stopScr.hidden = false; endScr.hidden = true; cover.hidden = true;
      destroy();
      if (reason === 'tamper' || reason === 'error') hooks.end && hooks.end(data.play_id);
      hooks.stopped && hooks.stopped(reason);
    }
    stopScr.addEventListener('click', (e) => { if (e.target.closest('[data-p=reload]')) hooks.reload && hooks.reload(); });

    function destroy() {
      if (dead) return; dead = true;
      clearInterval(clock); clearInterval(beatT); clearInterval(guardT); clearTimeout(moveT); mo.disconnect();
      try { v.destroy(); } catch {}
    }
    return {
      pause: () => v.pause(), playing: () => v.playing(),
      // leaving the lesson: save the last position, then free the stream slot
      destroy: () => {
        if (dead) return;
        const pos = Math.floor(v.time()), w = Math.floor(watched), d = Math.floor(v.duration()) || null;
        destroy();
        Promise.resolve().then(() => hooks.beat(data.play_id, pos, w, d)).catch(() => {}).finally(() => hooks.end && hooks.end(data.play_id));
      },
      get watched() { return watched; }, adapter: v,
    };
  }

  window.AperioPlayer = { mount, fmt };
})();
