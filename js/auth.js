/* DocFlow accounts: sign-up, sign-in, sign-out and first-time passwords.
 * Passwords are hashed with PBKDF2-SHA-256 (Web Crypto) and a random salt per user.
 * Browser mode: accounts live in this browser only. This is demo-grade sign-in:
 * anyone with access to the browser's storage can read or change it.
 * Supabase mode: accounts are Supabase Auth users (email and password) with a
 * profile row holding name, username, role and department.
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
    if (S.cloud) return cloudVerify(user, password);
    if (!user || !user.passwordHash) return false;
    return (await derive(String(password || ''), user.salt)) === user.passwordHash;
  }

  function startSession(user) {
    S.setCurrentUser(user.id);
    WF.log(null, user.id, 'Signed in', user.username);
    S.save();
  }

  // Returns { user }, or { confirmEmail: true, email } when Supabase sent a
  // confirmation email and the account cannot sign in yet.
  async function signUp(data) {
    if (S.cloud) return cloudSignUp(data);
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
    return { user };
  }

  // Returns { user } when signed in, or { needsPassword: true, user } for a
  // built-in account that has never had a password set.
  async function signIn(username, password) {
    if (S.cloud) return cloudSignIn(username, password);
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

  async function signOut() {
    const id = S.currentUserId();
    if (id) { WF.log(null, id, 'Signed out', ''); S.save(); }
    if (S.cloud) {
      await S.settled();
      await S.sb.auth.signOut();
      S.setSession(null);
      S.clearLocal();
      return;
    }
    S.setCurrentUser(null);
  }

  /* ---------- Supabase mode ---------- */

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function friendly(error) {
    const m = String((error && error.message) || error || '');
    if (/invalid login credentials/i.test(m)) return 'Incorrect email or password.';
    if (/email not confirmed/i.test(m)) return 'Confirm your email address first: open the link in the email we sent you.';
    if (/already (been )?registered/i.test(m)) return 'An account with that email already exists. Sign in instead.';
    if (/database error saving new user/i.test(m)) return 'That username or name is already taken.';
    if (/rate limit/i.test(m)) return 'Too many attempts. Wait a few minutes and try again.';
    return m || 'Something went wrong. Try again.';
  }

  // Loads the shared data for a new Supabase session and records the sign-in.
  async function finishCloudSignIn(session, firstAction, firstDetails) {
    S.setSession(session);
    await S.loadAll();
    const user = S.user(session.user.id);
    if (!user) {
      await S.sb.auth.signOut();
      S.setSession(null);
      S.clearLocal();
      fail('Your account has no DocFlow profile. Ask the site owner to run supabase/schema.sql, then create the account again.');
    }
    if (firstAction) WF.log(null, user.id, firstAction, firstDetails);
    WF.log(null, user.id, 'Signed in', user.username);
    S.save();
    return user;
  }

  async function cloudSignUp(data) {
    const name = String(data.name || '').trim();
    const username = normalize(data.username);
    const email = String(data.email || '').trim();
    if (!name) fail('Enter your full name.');
    if (!EMAIL_RE.test(email)) fail('Enter a valid email address.');
    if (!/^[a-z0-9._-]{3,30}$/.test(username)) fail('Username must be 3 to 30 characters: letters, numbers, dots, dashes or underscores.');
    if (!ROLES.includes(data.role)) fail('Choose a role.');
    if (!WF.DEPARTMENTS.includes(data.department)) fail('Choose a department.');
    checkNewPassword(data.password, data.confirm);

    const { data: res, error } = await S.sb.auth.signUp({
      email, password: data.password,
      options: {
        data: { name, username, role: data.role, department: data.department },
        emailRedirectTo: location.origin + location.pathname,
      },
    });
    if (error) fail(friendly(error));
    // With "Confirm email" on, there is no session until the link is opened.
    if (!res.session) return { confirmEmail: true, email };
    const user = await finishCloudSignIn(res.session, 'Account created', `${username} (${data.role}, ${data.department})`);
    return { user };
  }

  async function cloudSignIn(email, password) {
    const e = String(email || '').trim();
    if (!EMAIL_RE.test(e)) fail('Enter the email address you signed up with.');
    const { data, error } = await S.sb.auth.signInWithPassword({ email: e, password: String(password || '') });
    if (error) fail(friendly(error));
    return { user: await finishCloudSignIn(data.session) };
  }

  // Re-checks the signed-in user's password (used for e-signatures).
  async function cloudVerify(user, password) {
    if (!user || !S.session || user.id !== S.session.userId) return false;
    const { data, error } = await S.sb.auth.signInWithPassword({ email: S.session.email, password: String(password || '') });
    if (error || !data.session || data.session.user.id !== user.id) return false;
    S.setSession(data.session);
    return true;
  }

  window.Auth = { ROLES, signUp, signIn, setInitialPassword, signOut, verify };
})();
