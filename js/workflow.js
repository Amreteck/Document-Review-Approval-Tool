/* DocFlow lifecycle rules.
 * Draft -> In Review -> Reviewed -> In Approval -> Approved (effective)
 * Changes requested in review -> Draft. Rejected at approval -> Rejected.
 * Approved -> Obsolete, or revised into a new minor draft version.
 * Every change writes an audit entry. Functions throw Error with a user-facing message.
 */
(function () {
  'use strict';

  const S = window.Store;

  const STATUSES = ['Draft', 'In Review', 'Reviewed', 'In Approval', 'Approved', 'Rejected', 'Obsolete'];
  const TYPES = ['SOP', 'Policy', 'Work Instruction', 'Form', 'Report', 'Specification'];
  const DEPARTMENTS = ['Quality Assurance', 'Manufacturing', 'Regulatory Affairs', 'Operations', 'Human Resources', 'IT', 'Finance'];

  const pad = n => String(n).padStart(2, '0');
  const dateStr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => dateStr(new Date());
  function addDays(n) { const d = new Date(); d.setDate(d.getDate() + n); return dateStr(d); }

  function fail(msg) { throw new Error(msg); }

  function log(docId, userId, action, details) {
    S.db.audit.push({ id: S.uid('a'), docId, at: S.now(), userId, action, details: details || '' });
  }

  function parseV(v) { const [M, m] = String(v).split('.').map(Number); return { M: M || 0, m: m || 0 }; }
  function nextMinor(v) { const { M, m } = parseV(v); return `${M}.${m + 1}`; }
  function nextMajor(v) { return `${parseV(v).M + 1}.0`; }

  const isAdmin = u => !!u && u.role === 'Admin';
  const canManage = (doc, u) => !!u && (doc.ownerId === u.id || isAdmin(u));
  const getDoc = id => S.doc(id) || fail('Document not found.');
  const names = ids => ids.map(id => (S.user(id) || {}).name || id).join(', ');
  function touch(doc) { doc.updatedAt = S.now(); }

  function requireManage(doc, actorId) {
    if (!canManage(doc, S.user(actorId))) fail('Only the document owner or an admin can do this.');
  }

  function setStatus(doc, status, actorId, note) {
    const from = doc.status;
    doc.status = status;
    touch(doc);
    log(doc.id, actorId, 'Status changed', `${from} → ${status}${note ? ` (${note})` : ''}`);
  }

  function guessType(name) {
    const ext = (String(name).split('.').pop() || '').toLowerCase();
    return ({
      pdf: 'application/pdf', txt: 'text/plain', md: 'text/plain', csv: 'text/plain', json: 'text/plain',
      png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
    })[ext] || 'application/octet-stream';
  }

  const docTasks = docId => S.db.tasks.filter(t => t.docId === docId);
  const pendingTasks = docId => docTasks(docId).filter(t => t.status === 'pending');
  const myPendingTask = (docId, userId) => pendingTasks(docId).find(t => t.userId === userId) || null;
  const isOverdue = t => t.status === 'pending' && !!t.dueDate && t.dueDate < today();
  const tasksFor = userId => S.db.tasks
    .filter(t => t.userId === userId && t.status === 'pending' && S.doc(t.docId))
    .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));

  function decisionLabel(t) {
    if (t.status === 'pending') return 'Pending';
    if (t.status === 'cancelled') return 'Cancelled';
    if (t.kind === 'review') return t.decision === 'changes' ? 'Changes requested' : 'No changes';
    return t.decision === 'reject' ? 'Rejected' : 'Approved';
  }

  function cleanIds(ids, doc) {
    const list = [...new Set(ids || [])].filter(id => S.user(id));
    if (!list.length) fail('Select at least one person.');
    if (list.includes(doc.ownerId)) fail('The document owner cannot review or approve their own document.');
    return list;
  }

  function requireDue(due) {
    if (!due || !/^\d{4}-\d{2}-\d{2}$/.test(due)) fail('Choose a due date.');
  }

  async function storeVersion(doc, file, fileName, version, note, actorId) {
    if (!file || !file.size) fail('Choose a file that is not empty.');
    const name = fileName || file.name || 'document';
    const fileId = await S.putFile(file);
    const rec = {
      version, fileId, fileName: name, mimeType: file.type || guessType(name), size: file.size,
      uploadedBy: actorId, uploadedAt: S.now(), changeNote: note || '',
    };
    doc.versions.push(rec);
    doc.currentVersion = version;
    return rec;
  }

  async function createDocument(data, actorId) {
    const title = String(data.title || '').trim();
    if (!title) fail('Title is required.');
    if (!data.file || !data.file.size) fail('Attach a file for the first version.');
    const doc = {
      id: S.uid('d'), number: '', title,
      type: data.type || TYPES[0], department: data.department || DEPARTMENTS[0],
      description: String(data.description || '').trim(),
      ownerId: actorId, status: 'Draft', currentVersion: '0.1', versions: [],
      dueDate: null, effectiveDate: null, createdAt: S.now(), updatedAt: S.now(),
    };
    const rec = await storeVersion(doc, data.file, data.fileName, '0.1', 'Initial draft', actorId);
    S.db.counter += 1;
    doc.number = `DOC-${String(S.db.counter).padStart(4, '0')}`;
    S.db.documents.push(doc);
    log(doc.id, actorId, 'Document created', `${doc.number} "${title}" v0.1 (${rec.fileName})`);
    S.save();
    return doc;
  }

  async function uploadVersion(docId, file, fileName, note, actorId) {
    const doc = getDoc(docId);
    requireManage(doc, actorId);
    if (doc.status === 'In Review' || doc.status === 'In Approval') fail('Cancel the active workflow before uploading a new version.');
    if (doc.status === 'Obsolete') fail('Obsolete documents cannot be revised.');
    const version = nextMinor(doc.currentVersion);
    const rec = await storeVersion(doc, file, fileName, version, String(note || '').trim(), actorId);
    log(doc.id, actorId, 'New version uploaded', `v${version} (${rec.fileName})${rec.changeNote ? ` — ${rec.changeNote}` : ''}`);
    if (doc.status !== 'Draft') setStatus(doc, 'Draft', actorId, `new version v${version}`);
    else touch(doc);
    S.save();
    return rec;
  }

  function updateDetails(docId, fields, actorId) {
    const doc = getDoc(docId);
    requireManage(doc, actorId);
    if (!['Draft', 'Rejected', 'Reviewed'].includes(doc.status)) fail('Details can only be edited while the document is not in a workflow or approved.');
    const next = {};
    ['title', 'type', 'department', 'description'].forEach(k => { next[k] = String(fields[k] || '').trim(); });
    if (!next.title) fail('Title is required.');
    const changes = [];
    Object.keys(next).forEach(k => {
      if (next[k] !== (doc[k] || '')) {
        changes.push(`${k}: "${doc[k] || ''}" → "${next[k]}"`);
        doc[k] = next[k];
      }
    });
    if (!changes.length) return;
    touch(doc);
    log(doc.id, actorId, 'Details edited', changes.join('; '));
    S.save();
  }

  function createTasks(doc, kind, ids, due, actorId) {
    const round = S.uid('r');
    ids.forEach(userId => S.db.tasks.push({
      id: S.uid('t'), docId: doc.id, round, kind, version: doc.currentVersion, userId,
      assignedBy: actorId, createdAt: S.now(), dueDate: due,
      status: 'pending', decision: null, comment: '', completedAt: null, signature: null,
    }));
    doc.dueDate = due;
  }

  function startReview(docId, ids, due, actorId) {
    const doc = getDoc(docId);
    requireManage(doc, actorId);
    if (doc.status !== 'Draft' && doc.status !== 'Rejected') fail('A review can only be started from Draft or Rejected.');
    const list = cleanIds(ids, doc);
    requireDue(due);
    createTasks(doc, 'review', list, due, actorId);
    setStatus(doc, 'In Review', actorId);
    log(doc.id, actorId, 'Review started', `v${doc.currentVersion} sent to ${names(list)}, due ${due}`);
    S.save();
  }

  function routeForApproval(docId, ids, due, actorId) {
    const doc = getDoc(docId);
    requireManage(doc, actorId);
    if (doc.status !== 'Reviewed') fail('Only reviewed documents can be routed for approval.');
    const list = cleanIds(ids, doc);
    requireDue(due);
    createTasks(doc, 'approve', list, due, actorId);
    setStatus(doc, 'In Approval', actorId);
    log(doc.id, actorId, 'Approval started', `v${doc.currentVersion} sent to ${names(list)}, due ${due}`);
    S.save();
  }

  function completeTask(taskId, input, actorId) {
    const t = S.db.tasks.find(x => x.id === taskId) || fail('Task not found.');
    if (t.status !== 'pending') fail('This task has already been completed.');
    if (t.userId !== actorId) fail('This task is assigned to someone else.');
    const doc = getDoc(t.docId);
    const user = S.user(actorId);
    const decision = input.decision;
    const comment = String(input.comment || '').trim();
    let signature = null;

    if (t.kind === 'review') {
      if (decision !== 'approve' && decision !== 'changes') fail('Choose a review outcome.');
      if (decision === 'changes' && !comment) fail('Describe the changes you are requesting.');
    } else {
      if (decision !== 'approve' && decision !== 'reject') fail('Choose a signature meaning.');
      const s = input.signature || {};
      const reason = String(s.reason || '').trim();
      if (!reason) fail('Enter a reason for signing.');
      if (String(s.name || '').trim().toLowerCase() !== user.name.toLowerCase()) {
        fail(`Signature not accepted. Type your full name exactly as: ${user.name}`);
      }
      signature = {
        userId: user.id, name: user.name, reason, at: S.now(), version: t.version, docNumber: doc.number,
        meaning: decision === 'approve' ? 'I approve this document' : 'I reject this document',
      };
    }

    Object.assign(t, { status: 'done', decision, comment, completedAt: S.now(), signature });
    const label = decisionLabel(t);

    if (t.kind === 'review') {
      log(doc.id, actorId, 'Review completed', `v${t.version}: ${label}${comment ? ` — "${comment}"` : ''}`);
      if (comment) {
        S.db.comments.push({ id: S.uid('c'), docId: doc.id, version: t.version, userId: actorId, text: comment, at: S.now(), context: `Review: ${label}` });
      }
    } else {
      log(doc.id, actorId, 'Electronic signature', `v${t.version}: ${signature.meaning} — reason: "${signature.reason}"`);
    }

    const round = S.db.tasks.filter(x => x.round === t.round);
    const stillPending = round.some(x => x.status === 'pending');

    if (t.kind === 'review') {
      if (!stillPending) {
        if (round.some(x => x.decision === 'changes')) setStatus(doc, 'Draft', actorId, 'changes requested');
        else setStatus(doc, 'Reviewed', actorId, 'all reviewers finished');
      }
    } else if (decision === 'reject') {
      round.filter(x => x.status === 'pending').forEach(x => { x.status = 'cancelled'; x.completedAt = S.now(); });
      setStatus(doc, 'Rejected', actorId, `rejected by ${user.name}`);
    } else if (!stillPending) {
      const from = doc.currentVersion;
      const to = nextMajor(from);
      const src = doc.versions.find(v => v.version === from);
      doc.versions.push({ ...src, version: to, uploadedAt: S.now(), changeNote: `Approved and made effective (from v${from})` });
      doc.currentVersion = to;
      doc.effectiveDate = S.now();
      setStatus(doc, 'Approved', actorId, `v${from} → v${to}`);
      log(doc.id, actorId, 'Version made effective', `v${to} is now the effective version`);
    }

    touch(doc);
    S.save();
    return t;
  }

  function cancelWorkflow(docId, reason, actorId) {
    const doc = getDoc(docId);
    requireManage(doc, actorId);
    if (doc.status !== 'In Review' && doc.status !== 'In Approval') fail('There is no active workflow to cancel.');
    const why = String(reason || '').trim();
    if (!why) fail('Enter a reason.');
    pendingTasks(doc.id).forEach(t => { t.status = 'cancelled'; t.completedAt = S.now(); });
    log(doc.id, actorId, 'Workflow cancelled', why);
    setStatus(doc, doc.status === 'In Approval' ? 'Reviewed' : 'Draft', actorId, 'workflow cancelled');
    S.save();
  }

  function makeObsolete(docId, reason, actorId) {
    const doc = getDoc(docId);
    requireManage(doc, actorId);
    if (doc.status !== 'Approved') fail('Only approved documents can be made obsolete.');
    const why = String(reason || '').trim();
    if (!why) fail('Enter a reason.');
    setStatus(doc, 'Obsolete', actorId, why);
    S.save();
  }

  function addComment(docId, text, actorId) {
    const doc = getDoc(docId);
    const body = String(text || '').trim();
    if (!body) fail('Write a comment first.');
    if (doc.status === 'Obsolete') fail('Obsolete documents are read-only.');
    S.db.comments.push({ id: S.uid('c'), docId, version: doc.currentVersion, userId: actorId, text: body, at: S.now(), context: '' });
    log(docId, actorId, 'Comment added', `v${doc.currentVersion}: "${body.length > 80 ? body.slice(0, 80) + '…' : body}"`);
    S.save();
  }

  function logDownload(docId, version, actorId) {
    log(docId, actorId, 'Downloaded', `v${version}`);
    S.save();
  }

  function availableActions(doc, user) {
    if (!user) return [];
    const actions = [];
    const t = myPendingTask(doc.id, user.id);
    if (t) actions.push(t.kind === 'review' ? 'complete-review' : 'complete-approval');
    if (canManage(doc, user)) {
      switch (doc.status) {
        case 'Draft': case 'Rejected': actions.push('start-review', 'upload', 'edit'); break;
        case 'Reviewed': actions.push('route-approval', 'upload', 'edit'); break;
        case 'In Review': case 'In Approval': actions.push('cancel'); break;
        case 'Approved': actions.push('upload', 'obsolete'); break;
        default: break;
      }
    }
    return actions;
  }

  window.WF = {
    STATUSES, TYPES, DEPARTMENTS, today, addDays, canManage, nextMinor, log,
    createDocument, uploadVersion, updateDetails, startReview, routeForApproval, completeTask,
    cancelWorkflow, makeObsolete, addComment, logDownload,
    availableActions, myPendingTask, tasksFor, docTasks, isOverdue, decisionLabel,
  };
})();
