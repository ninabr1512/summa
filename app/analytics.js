/*
 * Summa analytics: anonymous funnel events to GoatCounter (yoursumma.goatcounter.com).
 * - Only on production (yoursumma.app). Dev and localhost send nothing.
 * - No amounts, names or dates ever leave the phone: only event names like "payment-3".
 * - Each event is sent once per device (remembered in localStorage), so counts equal devices.
 * - No cookies. Open the app once with ?nocount to stop counting this device (your own phones).
 */
(function (root) {
  'use strict';
  var ENDPOINT = 'https://yoursumma.goatcounter.com/count';
  var KEY = 'summa.gc';
  var on = root.SUMMA_ENV === 'prod';

  function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  function store(d) { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { /* private mode */ } }
  var data = load();

  if (/[?&]nocount\b/.test(location.search)) { data.off = true; store(data); }
  if (/[?&]count\b/.test(location.search)) { delete data.off; store(data); }
  if (data.off) on = false;

  function hit(path, isEvent) {
    if (!on) return;
    var q = 'p=' + encodeURIComponent(path) + (isEvent ? '&e=true' : '') +
      '&s=' + encodeURIComponent(screen.width + ',' + screen.height + ',' + (root.devicePixelRatio || 1)) +
      '&rnd=' + Math.random().toString(36).slice(2);
    if (!isEvent && document.referrer && document.referrer.indexOf(location.origin) !== 0) q += '&r=' + encodeURIComponent(document.referrer);
    var img = new Image();
    img.referrerPolicy = 'origin';
    img.src = ENDPOINT + '?' + q;
  }

  // Send an event once per device.
  function once(name) {
    if (data.sent && data.sent[name]) return;
    data.sent = data.sent || {};
    data.sent[name] = Date.now();
    store(data);
    hit(name, true);
  }

  var DAY = 864e5;
  function start() {
    var now = Date.now();
    if (!data.first) { data.first = now; store(data); }
    hit(location.pathname, false);                     // a normal visit
    once('opened');
    var standalone = (root.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
    if (standalone) once('installed');
    if (now - data.first >= 3 * DAY) once('returned-3d');
    if (now - data.first >= 7 * DAY) once('returned-7d');
  }

  // Called after every save: milestones read from the saved state, nothing from it is sent.
  function check(state) {
    var items = (state && state.items) || [], paid = (state && state.paid) || [];
    if (items.length >= 1) once('payment-1');
    if (items.length >= 3) once('payment-3');
    if (paid.some(function (p) { return !p.auto; })) once('paid');
  }

  root.SummaTrack = { start: start, once: once, check: check, page: function (p) { hit(p, false); } };
})(window);
