/**
 * LEXORA CORE ENGINE v2.2
 */
(function (global) {
  'use strict';

  const SUPABASE_URL = 'https://lbmyaivuprfdetdymioj.supabase.co';
  const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxibXlhaXZ1cHJmZGV0ZHltaW9qIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU2MjQ0MTAsImV4cCI6MjExMTIwMDQxMH0.N4322pYJVQGyRjtiNXg231XG_hvZvGqb-0GXjnWtzWE';
  const SESSION_KEY = 'lexora_auth_session_v2';

    function getStoredSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (s.expires_at && Date.now() / 1000 > (s.expires_at - 60)) {
      if (!s.refresh_token) {
        saveSession(null);
        return null;
      }
      const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
      fetch(baseUrl + '/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        headers: { 'apikey': SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: s.refresh_token })
      })
        .then(r => {
          if (!r.ok) { saveSession(null); return null; }
          return r.json();
        })
        .then(fresh => {
          if (fresh && fresh.access_token) saveSession(fresh);
        })
        .catch(() => {});
      return null;
    }
    return s;
  } catch (e) { return null; }
}



  function saveSession(session) {
    if (!session) {
      localStorage.removeItem(SESSION_KEY);
      return;
    }
    const expires_at = session.expires_at || (Math.floor(Date.now() / 1000) + (session.expires_in || 3600));
    localStorage.setItem(SESSION_KEY, JSON.stringify({ ...session, expires_at }));
  }

  function getHeaders(extra) {
    const s = getStoredSession();
    const token = (s && s.access_token) ? s.access_token : SUPABASE_ANON_KEY;
    return Object.assign({
      'apikey': SUPABASE_ANON_KEY,
      'Authorization': 'Bearer ' + token,
      'Content-Type': 'application/json'
    }, extra || {});
  }

  class QueryBuilder {
    constructor(table) {
      this.table = table;
      this.method = 'GET';
      this.params = new URLSearchParams();
      this.bodyData = null;
      this.headers = {};
      this.isSingle = false;
    }
    select(cols) { this.params.set('select', cols || '*'); return this; }
    insert(data) { this.method = 'POST'; this.bodyData = data; this.headers['Prefer'] = 'return=representation'; return this; }
    update(data) { this.method = 'PATCH'; this.bodyData = data; this.headers['Prefer'] = 'return=representation'; return this; }
    upsert(data, opts) {
      this.method = 'POST';
      this.bodyData = data;
      this.headers['Prefer'] = 'resolution=merge-duplicates,return=representation';
      if (opts && opts.onConflict) this.params.set('on_conflict', opts.onConflict);
      return this;
    }
    delete() { this.method = 'DELETE'; return this; }
    eq(col, val) { this.params.append(col, 'eq.' + val); return this; }
    neq(col, val) { this.params.append(col, 'neq.' + val); return this; }
    gt(col, val) { this.params.append(col, 'gt.' + val); return this; }
    gte(col, val) { this.params.append(col, 'gte.' + val); return this; }
    lt(col, val) { this.params.append(col, 'lt.' + val); return this; }
    lte(col, val) { this.params.append(col, 'lte.' + val); return this; }
    in(col, arr) { this.params.append(col, 'in.(' + arr.join(',') + ')'); return this; }
    order(col, opts) { this.params.append('order', col + '.' + (opts && opts.ascending === false ? 'desc' : 'asc')); return this; }
    limit(n) { this.params.set('limit', String(n)); return this; }
    range(from, to) { this.headers['Range'] = from + '-' + to; this.headers['Range-Unit'] = 'items'; return this; }
    single() { this.isSingle = true; return this; }
    maybeSingle() { this.isSingle = true; return this; }

        async _exec() {
      const qs = this.params.toString();
      const url = SUPABASE_URL + '/rest/v1/' + this.table + (qs ? '?' + qs : '');
      try {
        let res = await fetch(url, {
          method: this.method,
          headers: getHeaders(this.headers),
          body: this.bodyData ? JSON.stringify(this.bodyData) : undefined
        });
        if (res.status === 401 && getStoredSession()) {
          saveSession(null);
          res = await fetch(url, {
            method: this.method,
            headers: getHeaders(this.headers),
            body: this.bodyData ? JSON.stringify(this.bodyData) : undefined
          });
        }
        const text = await res.text();
        const json = text ? JSON.parse(text) : null;
        if (!res.ok) return { data: null, error: { message: (json && (json.message || json.error)) || ('HTTP ' + res.status) } };
        if (this.isSingle) return { data: Array.isArray(json) ? (json[0] || null) : json, error: null };
        return { data: json, error: null };
      } catch (err) {
        return { data: null, error: { message: err.message } };
      }
    }

    then(resolve, reject) { return this._exec().then(resolve, reject); }
  }

  const sb = {
    from(table) { return new QueryBuilder(table); },
    async rpc(fnName, args) {
      try {
        const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/' + fnName, {
          method: 'POST',
          headers: getHeaders(),
          body: JSON.stringify(args || {})
        });
        const text = await res.text();
        const json = text ? JSON.parse(text) : null;
        if (!res.ok) return { data: null, error: { message: (json && (json.message || json.error)) || ('RPC HTTP ' + res.status) } };
        return { data: json, error: null };
      } catch (err) {
        return { data: null, error: { message: err.message } };
      }
    }
  };
  const IDB_NAME = 'lexora_offline_db_v2';
  const IDB_STORE = 'language_packs';

  function openIDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function savePackToIDB(key, value) {
    try {
      const db = await openIDB();
      return new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(value, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      });
    } catch (e) { return false; }
  }

  async function getPackFromIDB(key) {
    try {
      const db = await openIDB();
      return new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch (e) { return null; }
  }

  const Auth = {
    getSession: getStoredSession,
        adminEmails: ['k07135586@gmail.com'],
    isAdmin(email) {
      const e = String(email || this.getSession()?.user?.email || '').toLowerCase().trim();
      return this.adminEmails.includes(e);
    },


    async signUp(emailOrObj, passwordArg, displayNameArg) {
      let email, password, username, displayName, targetLang;
      if (typeof emailOrObj === 'object' && emailOrObj !== null) {
        email = emailOrObj.email;
        password = emailOrObj.password;
        username = emailOrObj.username;
        displayName = emailOrObj.displayName;
        targetLang = emailOrObj.targetLang;
      } else {
        email = emailOrObj;
        password = passwordArg;
        displayName = displayNameArg || email.split('@')[0];
        username = displayName.toLowerCase().replace(/[^a-z0-9_]/g, '') || 'user_' + Date.now();
        targetLang = 'en';
      }

      const res = await fetch(SUPABASE_URL + '/auth/v1/signup', {
        method: 'POST',
        headers: { 'apikey': SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email,
          password: password,
          data: { username: username, display_name: displayName, target_lang: targetLang }
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.msg || json.error_description || json.message || 'Ошибка регистрации');
      if (json.access_token) saveSession(json);
      return json;
    },

    async signIn(email, password) {
      const res = await fetch(SUPABASE_URL + '/auth/v1/token?grant_type=password', {
        method: 'POST',
        headers: { 'apikey': SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email, password: password })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error_description || json.msg || json.message || 'Неверный логин или пароль');
      saveSession(json);
      return json;
    },

    async signOut() {
      const s = getStoredSession();
      if (s && s.access_token) {
        fetch(SUPABASE_URL + '/auth/v1/logout', { method: 'POST', headers: getHeaders() }).catch(() => {});
      }
      saveSession(null);
    },
        getCurrentUserBundle() { return this.loadProfileBundle(); },


   async loadProfileBundle() {
      const s = getStoredSession();
      if (!s || !s.access_token) return null;

      let user = s.user;
      if (!user || !user.id) {
        const uRes = await fetch(SUPABASE_URL + '/auth/v1/user', { headers: getHeaders() });
        if (!uRes.ok) return null;
        user = await uRes.json();
      }
      if (!user || !user.id) return null;

      const [resUserProf, resProf] = await Promise.all([
        sb.from('user_profiles').select('*').eq('user_id', user.id).maybeSingle(),
        sb.from('profiles').select('*').eq('id', user.id).maybeSingle()
      ]);

      const mergedProfile = Object.assign({}, resProf.data || {}, resUserProf.data || {});
      return { authUser: user, profile: mergedProfile };
    },


    async syncProgress(payload) {
      const bundle = await this.loadProfileBundle();
      if (!bundle || !bundle.authUser || !bundle.authUser.id) return null;
      const updateBody = Object.assign({}, payload, { updated_at: new Date().toISOString() });
      const res = await sb.from('profiles').update(updateBody).eq('id', bundle.authUser.id).select().single();
      if (res.error) throw new Error(res.error.message);
      return res.data;
    }
  };
  const Content = {
   async getAvailableLanguages() {
      const fallback = [
        { code: 'en', name_ru: 'Английский', flag_emoji: '🇬🇧' },
        { code: 'es', name_ru: 'Испанский', flag_emoji: '🇪🇸' },
        { code: 'de', name_ru: 'Немецкий', flag_emoji: '🇩🇪' },
        { code: 'fr', name_ru: 'Французский', flag_emoji: '🇫🇷' }
      ];
      try {
        const res = await sb.from('languages').select('*').eq('is_active', true).order('sort_order');
        if (res.data && res.data.length) return res.data;
      } catch (e) {}
      return fallback;
    },

    getLanguages() { return this.getAvailableLanguages(); },

    async getLeaderboard(limitCount) {
      const lim = limitCount || 20;
      try {
        const res = await sb.from('user_profiles').select('public_code, display_name, username, total_xp, streak_days').order('total_xp', { ascending: false }).limit(lim);
        if (res.data && res.data.length) return res.data;
      } catch (e) {}
      return [];
    },

    getActiveTargetLang() {
      return localStorage.getItem('lexora_target_lang') || localStorage.getItem('ws_target_lang') || 'en';
    },

    setActiveTargetLang(lang) {
      localStorage.setItem('lexora_target_lang', lang);
      localStorage.setItem('ws_target_lang', lang);
    },
        async getAvailableLanguages() {
      const fallback = [
        { code: 'en', name_ru: 'Английский', flag_emoji: '🇬🇧' },
        { code: 'es', name_ru: 'Испанский', flag_emoji: '🇪🇸' },
        { code: 'de', name_ru: 'Немецкий', flag_emoji: '🇩🇪' },
        { code: 'fr', name_ru: 'Французский', flag_emoji: '🇫🇷' }
      ];
      try {
        const res = await sb.from('languages').select('*').eq('is_active', true).order('sort_order');
        if (res.data && res.data.length) return res.data;
      } catch (e) {}
      return fallback;
    },

    async getLeaderboard(limitCount) {
      const lim = limitCount || 20;
      try {
        const res = await sb.from('user_profiles').select('public_code, display_name, username, total_xp, streak_days').order('total_xp', { ascending: false }).limit(lim);
        if (res.data && res.data.length) return res.data;
      } catch (e) {}
      return [];
    },


    async fetchAllRows(buildQuery) {
      const all = [];
      let from = 0;
      const step = 1000;
      while (true) {
        const res = await buildQuery().range(from, from + step - 1);
        if (res.error) throw res.error;
        if (!res.data || res.data.length === 0) break;
        for (let i = 0; i < res.data.length; i++) all.push(res.data[i]);
        if (res.data.length < step) break;
        from += step;
      }
      return all;
    },

    async syncLanguagePackFromServer(targetLang, nativeLang) {
      const packKey = targetLang + '_' + nativeLang;
      const results = await Promise.all([
        sb.from('course_topics').select('*').eq('target_lang', targetLang).eq('native_lang', nativeLang).eq('is_active', true).order('sort_order'),
        this.fetchAllRows(() => sb.from('vocabulary').select('*').eq('target_lang', targetLang).eq('native_lang', nativeLang)),
        sb.from('stories').select('*').eq('target_lang', targetLang).eq('native_lang', nativeLang).eq('is_active', true),
        sb.from('dialogues').select('*').eq('target_lang', targetLang).eq('native_lang', nativeLang).eq('is_active', true),
        this.fetchAllRows(() => sb.from('click_dictionary').select('word_lower, translation').eq('target_lang', targetLang).eq('native_lang', nativeLang)),
        sb.from('exam_questions').select('*').eq('target_lang', targetLang).eq('native_lang', nativeLang).eq('is_active', true)
      ]);

      const clickDict = {};
      const dictRows = results[4] || [];
      for (let i = 0; i < dictRows.length; i++) {
        clickDict[dictRows[i].word_lower] = dictRows[i].translation;
      }

      const pack = {
        targetLang: targetLang,
        nativeLang: nativeLang,
        topics: results[0].data || [],
        vocabulary: results[1] || [],
        stories: results[2].data || [],
        dialogues: results[3].data || [],
        clickDict: clickDict,
        examQuestions: results[5].data || []
      };
      await savePackToIDB(packKey, pack);
      return pack;
    },

    async loadLanguagePack(targetLang, nativeLang, forceOnline) {
      const tLang = targetLang || 'en';
      const nLang = nativeLang || 'ru';
      const online = forceOnline !== false;
      const packKey = tLang + '_' + nLang;
      const cached = await getPackFromIDB(packKey);
      if (online && navigator.onLine) {
        try {
          return await this.syncLanguagePackFromServer(tLang, nLang);
        } catch (e) {
          if (cached) return cached;
        }
      }
      if (cached) return cached;
      if (navigator.onLine) return await this.syncLanguagePackFromServer(tLang, nLang);
      return null;
    },

    speak(text, targetLang, rate) {
      if (global.LexoraTTS) {
        global.LexoraTTS.speak(text, targetLang || this.getActiveTargetLang(), rate || 0.95);
      }
    }
  };

    const RANKS = [
    { min: 0, name: '🏅 Новичок', next: 150, nextName: 'Ученик' },
    { min: 150, name: '📘 Ученик', next: 400, nextName: 'Практик' },
    { min: 400, name: '🎯 Практик', next: 800, nextName: 'Знаток' },
    { min: 800, name: '🧠 Знаток', next: 1500, nextName: 'Эрудит' },
    { min: 1500, name: '🔥 Эрудит', next: 2500, nextName: 'Полиглот' },
    { min: 2500, name: '🌍 Полиглот', next: 4000, nextName: 'Эксперт' },
    { min: 4000, name: '💎 Эксперт', next: 6500, nextName: 'Мастер Lexora' },
    { min: 6500, name: '👑 Мастер Lexora', next: 10000, nextName: 'Легенда' },
    { min: 10000, name: '🚀 Легенда Lexora', next: 15000, nextName: 'Грандмастер' },
    { min: 15000, name: '⚡ Грандмастер', next: 22000, nextName: 'Хранитель слов' },
    { min: 22000, name: '🏛️ Хранитель слов', next: 30000, nextName: 'Абсолют Lexora' },
    { min: 30000, name: '🌌 Абсолют Lexora', next: null, nextName: '' }
  ];

  function getRankInfo(xp) {
    const val = Number(xp || 0);
    let cur = RANKS[0];
    for (let i = 0; i < RANKS.length; i++) {
      if (val >= RANKS[i].min) cur = RANKS[i];
    }
    const pct = cur.next
      ? Math.min(100, Math.round(((val - cur.min) / (cur.next - cur.min)) * 100))
      : 100;
    return {
      current: cur.name,
      nextName: cur.nextName,
      nextXp: cur.next,
      progressPct: pct
    };
  }

    global.Lexora = { sb: sb, Auth: Auth, Content: Content, RANKS: RANKS, getRankInfo: getRankInfo };

})(window);

window.LexoraTTS = (function () {
  let currentAudio = null;
  const LANG_MAP = { en: 'en', es: 'es', de: 'de', fr: 'fr' };
  const LOCALE_MAP = { en: 'en-US', es: 'es-ES', de: 'de-DE', fr: 'fr-FR' };

  function fallbackBrowserTTS(text, langCode, rate) {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = LOCALE_MAP[langCode] || 'en-US';
    utter.rate = rate;
    const voices = window.speechSynthesis.getVoices();
    const best = voices.find(v => v.lang.toLowerCase().startsWith(langCode) && /natural|google|samantha|premium/i.test(v.name))
              || voices.find(v => v.lang.toLowerCase().startsWith(langCode));
    if (best) utter.voice = best;
    setTimeout(() => window.speechSynthesis.speak(utter), 30);
  }

  async function speak(text, langCode, rate) {
    const clean = String(text || '').trim();
    if (!clean) return;
    const spd = rate || 0.95;

    if (currentAudio) {
      currentAudio.pause();
      currentAudio = null;
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();

    const tl = LANG_MAP[langCode] || 'en';
    const locale = LOCALE_MAP[tl] || 'en-US';

    const capTTS = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.TextToSpeech;
    if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() && capTTS) {
      try {
        await capTTS.stop().catch(() => {});
        await capTTS.speak({ text: clean, lang: locale, rate: spd, pitch: 1.0, volume: 1.0 });
        return;
      } catch (e) {}
    }

    if (clean.length <= 200 && navigator.onLine) {
           const ttsHost = 'translate.' + 'google.com';
      const url = 'https://' + ttsHost + '/translate_tts?ie=UTF-8&client=tw-ob&tl=' + tl + '&q=' + encodeURIComponent(clean);

      const audio = new Audio();
      audio.referrerPolicy = 'no-referrer';
      audio.src = url;
      audio.playbackRate = spd;
      currentAudio = audio;
      audio.play().catch(() => { fallbackBrowserTTS(clean, tl, spd); });
      return;
    }

    fallbackBrowserTTS(clean, tl, spd);
  }

  return { speak: speak };
})();
