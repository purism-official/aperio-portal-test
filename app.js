// Aperio live portal. Screens for students, parents and the teacher, wired to window.API.
(function () {
  const C = window.APERIO_CONFIG, A = window.API, $ = (s) => document.querySelector(s);
  const S = { me: null, academy: null, mode: 'student', auth: 'login', err: '', msg: '', email: '', keep: true, blocked: null,
    afterPw: false, busy: false, cache: {}, modal: null, rmDev: null };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const pwOk = (p) => p.length >= 8 && /\d/.test(p) && /[a-z]/i.test(p);
  const day = (d) => d ? new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '';
  const when = (d) => { if (!d) return 'never'; const t = new Date(d), n = new Date(), y = new Date(n - 864e5);
    const hm = t.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s?([ap])\.?m\.?/i, ' $1m');
    return t.toDateString() === n.toDateString() ? 'Today, ' + hm : t.toDateString() === y.toDateString() ? 'Yesterday, ' + hm : day(t) + ', ' + hm; };
  const initials = (n) => String(n).split(/\s+/).filter(Boolean).slice(-2).map((x) => x[0]).join('').toUpperCase();
  const route = () => (location.hash.slice(1) || '').split('/');
  const go = (h) => { if (location.hash === '#' + h) render(); else location.hash = h; };
  let toastT; const toast = (m) => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3400); };
  const icon = (p) => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const I = { home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>', book: '<path d="M4 4h11a3 3 0 0 1 3 3v13H7a3 3 0 0 1-3-3z"/><path d="M4 17a3 3 0 0 1 3-3h11"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>', laptop: '<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/>',
    play: '<path d="M7 4l13 8-13 8z"/>', file: '<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6"/>', check: '<path d="M5 12l5 5 9-10"/>', full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>' };

  // ───────── session ─────────
  let checking = null;
  async function afterSignIn() {
    if (checking) return checking;
    checking = (async () => {
      try {
        const res = await A.registerDevice(S.mode);
        if (res.status === 'ok') {
          try { localStorage.setItem('aperio-mode', res.member.role === 'teacher' ? 'teacher' : res.member.role === 'parent' ? 'parent' : 'student'); } catch {}
          S.me = res.member; S.academy = res.academy; S.auth = 'login'; S.err = ''; S.blocked = null;
          if (S.afterPw) { S.afterPw = false; go('set-password'); } else if (['signin', 'parent', 'teacher', ''].includes(route()[0])) go('home'); else render();
          startHeartbeat(); return;
        }
        S.afterPw = false;
        if (res.status === 'limit') { S.blocked = res; S.auth = 'blocked'; render(); return; }
        await A.signOut(); S.me = null;
        S.auth = 'login';
        S.err = res.status === 'wrong_role' ? (res.role === 'teacher' ? 'This is a teacher account. Teachers sign in on the teacher portal link.' : res.role === 'parent' ? 'This is a parent account. Please use Parent sign in.' : 'This is a student account. Please use Student sign in.')
          : res.status === 'paused' ? `Your access is paused. Please contact ${C.teacherShort}.`
          : res.status === 'signed_out' ? 'Your session ended. Please sign in again.'
          : `This account isn't registered with ${C.academyName}. Ask ${C.teacherShort} to add your Gmail.`;
        S.switchTo = res.status === 'wrong_role' ? res.role : null;
        render();
      } catch (e) { S.afterPw = false; S.err = 'We could not reach the portal. Check your internet and try again.'; render(); }
      finally { checking = null; }
    })();
    return checking;
  }
  let hb;
  function startHeartbeat() {
    clearInterval(hb);
    const check = async () => { if (!S.me) return; try { const r = await A.status(); if (!r.ok) forceOut(r.reason); } catch {} };
    hb = setInterval(check, 120000);
    document.onvisibilitychange = () => { if (!document.hidden) check(); };
  }
  async function forceOut(reason) {
    clearInterval(hb); await A.signOut(); S.me = null; S.auth = 'login';
    S.msg = reason === 'paused' ? `Your access was paused by ${C.teacherShort}.` : reason === 'device_removed' ? 'You were signed out because this device was removed from your account.' : 'Your session ended. Please sign in again.';
    go(S.mode === 'teacher' ? 'teacher' : S.mode === 'parent' ? 'parent' : 'signin');
  }

  // ───────── sign in screens ─────────
  // Which sign in page is in use. Inside the portal (#home, #courses...) the hash doesn't say, so the
  // mode from the last successful sign in on this browser is used; otherwise a teacher who refreshes
  // the dashboard would be treated as a student.
  const savedMode = () => { try { return localStorage.getItem('aperio-mode') || ''; } catch { return ''; } };
  const modeOf = () => { const r = route()[0];
    if (r === 'teacher' || r === 'parent') return r;
    if (r === 'signin') return 'student';
    const m = savedMode(); return m === 'teacher' || m === 'parent' ? m : 'student'; };
  function signinView() {
    const m = S.mode, title = m === 'teacher' ? 'Teacher portal' : m === 'parent' ? 'Parent sign in' : 'Student sign in';
    const sub = m === 'teacher' ? 'Sign in to manage your courses, students and lectures.' : m === 'parent' ? `Use the email ${C.teacherShort} registered for you as a parent.` : `Use the Gmail address ${C.teacherShort} registered for you.`;
    const err = S.err ? `<p class="err" role="alert">${esc(S.err)}</p>${S.switchTo ? `<button class="btn ghost" data-go="${S.switchTo === 'teacher' ? 'teacher' : S.switchTo === 'parent' ? 'parent' : 'signin'}">Go to ${S.switchTo === 'teacher' ? 'teacher portal' : S.switchTo + ' sign in'}</button>` : ''}` : '';
    let body;
    if (S.auth === 'code') body = `<div><h1>Check your email</h1><p class="muted">If <b>${esc(S.email)}</b> is registered, we've sent it a sign in email. It can take a minute, and sometimes lands in Spam.</p><p class="muted small">If the email has a <b>6 digit code</b>, type it below. If it has a <b>Log In</b> button, open it on this same phone or laptop, in this same browser, and you'll be signed in.</p></div>
      <form class="stack" data-submit="verify"><label class="field">6 digit code<input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" class="code" placeholder="000000" required></label>${err}
      <button class="btn lg" ${S.busy ? 'disabled' : ''}>Verify code</button></form>
      <div class="row between"><button class="link" data-act="resend">Send a new code</button><button class="link" data-act="back">Back to sign in</button></div>`;
    else if (S.auth === 'forgot') body = `<div><h1>Reset your password</h1><p class="muted">Also for your first sign in. Enter your registered Gmail and we'll email you a 6 digit code.</p></div>
      <form class="stack" data-submit="send"><label class="field">Email<input id="femail" type="email" autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(S.email)}" required></label>${err}
      <button class="btn lg" ${S.busy ? 'disabled' : ''}>Email me a code</button></form><button class="link" data-act="back">Back to sign in</button>`;
    else if (S.auth === 'blocked') {
      const b = S.blocked;
      body = `<div><span class="tag bad">Device limit reached</span><h1>This account is already on ${b.devices.length} devices</h1><p class="muted">${C.teacherShort} allows ${b.limit} devices per student so logins can't be shared. You're signing in on: <b>${esc(A.deviceLabel())}</b>.</p></div>
      <div class="list">${b.devices.map((d) => `<div class="item">${devIcon(d.label)}<div class="grow"><b>${esc(d.label)}</b><span class="muted small">Last active ${when(d.last_seen_at)}</span></div>${b.can_swap ? `<button class="btn ghost sm" data-act="swap" data-id="${d.id}">Remove it</button>` : ''}</div>`).join('')}</div>
      ${b.can_swap ? `<p class="muted small">Removing a device signs it out and lets you use this one. You can do this ${b.removals_per_month === 1 ? 'once' : (b.removals_per_month || 1) + ' times'} every 30 days${b.removals_left != null ? `, ${b.removals_left} left now` : ''}.</p>` : `<p class="note">You already removed ${b.removals_per_month > 1 ? 'devices' : 'a device'} recently. Your next removal opens on ${day(b.next_swap)}. Until then, ${C.teacherShort} can reset your devices.</p>`}
      ${b.request_pending || S.requested ? `<p class="note ok">Request sent to ${C.teacherShort}. Sign in again once she approves it.</p>` : `<button class="btn ${b.can_swap ? 'ghost' : ''}" data-act="request">Ask ${C.teacherShort} to reset my devices</button>`}
      <button class="link" data-act="cancelBlocked">Back to sign in</button>`;
    } else {
      const g = S.googleOn !== false && (!S.academy || S.academy.allow_google !== false), p = !S.academy || S.academy.allow_password !== false;
      body = `${m !== 'teacher' ? `<div class="seg"><button data-go="signin" aria-pressed="${m === 'student'}">Student</button><button data-go="parent" aria-pressed="${m === 'parent'}">Parent</button></div>` : ''}
      <div><h1>${title}</h1><p class="muted">${sub}</p></div>${S.msg ? `<p class="note">${esc(S.msg)}</p>` : ''}
      ${g ? `<button class="gbtn" data-act="google">${icon(I.user)} Continue with Google</button>` : ''}${g && p ? '<div class="or">or use your password</div>' : ''}
      ${p ? `<form class="stack" data-submit="login"><label class="field">Email<input id="email" type="email" autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(S.email)}" required></label>
      <label class="field">Password<span class="pw"><input id="pw" type="password" autocomplete="current-password" autocapitalize="none" required><button type="button" class="eye" data-act="eye">Show</button></span></label>
      <label class="chk"><input id="keep" type="checkbox" ${S.keep ? 'checked' : ''}> Keep me signed in on this device</label>${err}
      <button class="btn lg" ${S.busy ? 'disabled' : ''}>Sign in</button>
      <button type="button" class="link center" data-act="forgot">Forgot your password, or first time here? Get a code by email</button></form>` : err}`;
    }
    const pts = m === 'teacher' ? ['Upload lectures, notes and tests', 'Only you can download the original files', 'Approve student logins and device resets', 'Every lecture protected with the student’s name']
      : [`Only students registered by ${C.teacherShort} can sign in`, 'Sign in with your own Gmail account', 'Each student account works on a limited number of devices', 'Lectures and notes play inside the portal only'];
    return `<div class="signin"><section class="l"><a class="mark" href="${esc(C.websiteUrl)}"><span class="logo">${esc(C.initials)}</span><span><b>${esc(C.academyName)}</b><small>Back to website</small></span></a>
      <div><blockquote>${m === 'teacher' ? '“Your academy, run from one dashboard.”' : '“Every lecture, mark and doubt, in one place.”'}</blockquote><ul class="pts">${pts.map((x) => `<li>${x}</li>`).join('')}</ul></div>
      <p class="small faint">Portal by Aperio, Karachi.</p></section><section class="r">${body}</section></div>`;
  }
  const removals = () => { const n = S.academy && S.academy.device_removals_per_month; return n == null ? 'a limited number of devices' : n === 1 ? 'one device' : n + ' devices'; };
  const devIcon = (label) => `<span class="dev">${icon(/Phone|Tablet/.test(label) ? I.phone : I.laptop)}</span>`;

  // ───────── portal shell ─────────
  function nav() {
    const r = S.me.role;
    const items = r === 'teacher' ? [['home', 'Dashboard', I.home], ['courses', 'Courses', I.book], ['students', 'Students and logins', I.users], ['account', 'My account', I.user]]
      : r === 'parent' ? [['home', 'Overview', I.home], ['account', 'My account', I.user]]
      : [['home', 'My courses', I.book], ['account', 'My account', I.user]];
    const cur = route()[0] === 'course' || route()[0] === 'watch' || route()[0] === 'notes' ? (r === 'teacher' ? 'courses' : 'home') : route()[0];
    return items.map(([h, l, ic]) => `<a href="#${h}" class="nav ${cur === h ? 'on' : ''}">${icon(ic)}<span>${l}</span>${h === 'students' && S.cache.reqCount ? `<i class="count">${S.cache.reqCount}</i>` : ''}</a>`).join('');
  }
  function shell(body) {
    return `<div class="shell"><aside class="side"><div class="mark"><span class="logo">${esc(C.initials)}</span><span><b>${esc(C.academyName)}</b><small>${S.me.role === 'teacher' ? 'Teacher portal' : S.me.role === 'parent' ? 'Parent portal' : 'Student portal'}</small></span></div><nav>${nav()}</nav></aside>
      <div class="main"><header class="top"><div class="who"><span class="av">${initials(S.me.name)}</span><span><b>${esc(S.me.name)}</b><small>${S.me.role === 'student' && S.me.roll_no ? 'Roll ' + String(S.me.roll_no).padStart(2, '0') : S.me.role === 'teacher' ? 'Teacher' : S.me.role === 'parent' ? 'Parent' : 'Student'}</small></span></div>
      <button class="btn ghost sm" data-act="signout">Sign out</button></header><main id="main">${body}</main></div></div>`;
  }
  const head = (t, sub, act = '') => `<div class="vh"><div><h1>${t}</h1>${sub ? `<p class="muted">${sub}</p>` : ''}</div>${act ? `<div class="row">${act}</div>` : ''}</div>`;
  const loading = () => '<p class="muted pad">Loading…</p>';
  const empty = (t) => `<div class="empty">${t}</div>`;

  // ───────── student and parent ─────────
  async function homeStudent() {
    const [courses, cp] = await Promise.all([A.courses(), A.courseProgress().catch(() => [])]);
    const pc = (id) => cp.find((x) => x.course === id) || { done: 0, total: 0, percent: 0 };
    return head(`Assalam o Alaikum, ${esc(S.me.name.split(' ')[0])}`, 'Your courses. Lectures play here only and carry your name.') +
      (courses.length ? `<div class="grid">${courses.map((c) => { const p = pc(c.id); return `<a class="card tile" href="#course/${c.id}"><span class="tico">${icon(I.book)}</span><b>${esc(c.title)}</b>
        <span class="meter" role="progressbar" aria-valuenow="${p.percent}" aria-valuemin="0" aria-valuemax="100" aria-label="Course progress"><i style="width:${p.percent}%"></i></span>
        <span class="muted small">${p.total ? `${p.done} of ${p.total} lectures done, ${p.percent}%` : 'Open course'}</span></a>`; }).join('')}</div>`
        : empty(`You're not enrolled in a course yet. ${C.teacherShort} will add you soon.`));
  }
  async function homeParent() {
    const [courses, prog] = await Promise.all([A.courses(), A.progress()]);
    const done = prog.filter((p) => p.completed).length;
    return head(`Assalam o Alaikum, ${esc(S.me.name)}`, 'Your child’s courses and progress.') +
      `<div class="kpis"><div class="kpi"><strong>${courses.length}</strong><span>Courses</span></div><div class="kpi"><strong>${done}</strong><span>Lectures completed</span></div><div class="kpi"><strong>${prog.length ? when(prog.map((p) => p.updated_at).sort().pop()) : 'None yet'}</strong><span>Last studied</span></div></div>
      <section class="card"><h2>Courses</h2>${courses.length ? `<div class="list">${courses.map((c) => `<div class="item"><span class="tico">${icon(I.book)}</span><b class="grow">${esc(c.title)}</b></div>`).join('')}</div>` : '<p class="muted">Not enrolled yet.</p>'}</section>`;
  }
  async function courseStudent(id) {
    const [courses, lects, notes, prog] = await Promise.all([A.courses(), A.lectures(id), A.notes(id), A.progress()]);
    const c = courses.find((x) => x.id === id); if (!c) return empty('This course is not available.');
    const done = new Set(prog.filter((p) => p.completed).map((p) => p.lecture_id));
    const pct = (id) => (prog.find((p) => p.lecture_id === id) || {}).percent || 0;
    lects.forEach((l) => { (S.cache.titles ||= {})[l.id] = { title: l.title, course: id }; });
    const topics = [...new Set(lects.map((l) => l.topic || 'Lectures'))];
    return `<a class="crumb" href="#home">My courses</a>` + head(esc(c.title), `${lects.length} lecture${lects.length === 1 ? '' : 's'}, ${done.size ? done.size + ' done' : 'none done yet'}.`) +
      `<div class="cols"><div class="stack">${topics.map((t) => `<section class="card"><h2>${esc(t)}</h2><div class="list">${lects.filter((l) => (l.topic || 'Lectures') === t).map((l, i) => `<a class="item lec" href="#watch/${l.id}"><span class="num ${done.has(l.id) ? 'done' : ''}">${done.has(l.id) ? icon(I.check) : i + 1}</span><b class="grow">${esc(l.title)}</b>${!done.has(l.id) && pct(l.id) ? `<span class="muted small">${pct(l.id)}%</span>` : ''}${icon(I.play)}</a>`).join('')}</div></section>`).join('') || empty('No lectures released yet.')}</div>
      <section class="card"><h2>Notes and papers</h2>${notes.filter((n) => n.page_count > 0).length ? `<div class="list">${notes.filter((n) => n.page_count > 0).map((n) => `<a class="item" href="#notes/${n.id}/${id}">${icon(I.file)}<span class="grow"><b>${esc(n.title)}</b><span class="muted small">${esc(n.kind)}, ${n.page_count} page${n.page_count === 1 ? '' : 's'}</span></span></a>`).join('')}</div>` : '<p class="muted">No notes yet.</p>'}</section></div>`;
  }
  // ───────── lesson page (Parts 3 to 7) ─────────
  let P = null; // the open player
  async function watch(id) {
    let data;
    const back = S.cache.titles && S.cache.titles[id] ? `#course/${S.cache.titles[id].course}` : (S.me.role === 'teacher' ? '#courses' : '#home');
    try { data = await A.play(id); } catch (e) {
      return `<a class="crumb" href="${back}">Back to course</a>` + empty(e.message === 'no_access' ? 'This lecture isn’t available to you. Your enrolment may have ended, or this device isn’t registered.' : e.message === 'signed_out' ? 'Please sign in again to watch this lecture.' : e.message === 'video_not_configured' ? 'This lecture is still being set up.' : 'We couldn’t load this lecture. Please try again.');
    }
    S.cache.play = { id, data, back };
    const t = S.cache.titles && S.cache.titles[id];
    return `<a class="crumb" href="${back}">Back to course</a>${t ? head(esc(t.title), '') : ''}
      <div class="lesson"><div class="vwrap" id="vwrap" aria-label="Lecture video"></div>
      <div class="row between pad-t"><p class="muted small">Screen recording and screenshots are not allowed. Your name floats on the video, so any recording shows who made it. Lectures play inside the portal only, on one screen at a time.</p>
      ${S.me.role === 'student' ? '<span class="tag" id="wprog">Progress saves as you watch</span>' : '<span class="tag">Teacher preview</span>'}</div></div>`;
  }
  function mountPlayer() {
    const st = S.cache.play, wrap = $('#vwrap'); if (!st || !wrap || !window.AperioPlayer) return;
    P = window.AperioPlayer.mount(wrap, st.data, {
      beat: (play, pos, w, d) => A.beat(play, pos, w, d),
      end: (play) => A.playEnd(play).catch(() => {}),
      back: () => go(st.back.slice(1)),
      reload: () => render(),
      notice: (m) => toast(m),
      stopped: (reason) => { if (reason === 'signed_out') forceOut('signed_out'); },
      progress: (pct, done) => { const e = $('#wprog'); if (e) { e.textContent = done ? 'Completed' : `Watched ${pct}%`; e.className = 'tag' + (done ? ' ok' : ''); } },
    });
  }
  function closePlayer() { if (P) { P.destroy(); P = null; } }
  async function notesView(noteId, courseId) {
    const notes = await A.notes(courseId); const n = notes.find((x) => x.id === noteId);
    if (!n || !n.page_count) return empty('These notes aren’t available.');
    S.cache.note = { n, page: 1, urls: await A.notePages(noteId, n.page_count) };
    return `<a class="crumb" href="#course/${courseId}">Back to course</a>` + head(esc(n.title), `${esc(n.kind)}, ${n.page_count} pages. Your name is on every page.`,
        n.allow_download ? `<button class="btn ghost" data-act="dlNote" data-id="${n.id}">Download PDF</button>` : '') +
      `<div class="pdf"><canvas id="page"></canvas></div><div class="row between pad-t"><button class="btn ghost" data-act="pg" data-d="-1">Previous page</button><span id="pgno" class="muted"></span><button class="btn ghost" data-act="pg" data-d="1">Next page</button></div>`;
  }
  function drawPage() {
    const st = S.cache.note, cv = $('#page'); if (!st || !cv) return;
    const img = new Image();
    img.onload = () => {
      cv.width = img.naturalWidth; cv.height = img.naturalHeight; const x = cv.getContext('2d'); x.drawImage(img, 0, 0);
      x.save(); x.globalAlpha = 0.13; x.fillStyle = '#2E5749'; x.font = `700 ${Math.round(cv.width / 26)}px sans-serif`; x.translate(cv.width / 2, cv.height / 2); x.rotate(-0.5);
      const mark = `${S.me.name}  ·  ${new Date().toLocaleDateString('en-GB')}`;
      for (let yy = -cv.height; yy < cv.height; yy += cv.width / 6) for (let xx = -cv.width; xx < cv.width; xx += cv.width / 1.6) x.fillText(mark, xx, yy);
      x.restore();
    };
    img.src = st.urls[st.page - 1]; $('#pgno').textContent = `Page ${st.page} of ${st.urls.length}`;
  }

  // ───────── account ─────────
  async function account() {
    const devices = await A.myDevices(S.me.id);
    return head('My account', 'Your sign in details and the devices signed in to your account.') +
      `<div class="cols"><section class="card"><h2>${esc(S.me.name)}</h2><p class="muted">${esc(S.me.email)}</p>
      <h3 class="pad-t">Change or create your password</h3><form class="stack" data-submit="setpw"><label class="field">New password<input id="np1" type="password" autocomplete="new-password" required></label>
      <ul class="rules" id="rules"><li data-r="len">At least 8 characters</li><li data-r="let">A letter</li><li data-r="num">A number</li></ul>
      <label class="field">Confirm new password<input id="np2" type="password" autocomplete="new-password" required></label><p class="err" id="pwerr" hidden></p><button class="btn">Save password</button></form></section>
      <section class="card"><h2>Your devices ${S.me.role === 'student' ? `<small>${devices.length} of ${S.academy.device_limit}</small>` : ''}</h2><div class="list">${devices.map((d) => `<div class="item">${devIcon(d.label)}<div class="grow"><b>${esc(d.label)}</b><span class="muted small">${d.this_session ? '<b class="ok">This device</b> · ' : ''}Last active ${when(d.last_seen_at)}</span></div><button class="btn ghost sm ${S.rmDev === d.id ? 'danger' : ''}" data-act="rmdev" data-id="${d.id}" data-me="${d.this_session ? 1 : 0}">${S.rmDev === d.id ? 'Confirm' : 'Remove'}</button></div>`).join('')}</div>
      ${S.me.role === 'student' ? `<p class="muted small pad-t">Signing out doesn't free a slot, removing a device does. Students can remove ${removals()} every 30 days. Need more? Ask ${C.teacherShort}.</p>` : ''}</section></div>`;
  }
  const setPwView = () => `<div class="narrow">${head('Choose a password', 'So you can sign in with your email and password next time. You can skip this if you use Google.')}
    <form class="card stack" data-submit="setpw"><label class="field">New password<input id="np1" type="password" autocomplete="new-password" required></label><ul class="rules" id="rules"><li data-r="len">At least 8 characters</li><li data-r="let">A letter</li><li data-r="num">A number</li></ul>
    <label class="field">Confirm new password<input id="np2" type="password" autocomplete="new-password" required></label><p class="err" id="pwerr" hidden></p><div class="row"><button class="btn">Save password</button><a class="btn ghost" href="#home">Skip for now</a></div></form></div>`;

  // ───────── teacher ─────────
  async function teacherData(force) {
    if (!force && S.cache.t && Date.now() - S.cache.t.at < 15000) return S.cache.t;
    const safe = (p) => p.catch(() => []);
    const [members, devices, requests, academy, courses, watch, week, lectsAll] = await Promise.all([A.members(), A.allDevices(), A.requests(), A.academy(), A.courses(),
      safe(A.watchProgress()), safe(A.recentPlays(7)), safe(A.allLectures())]);
    S.academy = { ...S.academy, ...academy }; S.cache.reqCount = requests.length;
    return (S.cache.t = { members, devices, requests, academy, courses, watch, week, lectsAll, at: Date.now() });
  }
  // ───────── watch time ─────────
  const dur = (s) => { s = Math.round(s || 0); if (s > 0 && s < 60) return 'under 1 min'; const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h} h ${m} min` : `${m} min`; };
  function watchOf(t, memberId, courseId) {
    const inCourse = (lid) => !courseId || (t.lectsAll.find((l) => l.id === lid) || {}).course_id === courseId;
    const rows = t.watch.filter((p) => p.member_id === memberId && inCourse(p.lecture_id));
    return {
      total: rows.reduce((a, p) => a + (p.seconds || 0), 0),
      week: t.week.filter((p) => p.member_id === memberId && inCourse(p.lecture_id)).reduce((a, p) => a + (p.watched_s || 0), 0),
      done: rows.filter((p) => p.completed).length,
      last: rows.map((p) => p.updated_at).sort().pop() || null,
      rows,
    };
  }
  async function homeTeacher() {
    const t = await teacherData(true), st = t.members.filter((m) => m.role === 'student');
    return head(`Assalam o Alaikum, ${esc(S.me.name.split(' ').slice(-2).join(' '))}`, 'Your academy at a glance.', '<a class="btn" href="#courses">Upload a lecture</a><a class="btn ghost" href="#students">Add a student</a>') +
      `<div class="kpis"><a class="kpi" href="#students"><strong>${st.filter((m) => m.status === 'active').length}</strong><span>Active students</span></a><a class="kpi" href="#students"><strong>${st.filter((m) => m.status === 'invited').length}</strong><span>Invited, not signed in yet</span></a>
      <a class="kpi" href="#students"><strong>${t.requests.length}</strong><span>Device reset requests</span></a><a class="kpi" href="#courses"><strong>${t.courses.length}</strong><span>Courses</span></a><a class="kpi" href="#students"><strong>${dur(t.week.reduce((a, p) => a + (p.watched_s || 0), 0))}</strong><span>Watched by students, last 7 days</span></a></div>`;
  }
  async function students() {
    const t = await teacherData(), devs = (id) => t.devices.filter((d) => d.member_id === id), q = (S.cache.q || '').toLowerCase();
    const alerts = await A.teacherAlerts().catch(() => []);
    const why = { many_networks: (a) => `played from ${a.networks} different internet connections`, streams_kicked: (a) => `${a.kicked} streams stopped because another screen started`, too_much_watching: (a) => `${a.hours} hours watched` };
    const people = t.members.filter((m) => m.role !== 'teacher');
    const tag = (m) => `<span class="tag ${m.status === 'active' ? 'ok' : m.status === 'invited' ? 'warn' : 'bad'}">${m.status === 'active' ? 'Active' : m.status === 'invited' ? 'Invited' : 'Paused'}</span>`;
    return head('Students and logins', `Only the emails on this list can sign in. Each student works on up to ${t.academy.device_limit} devices.`, '<button class="btn" data-act="addMember">Add a student or parent</button>') +
      (alerts.length ? `<section class="card alertline"><h2>Accounts that may be shared <small>last 24 hours</small></h2><div class="list">${alerts.map((a) => `<div class="item"><span class="av">${initials(a.name)}</span><div class="grow"><b>${esc(a.name)}</b><span class="muted small block">${a.reasons.map((r) => why[r] ? why[r](a) : r).join(', ')}</span></div><button class="btn ghost sm" data-act="manage" data-id="${a.member}">Check</button></div>`).join('')}</div>
        <p class="muted small pad-t">Signing them out of all devices, or pausing access, stops sharing straight away.</p></section>` : '') +
      (t.requests.length ? `<section class="card warnline"><h2>Device reset requests</h2><div class="list">${t.requests.map((r) => { const m = t.members.find((x) => x.id === r.member_id) || { name: 'Unknown' };
        return `<div class="item"><span class="av">${initials(m.name)}</span><div class="grow"><b>${esc(m.name)}</b><span class="muted small">“${esc(r.reason)}” ${when(r.created_at)}</span></div><button class="btn sm" data-act="approve" data-id="${r.id}">Approve</button><button class="btn ghost sm" data-act="decline" data-id="${r.id}">Decline</button></div>`; }).join('')}</div></section>` : '') +
      `<div class="cols wide"><section class="card"><div class="row between"><h2>Registered emails</h2><input id="q" type="search" placeholder="Search name or email" value="${esc(S.cache.q || '')}" aria-label="Search"></div>
      <div class="table"><table><thead><tr><th>Name</th><th>Status</th><th>Devices</th><th>Watch time</th><th></th></tr></thead><tbody>${people.filter((m) => !q || (m.name + ' ' + m.email).toLowerCase().includes(q)).map((m) => `<tr><td><b>${esc(m.name)}</b>${m.role === 'parent' ? ' <span class="tag">Parent</span>' : ''}<span class="muted small block">${esc(m.email)}</span></td>
      <td>${tag(m)}<span class="muted small block">${m.last_sign_in_at ? when(m.last_sign_in_at) : 'Never signed in'}</span></td><td>${m.role === 'student' ? `<span class="${devs(m.id).length >= t.academy.device_limit ? 'full' : ''}">${devs(m.id).length} of ${t.academy.device_limit}</span>` : devs(m.id).length}</td>
      <td>${m.role === 'student' ? (() => { const w = watchOf(t, m.id); return `<b>${dur(w.total)}</b><span class="muted small block">${w.week ? dur(w.week) + ' this week' : 'None this week'}${w.last ? ', last ' + when(w.last) : ''}</span>`; })() : ''}</td>
      <td><button class="btn ghost sm" data-act="manage" data-id="${m.id}">Manage</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">No students yet. Add your first one.</td></tr>'}</tbody></table></div></section>
      <section class="card"><h2>Sign in settings</h2><p class="small b">Devices per student</p><div class="seg">${[2, 3].map((n) => `<button data-act="limit" data-n="${n}" aria-pressed="${t.academy.device_limit === n}">${n} devices</button>`).join('')}</div>
      <p class="small b pad-t">Shown on your sign in page</p><label class="chk"><input type="checkbox" id="setG" ${t.academy.allow_google ? 'checked' : ''}> Continue with Google</label><label class="chk"><input type="checkbox" id="setP" ${t.academy.allow_password ? 'checked' : ''}> Email and password</label>
      <p class="small b pad-t">Device removals a student can do alone, every 30 days</p><div class="seg">${[0, 1, 2, 3].map((n) => `<button data-act="removals" data-n="${n}" aria-pressed="${(t.academy.device_removals_per_month ?? 2) === n}">${n}</button>`).join('')}</div>
      <p class="muted small">After that, they ask you to reset their devices.</p></section></div>`;
  }
  function manageModal(id) {
    const t = S.cache.t, m = t.members.find((x) => x.id === id); if (!m) return '';
    const devs = t.devices.filter((d) => d.member_id === id), child = m.child_id && t.members.find((x) => x.id === m.child_id);
    return `<div class="mcard"><div class="row between"><div><h2>${esc(m.name)}</h2><p class="muted">${esc(m.email)}${child ? ', parent of ' + esc(child.name) : ''}</p></div><button class="btn ghost sm" data-act="close">Close</button></div>
      <h3>Devices</h3>${devs.length ? `<div class="list">${devs.map((d) => `<div class="item">${devIcon(d.label)}<div class="grow"><b>${esc(d.label)}</b><span class="muted small">Last active ${when(d.last_seen_at)}</span></div><button class="btn ghost sm" data-act="tRmDev" data-id="${d.id}" data-m="${id}">Remove</button></div>`).join('')}</div>` : '<p class="muted small">Not signed in on any device.</p>'}
      ${m.role === 'student' ? (() => { const w = watchOf(t, id); const title = (lid) => (t.lectsAll.find((l) => l.id === lid) || {}).title || 'Lecture';
        return `<h3>Watch time</h3><div class="kpis mini"><div class="kpi"><strong>${dur(w.total)}</strong><span>All time</span></div><div class="kpi"><strong>${dur(w.week)}</strong><span>Last 7 days</span></div><div class="kpi"><strong>${w.done}</strong><span>Lectures finished</span></div></div>
        ${w.rows.length ? `<div class="plays">${w.rows.slice().sort((x, y) => (y.updated_at || '').localeCompare(x.updated_at || '')).map((p) => `<div><b>${esc(title(p.lecture_id))}</b><span class="muted small">${dur(p.seconds)} watched · ${p.percent || 0}%${p.completed ? ' · <b class="ok">finished</b>' : ''} · ${when(p.updated_at)}</span></div>`).join('')}</div>` : '<p class="muted small">Hasn’t watched any lecture yet.</p>'}`; })() : ''}
      ${m.role === 'student' ? `<h3>Recent lecture plays</h3>${!S.cache.plays || !S.cache.plays[id] ? '<p class="muted small">Loading…</p>' : S.cache.plays[id].length ? `<div class="plays">${S.cache.plays[id].slice(0, 8).map((p) => `<div><b>${esc(p.lecture)}</b><span class="muted small">${when(p.started_at)} · ${esc(p.device)} · ${esc(p.ip || 'unknown IP')}${p.end_reason === 'replaced' ? ' · <b class="warnc">stopped by another screen</b>' : ''}</span></div>`).join('')}</div>` : '<p class="muted small">No lectures played yet.</p>'}` : ''}
      <form class="stack" data-submit="editMember" data-id="${id}"><label class="field">Name<input id="eName" value="${esc(m.name)}" required></label><label class="field">Email<input id="eEmail" type="email" value="${esc(m.email)}" required></label>
      <p class="muted small">Changing the email signs the old account out and makes this a new invite.</p><button class="btn ghost">Save details</button></form>
      <div class="grid2"><button class="btn ghost" data-act="tReset" data-id="${id}" ${devs.length ? '' : 'disabled'}>Sign out of all devices</button><button class="btn ghost" data-act="pause" data-id="${id}">${m.status === 'paused' ? 'Restore access' : 'Pause access'}</button>
      <button class="btn ghost danger" data-act="removeMember" data-id="${id}">${S.cache.rmConfirm === id ? 'Click again to remove' : 'Remove login'}</button></div>
      <p class="muted small">Pausing signs them out at once. Their progress is kept.</p></div>`;
  }
  function addModal() {
    const t = S.cache.t, kids = t.members.filter((m) => m.role === 'student'), par = S.cache.addRole === 'parent';
    return `<div class="mcard"><h2>Add a ${par ? 'parent' : 'student'}</h2><div class="seg"><button data-act="addRole" data-r="student" aria-pressed="${!par}">Student</button><button data-act="addRole" data-r="parent" aria-pressed="${par}">Parent</button></div>
      <form class="stack" data-submit="addMember"><label class="field">Full name<input id="aName" required maxlength="80"></label><label class="field">Gmail address<input id="aEmail" type="email" autocapitalize="none" spellcheck="false" required></label>
      ${par ? `<label class="field">Child<select id="aChild">${kids.map((k) => `<option value="${k.id}">${esc(k.name)}</option>`).join('')}</select></label>` : `<label class="field">Roll number (optional)<input id="aRoll" type="number" min="1" max="999"></label>`}
      <p class="muted small">They sign in with Google straight away, or tap “first time here” on the sign in page to get a code and set a password.</p><p class="err" id="aErr" hidden></p>
      <div class="row"><button class="btn">Add</button><button type="button" class="btn ghost" data-act="close">Cancel</button></div></form></div>`;
  }
  async function coursesTeacher() {
    const t = await teacherData(true);
    return head('Courses', 'Create courses, upload lectures and notes, and choose who has access.') +
      `<form class="card row" data-submit="newCourse"><input id="cTitle" placeholder="New course name, for example Pure Mathematics 1" required maxlength="120" class="grow"><button class="btn">Create course</button></form>
      <div class="grid">${t.courses.map((c) => `<a class="card tile" href="#course/${c.id}"><span class="tico">${icon(I.book)}</span><b>${esc(c.title)}</b><span class="muted small">Manage</span></a>`).join('') || empty('No courses yet.')}</div>`;
  }
  async function courseTeacher(id) {
    const t = await teacherData(), c = t.courses.find((x) => x.id === id); if (!c) return empty('Course not found.');
    const [lects, notes, enrolled] = await Promise.all([A.lectures(id), A.notes(id), A.enrollments(id)]);
    S.cache.lects = lects; S.cache.courseNotes = notes;
    const kids = t.members.filter((m) => m.role === 'student'), live = lects.filter((l) => !l.deleted_at), gone = lects.filter((l) => l.deleted_at);
    const rel = (l) => !l.video_source ? '<span class="tag warn">Uploading</span>' : l.release_at && new Date(l.release_at) > new Date() ? `<span class="tag">Releases ${day(l.release_at)}</span>` : '<span class="tag ok">Live</span>';
    const released = live.filter((l) => !l.release_at || new Date(l.release_at) <= new Date()).length;
    const watchRows = kids.filter((k) => enrolled.includes(k.id)).map((k) => ({ k, w: watchOf(t, k.id, id) })).sort((x, y) => y.w.total - x.w.total);
    const watchCard = `<section class="card"><h2>Watch time <small>${watchRows.length} student${watchRows.length === 1 ? '' : 's'} with access</small></h2>${watchRows.length ? `<div class="table"><table><thead><tr><th>Student</th><th>Watched</th><th>Last 7 days</th><th>Lectures finished</th><th>Last watched</th></tr></thead><tbody>${watchRows.map(({ k, w }) => `<tr><td><b>${esc(k.name)}</b></td><td>${dur(w.total)}</td><td>${dur(w.week)}</td><td>${w.done} of ${released}</td><td>${w.last ? when(w.last) : '<span class="muted">Not started</span>'}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted small pad-t">Counted from real playing time only. Skipping ahead doesn’t count, and a lecture is finished at 90 percent watched.</p>` : '<p class="muted">Give students access to see their watch time.</p>'}</section>`;
    return `<a class="crumb" href="#courses">Courses</a>` + head(esc(c.title), `${live.length} lecture${live.length === 1 ? '' : 's'}, ${enrolled.length} student${enrolled.length === 1 ? '' : 's'} with access.`) + watchCard +
      `<section class="card"><h2>Upload a lecture</h2><form class="formgrid" data-submit="upload"><label class="field">Title<input id="uTitle" required maxlength="160"></label><label class="field">Topic<input id="uTopic" maxlength="120" placeholder="Functions"></label>
      <label class="field">Release on (optional)<input id="uDate" type="date"></label><label class="field">Video file<input id="uFile" type="file" accept="video/*" required></label>
      <div class="up" id="up" hidden><i></i></div><button class="btn">Upload</button></form>
      <details class="pad-t"${S.cache.ytOpen ? ' open' : ''}><summary class="b">Or add a lecture from YouTube</summary>
      <p class="muted small pad-t">Upload the video to your YouTube channel as <b>Unlisted</b>, turn on “Allow embedding”, then paste its link here. Students never see the link: the portal gets it from the server only after checking them.</p>
      <form class="formgrid pad-t" data-submit="ytLecture"><label class="field">Title<input id="yTitle" required maxlength="160"></label><label class="field">Topic<input id="yTopic" maxlength="120"></label>
      <label class="field">Release on (optional)<input id="yDate" type="date"></label><label class="field">YouTube link<input id="yLink" required placeholder="https://youtu.be/..." autocapitalize="none" spellcheck="false"></label>
      <p class="err" id="yErr" hidden></p><button class="btn">Add lecture</button></form></details></section>
      <div class="cols"><section class="card"><h2>Lectures</h2><div class="list">${live.map((l) => `<div class="item"><span class="grow"><b>${esc(l.title)}</b><span class="muted small block">${esc(l.topic || '')}</span></span>${rel(l)}
        <a class="btn ghost sm" href="#watch/${l.id}">Preview</a><button class="btn ghost sm" data-act="editLec" data-id="${l.id}">Edit</button></div>`).join('') || '<p class="muted">No lectures yet.</p>'}</div>
        ${gone.length ? `<p class="muted small pad-t">${gone.length} deleted: ${gone.map((l) => `${esc(l.title)} <button class="link" data-act="restoreLec" data-id="${l.id}">Restore</button>`).join(', ')}</p>` : ''}</section>
      <section class="card"><h2>Who has access</h2><div class="list">${kids.map((k) => `<label class="item chk"><input type="checkbox" data-enroll="${k.id}" ${enrolled.includes(k.id) ? 'checked' : ''}> <span class="grow">${esc(k.name)}</span></label>`).join('') || '<p class="muted">Add students first.</p>'}</div></section></div>
      <section class="card"><h2>Notes and papers</h2><form class="formgrid" data-submit="noteUp"><label class="field">Title<input id="nTitle" required maxlength="160"></label><label class="field">Type<select id="nKind"><option>Notes</option><option>Topical past papers</option><option>Mark schemes</option><option>Formula sheets</option></select></label>
      <label class="field">PDF file<input id="nFile" type="file" accept="application/pdf" required></label><div class="up" id="nup" hidden><i></i></div><button class="btn">Upload</button></form>
      <p class="muted small pad-t">Notes are view only. Tick “Allow download” only for notes you are happy to share: each download is stamped with that student’s name and email.</p>
      <div class="list pad-t">${notes.filter((n) => !n.deleted_at).map((n) => `<div class="item">${icon(I.file)}<span class="grow"><b>${esc(n.title)}</b><span class="muted small block">${esc(n.kind)}, ${n.page_count} pages</span></span><label class="chk small" title="Students get a copy with their name, email and the date on every page"><input type="checkbox" data-dl="${n.id}" ${n.allow_download ? 'checked' : ''}> Allow download</label><button class="btn ghost sm" data-act="delNote" data-id="${n.id}">Delete</button></div>`).join('')}</div></section>`;
  }
  function lecModal(id) {
    const l = (S.cache.lects || []).find((x) => x.id === id); if (!l) return '';
    return `<div class="mcard"><h2>Edit lecture</h2><form class="stack" data-submit="saveLec" data-id="${id}"><label class="field">Title<input id="lTitle" value="${esc(l.title)}" required maxlength="160"></label><label class="field">Topic<input id="lTopic" value="${esc(l.topic || '')}" maxlength="120"></label>
      <label class="field">Release on<input id="lDate" type="date" value="${l.release_at ? l.release_at.slice(0, 10) : ''}"></label><p class="muted small">Leave empty to show it now.</p>
      <label class="field">${l.video_source === 'youtube' ? 'Replace the YouTube video' : 'Use a YouTube video instead'} (optional)<input id="lLink" placeholder="Paste an unlisted YouTube link" autocapitalize="none" spellcheck="false"></label>
      <p class="muted small">${l.video_source === 'youtube' ? 'A YouTube video is linked. For safety the link is never shown again, even to you.' : l.video_source ? 'This lecture plays from your uploaded file.' : 'No video yet.'}</p><p class="err" id="lErr" hidden></p>
      <div class="row"><button class="btn">Save</button><button type="button" class="btn ghost" data-act="close">Cancel</button><span class="grow"></span><button type="button" class="btn ghost danger" data-act="delLec" data-id="${id}">${S.cache.delConfirm === id ? 'Click again to delete' : 'Delete'}</button></div></form></div>`;
  }
  const loadScript = (src) => new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });

  // ───────── render ─────────
  let renderN = 0;
  async function render() {
    const n = ++renderN, r = route();
    closePlayer();
    if (!S.me) {
      if (S.auth !== 'blocked') S.mode = modeOf();
      $('#app').innerHTML = signinView(); document.body.classList.add('prot');
      return;
    }
    const role = S.me.role; document.body.classList.toggle('prot', role !== 'teacher');
    const view = r[0] || 'home';
    $('#app').innerHTML = shell(loading());
    let html;
    try {
      if (view === 'account') html = await account();
      else if (view === 'set-password') html = setPwView();
      else if (role === 'teacher') html = view === 'courses' ? await coursesTeacher() : view === 'course' ? await courseTeacher(r[1]) : view === 'students' ? await students() : view === 'watch' ? await watch(r[1]) : await homeTeacher();
      else if (role === 'parent') html = await homeParent();
      else html = view === 'course' ? await courseStudent(r[1]) : view === 'watch' ? await watch(r[1]) : view === 'notes' ? await notesView(r[1], r[2]) : await homeStudent();
    } catch (e) { html = empty('Something went wrong loading this page. Please refresh.'); }
    if (n !== renderN) return;
    $('#app').innerHTML = shell(html);
    if (view === 'notes') drawPage();
    if (view === 'watch') mountPlayer();
    if (S.modal) openModal(S.modal());
  }
  function openModal(html) { const m = $('#modal'); m.innerHTML = html; m.hidden = !html; }
  function closeModal() { S.modal = null; openModal(''); }

  // ───────── actions ─────────
  const ACT = {
    async google() { S.err = ''; A.setKeep(true); try { await A.signInGoogle(S.mode); } catch (e) { S.err = 'Google sign in is not available right now.'; render(); } },
    eye(b) { const i = $('#pw'); i.type = i.type === 'password' ? 'text' : 'password'; b.textContent = i.type === 'password' ? 'Show' : 'Hide'; },
    forgot() { const e = $('#email'); if (e && e.value) S.email = e.value.trim().toLowerCase(); S.auth = 'forgot'; S.err = ''; S.msg = ''; render(); },
    back() { S.auth = 'login'; S.err = ''; render(); },
    async resend() { try { await A.sendCode(S.email, S.mode); toast('New code sent. Check your email.'); } catch (e) { S.err = e.message; render(); } },
    async swap(b) { try { const r = await A.swapDevice(b.dataset.id); if (r.status === 'ok') { S.me = r.member; S.academy = r.academy; S.blocked = null; S.auth = 'login'; toast('Old device signed out. You’re in on this device.'); go('home'); startHeartbeat(); } else { S.err = 'That swap isn’t allowed right now.'; render(); } } catch { toast('Please try again.'); } },
    async request() { try { await A.requestReset(`Device limit reached on ${A.deviceLabel()}`); S.requested = true; render(); } catch { toast('Please try again.'); } },
    async cancelBlocked() { await A.signOut(); S.blocked = null; S.auth = 'login'; render(); },
    async signout() { clearInterval(hb); const role = S.me && S.me.role; await A.signOut(); S.me = null; S.cache = {}; S.auth = 'login'; S.msg = ''; toast(role === 'student' ? 'Signed out. This device stays registered to your account.' : 'Signed out'); go(role === 'teacher' ? 'teacher' : role === 'parent' ? 'parent' : 'signin'); },
    async dlNote(b) {
      b.disabled = true; b.textContent = 'Preparing your copy…';
      try { const url = await A.downloadNote(b.dataset.id); const a = document.createElement('a'); a.href = url; a.rel = 'noopener'; a.download = ''; document.body.appendChild(a); a.click(); a.remove(); toast('Your copy has your name on every page.'); }
      catch (e) { toast(e.message === 'view_only' ? 'These notes are view only.' : 'Could not prepare the download. Please try again.'); }
      b.disabled = false; b.textContent = 'Download PDF';
    },
    async removals(b) { await A.updateAcademy({ device_removals_per_month: Number(b.dataset.n) }); toast(`Students can now remove ${b.dataset.n} device${b.dataset.n === '1' ? '' : 's'} a month by themselves`); await teacherData(true); render(); },
    pg(b) { const st = S.cache.note; st.page = Math.min(st.urls.length, Math.max(1, st.page + Number(b.dataset.d))); drawPage(); },
    async rmdev(b) { const id = b.dataset.id; if (S.rmDev !== id) { S.rmDev = id; return render(); } S.rmDev = null;
      const r = await A.removeMyDevice(id); if (r.status === 'too_soon') return toast(`You can remove ${removals()} every 30 days. Next one opens ${day(r.next_swap)}. Or ask ${C.teacherShort} to reset your devices.`);
      if (b.dataset.me === '1') return ACT.signout(); toast('Device removed and signed out'); render(); },
    addMember() { S.cache.addRole = 'student'; S.modal = addModal; openModal(addModal()); },
    addRole(b) { S.cache.addRole = b.dataset.r; openModal(addModal()); },
    close() { closeModal(); },
    async manage(b) {
      const id = b.dataset.id; S.cache.rmConfirm = null; S.modal = () => manageModal(id); openModal(manageModal(id));
      const m = S.cache.t.members.find((x) => x.id === id);
      if (m && m.role === 'student') { const plays = await A.memberPlays(id).catch(() => []); (S.cache.plays ||= {})[id] = plays; if (S.modal && $('#modal').innerHTML) openModal(manageModal(id)); }
    },
    async tRmDev(b) { await A.removeDevice(b.dataset.id); toast('Device removed and signed out'); await teacherData(true); render(); },
    async tReset(b) { await A.resetDevices(b.dataset.id); toast('Signed out of every device'); await teacherData(true); render(); },
    async pause(b) { const m = S.cache.t.members.find((x) => x.id === b.dataset.id); await A.updateMember(m.id, { status: m.status === 'paused' ? (m.user_id ? 'active' : 'invited') : 'paused' }); toast(m.status === 'paused' ? 'Access restored' : 'Access paused and signed out'); await teacherData(true); render(); },
    async removeMember(b) { const id = b.dataset.id; if (S.cache.rmConfirm !== id) { S.cache.rmConfirm = id; return openModal(manageModal(id)); } await A.removeMember(id); closeModal(); toast('Login removed'); await teacherData(true); render(); },
    async approve(b) { await A.decideRequest(b.dataset.id, true); toast('Approved. They can sign in on their new device.'); await teacherData(true); render(); },
    async decline(b) { await A.decideRequest(b.dataset.id, false); toast('Request declined'); await teacherData(true); render(); },
    async limit(b) { await A.updateAcademy({ device_limit: Number(b.dataset.n) }); toast(`Each student can now use ${b.dataset.n} devices`); await teacherData(true); render(); },
    editLec(b) { S.cache.delConfirm = null; S.modal = () => lecModal(b.dataset.id); openModal(lecModal(b.dataset.id)); },
    async delLec(b) { const id = b.dataset.id; if (S.cache.delConfirm !== id) { S.cache.delConfirm = id; return openModal(lecModal(id)); } await A.updateLecture(id, { deleted_at: new Date().toISOString() }); closeModal(); toast('Lecture deleted. You can restore it below.'); render(); },
    async restoreLec(b) { await A.updateLecture(b.dataset.id, { deleted_at: null }); toast('Lecture restored'); render(); },
    async delNote(b) { await A.updateNote(b.dataset.id, { deleted_at: new Date().toISOString() }); toast('Notes removed'); render(); },
  };
  const SUBMIT = {
    async login() {
      const email = $('#email').value.trim().toLowerCase(), pw = $('#pw').value; S.email = email; S.keep = $('#keep').checked; A.setKeep(S.keep); S.msg = '';
      if (!EMAIL.test(email)) { S.err = 'Enter the email address you were registered with.'; return render(); }
      S.busy = true; render();
      try { await A.signInPassword(email, pw); S.busy = false; S.err = ''; await afterSignIn(); }
      catch (e) { S.busy = false; S.err = /rate|too many/i.test(e.message) ? 'Too many attempts. Please wait a few minutes, or reset your password.' : 'Email or password is incorrect. If you usually use Google, tap Continue with Google.'; render(); }
    },
    async send() {
      const email = $('#femail').value.trim().toLowerCase(); S.email = email;
      if (!EMAIL.test(email)) { S.err = 'Enter a valid email address.'; return render(); }
      S.busy = true; render();
      try { await A.sendCode(email, S.mode); S.auth = 'code'; S.err = ''; } catch (e) { S.err = e.message; }
      S.busy = false; render();
    },
    async verify() {
      const code = $('#code').value.replace(/\D/g, '');
      if (code.length !== 6) { S.err = 'Enter the 6 digit code from the email.'; return render(); }
      S.busy = true; render();
      try { A.setKeep(true); await A.verifyCode(S.email, code); S.busy = false; S.err = ''; S.afterPw = true; await afterSignIn(); }
      catch (e) { S.busy = false; S.err = 'That code isn’t right or has expired. Check the latest email, or send a new code.'; render(); }
    },
    async setpw() {
      const p1 = $('#np1').value, p2 = $('#np2').value, e = $('#pwerr'), fail = (m) => { e.textContent = m; e.hidden = false; };
      if (!pwOk(p1)) return fail('Use at least 8 characters with a letter and a number.');
      if (p1 !== p2) return fail('The two passwords don’t match.');
      try { await A.setPassword(p1); toast('Password saved'); go('home'); } catch (err) { fail(/same|different/i.test(err.message) ? 'Choose a password different from your current one.' : 'Could not save the password. Please try again.'); }
    },
    async addMember() {
      const name = $('#aName').value.trim(), email = $('#aEmail').value.trim().toLowerCase(), err = $('#aErr'), fail = (m) => { err.textContent = m; err.hidden = false; };
      if (!EMAIL.test(email)) return fail('Enter a valid email address.');
      const par = S.cache.addRole === 'parent', m = { name, email, role: par ? 'parent' : 'student' };
      if (par) m.child_id = $('#aChild').value || null; else if ($('#aRoll').value) m.roll_no = Number($('#aRoll').value);
      try { await A.addMember(m); closeModal(); toast(`${name} added. They can sign in now.`); await teacherData(true); render(); }
      catch (e) { fail(/duplicate|unique/i.test(e.message) ? 'This email is already registered.' : 'Could not add. Check the details and try again.'); }
    },
    async editMember(f) {
      try { await A.updateMember(f.dataset.id, { name: $('#eName').value.trim(), email: $('#eEmail').value.trim().toLowerCase() }); toast('Saved'); await teacherData(true); render(); }
      catch { toast('Could not save. Check the email.'); }
    },
    async newCourse() { const t = $('#cTitle').value.trim(); if (!t) return; await A.createCourse(t); toast('Course created'); render(); },
    async saveLec(f) {
      const d = $('#lDate').value, link = $('#lLink').value.trim(), err = $('#lErr');
      try {
        await A.updateLecture(f.dataset.id, { title: $('#lTitle').value.trim(), topic: $('#lTopic').value.trim(), release_at: d ? new Date(d + 'T00:00').toISOString() : null });
        if (link) await A.setLectureVideo(f.dataset.id, 'youtube', link);
      } catch (e) { err.textContent = e.message === 'bad_link' ? 'That doesn’t look like a YouTube video link.' : 'Could not save. Please try again.'; err.hidden = false; return; }
      closeModal(); toast(link ? 'Lecture updated with the YouTube video' : 'Lecture updated'); render();
    },
    async ytLecture() {
      const link = $('#yLink').value.trim(), err = $('#yErr'), d = $('#yDate').value;
      if (!/(youtu\.be\/|youtube\.com\/|^[\w-]{11}$)/.test(link)) { err.textContent = 'Paste the YouTube link of the video, for example https://youtu.be/AbC123xyz_0'; err.hidden = false; return; }
      try {
        const id = await A.createLecture({ course_id: route()[1], title: $('#yTitle').value.trim(), topic: $('#yTopic').value.trim(), release_at: d ? new Date(d + 'T00:00').toISOString() : null });
        try { await A.setLectureVideo(id, 'youtube', link); }
        catch (e) { await A.updateLecture(id, { deleted_at: new Date().toISOString() }); throw e; }
        S.cache.ytOpen = false; toast('Lecture added. Students see it now, with the video link kept on the server.'); render();
      } catch (e) { err.textContent = e.message === 'bad_link' ? 'That doesn’t look like a YouTube video link.' : 'Could not add the lecture. Please try again.'; err.hidden = false; }
    },
    async upload() {
      const file = $('#uFile').files[0]; if (!file) return;
      const bar = $('#up'); bar.hidden = false; const set = (p) => { bar.firstElementChild.style.width = p + '%'; };
      try {
        await loadScript('https://cdn.jsdelivr.net/npm/tus-js-client@4.1.0/dist/tus.min.js');
        const d = $('#uDate').value;
        await A.uploadLecture({ course_id: route()[1], title: $('#uTitle').value.trim(), topic: $('#uTopic').value.trim(), release_at: d ? new Date(d + 'T00:00').toISOString() : null, file }, set);
        toast('Uploaded. Bunny is processing it, which takes a few minutes.'); render();
      } catch (e) { toast(e.message === 'video_not_configured' ? 'Video hosting isn’t connected for this academy yet.' : 'Upload failed. Check your internet and try again.'); bar.hidden = true; }
    },
    async noteUp() {
      const file = $('#nFile').files[0]; if (!file) return;
      const bar = $('#nup'); bar.hidden = false;
      try {
        await loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        await A.uploadNote(route()[1], $('#nTitle').value.trim(), $('#nKind').value, file, (p) => { bar.firstElementChild.style.width = p + '%'; });
        toast('Notes uploaded. Students see them with their name on every page.'); render();
      } catch { toast('Upload failed. Please try again.'); bar.hidden = true; }
    },
  };

  document.addEventListener('click', (e) => {
    const g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); S.err = ''; S.switchTo = null; S.auth = 'login'; return go(g.dataset.go); }
    const b = e.target.closest('[data-act]'); if (b && ACT[b.dataset.act]) { e.preventDefault(); ACT[b.dataset.act](b, e); }
    if (e.target.id === 'modal') closeModal();
    const sm = e.target.closest('details summary'); if (sm && sm.parentElement.querySelector('#yLink')) S.cache.ytOpen = !sm.parentElement.open;
  });
  document.addEventListener('submit', (e) => { const f = e.target.closest('[data-submit]'); if (f && SUBMIT[f.dataset.submit]) { e.preventDefault(); SUBMIT[f.dataset.submit](f); } });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'np1') { const v = e.target.value, ok = { len: v.length >= 8, let: /[a-z]/i.test(v), num: /\d/.test(v) }; document.querySelectorAll('#rules li').forEach((li) => li.classList.toggle('ok', ok[li.dataset.r])); }
    if (e.target.id === 'code') e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
    if (e.target.id === 'q') { S.cache.q = e.target.value; const pos = e.target.selectionStart; students().then((h) => { $('#main').innerHTML = h; const q = $('#q'); q.focus(); q.setSelectionRange(pos, pos); }); }
  });
  document.addEventListener('change', async (e) => {
    const dl = e.target.dataset && e.target.dataset.dl;
    if (dl) { try { await A.updateNote(dl, { allow_download: e.target.checked }); toast(e.target.checked ? 'Students can download a name stamped copy' : 'Notes are view only again'); } catch { e.target.checked = !e.target.checked; toast('Could not change it.'); } }
    const en = e.target.dataset && e.target.dataset.enroll;
    if (en) { try { await A.setEnrolled(route()[1], en, e.target.checked); toast(e.target.checked ? 'Access given' : 'Access removed'); } catch { e.target.checked = !e.target.checked; toast('Could not change access.'); } }
    if (e.target.id === 'setG' || e.target.id === 'setP') {
      const g = $('#setG').checked, p = $('#setP').checked; if (!g && !p) { e.target.checked = true; return toast('Keep at least one way to sign in.'); }
      await A.updateAcademy({ allow_google: g, allow_password: p }); toast('Sign in page updated');
    }
  });
  // ───────── PART 6: lesson and notes pages for students and parents ─────────
  // These are deterrents. They stop casual copying and slow people down; they cannot stop a
  // determined person with a second phone or screen recorder, which is what the watermark is for.
  const prot = () => !S.me || S.me.role !== 'teacher';
  const onLesson = () => ['watch', 'notes'].includes(route()[0]);
  const pauseVideo = () => { if (P) P.pause(); };
  let blurT; const flashBlur = () => { document.body.classList.add('away'); clearTimeout(blurT); blurT = setTimeout(() => { if (document.hasFocus()) document.body.classList.remove('away'); }, 3000); };
  document.addEventListener('keyup', (e) => { if (prot() && onLesson() && (e.key || '').toLowerCase() === 'printscreen') { pauseVideo(); flashBlur(); navigator.clipboard && navigator.clipboard.writeText('').catch(() => {}); } });
  // In page screen capture (a script or extension asking this page to share its screen) is refused on lesson pages.
  try {
    const md = navigator.mediaDevices;
    if (md && md.getDisplayMedia) {
      const real = md.getDisplayMedia.bind(md);
      md.getDisplayMedia = (...a) => { if (prot() && onLesson()) { pauseVideo(); toast('Screen recording is not allowed on lessons.'); return Promise.reject(new DOMException('Not allowed', 'NotAllowedError')); } return real(...a); };
    }
  } catch {}
  document.addEventListener('contextmenu', (e) => { if (prot() && (onLesson() || e.target.closest('.vwrap,.pdf'))) { e.preventDefault(); toast('Lectures and notes stay inside the portal.'); } });
  document.addEventListener('keydown', (e) => {
    if (!prot()) return;
    const k = (e.key || '').toLowerCase(), mod = e.ctrlKey || e.metaKey;
    const devtools = k === 'f12' || (mod && e.shiftKey && ['i', 'j', 'c', 'k'].includes(k)) || (e.metaKey && e.altKey && ['i', 'j', 'c', 'u'].includes(k));
    const saving = mod && ['s', 'p', 'u'].includes(k);
    const copying = onLesson() && mod && ['c', 'a', 'x'].includes(k);
    if (devtools || saving || copying) { e.preventDefault(); e.stopPropagation(); toast(saving ? 'Saving and printing are turned off here.' : devtools ? 'Developer tools are turned off on lesson pages.' : 'Copying is turned off here.'); }
    if (k === 'printscreen') { pauseVideo(); document.body.classList.add('away'); navigator.clipboard && navigator.clipboard.writeText('').catch(() => {}); }
    // screenshot shortcuts: Windows Win+Shift+S, Mac Cmd+Shift+3/4/5. Blur the lesson for a moment.
    if (onLesson() && ((e.metaKey && e.shiftKey) || (e.shiftKey && (k === 'meta' || k === 'os')))) { pauseVideo(); flashBlur(); }
  }, true);
  ['copy', 'cut', 'dragstart', 'selectstart'].forEach((t) => document.addEventListener(t, (e) => { if (prot() && onLesson() && !e.target.closest('input,textarea')) e.preventDefault(); }));
  // leaving the tab or window pauses the lecture and blurs it
  window.addEventListener('blur', () => { if (prot()) { document.body.classList.add('away'); pauseVideo(); } });
  window.addEventListener('focus', () => document.body.classList.remove('away'));
  document.addEventListener('visibilitychange', () => { if (document.hidden && prot()) pauseVideo(); });
  // developer tools docked to the window make it much smaller than the browser frame
  const desktop = window.matchMedia && window.matchMedia('(pointer:fine)').matches;
  setInterval(() => {
    if (!desktop || !prot() || !onLesson() || document.fullscreenElement) { document.body.classList.remove('devtools'); return; }
    const zoom = window.visualViewport ? window.visualViewport.scale : 1;
    const open = window.outerWidth - window.innerWidth * zoom > 200 || window.outerHeight - window.innerHeight * zoom > 260;
    if (open && !document.body.classList.contains('devtools')) { pauseVideo(); toast('Close developer tools to keep watching. If they are closed, set the browser zoom to 100%.'); }
    document.body.classList.toggle('devtools', open);
  }, 1000);
  window.addEventListener('hashchange', () => { closeModal(); render(); });
  window.addEventListener('pagehide', () => closePlayer());
  A.onAuth((ev) => { if (ev === 'SIGNED_OUT' && S.me) forceOut('signed_out'); });

  (async function boot() {
    // coming back from an emailed sign in link: ?m= says which sign in page it came from
    const qm = new URLSearchParams(location.search).get('m');
    if (qm && !location.hash) history.replaceState(null, '', location.pathname + location.search + '#' + (qm === 'teacher' ? 'teacher' : qm === 'parent' ? 'parent' : 'signin'));
    S.mode = modeOf();
    if (A.providers) A.providers().then((p) => { S.googleOn = !!p.google; if (!S.me) render(); }).catch(() => {});
    try { const s = await A.session(); if (s) { await afterSignIn(); if (S.me || S.auth === 'blocked') return; } } catch {}
    render();
  })();
  window.__portal = { S, render };
})();
