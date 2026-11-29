// Every call the portal makes to the backend lives here. The UI never talks to Supabase directly,
// so the tests can swap this file for a fake one.
(function () {
  const cfg = window.APERIO_CONFIG;
  const ACAD = cfg.academyId;

  // "Keep me signed in": the session lives in localStorage when ticked, otherwise only for this browser tab.
  const KEEP = 'aperio-keep';
  const store = {
    getItem: (k) => { try { return sessionStorage.getItem(k) ?? localStorage.getItem(k); } catch { return null; } },
    setItem: (k, v) => { try { (localStorage.getItem(KEEP) === '0' ? sessionStorage : localStorage).setItem(k, v); } catch {} },
    removeItem: (k) => { try { sessionStorage.removeItem(k); localStorage.removeItem(k); } catch {} },
  };
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', storage: store },
  });

  const unwrap = ({ data, error }) => { if (error) throw new Error(error.message || 'Something went wrong'); return data; };

  function deviceKey() {
    try {
      let k = localStorage.getItem('aperio-device');
      if (!k) { const a = new Uint8Array(24); crypto.getRandomValues(a); k = Array.from(a, (b) => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('aperio-device', k); }
      return k;
    } catch { return 'no-storage-' + navigator.userAgent.length + screen.width + screen.height + 'xxxxxxxx'; }
  }
  function deviceLabel() {
    const u = navigator.userAgent || '';
    const os = /Android/.test(u) ? 'Android' : /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Windows/.test(u) ? 'Windows'
      : /CrOS/.test(u) ? 'Chromebook' : /Mac OS X|Macintosh/.test(u) ? 'Mac' : /Linux/.test(u) ? 'Linux' : 'this device';
    const br = /Edg\//.test(u) ? 'Edge' : /OPR\//.test(u) ? 'Opera' : /Firefox\//.test(u) ? 'Firefox' : /Chrome\//.test(u) ? 'Chrome' : /Safari\//.test(u) ? 'Safari' : 'Browser';
    const kind = /iPhone|Android.*Mobile/.test(u) ? 'Phone' : /iPad|Android/.test(u) ? 'Tablet' : 'Laptop';
    return `${kind}, ${br} on ${os}`;
  }
  const rpc = async (fn, args) => unwrap(await sb.rpc(fn, args));
  const cleanUrl = () => location.origin + location.pathname;

  window.API = {
    academyId: ACAD,
    deviceLabel,
    // ── sign in
    async session() { return (await sb.auth.getSession()).data.session; },
    onAuth(cb) { sb.auth.onAuthStateChange((ev, s) => cb(ev, s)); },
    setKeep(on) { try { localStorage.setItem(KEEP, on ? '1' : '0'); } catch {} },
    async signInPassword(email, password) { unwrap(await sb.auth.signInWithPassword({ email, password })); },
    async signInGoogle(mode) {
      unwrap(await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: cleanUrl() + (mode === 'teacher' ? '#teacher' : mode === 'parent' ? '#parent' : '#signin') } }));
    },
    // One emailed 6 digit code works for "forgot password" and for a first sign in.
    // The email holds a 6 digit code, or (with Supabase's standard email) a sign in link that brings you back here.
    async sendCode(email, mode) {
      const m = mode === 'teacher' ? 'teacher' : mode === 'parent' ? 'parent' : 'student';
      const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: cleanUrl() + '?m=' + m } });
      if (error && /rate|seconds|too many|limit/i.test(error.message)) throw new Error('Too many sign in emails were sent just now. Please wait a while, or sign in with your password.');
      // any other error (unregistered email) is hidden on purpose, so nobody can test which emails exist
    },
    // Which sign in buttons are switched on in Supabase (so the page never shows a Google button that can't work).
    async providers() {
      const r = await fetch(cfg.supabaseUrl + '/auth/v1/settings', { headers: { apikey: cfg.supabaseAnonKey } });
      return (await r.json()).external || {};
    },
    async verifyCode(email, token) { unwrap(await sb.auth.verifyOtp({ email, token, type: 'email' })); },
    async setPassword(password) { unwrap(await sb.auth.updateUser({ password })); },
    async signOut() { await sb.auth.signOut({ scope: 'local' }); },
    // ── devices
    registerDevice: (role) => rpc('register_device', { p_academy: ACAD, p_device: deviceKey(), p_label: deviceLabel(), p_role: role }),
    swapDevice: (removeId) => rpc('swap_device', { p_academy: ACAD, p_remove: removeId, p_device: deviceKey(), p_label: deviceLabel() }),
    requestReset: (reason) => rpc('request_device_reset', { p_academy: ACAD, p_reason: reason }),
    myDevices: (memberId) => rpc('device_summary', { p_member: memberId }),
    removeMyDevice: (id) => rpc('remove_my_device', { p_device: id }),
    status: () => rpc('my_status', { p_academy: ACAD }),
    // ── student
    async courses() { return unwrap(await sb.from('courses').select('id,title,code,published').order('title')); },
    async lectures(courseId) { return unwrap(await sb.from('lectures').select('id,title,topic,position,release_at,deleted_at,video_source,duration_s').eq('course_id', courseId).order('position')); },
    async notes(courseId) { return unwrap(await sb.from('notes').select('id,title,kind,page_count,allow_download,deleted_at,created_at').eq('course_id', courseId).order('created_at')); },
    async play(lectureId) {
      const { data, error } = await sb.functions.invoke('video-play', { body: { lecture_id: lectureId } });
      if (error) { let msg = 'no_access'; try { msg = (await error.context.json()).error; } catch {} throw new Error(msg); }
      return data;
    },
    async notePages(noteId, count) {
      const paths = Array.from({ length: count }, (_, i) => `${ACAD}/${noteId}/${i + 1}.jpg`);
      return unwrap(await sb.storage.from('notes-pages').createSignedUrls(paths, 120)).map((x) => x.signedUrl);
    },
    // Progress is written only by the server, from the player's heartbeats.
    async progress() { return unwrap(await sb.from('progress').select('member_id,lecture_id,percent,completed,last_position,updated_at')); },
    courseProgress: () => rpc('my_course_progress', { p_academy: ACAD }),
    // Every 15 seconds while a lecture is open. Tells the player to stop if another screen took over.
    beat: (play, position, watched, duration) => rpc('play_beat', { p_play: play, p_position: position, p_watched: watched, p_duration: duration }),
    playEnd: (play) => rpc('play_end', { p_play: play }),
    // Notes the teacher allowed to download: a copy stamped with the student's name, through a 2 minute link.
    async downloadNote(noteId) {
      const { data, error } = await sb.functions.invoke('note-download', { body: { note_id: noteId } });
      if (error) { let msg = 'no_access'; try { msg = (await error.context.json()).error; } catch {} throw new Error(msg); }
      return data.url;
    },
    // ── teacher
    async academy() { return unwrap(await sb.from('academies').select('id,name,device_limit,device_removals_per_month,allow_google,allow_password').eq('id', ACAD).single()); },
    teacherAlerts: () => rpc('teacher_alerts', { p_academy: ACAD }),
    // Watch time. Row level security only returns this academy's students to its teacher.
    async watchProgress() { return unwrap(await sb.from('progress').select('member_id,lecture_id,seconds,percent,completed,updated_at')); },
    async recentPlays(days) { return unwrap(await sb.from('play_sessions').select('member_id,lecture_id,watched_s,started_at').gte('started_at', new Date(Date.now() - days * 864e5).toISOString())); },
    async allLectures() { return unwrap(await sb.from('lectures').select('id,title,course_id,duration_s,deleted_at').order('position')); },
    memberPlays: (memberId) => rpc('member_plays', { p_member: memberId }),
    async updateAcademy(patch) { unwrap(await sb.from('academies').update(patch).eq('id', ACAD)); },
    async members() { return unwrap(await sb.from('members').select('*').eq('academy_id', ACAD).order('role').order('name')); },
    async allDevices() { return unwrap(await sb.from('devices').select('id,member_id,label,last_seen_at')); },
    async requests() { return unwrap(await sb.from('device_requests').select('id,member_id,reason,created_at').eq('status', 'pending').order('created_at')); },
    async addMember(m) { return unwrap(await sb.from('members').insert({ ...m, academy_id: ACAD, email: m.email.trim().toLowerCase() }).select().single()); },
    async updateMember(id, patch) { unwrap(await sb.from('members').update(patch).eq('id', id)); },
    async removeMember(id) { unwrap(await sb.from('members').delete().eq('id', id)); },
    resetDevices: (memberId) => rpc('teacher_reset_devices', { p_member: memberId }),
    removeDevice: (id) => rpc('teacher_remove_device', { p_device: id }),
    decideRequest: (id, approve) => rpc('decide_device_request', { p_request: id, p_approve: approve }),
    async createCourse(title) { return unwrap(await sb.from('courses').insert({ academy_id: ACAD, title }).select().single()); },
    async enrollments(courseId) { return unwrap(await sb.from('enrollments').select('member_id').eq('course_id', courseId)).map((x) => x.member_id); },
    async setEnrolled(courseId, memberId, on) {
      if (on) unwrap(await sb.from('enrollments').upsert({ course_id: courseId, member_id: memberId }));
      else unwrap(await sb.from('enrollments').delete().eq('course_id', courseId).eq('member_id', memberId));
    },
    // Teacher links a YouTube video (full link or id) to a lecture. The id is stored where only the server can read it.
    async setLectureVideo(lectureId, source, ref) { const r = unwrap(await sb.rpc('set_lecture_video', { p_lecture: lectureId, p_source: source, p_ref: ref })); if (r.status !== 'ok') throw new Error(r.status); return r; },
    // A lecture that lives on YouTube (unlisted): create it, then link the video on the server.
    async createLecture({ course_id, title, topic, release_at }) {
      const last = unwrap(await sb.from('lectures').select('position').eq('course_id', course_id).order('position', { ascending: false }).limit(1));
      return unwrap(await sb.from('lectures').insert({ course_id, title, topic, release_at, position: (last[0]?.position ?? 0) + 1 }).select('id').single()).id;
    },
    async updateLecture(id, patch) { unwrap(await sb.from('lectures').update(patch).eq('id', id)); },
    // Creates the lecture, then uploads the file straight to Bunny with resumable upload.
    async uploadLecture({ course_id, title, topic, release_at, file }, onProgress) {
      const { data, error } = await sb.functions.invoke('video-upload', { body: { course_id, title, topic, release_at } });
      if (error) { let msg = 'upload_failed'; try { msg = (await error.context.json()).error; } catch {} throw new Error(msg); }
      await new Promise((resolve, reject) => {
        const up = new window.tus.Upload(file, {
          endpoint: data.endpoint, retryDelays: [0, 3000, 10000, 30000],
          headers: Object.fromEntries(Object.entries(data.headers).map(([k, v]) => [k, String(v)])),
          metadata: { filetype: file.type, title },
          onError: reject, onSuccess: resolve,
          onProgress: (sent, total) => onProgress && onProgress(Math.round((sent / total) * 100)),
        });
        up.start();
      });
      return data.lecture_id;
    },
    // Turns a PDF into page images in the teacher's browser. Students only ever get the images.
    async uploadNote(courseId, title, kind, pdfFile, onProgress) {
      const note = unwrap(await sb.from('notes').insert({ course_id: courseId, title, kind, page_count: 0 }).select().single());
      const base = `${ACAD}/${note.id}`;
      unwrap(await sb.storage.from('notes-original').upload(`${base}/original.pdf`, pdfFile, { contentType: 'application/pdf', upsert: true }));
      const pdf = await window.pdfjsLib.getDocument({ data: await pdfFile.arrayBuffer() }).promise;
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i), vp = page.getViewport({ scale: 1.6 });
        const cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height;
        await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
        const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.82));
        unwrap(await sb.storage.from('notes-pages').upload(`${base}/${i}.jpg`, blob, { contentType: 'image/jpeg', upsert: true }));
        onProgress && onProgress(Math.round((i / pdf.numPages) * 100));
      }
      unwrap(await sb.from('notes').update({ page_count: pdf.numPages }).eq('id', note.id));
      return note.id;
    },
    async updateNote(id, patch) { unwrap(await sb.from('notes').update(patch).eq('id', id)); },
  };
})();
