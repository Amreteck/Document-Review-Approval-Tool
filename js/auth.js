/* DocFlow accounts: sign-up, sign-in, sign-out and first-time passwords.
 * Passwords are hashed with PBKDF2-SHA-256 (Web Crypto) and a random salt per user.
 * Accounts live in this browser only. This is demo-grade sign-in: anyone with
 * access to the browser's storage can read or change it.
 */
(function () {
  'use strict';

  const S = window.Store;
  const ROLES = ['Author', 'Reviewer', 'Approver'];
  const ITERATIONS = 150000;
  const enc = new TextEncoder();

  const toB64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  function fail(msg) { throw new Error(msg); }

  function requireCrypto() {
    if (!(window.crypto && crypto.subtle)) fail('This browser cannot hash passwords on this page. Open the app over https or http://localhost.');
  }

  async function derive(password, saltB64) {
    requireCrypto();
    const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(saltB64), iterations: ITERATIONS }, key, 256);
    return toB64(bits);
  }

  function checkNewPassword(password, confirm) {
    if (!password || password.length < 8) fail('Password must be at least 8 characters.');
    if (password !== confirm) fail('The two passwords do not match.');
  }

  async function setPasswordFor(user, password) {
    requireCrypto();
    user.salt = toB64(crypto.getRandomValues(new Uint8Array(16)));
    user.passwordHash = await derive(password, user.salt);
  }

  const normalize = u => String(u || '').trim().toLowerCase();
  const findByUsername = username => S.db.users.find(u => u.username === normalize(username)) || null;

  async function verify(user, password) {
    if (!user || !user.passwordHash) return false;
    return (await derive(String(password || ''), user.salt)) === user.passwordHash;
  }

  function startSession(user) {
    S.setCurrentUser(user.id);
    WF.log(null, user.id, 'Signed in', user.username);
    S.save();
  }

  async function signUp(data) {
    const name = String(data.name || '').trim();
    const username = normalize(data.username);
    if (!name) fail('Enter your full name.');
    if (!/^[a-z0-9._-]{3,30}$/.test(username)) fail('Username must be 3 to 30 characters: letters, numbers, dots, dashes or underscores.');
    if (findByUsername(username)) fail('That username is already taken.');
    // Names must be unique: e-signatures are checked against the typed name.
    if (S.db.users.some(u => u.name.toLowerCase() === name.toLowerCase())) fail('An account with that name already exists.');
    if (!ROLES.includes(data.role)) fail('Choose a role.');
    if (!WF.DEPARTMENTS.includes(data.department)) fail('Choose a department.');
    checkNewPassword(data.password, data.confirm);

    const user = {
      id: S.uid('u'), name, username, role: data.role, department: data.department,
      builtIn: false, createdAt: S.now(), passwordHash: null, salt: null,
    };
    await setPasswordFor(user, data.password);
    S.db.users.push(user);
    WF.log(null, user.id, 'Account created', `${username} (${user.role}, ${user.department})`);
    startSession(user);
    return user;
  }

  // Returns { user } when signed in, or { needsPassword: true, user } for a
  // built-in account that has never had a password set.
  async function signIn(username, password) {
    const user = findByUsername(username);
    if (user && !user.passwordHash) return { needsPassword: true, user };
    if (!(await verify(user, password))) fail('Incorrect username or password.');
    startSession(user);
    return { user };
  }

  async function setInitialPassword(userId, password, confirm) {
    const user = S.user(userId) || fail('Account not found.');
    if (user.passwordHash) fail('This account already has a password. Sign in instead.');
    checkNewPassword(password, confirm);
    await setPasswordFor(user, password);
    WF.log(null, user.id, 'Password set', 'First sign-in');
    startSession(user);
    return user;
  }

  function signOut() {
    const id = S.currentUserId();
    if (id) { WF.log(null, id, 'Signed out', ''); S.save(); }
    S.setCurrentUser(null);
  }

  window.Auth = { ROLES, signUp, signIn, setInitialPassword, signOut, verify };
})();
