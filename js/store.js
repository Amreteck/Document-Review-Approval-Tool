/* DocFlow data layer.
 * Metadata (documents, tasks, comments, audit) lives in localStorage.
 * File contents live in IndexedDB, which holds far more than localStorage's ~5 MB.
 */
(function () {
  'use strict';

  const KEY = 'docflow.v1';
  // Bumped from 1 to 2 when sample documents were removed: browsers holding
  // schema-1 data (with the old samples) are cleared once on next load.
  const SCHEMA = 2;
  const USER_KEY = 'docflow.currentUser';
  const DB_NAME = 'docflow-files';
  const FILE_STORE = 'files';
  const memFiles = new Map(); // fallback when IndexedDB is unavailable (e.g. some private windows)

  const USERS = [
    { id: 'u1', name: 'Alex Kim', role: 'Author', department: 'Quality Assurance' },
    { id: 'u2', name: 'Priya Shah', role: 'Reviewer', department: 'Regulatory Affairs' },
    { id: 'u3', name: 'Jordan Lee', role: 'Approver', department: 'Quality Assurance' },
    { id: 'u4', name: 'Sam Ortiz', role: 'Admin', department: 'IT' },
    { id: 'u5', name: 'Morgan Chen', role: 'Reviewer', department: 'Operations' },
  ];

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
    return { schema: SCHEMA, users: USERS.map(u => ({ ...u })), documents: [], tasks: [], comments: [], audit: [], counter: 0 };
  }

  const Store = {
    db: null,
    now() { return new Date().toISOString(); },
    uid(prefix) { return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`; },
    save() { safeSet(KEY, JSON.stringify(this.db)); },

    user(id) { return this.db.users.find(u => u.id === id) || null; },
    doc(id) { return this.db.documents.find(d => d.id === id) || null; },

    currentUserId() {
      const id = safeGet(USER_KEY);
      return id && this.user(id) ? id : 'u1';
    },
    setCurrentUser(id) { safeSet(USER_KEY, id); },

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
        } catch (e) { /* fall through to reset */ }
      }
      await this.reset();
    },

    async reset() {
      try { await fileTx('readwrite', s => s.clear()); } catch (e) { /* ignore */ }
      memFiles.clear();
      this.db = emptyDb();
      safeRemove(USER_KEY);
      this.save();
    },
  };

  window.Store = Store;
})();
