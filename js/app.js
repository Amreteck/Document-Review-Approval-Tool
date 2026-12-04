/* DocFlow app shell: hash router, sign-in gate, events, modals and toasts. */
(function () {
  'use strict';

  const $ = (sel, root) => (root || document).querySelector(sel);
  const THEME_KEY = 'docflow.theme';

  function freshState() {
    return {
      docId: null, docTab: 'details', viewVersion: null,
      lib: { q: '', status: '', type: '', department: '', sort: 'updatedAt', dir: 'desc' },
      audit: { q: '', action: '' },
      pendingUserId: null, // built-in account waiting for its first password
      afterSignIn: null, // page to return to after signing in
      authNotice: '', // message shown on the sign-in page (e.g. "check your email")
    };
  }

  function showFormError(form, message) {
    const err = form.querySelector('.form-error');
    err.textContent = message;
    err.hidden = false;
  }

  function saveBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const App = {
    state: freshState(),
    objectUrl: null,
    viewerToken: 0,
    lastPath: null,
    lastFocus: null,

    user() { return Store.user(Store.currentUserId()); },

    async start() {
      this.bind();
      try {
        await Store.init();
      } catch (e) {
        $('#app').innerHTML = `<div class="card">Could not load data: ${V.esc(e.message)}</div>`;
        return;
      }
      if (Store.cloud) {
        // Shared data cannot be wiped from the app, and is not "in this browser".
        $('[data-action="reset-demo"]').hidden = true;
        $('.demo-note').textContent = 'Accounts, documents and files are shared through Supabase. Everyone who signs in sees the same library.';
        Store.onSyncError = err => this.onSyncError(err);
        window.addEventListener('focus', () => this.backgroundRefresh());
      }
      this.render();
    },

    // A change could not be saved to Supabase: reload the shared data so the
    // screen shows what is really stored.
    async onSyncError(err) {
      console.error('DocFlow: save failed', err);
      this.toast(`Not saved: ${err.message}`, 'error');
      try { await Store.loadAll(); } catch (e) { /* keep what we have */ }
      if (!$('#modal-root').childElementCount) this.render();
    },

    // Picks up other people's changes. Redraws only when something changed and
    // the user is not in the middle of a form.
    async backgroundRefresh() {
      if (!Store.cloud || !this.user() || this.refreshing) return;
      this.refreshing = true;
      const hash = location.hash;
      try {
        const changed = await Store.refresh();
        const active = document.activeElement;
        const busy = $('#modal-root').childElementCount || (active && active.closest && active.closest('#app form'));
        if (changed && hash === location.hash && !busy) this.render();
      } catch (e) {
        console.warn('DocFlow: refresh failed', e);
      } finally {
        this.refreshing = false;
      }
    },

    parseHash() {
      const raw = location.hash.replace(/^#\/?/, '');
      const [path, query] = raw.split('?');
      return { path, parts: path.split('/').filter(Boolean), params: new URLSearchParams(query || '') };
    },

    renderAuth(page) {
      const st = this.state;
      const pending = st.pendingUserId && Store.user(st.pendingUserId);
      let html;
      let title;
      if (page === 'signup') {
        html = V.signUp(); title = 'Create account';
      } else if (pending && !pending.passwordHash) {
        html = V.setPassword(pending); title = 'Choose a password';
      } else {
        st.pendingUserId = null;
        if (page !== 'signin') {
          if (page) st.afterSignIn = location.hash; // remember the page asked for
          history.replaceState(null, '', '#/signin');
        }
        html = V.signIn(st.authNotice); title = 'Sign in';
      }
      $('#app').innerHTML = html;
      document.title = `${title} · DocFlow`;
      this.lastPath = null;
      const first = $('#app input:not([hidden])');
      if (first) first.focus();
    },

    render() {
      const { parts, params } = this.parseHash();
      let page = parts[0] || '';
      const user = this.user();
      const st = this.state;
      document.body.classList.toggle('auth-mode', !user);
      if (!user) { this.renderAuth(page); return; }
      if (!page || page === 'signin' || page === 'signup') {
        page = 'dashboard';
        history.replaceState(null, '', '#/dashboard');
      }
      let html;
      let title = 'DocFlow';
      let doc = null;

      switch (page) {
        case 'dashboard': html = V.dashboard(user); title = 'Dashboard'; break;
        case 'inbox': html = V.inbox(user); title = 'My tasks'; break;
        case 'library':
          if (params.has('status')) {
            st.lib.status = params.get('status');
            history.replaceState(null, '', '#/library');
          }
          html = V.library(st.lib); title = 'Library'; break;
        case 'new': html = V.newDoc(); title = 'New document'; break;
        case 'audit': html = V.audit(st.audit); title = 'Audit trail'; break;
        case 'doc':
          doc = Store.doc(parts[1]);
          if (!doc) { html = V.notFound(); break; }
          if (st.docId !== doc.id) { st.docId = doc.id; st.docTab = 'details'; st.viewVersion = null; }
          if (parts[2]) { st.docTab = parts[2]; history.replaceState(null, '', `#/doc/${doc.id}`); }
          if (st.viewVersion && !doc.versions.some(v => v.version === st.viewVersion)) st.viewVersion = null;
          html = V.docDetail(doc, user, st);
          title = `${doc.number} ${doc.title}`;
          break;
        default: html = V.notFound(); title = 'Not found';
      }

      this.renderChrome(page);
      $('#app').innerHTML = html;
      document.title = `${title} · DocFlow`;
      const route = `${page}/${parts[1] || ''}`;
      if (route !== this.lastPath) { window.scrollTo(0, 0); this.lastPath = route; }
      if (doc) this.loadViewer(doc);
    },

    renderChrome(page) {
      const user = this.user();
      $('#account').innerHTML = V.account(user);
      document.querySelectorAll('[data-nav]').forEach(a => {
        const on = a.dataset.nav === page || (page === 'doc' && a.dataset.nav === 'library');
        a.classList.toggle('active', on);
        if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
      });
      const n = WF.tasksFor(user.id).length;
      const badge = $('#inbox-count');
      badge.textContent = n ? String(n) : '';
      badge.hidden = !n;
      $('#sidebar').classList.remove('open');
    },

    async loadViewer(doc) {
      const version = this.state.viewVersion || doc.currentVersion;
      const rec = doc.versions.find(v => v.version === version);
      if (!rec) return;
      const token = ++this.viewerToken;
      const blob = await Store.getFile(rec.fileId);
      const el = $('#viewer');
      if (token !== this.viewerToken || !el) return;
      if (this.objectUrl) { URL.revokeObjectURL(this.objectUrl); this.objectUrl = null; }
      if (!blob) { el.innerHTML = `<div class="viewer-empty">${Store.cloud ? 'This file could not be loaded.' : 'This file is not stored in this browser.'}</div>`; return; }
      const type = rec.mimeType || blob.type || '';
      if (type === 'application/pdf') {
        this.objectUrl = URL.createObjectURL(blob);
        el.innerHTML = `<iframe title="Preview of ${V.esc(rec.fileName)}" src="${this.objectUrl}"></iframe>`;
      } else if (type.startsWith('image/')) {
        this.objectUrl = URL.createObjectURL(blob);
        el.innerHTML = `<img alt="Preview of ${V.esc(rec.fileName)}" src="${this.objectUrl}">`;
      } else if (type.startsWith('text/')) {
        const text = await blob.text();
        if (token !== this.viewerToken) return;
        el.innerHTML = `<pre class="text-preview">${V.esc(text)}</pre>`;
      } else {
        el.innerHTML = '<div class="viewer-empty">No preview for this file type. Use Download to open it.</div>';
      }
    },

    refreshPanel() {
      const doc = Store.doc(this.state.docId);
      if (!doc || !$('#panel-body')) return;
      $('.tabs').innerHTML = V.docTabs(doc, this.state.docTab);
      $('#panel-body').innerHTML = V.docPanel(doc, this.user(), this.state.docTab);
    },

    bind() {
      window.addEventListener('hashchange', () => { this.render(); this.backgroundRefresh(); });
      document.addEventListener('click', e => this.onClick(e));
      document.addEventListener('input', e => this.onInput(e));
      document.addEventListener('change', e => this.onChange(e));
      document.addEventListener('submit', e => this.onSubmit(e));
      document.addEventListener('keydown', e => {
        if (e.key !== 'Escape') return;
        if ($('#modal-root').childElementCount) this.closeModal();
        else $('#sidebar').classList.remove('open');
      });
    },

    onClick(e) {
      const el = e.target.closest('[data-action]');
      if (!el) return;
      const st = this.state;
      switch (el.dataset.action) {
        case 'toggle-nav': $('#sidebar').classList.toggle('open'); break;
        case 'toggle-theme': this.toggleTheme(); break;
        case 'reset-demo': this.confirmReset(); break;
        case 'open-modal': this.openDocModal(el.dataset.modal); break;
        case 'close-modal': this.closeModal(); break;
        case 'tab': st.docTab = el.dataset.tab; this.refreshPanel(); break;
        case 'sort': {
          const l = st.lib;
          if (l.sort === el.dataset.key) l.dir = l.dir === 'asc' ? 'desc' : 'asc';
          else { l.sort = el.dataset.key; l.dir = 'asc'; }
          $('#lib-rows').innerHTML = V.libraryTable(l);
          break;
        }
        case 'show-version': {
          st.viewVersion = el.dataset.version;
          this.render();
          const card = $('.viewer-card');
          if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
          break;
        }
        case 'download': this.download(); break;
        case 'export-csv': this.exportCsv(); break;
        case 'sign-out': this.signOut(); break;
        case 'cancel-set-password':
          e.preventDefault();
          st.pendingUserId = null;
          this.render();
          break;
        default: break;
      }
    },

    async signOut() {
      try {
        await Auth.signOut();
      } catch (e) {
        this.toast(`Sign-out problem: ${e.message}`, 'error');
      }
      this.closeModal();
      this.state = freshState();
      if (location.hash === '#/signin') this.render();
      else location.hash = '#/signin';
      this.toast('Signed out');
    },

    // Runs an async sign-in step from an auth form, then opens the app.
    async runAuthForm(form, step) {
      const btn = form.querySelector('[type=submit]');
      btn.disabled = true;
      form.querySelector('.form-error').hidden = true;
      try {
        const message = await step(new FormData(form));
        if (!message) { this.render(); return; } // moved to another auth step
        const target = this.state.afterSignIn || '#/dashboard';
        this.state.afterSignIn = null;
        this.state.pendingUserId = null;
        this.state.authNotice = '';
        if (location.hash === target) this.render(); else location.hash = target;
        this.toast(message);
      } catch (ex) {
        showFormError(form, ex.message);
        btn.disabled = false;
      }
    },

    onInput(e) {
      const f = e.target.dataset && e.target.dataset.filter;
      if (!f) return;
      const st = this.state[f];
      st[e.target.name] = e.target.value;
      if (f === 'lib') $('#lib-rows').innerHTML = V.libraryTable(st);
      else $('#audit-rows').innerHTML = V.auditTable(st);
    },

    onChange(e) {
      if (e.target.dataset.change === 'view-version') {
        this.state.viewVersion = e.target.value;
        this.render();
      }
    },

    onSubmit(e) {
      const form = e.target;
      const kind = form.dataset.form;
      if (!kind) return; // modal forms handle themselves
      e.preventDefault();
      if (kind === 'new-doc') this.submitNewDoc(form);
      else if (kind === 'comment') this.submitComment(form);
      else if (kind === 'signin') {
        this.runAuthForm(form, async fd => {
          const r = await Auth.signIn(fd.get('login'), fd.get('password'));
          if (r.needsPassword) { this.state.pendingUserId = r.user.id; return null; }
          return `Welcome back, ${r.user.name}`;
        });
      } else if (kind === 'signup') {
        this.runAuthForm(form, async fd => {
          const r = await Auth.signUp(Object.fromEntries(fd));
          if (r.confirmEmail) {
            this.state.authNotice = `Account created. We sent a confirmation link to ${r.email}. Open it, then sign in.`;
            history.replaceState(null, '', '#/signin');
            return null;
          }
          return `Account created. Welcome, ${r.user.name}`;
        });
      } else if (kind === 'set-password') {
        this.runAuthForm(form, async fd => {
          const user = await Auth.setInitialPassword(this.state.pendingUserId, fd.get('password'), fd.get('confirm'));
          return `Password set. Welcome, ${user.name}`;
        });
      }
    },

    async submitNewDoc(form) {
      const fd = new FormData(form);
      const btn = form.querySelector('[type=submit]');
      const err = form.querySelector('.form-error');
      btn.disabled = true;
      err.hidden = true;
      try {
        const file = fd.get('file');
        const doc = await WF.createDocument({
          title: fd.get('title'), type: fd.get('type'), department: fd.get('department'),
          description: fd.get('description'), file, fileName: file && file.name,
        }, this.user().id);
        this.toast(`${doc.number} created as draft v0.1`);
        location.hash = `#/doc/${doc.id}`;
      } catch (ex) {
        err.textContent = ex.message;
        err.hidden = false;
        btn.disabled = false;
      }
    },

    submitComment(form) {
      try {
        WF.addComment(this.state.docId, new FormData(form).get('text'), this.user().id);
        this.refreshPanel();
        this.toast('Comment posted');
      } catch (ex) {
        this.toast(ex.message, 'error');
      }
    },

    async download() {
      const doc = Store.doc(this.state.docId);
      if (!doc) return;
      const version = this.state.viewVersion || doc.currentVersion;
      const rec = doc.versions.find(v => v.version === version);
      const blob = rec && await Store.getFile(rec.fileId);
      if (!blob) { this.toast(Store.cloud ? 'This file could not be downloaded.' : 'This file is not stored in this browser.', 'error'); return; }
      saveBlob(blob, rec.fileName);
      WF.logDownload(doc.id, version, this.user().id);
      if (this.state.docTab === 'audit') this.refreshPanel();
    },

    exportCsv() {
      const rows = V.filteredAudit(this.state.audit).map(a => {
        const d = Store.doc(a.docId);
        return [a.at, d ? d.number : '', d ? d.title : '', V.userName(a.userId), a.action, a.details];
      });
      const csv = [['Timestamp (UTC)', 'Document', 'Title', 'User', 'Action', 'Details'], ...rows]
        .map(r => r.map(c => `"${String(c == null ? '' : c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
      saveBlob(new Blob(['﻿' + csv], { type: 'text/csv' }), `docflow-audit-${WF.today()}.csv`);
      this.toast(`Exported ${rows.length} audit entries`);
    },

    toggleTheme() {
      const root = document.documentElement;
      const current = root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      const next = current === 'dark' ? 'light' : 'dark';
      root.dataset.theme = next;
      try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* ignore */ }
    },

    /* ---------- modals ---------- */

    openModal({ title, body, submit, danger, run, done }) {
      const root = $('#modal-root');
      this.lastFocus = document.activeElement;
      root.innerHTML = `<div class="modal-backdrop"><form class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div class="modal-head"><h2 id="modal-title">${V.esc(title)}</h2>
          <button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">✕</button></div>
        <div class="modal-body">${body}<p class="form-error" role="alert" hidden></p></div>
        <div class="modal-foot"><button type="button" class="btn" data-action="close-modal">Cancel</button>
          <button type="submit" class="btn ${danger ? 'btn-danger' : 'btn-primary'}">${V.esc(submit || 'Save')}</button></div>
      </form></div>`;
      const backdrop = root.firstElementChild;
      const form = backdrop.firstElementChild;
      backdrop.addEventListener('mousedown', e => { if (e.target === backdrop) this.closeModal(); });
      form.addEventListener('submit', async e => {
        e.preventDefault();
        const btn = form.querySelector('[type=submit]');
        const err = form.querySelector('.form-error');
        btn.disabled = true;
        err.hidden = true;
        try {
          await run(new FormData(form));
          this.closeModal();
          this.render();
          if (done) this.toast(done);
        } catch (ex) {
          err.textContent = ex.message;
          err.hidden = false;
          btn.disabled = false;
        }
      });
      document.body.classList.add('modal-open');
      const first = form.querySelector('.modal-body input:not([type=hidden]), .modal-body textarea, .modal-body select');
      (first || form.querySelector('[type=submit]')).focus();
    },

    closeModal() {
      const root = $('#modal-root');
      if (!root.childElementCount) return;
      root.innerHTML = '';
      document.body.classList.remove('modal-open');
      if (this.lastFocus && document.contains(this.lastFocus)) this.lastFocus.focus();
    },

    confirmReset() {
      this.openModal({
        title: 'Clear all data',
        body: '<p>This deletes every document, version, comment and audit entry in this browser. User accounts are kept. It cannot be undone.</p>',
        submit: 'Clear data', danger: true, done: 'All data cleared',
        run: async () => {
          await Store.reset();
          WF.log(null, this.user().id, 'All data cleared', '');
          Store.save();
          this.state = freshState();
          this.lastPath = null;
          if (location.hash !== '#/dashboard') history.replaceState(null, '', '#/dashboard');
        },
      });
    },

    openDocModal(name) {
      const doc = Store.doc(this.state.docId);
      const user = this.user();
      if (!doc) return;
      const esc = V.esc;
      const reasonField = (label, placeholder) =>
        `<label class="field"><span>${label}</span><textarea name="reason" rows="3" required placeholder="${placeholder}"></textarea></label>`;
      const dueField = `<label class="field"><span>Due date</span><input type="date" name="due" required min="${WF.today()}" value="${WF.addDays(7)}"></label>`;
      const task = () => WF.myPendingTask(doc.id, user.id);

      const defs = {
        'start-review': () => ({
          title: `Start review · ${doc.number} v${doc.currentVersion}`, submit: 'Send for review', done: 'Review started',
          body: V.pickUsers(doc, 'Reviewer') + dueField,
          run: fd => WF.startReview(doc.id, fd.getAll('users'), fd.get('due'), user.id),
        }),
        'route-approval': () => ({
          title: `Route for approval · ${doc.number} v${doc.currentVersion}`, submit: 'Send for approval', done: 'Sent for approval',
          body: V.pickUsers(doc, 'Approver') + dueField,
          run: fd => WF.routeForApproval(doc.id, fd.getAll('users'), fd.get('due'), user.id),
        }),
        'complete-review': () => {
          const t = task();
          return {
            title: `Complete review · ${doc.number} v${t.version}`, submit: 'Submit review', done: 'Review submitted',
            body: `<fieldset class="choice"><legend>Outcome</legend>
              <label class="radio"><input type="radio" name="decision" value="approve" required>
                <span><strong>No changes needed</strong><span class="muted small">Ready to go to approval.</span></span></label>
              <label class="radio"><input type="radio" name="decision" value="changes">
                <span><strong>Changes requested</strong><span class="muted small">Sends it back to the owner as a draft.</span></span></label></fieldset>
              <label class="field"><span>Comments</span><textarea name="comment" rows="4" placeholder="Required when you request changes"></textarea></label>`,
            run: fd => WF.completeTask(t.id, { decision: fd.get('decision'), comment: fd.get('comment') }, user.id),
          };
        },
        'complete-approval': () => {
          const t = task();
          return {
            title: 'Electronic signature', submit: 'Sign', done: 'Signature recorded',
            body: `<div class="sign-summary"><p class="muted small">You are signing</p>
                <p><strong>${esc(doc.number)} · ${esc(doc.title)}</strong></p><p class="muted small">Version ${esc(t.version)} · ${esc(doc.type)}</p></div>
              <fieldset class="choice"><legend>Signature meaning</legend>
                <label class="radio"><input type="radio" name="decision" value="approve" required><span><strong>I approve this document</strong></span></label>
                <label class="radio"><input type="radio" name="decision" value="reject"><span><strong>I reject this document</strong></span></label></fieldset>
              ${reasonField('Reason', 'e.g. Content verified against the current process')}
              <label class="field"><span>Type your full name to sign</span>
                <input name="signName" autocomplete="off" spellcheck="false" required placeholder="${esc(user.name)}"></label>
              <label class="field"><span>Your password</span>
                <input type="password" name="password" required autocomplete="current-password"></label>
              <p class="note">Demo e-signature: records your name, meaning, reason and time. Not a 21 CFR Part 11 compliant signature.</p>`,
            run: async fd => {
              if (!(await Auth.verify(user, fd.get('password')))) {
                WF.log(doc.id, user.id, 'Signature failed', 'Incorrect password');
                Store.save();
                throw new Error('Incorrect password. The signature was not recorded.');
              }
              WF.completeTask(t.id, {
                decision: fd.get('decision'), comment: fd.get('reason'),
                signature: { name: fd.get('signName'), reason: fd.get('reason') },
              }, user.id);
            },
          };
        },
        upload: () => ({
          title: `New version · ${doc.number}`, submit: 'Upload', done: 'New version uploaded',
          body: `<p class="muted">This creates draft <strong>v${WF.nextMinor(doc.currentVersion)}</strong>.
              ${doc.status === 'Approved' ? `The effective v${esc(doc.currentVersion)} stays in the version history.` : 'Earlier versions stay in the version history.'}</p>
            <label class="field"><span>File</span><input type="file" name="file" required></label>
            <label class="field"><span>What changed?</span><textarea name="note" rows="3" placeholder="Summary of changes"></textarea></label>`,
          run: async fd => {
            const file = fd.get('file');
            if (!file || !file.size) throw new Error('Choose a file to upload.');
            await WF.uploadVersion(doc.id, file, file.name, fd.get('note'), user.id);
            this.state.viewVersion = null;
          },
        }),
        edit: () => ({
          title: `Edit details · ${doc.number}`, submit: 'Save changes', done: 'Details saved',
          body: `<label class="field"><span>Title</span><input name="title" required maxlength="140" value="${esc(doc.title)}"></label>
            <div class="field-row">
              <label class="field"><span>Type</span><select name="type">${V.options(WF.TYPES, doc.type)}</select></label>
              <label class="field"><span>Department</span><select name="department">${V.options(WF.DEPARTMENTS, doc.department)}</select></label></div>
            <label class="field"><span>Description</span><textarea name="description" rows="3">${esc(doc.description)}</textarea></label>`,
          run: fd => WF.updateDetails(doc.id, Object.fromEntries(fd), user.id),
        }),
        cancel: () => ({
          title: 'Cancel workflow', submit: 'Cancel workflow', danger: true, done: 'Workflow cancelled',
          body: `<p>Pending tasks will be cancelled and the document goes back to <strong>${doc.status === 'In Approval' ? 'Reviewed' : 'Draft'}</strong>.</p>
            ${reasonField('Reason', 'Why are you cancelling?')}`,
          run: fd => WF.cancelWorkflow(doc.id, fd.get('reason'), user.id),
        }),
        obsolete: () => ({
          title: 'Make obsolete', submit: 'Make obsolete', danger: true, done: 'Document made obsolete',
          body: `<p>${esc(doc.number)} v${esc(doc.currentVersion)} will be withdrawn from use and become read-only.</p>
            ${reasonField('Reason', 'e.g. Replaced by a new procedure')}`,
          run: fd => WF.makeObsolete(doc.id, fd.get('reason'), user.id),
        }),
      };

      if (defs[name]) this.openModal(defs[name]());
    },

    toast(message, kind) {
      const el = document.createElement('div');
      el.className = `toast${kind === 'error' ? ' toast-error' : ''}`;
      el.textContent = message;
      $('#toast-root').appendChild(el);
      setTimeout(() => el.classList.add('hide'), 2800);
      setTimeout(() => el.remove(), 3200);
    },
  };

  window.App = App;
  document.addEventListener('DOMContentLoaded', () => App.start());
})();
