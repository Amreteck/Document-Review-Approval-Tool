/* DocFlow data layer.
 * Metadata (documents, tasks, comments, audit) lives in localStorage.
 * File contents live in IndexedDB, which holds far more than localStorage's ~5 MB.
 */
(function () {
  'use strict';

  const KEY = 'docflow.v1';
  // Schema history:
  // 1 -> 2: sample documents removed; schema-1 data is cleared once on load.
  // 2 -> 3: user accounts with usernames and passwords; schema-2 data is
  //         upgraded in place (documents kept, built-in users replaced).
  const SCHEMA = 3;
  const SESSION_KEY = 'docflow.currentUser';
  const DB_NAME = 'docflow-files';
  const FILE_STORE = 'files';
  const memFiles = new Map(); // fallback when IndexedDB is unavailable (e.g. some private windows)

  // Built-in accounts. They have no password until someone first signs in to
  // them and chooses one, so no password is ever published in this code.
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
    return { schema: SCHEMA, users: builtInUsers(), documents: [], tasks: [], comments: [], audit: [], counter: 0 };
  }

  const Store = {
    db: null,
    now() { return new Date().toISOString(); },
    uid(prefix) { return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`; },
    save() { safeSet(KEY, JSON.stringify(this.db)); },

    user(id) { return this.db.users.find(u => u.id === id) || null; },
    doc(id) { return this.db.documents.find(d => d.id === id) || null; },

    // Signed-in user id, or null when nobody is signed in.
    currentUserId() {
      const id = safeGet(SESSION_KEY);
      return id && this.user(id) ? id : null;
    },
    setCurrentUser(id) { if (id) safeSet(SESSION_KEY, id); else safeRemove(SESSION_KEY); },

    async putFile(blob) {
      const id = this.uid('f');
      try { await fileTx('readwrite', s => s.put(blob, id)); } catch (e) { memFiles.set(id, blob); }
      return id;
    },
    async getFile(id) {
      if (memFiles.has(id)) return memFiles.get(id);
      try { return await fileTx('readonly', s => s.get(id)); } catch (e) { return undefined; }
    },

    async init() {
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
    // Accounts and the current sign-in are kept.
    async reset() {
      try { await fileTx('readwrite', s => s.clear()); } catch (e) { /* ignore */ }
      memFiles.clear();
      const users = this.db ? this.db.users : null;
      this.db = emptyDb();
      if (users) this.db.users = users;
      this.save();
    },
  };

  window.Store = Store;
})();
