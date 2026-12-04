/* DocFlow views: each function returns an HTML string for one screen or fragment. */
(function () {
  'use strict';

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fmtDT = iso => iso ? new Date(iso).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
  function fmtDue(d) {
    if (!d) return '—';
    const [y, m, day] = d.split('-').map(Number);
    return new Date(y, m - 1, day).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }
  const fmtSize = n => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;
  const userName = id => (Store.user(id) || {}).name || 'Unknown user';
  const initials = id => userName(id).split(' ').map(p => p[0]).join('').slice(0, 2).toUpperCase();
  const avatar = id => `<span class="avatar" aria-hidden="true">${esc(initials(id))}</span>`;
  const slug = s => String(s).toLowerCase().replace(/\s+/g, '-');
  const badge = s => `<span class="badge s-${slug(s)}">${esc(s)}</span>`;
  const empty = msg => `<div class="empty">${esc(msg)}</div>`;
  const byTimeDesc = key => (a, b) => (b[key] || '').localeCompare(a[key] || '');

  function decisionBadge(t) {
    const label = WF.decisionLabel(t);
    const cls = t.status === 'pending' ? 'd-pending' : t.status === 'cancelled' ? 'd-muted'
      : (t.decision === 'changes' || t.decision === 'reject') ? 'd-bad' : 'd-ok';
    return `<span class="badge ${cls}">${esc(label)}</span>`;
  }

  function pageHead(title, sub, actions) {
    return `<div class="page-head"><div><h1>${esc(title)}</h1>${sub ? `<p class="muted">${sub}</p>` : ''}</div>${actions ? `<div class="page-actions">${actions}</div>` : ''}</div>`;
  }

  function options(list, selected, allLabel) {
    return (allLabel != null ? `<option value="">${esc(allLabel)}</option>` : '') +
      list.map(x => `<option${x === selected ? ' selected' : ''}>${esc(x)}</option>`).join('');
  }

  /* ---------- shared fragments ---------- */

  function taskList(tasks) {
    return `<ul class="task-list">${tasks.map(t => {
      const d = Store.doc(t.docId);
      if (!d) return '';
      const overdue = WF.isOverdue(t);
      const right = t.status === 'pending'
        ? `<span class="task-due${overdue ? ' overdue' : ''}">${overdue ? 'Overdue · ' : 'Due '}${fmtDue(t.dueDate)}</span>`
        : `<span class="task-due">${decisionBadge(t)}</span>`;
      return `<li><a class="task-row" href="#/doc/${d.id}/workflow">
        <span class="task-kind ${t.kind}">${t.kind === 'review' ? 'Review' : 'Approve'}</span>
        <span class="task-main"><strong>${esc(d.number)} · ${esc(d.title)}</strong>
          <span class="muted small">v${esc(t.version)} · from ${esc(userName(t.assignedBy))}${t.completedAt ? ` · ${fmtDT(t.completedAt)}` : ''}</span></span>
        ${right}</a></li>`;
    }).join('')}</ul>`;
  }

  function activity(entries) {
    if (!entries.length) return empty('No activity yet.');
    return `<ul class="activity">${entries.map(a => {
      const d = Store.doc(a.docId);
      return `<li>${avatar(a.userId)}<div class="activity-body">
        <p><strong>${esc(userName(a.userId))}</strong> · ${esc(a.action)}${d ? ` · <a href="#/doc/${d.id}" class="mono">${esc(d.number)}</a>` : ''}</p>
        ${a.details ? `<p class="muted small clamp">${esc(a.details)}</p>` : ''}
        <time class="muted small">${fmtDT(a.at)}</time></div></li>`;
    }).join('')}</ul>`;
  }

  function docMiniTable(docs) {
    return `<div class="table-wrap"><table class="table table-plain"><thead><tr>
      <th>Number</th><th>Title</th><th>Status</th><th>Version</th><th class="hide-sm">Updated</th></tr></thead><tbody>
      ${docs.map(d => `<tr><td><a class="mono" href="#/doc/${d.id}">${esc(d.number)}</a></td>
        <td><a href="#/doc/${d.id}">${esc(d.title)}</a></td><td>${badge(d.status)}</td>
        <td>v${esc(d.currentVersion)}</td><td class="hide-sm muted">${fmtDT(d.updatedAt)}</td></tr>`).join('')}
      </tbody></table></div>`;
  }

  function pickUsers(doc, preferRole) {
    return `<fieldset class="pick"><legend>Select people</legend>${Store.db.users.filter(u => u.id !== doc.ownerId).map(u => `
      <label class="check"><input type="checkbox" name="users" value="${u.id}"${u.role === preferRole ? ' checked' : ''}>
        <span><strong>${esc(u.name)}</strong><span class="muted small">${esc(u.role)} · ${esc(u.department)}</span></span></label>`).join('')}
      </fieldset>`;
  }

  /* ---------- screens ---------- */

  function dashboard(user) {
    const docs = Store.db.documents;
    const count = s => docs.filter(d => d.status === s).length;
    const overdue = Store.db.tasks.filter(WF.isOverdue).length;
    const mine = WF.tasksFor(user.id);
    const owned = docs.filter(d => d.ownerId === user.id).sort(byTimeDesc('updatedAt')).slice(0, 5);
    const recent = Store.db.audit.filter(a => a.docId).sort(byTimeDesc('at')).slice(0, 7);

    const tiles = ['Draft', 'In Review', 'In Approval', 'Approved'].map(s => `
      <a class="tile" href="#/library?status=${encodeURIComponent(s)}">
        <span class="tile-label">${badge(s)}</span><span class="tile-value">${count(s)}</span><span class="tile-sub">documents</span></a>`).join('') +
      `<div class="tile${overdue ? ' tile-warn' : ''}"><span class="tile-label">Overdue tasks</span>
        <span class="tile-value">${overdue}</span><span class="tile-sub">across all users</span></div>`;

    return pageHead(`Welcome back, ${user.name.split(' ')[0]}`, `${esc(user.role)} · ${esc(user.department)}`,
      '<a class="btn btn-primary" href="#/new">+ New document</a>') +
      `<div class="tiles">${tiles}</div>
      <div class="grid-2">
        <section class="card"><div class="card-head"><h2>My tasks <span class="count">${mine.length}</span></h2><a href="#/inbox">View all</a></div>
          ${mine.length ? taskList(mine.slice(0, 5)) : empty('You have no pending tasks.')}</section>
        <section class="card"><div class="card-head"><h2>Recent activity</h2><a href="#/audit">Audit trail</a></div>${activity(recent)}</section>
      </div>
      <section class="card"><div class="card-head"><h2>My documents</h2><a href="#/library">Library</a></div>
        ${owned.length ? docMiniTable(owned) : empty('You do not own any documents yet.')}</section>`;
  }

  function inbox(user) {
    const pending = WF.tasksFor(user.id);
    const done = Store.db.tasks.filter(t => t.userId === user.id && t.status === 'done' && Store.doc(t.docId))
      .sort(byTimeDesc('completedAt')).slice(0, 10);
    return pageHead('My tasks', 'Documents waiting for your review or signature.') +
      `<section class="card"><div class="card-head"><h2>Pending <span class="count">${pending.length}</span></h2></div>
        ${pending.length ? taskList(pending) : empty('Nothing waiting for you. Nice work.')}</section>
      <section class="card"><div class="card-head"><h2>Recently completed</h2></div>
        ${done.length ? taskList(done) : empty('You have not completed any tasks yet.')}</section>`;
  }

  function filterDocs(st) {
    const q = st.q.trim().toLowerCase();
    const docs = Store.db.documents.filter(d =>
      (!st.status || d.status === st.status) && (!st.type || d.type === st.type) &&
      (!st.department || d.department === st.department) &&
      (!q || [d.number, d.title, d.description, userName(d.ownerId)].join(' ').toLowerCase().includes(q)));
    const val = d => st.sort === 'owner' ? userName(d.ownerId) : String(d[st.sort] || '');
    docs.sort((a, b) => val(a).localeCompare(val(b), undefined, { numeric: true, sensitivity: 'base' }) * (st.dir === 'asc' ? 1 : -1));
    return docs;
  }

  function library(st) {
    const total = Store.db.documents.length;
    return pageHead('Document library', `${total} controlled document${total === 1 ? '' : 's'}`,
      '<a class="btn btn-primary" href="#/new">+ New document</a>') +
      `<div class="filters">
        <input type="search" data-filter="lib" name="q" value="${esc(st.q)}" placeholder="Search number, title, description or owner" aria-label="Search documents">
        <select data-filter="lib" name="status" aria-label="Filter by status">${options(WF.STATUSES, st.status, 'All statuses')}</select>
        <select data-filter="lib" name="type" aria-label="Filter by type">${options(WF.TYPES, st.type, 'All types')}</select>
        <select data-filter="lib" name="department" aria-label="Filter by department">${options(WF.DEPARTMENTS, st.department, 'All departments')}</select>
      </div>
      <section class="card table-card" id="lib-rows">${libraryTable(st)}</section>`;
  }

  function libraryTable(st) {
    const docs = filterDocs(st);
    if (!docs.length) return empty(Store.db.documents.length ? 'No documents match these filters.' : 'No documents yet. Choose New document to create the first one.');
    const cols = [['number', 'Number'], ['title', 'Title'], ['type', 'Type', 'hide-sm'], ['department', 'Department', 'hide-md'],
      ['currentVersion', 'Version'], ['status', 'Status'], ['owner', 'Owner', 'hide-md'], ['updatedAt', 'Updated', 'hide-sm']];
    const head = cols.map(([k, label, cls]) => {
      const arrow = st.sort === k ? (st.dir === 'asc' ? ' ▲' : ' ▼') : '';
      const sortAttr = st.sort === k ? ` aria-sort="${st.dir === 'asc' ? 'ascending' : 'descending'}"` : '';
      return `<th class="${cls || ''}"${sortAttr}><button class="th-sort" data-action="sort" data-key="${k}">${label}${arrow}</button></th>`;
    }).join('');
    const rows = docs.map(d => `<tr>
      <td><a class="mono" href="#/doc/${d.id}">${esc(d.number)}</a></td>
      <td><a href="#/doc/${d.id}">${esc(d.title)}</a></td>
      <td class="hide-sm">${esc(d.type)}</td><td class="hide-md">${esc(d.department)}</td>
      <td>v${esc(d.currentVersion)}</td><td>${badge(d.status)}</td>
      <td class="hide-md">${esc(userName(d.ownerId))}</td><td class="hide-sm muted">${fmtDT(d.updatedAt)}</td></tr>`).join('');
    return `<div class="table-wrap"><table class="table"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>
      <p class="table-foot muted">Showing ${docs.length} of ${Store.db.documents.length}</p>`;
  }

  function newDoc() {
    return pageHead('New document', 'Create a controlled document. It starts as draft version 0.1.') +
      `<div class="form-layout">
      <form class="card" data-form="new-doc">
        <label class="field"><span>Title</span><input name="title" required maxlength="140" placeholder="e.g. Equipment Cleaning Procedure"></label>
        <div class="field-row">
          <label class="field"><span>Type</span><select name="type" required>${options(WF.TYPES, '')}</select></label>
          <label class="field"><span>Department</span><select name="department" required>${options(WF.DEPARTMENTS, '')}</select></label>
        </div>
        <label class="field"><span>Description</span><textarea name="description" rows="3" placeholder="What is this document for?"></textarea></label>
        <label class="field"><span>File</span><input type="file" name="file" required accept=".pdf,.txt,.md,.csv,.json,.png,.jpg,.jpeg,.gif,.webp,.doc,.docx,.xlsx">
          <span class="muted small">PDF, text and images preview in the browser. Other files can be downloaded.</span></label>
        <p class="form-error" role="alert" hidden></p>
        <div class="form-actions"><a class="btn" href="#/library">Cancel</a><button class="btn btn-primary" type="submit">Create draft</button></div>
      </form>
      <aside class="card"><h2>What happens next</h2>
        <ol class="steps">
          <li><strong>Draft v0.1</strong><span class="muted small">Upload revisions as v0.2, v0.3…</span></li>
          <li><strong>Review</strong><span class="muted small">Reviewers approve or request changes.</span></li>
          <li><strong>Approval</strong><span class="muted small">Approvers sign electronically.</span></li>
          <li><strong>Effective v1.0</strong><span class="muted small">Approved documents get the next major version.</span></li>
        </ol></aside>
      </div>`;
  }

  const ACTION_BUTTONS = {
    'complete-review': ['Complete review', 'btn-primary'],
    'complete-approval': ['Sign: approve or reject', 'btn-primary'],
    'start-review': ['Start review', 'btn-primary'],
    'route-approval': ['Route for approval', 'btn-primary'],
    upload: ['Upload new version', ''],
    edit: ['Edit details', ''],
    cancel: ['Cancel workflow', 'btn-danger-outline'],
    obsolete: ['Make obsolete', 'btn-danger-outline'],
  };

  function docTabs(doc, tab) {
    const comments = Store.db.comments.filter(c => c.docId === doc.id).length;
    const sigs = WF.docTasks(doc.id).filter(t => t.signature).length;
    return [['details', 'Details'], ['workflow', 'Workflow'], ['comments', `Comments (${comments})`],
      ['versions', `Versions (${doc.versions.length})`], ['signatures', `Signatures (${sigs})`], ['audit', 'Audit']]
      .map(([k, label]) => `<button class="tab${k === tab ? ' active' : ''}" role="tab" aria-selected="${k === tab}" data-action="tab" data-tab="${k}">${label}</button>`).join('');
  }

  function docDetail(doc, user, st) {
    const actions = WF.availableActions(doc, user);
    const myTask = WF.myPendingTask(doc.id, user.id);
    const rec = doc.versions.find(v => v.version === (st.viewVersion || doc.currentVersion)) || doc.versions[doc.versions.length - 1];
    const isCurrent = rec.version === doc.currentVersion;
    const buttons = actions.map(a => {
      const [label, cls] = ACTION_BUTTONS[a];
      const text = a === 'upload' && doc.status === 'Approved' ? 'Revise (new version)' : label;
      return `<button class="btn ${cls}" data-action="open-modal" data-modal="${a}">${text}</button>`;
    }).join('');

    let banner = '';
    if (myTask) {
      const od = WF.isOverdue(myTask);
      banner = `<div class="banner banner-info">You have a pending <strong>${myTask.kind === 'review' ? 'review' : 'approval signature'}</strong> on v${esc(myTask.version)}, ${od ? '<strong>overdue</strong> since' : 'due'} ${fmtDue(myTask.dueDate)}.</div>`;
    } else if (doc.status === 'Obsolete') {
      banner = '<div class="banner banner-warn">This document is obsolete and read-only. Do not use it.</div>';
    } else if (doc.status === 'Rejected' && WF.canManage(doc, user)) {
      banner = '<div class="banner banner-warn">This document was rejected. See the Signatures tab for the reason, upload a revised version, then start a new review.</div>';
    }

    const stamp = !isCurrent ? ['Superseded', 'muted'] : doc.status === 'Approved' ? ['Effective', 'ok']
      : doc.status === 'Obsolete' ? ['Obsolete', 'bad'] : ['Draft · not for use', 'warn'];

    const versionOpts = doc.versions.slice().reverse().map(v =>
      `<option value="${esc(v.version)}"${v.version === rec.version ? ' selected' : ''}>v${esc(v.version)}${v.version === doc.currentVersion ? ' (current)' : ''}</option>`).join('');

    return `<a class="back" href="#/library">← Library</a>
      <div class="doc-head">
        <div class="doc-title">
          <p class="doc-kicker"><span class="mono">${esc(doc.number)}</span> · ${esc(doc.type)} · ${esc(doc.department)}</p>
          <h1>${esc(doc.title)}</h1>
          <p class="doc-meta">${badge(doc.status)}<span>v${esc(doc.currentVersion)}</span><span>Owner: ${esc(userName(doc.ownerId))}</span><span>Updated ${fmtDT(doc.updatedAt)}</span></p>
        </div>
        ${buttons ? `<div class="page-actions">${buttons}</div>` : ''}
      </div>
      ${banner}
      <div class="doc-layout">
        <section class="card viewer-card" aria-label="Document preview">
          <div class="viewer-bar">
            <label class="inline">Version <select data-change="view-version">${versionOpts}</select></label>
            <span class="muted small file-name" title="${esc(rec.fileName)}">${esc(rec.fileName)} · ${fmtSize(rec.size)}</span>
            <button class="btn btn-sm" data-action="download">Download</button>
          </div>
          <div class="viewer-wrap">
            <span class="stamp stamp-${stamp[1]}">${stamp[0]}</span>
            <div id="viewer" class="viewer"><div class="viewer-empty">Loading preview…</div></div>
          </div>
        </section>
        <section class="card panel">
          <div class="tabs" role="tablist">${docTabs(doc, st.docTab)}</div>
          <div id="panel-body" class="panel-body">${docPanel(doc, user, st.docTab)}</div>
        </section>
      </div>`;
  }

  function docPanel(doc, user, tab) {
    switch (tab) {
      case 'workflow': return workflowTab(doc);
      case 'comments': return commentsTab(doc);
      case 'versions': return versionsTab(doc);
      case 'signatures': return signaturesTab(doc);
      case 'audit': return activity(Store.db.audit.filter(a => a.docId === doc.id).sort(byTimeDesc('at')));
      default: return detailsTab(doc);
    }
  }

  function detailsTab(doc) {
    const pending = WF.docTasks(doc.id).filter(t => t.status === 'pending');
    const rows = [
      ['Number', `<span class="mono">${esc(doc.number)}</span>`], ['Title', esc(doc.title)], ['Type', esc(doc.type)],
      ['Department', esc(doc.department)], ['Status', badge(doc.status)], ['Current version', `v${esc(doc.currentVersion)}`],
      ['Owner', esc(userName(doc.ownerId))], ['Created', fmtDT(doc.createdAt)], ['Last updated', fmtDT(doc.updatedAt)],
    ];
    if (doc.effectiveDate) rows.push(['Effective since', fmtDT(doc.effectiveDate)]);
    if (pending.length) rows.push(['Workflow due', fmtDue(doc.dueDate)]);
    return `<dl class="details">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
      <h3>Description</h3><p>${doc.description ? esc(doc.description) : '<span class="muted">No description.</span>'}</p>`;
  }

  function workflowTab(doc) {
    const order = ['Draft', 'In Review', 'Reviewed', 'In Approval', 'Approved'];
    const idx = doc.status === 'Obsolete' ? order.length : order.indexOf(doc.status);
    const stepper = `<ol class="stepper">${order.map((s, i) => `<li class="${i < idx ? 'done' : i === idx ? 'current' : ''}">${s}</li>`).join('')}</ol>`;
    const note = doc.status === 'Rejected' ? '<p class="banner banner-warn">Rejected at approval. Revise and start a new review.</p>'
      : doc.status === 'Obsolete' ? '<p class="banner banner-warn">Obsolete. No further workflow is possible.</p>' : '';

    const rounds = [];
    const map = {};
    WF.docTasks(doc.id).forEach(t => {
      if (!map[t.round]) { map[t.round] = []; rounds.push(map[t.round]); }
      map[t.round].push(t);
    });
    const body = rounds.length ? rounds.reverse().map(tasks => {
      const f = tasks[0];
      return `<div class="round"><div class="round-head"><strong>${f.kind === 'review' ? 'Review' : 'Approval'}</strong> · v${esc(f.version)}
        · started ${fmtDT(f.createdAt)} by ${esc(userName(f.assignedBy))} · due ${fmtDue(f.dueDate)}</div>
        <ul class="round-tasks">${tasks.map(t => `<li>${avatar(t.userId)}<div class="grow">
          <p><strong>${esc(userName(t.userId))}</strong> ${decisionBadge(t)}${WF.isOverdue(t) ? ' <span class="badge d-bad">Overdue</span>' : ''}</p>
          ${t.comment ? `<p class="quote">${esc(t.comment)}</p>` : ''}
          ${t.completedAt ? `<p class="muted small">${fmtDT(t.completedAt)}</p>` : ''}</div></li>`).join('')}</ul></div>`;
    }).join('') : empty('No review or approval has been started yet.');
    return stepper + note + body;
  }

  function commentsTab(doc) {
    const list = Store.db.comments.filter(c => c.docId === doc.id).sort(byTimeDesc('at'));
    const form = doc.status === 'Obsolete' ? '' : `<form data-form="comment" class="comment-form">
      <label class="field"><span>Add a comment on v${esc(doc.currentVersion)}</span><textarea name="text" rows="3" required placeholder="Share feedback or a question"></textarea></label>
      <div class="form-actions"><button class="btn btn-primary btn-sm" type="submit">Post comment</button></div></form>`;
    const items = list.length ? `<ul class="comment-list">${list.map(c => `<li class="comment">${avatar(c.userId)}<div class="grow">
      <p><strong>${esc(userName(c.userId))}</strong> <span class="tag">v${esc(c.version)}</span>${c.context ? ` <span class="tag">${esc(c.context)}</span>` : ''}</p>
      <p class="pre">${esc(c.text)}</p><p class="muted small">${fmtDT(c.at)}</p></div></li>`).join('')}</ul>` : empty('No comments yet.');
    return form + items;
  }

  function versionsTab(doc) {
    return `<ul class="ver-list">${doc.versions.slice().reverse().map(v => `
      <li class="ver${v.version === doc.currentVersion ? ' is-current' : ''}">
        <span class="ver-num">v${esc(v.version)}</span>
        <div class="grow"><p><strong>${esc(v.fileName)}</strong> <span class="muted small">${fmtSize(v.size)}</span>${v.version === doc.currentVersion ? ' <span class="tag">current</span>' : ''}</p>
          <p class="muted small">${esc(userName(v.uploadedBy))} · ${fmtDT(v.uploadedAt)}</p>
          ${v.changeNote ? `<p class="small">${esc(v.changeNote)}</p>` : ''}</div>
        <button class="btn btn-sm" data-action="show-version" data-version="${esc(v.version)}">View</button>
      </li>`).join('')}</ul>`;
  }

  function signaturesTab(doc) {
    const sigs = WF.docTasks(doc.id).filter(t => t.signature).map(t => t.signature).sort(byTimeDesc('at'));
    const list = sigs.length ? sigs.map(s => `<div class="sig ${s.meaning.includes('reject') ? 'sig-bad' : ''}">
      <p class="sig-name">${esc(s.name)}</p>
      <p><strong>${esc(s.meaning)}</strong></p>
      <p class="small">Reason: ${esc(s.reason)}</p>
      <p class="muted small">${fmtDT(s.at)} · ${esc(s.docNumber)} v${esc(s.version)}</p></div>`).join('') : empty('No electronic signatures yet.');
    return list + '<p class="note">Demo electronic signatures. They record the signer, meaning, reason and time, but are not 21 CFR Part 11 compliant.</p>';
  }

  function filteredAudit(st) {
    const q = st.q.trim().toLowerCase();
    return Store.db.audit.filter(a => {
      if (st.action && a.action !== st.action) return false;
      if (!q) return true;
      const d = Store.doc(a.docId);
      return [a.action, a.details, userName(a.userId), d && d.number, d && d.title].join(' ').toLowerCase().includes(q);
    }).sort(byTimeDesc('at'));
  }

  function audit(st) {
    const actions = [...new Set(Store.db.audit.map(a => a.action))].sort();
    return pageHead('Audit trail', 'Every action, who did it and when. Entries cannot be edited or deleted.',
      '<button class="btn" data-action="export-csv">Export CSV</button>') +
      `<div class="filters">
        <input type="search" data-filter="audit" name="q" value="${esc(st.q)}" placeholder="Search user, document or details" aria-label="Search audit trail">
        <select data-filter="audit" name="action" aria-label="Filter by action">${options(actions, st.action, 'All actions')}</select>
      </div>
      <section class="card table-card" id="audit-rows">${auditTable(st)}</section>`;
  }

  function auditTable(st) {
    const rows = filteredAudit(st);
    if (!rows.length) return empty('No audit entries match.');
    return `<div class="table-wrap"><table class="table"><thead><tr>
      <th>When</th><th>Document</th><th class="hide-sm">User</th><th>Action</th><th class="hide-md">Details</th></tr></thead><tbody>
      ${rows.map(a => {
        const d = Store.doc(a.docId);
        return `<tr><td class="nowrap muted">${fmtDT(a.at)}</td>
          <td>${d ? `<a class="mono" href="#/doc/${d.id}">${esc(d.number)}</a>` : '—'}</td>
          <td class="hide-sm nowrap">${esc(userName(a.userId))}</td><td class="nowrap">${esc(a.action)}</td>
          <td class="hide-md">${esc(a.details)}</td></tr>`;
      }).join('')}</tbody></table></div>
      <p class="table-foot muted">${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}</p>`;
  }

  /* ---------- sign-in screens ---------- */

  const credit = () => `<p class="muted small auth-credit">Created by Amreteck · ${Store.cloud
    ? 'Accounts and documents are shared through Supabase.'
    : 'Demo app: accounts and documents are stored only in this browser.'}</p>`;

  function signIn(notice) {
    const builtIn = Store.db.users.filter(u => u.builtIn);
    const login = Store.cloud
      ? '<label class="field"><span>Email</span><input type="email" name="login" required autocomplete="email" autocapitalize="none" spellcheck="false"></label>'
      : '<label class="field"><span>Username</span><input name="login" required autocomplete="username" autocapitalize="none" spellcheck="false"></label>';
    const help = builtIn.length ? `<details class="card auth-help">
        <summary>Built-in accounts</summary>
        <p class="small muted">These come with the app. The first time you sign in to one, you choose its password.</p>
        <ul>${builtIn.map(u => `<li><code>${esc(u.username)}</code> · ${esc(u.name)} · ${esc(u.role)}${u.passwordHash ? '' : ' <span class="tag">no password yet</span>'}</li>`).join('')}</ul>
      </details>` : '';
    return `<div class="auth-wrap">
      <form class="card auth-card" data-form="signin">
        <h1>Sign in</h1>
        <p class="muted">Review and approve controlled documents.</p>
        ${notice ? `<p class="auth-notice" role="status">${esc(notice)}</p>` : ''}
        ${login}
        <label class="field"><span>Password</span>
          <input type="password" name="password" autocomplete="current-password"></label>
        <p class="form-error" role="alert" hidden></p>
        <button class="btn btn-primary btn-block" type="submit">Sign in</button>
        <p class="auth-switch">New here? <a href="#/signup">Create an account</a></p>
      </form>
      ${help}
      ${credit()}</div>`;
  }

  function signUp() {
    return `<div class="auth-wrap">
      <form class="card auth-card" data-form="signup">
        <h1>Create an account</h1>
        <p class="muted">Your name is used on reviews and electronic signatures.</p>
        <label class="field"><span>Full name</span><input name="name" required maxlength="60" autocomplete="name"></label>
        ${Store.cloud ? '<label class="field"><span>Email</span><input type="email" name="email" required autocomplete="email" autocapitalize="none" spellcheck="false"></label>' : ''}
        <label class="field"><span>Username</span>
          <input name="username" required minlength="3" maxlength="30" autocomplete="username" autocapitalize="none" spellcheck="false">
          <span class="muted small">3 to 30 letters, numbers, dots, dashes or underscores.</span></label>
        <div class="field-row">
          <label class="field"><span>Role</span><select name="role" required>${options(Auth.ROLES, 'Author')}</select></label>
          <label class="field"><span>Department</span><select name="department" required>${options(WF.DEPARTMENTS, '')}</select></label>
        </div>
        <label class="field"><span>Password</span><input type="password" name="password" required minlength="8" autocomplete="new-password">
          <span class="muted small">At least 8 characters.</span></label>
        <label class="field"><span>Confirm password</span><input type="password" name="confirm" required minlength="8" autocomplete="new-password"></label>
        <p class="form-error" role="alert" hidden></p>
        <button class="btn btn-primary btn-block" type="submit">Create account</button>
        <p class="auth-switch">Already have an account? <a href="#/signin">Sign in</a></p>
      </form>
      ${credit()}</div>`;
  }

  function setPassword(user) {
    return `<div class="auth-wrap">
      <form class="card auth-card" data-form="set-password">
        <h1>Choose a password</h1>
        <p class="muted">This is the first sign-in to <strong>${esc(user.name)}</strong> (<code>${esc(user.username)}</code>). Choose a password to finish signing in.</p>
        <input type="text" name="username" value="${esc(user.username)}" autocomplete="username" hidden>
        <label class="field"><span>New password</span><input type="password" name="password" required minlength="8" autocomplete="new-password">
          <span class="muted small">At least 8 characters.</span></label>
        <label class="field"><span>Confirm password</span><input type="password" name="confirm" required minlength="8" autocomplete="new-password"></label>
        <p class="form-error" role="alert" hidden></p>
        <button class="btn btn-primary btn-block" type="submit">Set password and sign in</button>
        <p class="auth-switch"><a href="#/signin" data-action="cancel-set-password">Back to sign in</a></p>
      </form>
      ${credit()}</div>`;
  }

  function account(user) {
    return `<span class="avatar" aria-hidden="true">${esc(initials(user.id))}</span>
      <span class="account-text hide-sm"><strong>${esc(user.name)}</strong><span class="muted small">${esc(user.role)}</span></span>
      <button class="btn btn-sm" data-action="sign-out">Sign out</button>`;
  }

  function notFound() {
    return pageHead('Not found', 'That page or document does not exist.') + '<a class="btn" href="#/dashboard">Back to dashboard</a>';
  }

  window.V = {
    esc, fmtDT, fmtDue, userName, options, pickUsers,
    dashboard, inbox, library, libraryTable, newDoc, docDetail, docTabs, docPanel,
    audit, auditTable, filteredAudit, notFound, signIn, signUp, setPassword, account,
  };
})();
