/*
 * Summa admin page. Sign-in is a Supabase email link; the token stays in this tab only.
 * The send function checks on the server that the signed-in email is the admin's.
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var S = window.SUMMA_SERVER || {};
  var TOKEN_KEY = 'summa.admin.token';

  function show(id) { ['setup', 'login', 'panel'].forEach(function (k) { $(k).hidden = k !== id; }); }
  function msg(id, text, kind) { var m = $(id); m.textContent = text; m.className = 'msg' + (kind ? ' ' + kind : ''); }

  // ---- Key pair helper (works without the server) ----------------------------
  function b64url(bytes) {
    var s = ''; new Uint8Array(bytes).forEach(function (b) { s += String.fromCharCode(b); });
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  $('gen').addEventListener('click', function () {
    crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']).then(function (k) {
      return Promise.all([crypto.subtle.exportKey('raw', k.publicKey), crypto.subtle.exportKey('jwk', k.privateKey)]);
    }).then(function (r) {
      $('pub').value = b64url(r[0]);
      $('priv').value = r[1].d;
      $('keys').hidden = false;
    });
  });

  if (!S.url || !S.key) { show('setup'); return; }

  // ---- Sign-in -----------------------------------------------------------------
  // Coming back from the email link: the token arrives in the address after #.
  var hash = new URLSearchParams(location.hash.slice(1));
  if (hash.get('access_token')) {
    sessionStorage.setItem(TOKEN_KEY, hash.get('access_token'));
    history.replaceState(null, '', location.pathname);
  } else if (hash.get('error_description')) {
    history.replaceState(null, '', location.pathname);
    show('login'); msg('login-msg', hash.get('error_description'), 'err');
  }
  var token = sessionStorage.getItem(TOKEN_KEY);

  $('send-link').addEventListener('click', function () {
    var email = $('email').value.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) { msg('login-msg', 'Check the email address', 'err'); return; }
    var back = location.origin + location.pathname;
    fetch(S.url + '/auth/v1/otp?redirect_to=' + encodeURIComponent(back), {
      method: 'POST', headers: { apikey: S.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, create_user: false })
    }).then(function (r) {
      msg('login-msg', r.ok ? 'Check your inbox and open the link on this device' : 'Could not send the link. Is this address added in Supabase?', r.ok ? 'ok' : 'err');
    }, function () { msg('login-msg', 'No connection to the server', 'err'); });
  });

  $('logout').addEventListener('click', function () { sessionStorage.removeItem(TOKEN_KEY); token = null; show('login'); });

  function call(method, body) {
    return fetch(S.url + '/functions/v1/send', {
      method: method,
      headers: { apikey: S.key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) { return r.json().then(function (j) { return { status: r.status, data: j }; }); });
  }

  function loadCount() {
    msg('count', 'Counting phones…');
    call('GET').then(function (r) {
      if (r.status === 401 || r.status === 403) { sessionStorage.removeItem(TOKEN_KEY); show('login'); msg('login-msg', 'Please sign in again', 'err'); return; }
      var n = r.data.count || 0;
      msg('count', n === 1 ? '1 phone gets notifications' : n + ' phones get notifications');
    }, function () { msg('count', 'No connection to the server', 'err'); });
  }

  // ---- Sending -------------------------------------------------------------------
  document.querySelectorAll('input[name=mode]').forEach(function (r) {
    r.addEventListener('change', function () { $('text-fields').hidden = document.querySelector('input[name=mode]:checked').value !== 'text'; });
  });
  var armed = false;
  $('send').addEventListener('click', function () {
    var mode = document.querySelector('input[name=mode]:checked').value;
    var payload = { mode: mode };
    if (mode === 'text') {
      payload.title = $('title').value.trim(); payload.body = $('body').value.trim();
      if (!payload.title) { msg('send-msg', 'Add a title', 'err'); return; }
    }
    // Two taps, so a stray click doesn't message everyone.
    if (!armed) { armed = true; $('send').textContent = 'Tap again to send'; setTimeout(function () { armed = false; $('send').textContent = 'Send to all phones'; }, 4000); return; }
    armed = false; $('send').textContent = 'Send to all phones'; $('send').disabled = true;
    msg('send-msg', 'Sending…');
    call('POST', payload).then(function (r) {
      $('send').disabled = false;
      if (r.status !== 200) { msg('send-msg', 'Not sent: ' + (r.data.error || r.status), 'err'); return; }
      var d = r.data;
      msg('send-msg', 'Sent to ' + d.sent + (d.failed ? ', failed ' + d.failed : '') + (d.removed ? ', removed ' + d.removed + ' old' : ''), 'ok');
      loadCount();
    }, function () { $('send').disabled = false; msg('send-msg', 'No connection to the server', 'err'); });
  });

  if (token) { show('panel'); loadCount(); } else show('login');
})();
