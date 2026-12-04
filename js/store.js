/* DocFlow data layer. Two modes, picked by config.js:
 *
 * Browser mode (default): metadata (documents, tasks, comments, audit) lives in
 * localStorage, file contents in IndexedDB. Nothing leaves the browser.
 *
 * Supabase mode (supabaseUrl and supabaseKey set): accounts use Supabase Auth,
 * records live in Postgres tables and files in a Storage bucket, shared by
 * everyone who signs in. The app still works on an in-memory copy (Store.db);
 * save() sends whatever changed since the last sync.
 */
(function () {
  'use strict';

  const CFG = window.DOCFLOW_CONFIG || {};
  const CLOUD = !!(CFG.supabaseUrl && CFG.supabaseKey);

  const KEY = 'docflow.v1';
  // Schema history:
  // 1 -> 2: sample documents removed; schema-1 data is cleared once on load.
  // 2 -> 3: user accounts with usernames and passwords; schema-2 data is
  //         upgraded in place (documents kept, built-in users replaced).
  const SCHEMA = 3;
  const SESSION_KEY = 'docflow.currentUser';
  const DB_NAME = 'docflow-files';
  const FILE_STORE = 'files';
  const BUCKET = 'docflow-files';
  const memFiles = new Map(); // fallback when IndexedDB is unavailable; cache of downloaded files in Supabase mode

  // supabase-js, pinned, with a hash so a changed file on the CDN is refused.
  const SUPABASE_JS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js';
  const SUPABASE_JS_SRI = 'sha384-0w2KAL2YHP6wKOkUDzkCDGgVvfmHnj02DHeQ6XcHOgTfFsGyonKOpShMH1x6nk9o';

  // Tables synced in Supabase mode. Comments and audit entries are never
  // changed after they are written, so they are only inserted.
  const COLLECTIONS = ['documents', 'tasks', 'comments', 'audit'];
  const APPEND_ONLY = { comments: true, audit: true };
  const PAGE = 1000;

  // Built-in accounts (browser mode only). They have no password until someone
  // first signs in to them and chooses one, so no password is published here.
  const USERS = [
    { id: 'u1', name: 'Amreteck', username: 'amreteck', role: 'Admin', department: 'Quality Assurance' },
    { id: 'u2', name: 'Priya Shah', username: 'priya', role: 'Reviewer', department: 'Regulatory Affairs' },
    { id: 'u3', name: 'Jordan Lee', username: 'jordan', role: 'Approver', department: 'Quality Assurance' },
    { id: 'u4', name: 'Sam Ortiz', username: 'sam', role: 'Admin', department: 'IT' },
    { id: 'u5', name: 'Morgan Chen', username: 'morgan', role: 'Reviewer', department: 'Operations' },
  ];
  const builtInUsers = () => USERS.map(u => ({ ...u, builtIn: true, passwordHash: null, salt: null }));

  let idbPromise = null;
  function openIdb() {
    if (!idbPromise) {
      idbPromise = new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject(new Error('IndexedDB unavailable'));
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(FILE_STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return idbPromise;
  }

  async function fileTx(mode, fn) {
    const db = await openIdb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(FILE_STORE, mode);
      const req = fn(tx.objectStore(FILE_STORE));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  function safeGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function safeSet(k, v) {
    try { localStorage.setItem(k, v); return true; } catch (e) { console.warn('DocFlow: could not save', e); return false; }
  }
  function safeRemove(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }

  function emptyDb() {
    return { schema: SCHEMA, users: CLOUD ? [] : builtInUsers(), documents: [], tasks: [], comments: [], audit: [], counter: 0 };
  }

  function loadScript(src, integrity) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.integrity = integrity;
      s.crossOrigin = 'anonymous';
      s.onload = resolve;
      s.onerror = () => reject(new Error('Could not load the Supabase library. Check your internet connection.'));
      document.head.appendChild(s);
    });
  }

  function cloudError(error) {
    const e = new Error(error && error.message ? error.message : String(error));
    e.cause = error;
    return e;
  }

  const Store = {
    db: null,
    cloud: CLOUD,
    sb: null, // Supabase client (Supabase mode)
    session: null, // { userId, email } of the signed-in Supabase user
    synced: new Map(), // "table:id" -> JSON last sent to or read from Supabase
    flushing: Promise.resolve(),
    saveCount: 0, // bumped on every save, so a refresh can tell it raced with a change
    onSyncError: null, // set by the app: called with an Error when saving fails

    now() { return new Date().toISOString(); },
    uid(prefix) { return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`; },

    save() {
      if (!CLOUD) { safeSet(KEY, JSON.stringify(this.db)); return; }
      this.saveCount += 1;
      this.flushing = this.flushing
        .then(() => this.flush())
        .catch(err => { if (this.onSyncError) this.onSyncError(err); });
    },

    // Waits until every save() so far has reached Supabase (or failed).
    settled() { return this.flushing; },

    user(id) { return this.db.users.find(u => u.id === id) || null; },
    doc(id) { return this.db.documents.find(d => d.id === id) || null; },

    // Signed-in user id, or null when nobody is signed in.
    currentUserId() {
      const id = CLOUD ? (this.session && this.session.userId) : safeGet(SESSION_KEY);
      return id && this.user(id) ? id : null;
    },
    setCurrentUser(id) {
      if (CLOUD) return; // the Supabase session decides (see setSession)
      if (id) safeSet(SESSION_KEY, id); else safeRemove(SESSION_KEY);
    },
    setSession(session) {
      this.session = session && session.user ? { userId: session.user.id, email: session.user.email } : null;
    },

    async nextDocNumber() {
      let n;
      if (CLOUD) {
        const { data, error } = await this.sb.rpc('next_doc_number');
        if (error) throw cloudError(error);
        n = Number(data);
      } else {
        this.db.counter += 1;
        n = this.db.counter;
      }
      return `DOC-${String(n).padStart(4, '0')}`;
    },

    async putFile(blob) {
      const id = this.uid('f');
      if (CLOUD) {
        const { error } = await this.sb.storage.from(BUCKET)
          .upload(id, blob, { contentType: blob.type || 'application/octet-stream', upsert: false });
        if (error) throw new Error(`Upload failed: ${error.message}`);
        memFiles.set(id, blob);
        return id;
      }
      try { await fileTx('readwrite', s => s.put(blob, id)); } catch (e) { memFiles.set(id, blob); }
      return id;
    },
    async getFile(id) {
      if (memFiles.has(id)) return memFiles.get(id);
      if (CLOUD) {
        const { data, error } = await this.sb.storage.from(BUCKET).download(id);
        if (error || !data) return undefined;
        memFiles.set(id, data);
        return data;
      }
      try { return await fileTx('readonly', s => s.get(id)); } catch (e) { return undefined; }
    },

    async init() {
      if (CLOUD) return this.initCloud();
      const raw = safeGet(KEY);
      if (raw) {
        try {
          const db = JSON.parse(raw);
          if (db && db.schema === SCHEMA) { this.db = db; return; }
          if (db && db.schema === 2) {
            // Keep documents; give the built-in people (same ids) usernames.
            db.users = builtInUsers();
            db.schema = SCHEMA;
            this.db = db;
            safeRemove(SESSION_KEY);
            this.save();
            return;
          }
        } catch (e) { /* fall through to reset */ }
      }
      this.db = null;
      await this.reset();
    },

    // Deletes all documents, files, tasks, comments and audit entries.
    // Accounts and the current sign-in are kept. Browser mode only.
    async reset() {
      if (CLOUD) throw new Error('Shared Supabase data cannot be cleared from the app.');
      try { await fileTx('readwrite', s => s.clear()); } catch (e) { /* ignore */ }
      memFiles.clear();
      const users = this.db ? this.db.users : null;
      this.db = emptyDb();
      if (users) this.db.users = users;
      this.save();
    },

    /* ---------- Supabase mode ---------- */

    async initCloud() {
      this.db = emptyDb();
      if (!(window.supabase && window.supabase.createClient)) await loadScript(SUPABASE_JS, SUPABASE_JS_SRI);
      this.sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
        auth: { persistSession: true, autoRefreshToken: true, storageKey: 'docflow.supabase.auth' },
      });
      const { data, error } = await this.sb.auth.getSession();
      if (error) throw cloudError(error);
      this.setSession(data.session);
      if (this.session) await this.loadAll();
    },

    async fetchAll(table, columns) {
      const rows = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await this.sb.from(table).select(columns).order('id').range(from, from + PAGE - 1);
        if (error) throw cloudError(error);
        rows.push(...data);
        if (data.length < PAGE) return rows;
      }
    },

    // Replaces the in-memory copy with what is in Supabase. With onlyIfSaveCount,
    // the result is dropped if anything was saved while it was loading.
    async loadAll(onlyIfSaveCount) {
      const [profiles, ...lists] = await Promise.all([
        this.fetchAll('profiles', 'id, name, username, role, department'),
        ...COLLECTIONS.map(t => this.fetchAll(t, 'id, data')),
      ]);
      const db = emptyDb();
      db.users = profiles.map(p => ({ ...p, builtIn: false }));
      const synced = new Map();
      COLLECTIONS.forEach((t, i) => {
        db[t] = lists[i].map(r => r.data);
        db[t].forEach(row => synced.set(`${t}:${row.id}`, JSON.stringify(row)));
      });
      db.audit.sort((a, b) => String(a.at).localeCompare(String(b.at)));
      if (onlyIfSaveCount !== undefined && onlyIfSaveCount !== this.saveCount) return false;
      this.db = db;
      this.synced = synced;
      return true;
    },

    // Reloads from Supabase after pending saves finish. Returns true when
    // anything changed, so the caller knows to redraw.
    async refresh() {
      if (!CLOUD || !this.session) return false;
      await this.settled();
      const before = this.fingerprint();
      if (!(await this.loadAll(this.saveCount))) return false;
      return this.fingerprint() !== before;
    },

    fingerprint() {
      return JSON.stringify([this.db.users, [...this.synced.entries()]]);
    },

    // Sends rows that are new or changed since the last sync.
    async flush() {
      if (!this.session) return;
      for (const table of COLLECTIONS) {
        const changed = [];
        for (const row of this.db[table]) {
          const key = `${table}:${row.id}`;
          const json = JSON.stringify(row);
          if (this.synced.get(key) !== json) changed.push({ key, json, row });
        }
        if (!changed.length) continue;
        const payload = changed.map(c => ({ id: c.row.id, data: c.row }));
        const q = this.sb.from(table);
        const { error } = APPEND_ONLY[table] ? await q.insert(payload) : await q.upsert(payload);
        if (error) throw cloudError(error);
        changed.forEach(c => this.synced.set(c.key, c.json));
      }
    },

    clearLocal() {
      this.db = emptyDb();
      this.synced = new Map();
      memFiles.clear();
    },
  };

  window.Store = Store;
})();
