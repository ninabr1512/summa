/*
 * Summa: app shell.
 * v0.7.0: one-off invoices. v0.6: Pay button, Paid history tab, overdue payments, "Paid automatically" switch.
 * Earlier: installable (icons, manifest, offline); subscriptions and loans can be added, edited, deleted.
 * All payments are stored only on this device (localStorage). Nothing is sent anywhere.
 */
(function () {
  'use strict';

  var APP_VERSION = '0.9.67';
  var STORE_KEY = 'summa.v1';
  var L = SummaLogic;

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // ---- Storage: one JSON document on this device -------------------------
  // { version, items: [subscriptions and loans], paid: [records of paid payments] }

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      var data = raw ? JSON.parse(raw) : null;
      if (data && Array.isArray(data.items)) {
        if (!Array.isArray(data.paid)) data.paid = [];
        return data;
      }
    } catch (e) { /* private mode or broken JSON: start empty */ }
    return { version: 1, items: [], paid: [] };
  }

  // Anonymous funnel events (analytics.js). Never breaks the app if it's missing.
  function track(fn, arg) { try { if (window.SummaTrack) window.SummaTrack[fn](arg); } catch (e) { /* ignore */ } }

  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); mirrorForPush(); track('check', state); return true; }
    catch (e) { toast("Couldn't save on this device"); return false; }
  }

  // The service worker can't read localStorage, so a copy goes to this phone's cache storage.
  // A push then shows what is really overdue or due today, and the server never sees it.
  function mirrorForPush() {
    try {
      if (!window.caches) return;
      var body = JSON.stringify({ items: state.items, paid: state.paid });
      caches.open('summa-data').then(function (c) {
        return c.put('state.json', new Response(body, { headers: { 'Content-Type': 'application/json' } }));
      }).catch(function () {});
    } catch (e) { /* not available here */ }
  }

  /** Change state, save, and roll back if saving fails. */
  function commit(change) {
    var before = JSON.stringify(state);
    change();
    if (save()) return true;
    state = JSON.parse(before);
    return false;
  }

  function newId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function itemById(id) {
    for (var i = 0; i < state.items.length; i++) if (state.items[i].id === id) return state.items[i];
    return null;
  }

  var state = load();
  var happyUntil = 0;
  var lastMood = null;
  var clearedNow = false;   // paid everything off during this visit: the pup may nap
  var hiddenAt = 0;

  // ---- The pup is alive: every 15 s it does one little move, in turn ----
  // hop, tilt its head, lick (tongue in and out). Only when awake and calm, on the home screen.

  var MOVE_MS = 15000, MOVES = ['hop', 'tilt', 'lick'];
  var moveIndex = 0;
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  setInterval(function () {
    if (document.hidden || currentView() !== 'home' || open) return;
    if (lastMood !== 'idle' && lastMood !== 'hello') return;
    var kind = MOVES[moveIndex % MOVES.length];
    moveIndex++;
    if (kind === 'hop' && reduceMotion) return;
    SummaPet.move($('pet'), kind);
  }, MOVE_MS);

  // ---- Formatting --------------------------------------------------------

  var eur = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });

  function dateFromISO(iso) { var p = iso.split('-'); return new Date(+p[0], p[1] - 1, +p[2]); }
  function shortDate(iso) { return dateFromISO(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); }
  function longDate(iso) { return dateFromISO(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); }
  function monthYear(iso) { return dateFromISO(iso).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }); }
  function monthLong(ym) { return dateFromISO(ym + '-01').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); }

  function when(o) {
    if (o.group === 'today') return 'today';
    if (o.group === 'tomorrow') return 'tomorrow';
    if (o.group === 'week') return 'in ' + o.inDays + ' days';
    return 'on ' + shortDate(o.date);
  }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function monthShort(iso) { return dateFromISO(iso).toLocaleDateString('en-GB', { month: 'short' }); }

  /**
   * Paid ahead: the user already paid a payment that isn't due yet, so the next open one
   * belongs to a later period. Returns that paid record, or null.
   */
  function paidAhead(item, date, today) {
    if (!date || date <= today || item.type === 'invoice' || L.isAuto(item)) return null;
    var ahead = state.paid.filter(function (r) { return r.itemId === item.id && r.dueDate >= today && r.dueDate < date; });
    return ahead.length ? ahead.sort(function (a, b) { return a.dueDate < b.dueDate ? 1 : -1; })[0] : null;
  }

  var GROUP_TITLES = { today: 'Today', tomorrow: 'Tomorrow', week: 'This week', later: 'Next 30 days' };

  /** Second line of a payment row. */
  function metaFor(item, date, today, withNext) {
    var late = date && date < today;
    var ahead = paidAhead(item, date, today);
    if (ahead) {
      return 'Paid for ' + monthShort(ahead.dueDate) + ', next ' + shortDate(date);
    }
    var dateText = late ? 'overdue since ' + shortDate(date) : (withNext ? 'next ' : '') + (date ? shortDate(date) : '');
    if (item.type === 'invoice') {
      if (!date) return 'Paid';
      return late ? 'Overdue since ' + shortDate(date) : 'Due ' + (date === today ? 'today' : shortDate(date));
    }
    if (item.type === 'loan') {
      var left = L.paymentsLeft(item, today, state.paid);
      if (!date) return 'Paid off';
      return (left === 1 ? 'Last payment' : plural(left, 'payment', 'payments') + ' left') + ', ' + dateText;
    }
    return (item.period === 'year' ? 'Yearly' : 'Monthly') + ', ' + dateText;
  }

  // ---- Rows --------------------------------------------------------------

  /**
   * One payment row: the main part opens the item for editing;
   * manual payments get a Pay button, automatic ones an "Auto" tag.
   */
  var CLIP_SVG = '<svg class="clip" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9"/></svg>';
  function row(item, date, today, withNext) {
    var li = el('li', 'pay-row' + (date && date < today ? ' late' : ''));
    var b = el('button', 'pay');
    b.type = 'button';
    b.dataset.edit = item.id;
    var icon = document.querySelector('.add-tile[data-add="' + item.type + '"] .tile-icon').cloneNode(true);
    icon.classList.add('small');
    var text = el('span', 'pay-text');
    var meta = metaFor(item, date, today, withNext);
    text.appendChild(el('span', 'pay-name', item.name));
    var metaEl = el('span', 'pay-meta', meta);
    if (item.file) metaEl.insertAdjacentHTML('afterbegin', CLIP_SVG);
    text.appendChild(metaEl);
    b.appendChild(icon); b.appendChild(text);
    b.appendChild(el('span', 'pay-amt', eur.format(item.amount)));
    b.setAttribute('aria-label', item.name + ', ' + eur.format(item.amount) + ', ' + meta + '. Edit');
    li.appendChild(b);

    if (date && !L.isAuto(item)) {
      // Already paid for this period? Then the button pays the NEXT one, and says so.
      var ahead = paidAhead(item, date, today);
      var pay = el('button', ahead ? 'pay-btn next' : 'pay-btn', ahead ? 'Pay ' + monthShort(date) : 'Pay');
      pay.type = 'button';
      pay.dataset.pay = item.id;
      pay.dataset.date = date;
      pay.setAttribute('aria-label', (ahead ? 'Pay early for ' + monthShort(date) + ': ' : 'Mark as paid: ') +
        item.name + ', ' + shortDate(date));
      if (ahead) li.classList.add('ahead');
      li.appendChild(pay);
    } else if (date) {
      li.appendChild(el('span', 'auto-tag', 'Auto'));
    }
    return li;
  }

  // ---- Home --------------------------------------------------------------

  // ---- Tips shown once, and the app icon badge -----------------------------

  var wakeUntil = 0, wakeTimer = null;
  var TIPS_KEY = 'summa.tips';
  var tips = (function () { try { return JSON.parse(localStorage.getItem(TIPS_KEY)) || {}; } catch (e) { return {}; } })();
  function setTip(k, v) {
    if (v) tips[k] = true; else delete tips[k];
    try { localStorage.setItem(TIPS_KEY, JSON.stringify(tips)); } catch (e) { /* storage full or blocked */ }
  }
  // iPhone always shows a number on the icon (it has no plain dot), so one overdue payment shows 1.
  var lastBadge = null;
  function updateBadge(n) {
    lastBadge = n;
    try {
      if (n > 0 && navigator.setAppBadge) navigator.setAppBadge(n).catch(function () {});
      else if (navigator.clearAppBadge) navigator.clearAppBadge().catch(function () {});
    } catch (e) { /* not supported */ }
  }

  function setMoney(prefix, sum) {
    var parts = eur.format(sum).split('.');
    $(prefix + '-int').textContent = parts[0];
    $(prefix + '-cents').textContent = '.' + (parts[1] || '00');
  }

  function renderHome(today) {
    var items = state.items, paid = state.paid;

    $('month-name').textContent = dateFromISO(today).toLocaleString('en-GB', { month: 'long' });
    var m = L.monthSummary(items, today, paid);
    var late = L.overdue(items, paid, today);
    var lateSum = Math.round(late.reduce(function (s, o) { return s + o.amount; }, 0) * 100) / 100;
    var split = late.length > 0;
    setMoney('total', m.total);
    setMoney('late', lateSum);
    $('late-stat').hidden = !split;
    $('totals').classList.toggle('split', split);
    // Long sums get a smaller size so two numbers still fit side by side.
    $('totals').classList.toggle('long', split && (eur.format(m.total).length > 7 || eur.format(lateSum).length > 7));
    $('late-sub').textContent = plural(late.length, 'payment', 'payments');
    $('total-sub').textContent = !items.length ? 'No payments yet'
      : m.count === 0 ? 'Nothing else due'
      : plural(m.count, 'payment', 'payments') + ' left';

    var up = L.upcoming(items, today, 30, paid);
    var list = $('up-list');
    list.textContent = '';
    $('upcoming').hidden = !items.length;

    function group(title, cls, entries) {
      list.appendChild(el('h3', 'group-h' + (cls ? ' ' + cls : ''), title));
      var card = el('ul', 'pay-list glass');
      entries.forEach(function (o) { card.appendChild(row(o.item, o.date, today, false)); });
      list.appendChild(card);
    }
    if (late.length) group('Overdue', 'late', late);
    if (items.length && !up.length && !late.length) list.appendChild(el('p', 'empty-note', 'Nothing due in the next 30 days.'));
    var byGroup = {};
    up.forEach(function (o) { (byGroup[o.group] = byGroup[o.group] || []).push(o); });
    ['today', 'tomorrow', 'week', 'later'].forEach(function (g) { if (byGroup[g]) group(GROUP_TITLES[g], '', byGroup[g]); });

    // One-time tip next to the first Pay button the user sees.
    var firstPay = list.querySelector('[data-pay]');
    if (firstPay && !tips.pay) {
      var tip = el('div', 'tip');
      tip.setAttribute('role', 'note');
      tip.appendChild(el('h3', '', 'Pay only marks it as paid'));
      tip.appendChild(el('p', '', "It doesn't send money. Pay in your bank app first, then tap Pay so I know it's done."));
      var act = el('div', 'tip-actions');
      var ok = el('button', 'tip-btn', 'Got it');
      ok.type = 'button'; ok.dataset.action = 'tip-pay';
      act.appendChild(ok); tip.appendChild(act);
      var card = firstPay.closest('ul');
      card.parentNode.insertBefore(tip, card.nextSibling);
    }

    // App icon badge: overdue plus due today. Shows only where the system allows it.
    var due = late.length + (byGroup.today ? byGroup.today.length : 0);
    updateBadge(due);

    // iPhone shows the badge only after notifications are allowed. Ask when it matters, once.
    var canAsk = 'Notification' in window && Notification.permission === 'default' && !!navigator.setAppBadge;
    if (due && canAsk && !tips.badge) {
      var bt = el('div', 'tip');
      bt.setAttribute('role', 'note');
      bt.appendChild(el('h3', '', 'Want reminders?'));
      bt.appendChild(el('p', '', "I'll nudge you when something is due and show the count on the app icon. Your phone will ask to allow notifications."));
      var acts = el('div', 'tip-actions');
      var no = el('button', 'tip-btn quiet', 'Not now'); no.type = 'button'; no.dataset.action = 'badge-no';
      var yes = el('button', 'tip-btn', 'Turn on'); yes.type = 'button'; yes.dataset.action = 'badge-yes';
      acts.appendChild(no); acts.appendChild(yes); bt.appendChild(acts);
      bt.classList.add('no-arrow');
      list.appendChild(bt);
    }

    // The add tiles are for the very first payment; after that the pearl button does the job.
    // First payment: all three types. After that, "Add more" with the types not added yet.
    var have = {};
    items.forEach(function (it) { have[it.type] = true; });
    document.querySelectorAll('#add-section .add-tile').forEach(function (t) { t.hidden = items.length > 0 && !!have[t.dataset.add]; });
    $('add-section').hidden = items.length > 0 && have.subscription && have.loan && have.invoice;
    $('add-h').textContent = items.length ? 'Add more' : 'Add your first payment';
    var addSec = $('add-section'), banner = $('import-banner');
    if (items.length && addSec.nextElementSibling !== banner) banner.parentNode.insertBefore(addSec, banner);
    else if (!items.length && banner.nextElementSibling !== addSec) banner.parentNode.insertBefore(addSec, banner.nextSibling);
    // The statement banner helps at the start; it goes away after an import, a dismiss or three payments.
    $('import-banner').hidden = items.length >= 3 || !!tips.imported || !!tips.importNo;

    // The pup and what it says.
    clearedNow = clearedNow && L.allClear(items, today, paid);
    var mood = L.petState(items, today, Date.now() < happyUntil, paid, clearedNow);
    var awake = mood === 'sleeping' && Date.now() < wakeUntil;   // woken by a tap, dozes off again soon
    if (awake) mood = 'idle';
    lastMood = mood;
    SummaPet.render($('pet'), mood);
    var next = up[0], first = late[0];
    var later = next ? null : L.upcoming(items, today, 400, paid)[0];
    var say = {
      hello: ["Hi! I'll remind you what's due.", 'I never pay for you, that stays between you and your bank.'],
      worried: first ? [L.shortName(first.item.name, 18) + ' was due ' + shortDate(first.date) + '.',
                        late.length > 1 ? late.length + ' payments are waiting. Tap Pay when done.'
                                        : "Tap Pay when it's done."] : ['', ''],
      happy: ['Got it!', next ? 'Next up: ' + L.shortName(next.item.name, 18) + ', ' + when(next) + '.' : "I'll keep watch."],
      sleeping: ['All paid. Nothing due this week.', 'Nap time. Wake me if something comes up.'],
      idle: next ? ['Next up: ' + L.shortName(next.item.name, 18) + ', ' + when(next) + '.', eur.format(next.amount)]
        : later ? ['All quiet this month.', 'Next: ' + L.shortName(later.item.name, 18) + ' on ' + shortDate(later.date) + '.'] : ['All quiet.', 'Nothing else to pay.']
    }[mood];
    if (awake) say = ['Yawn! I was napping.', 'Still nothing to pay. Back to sleep soon.'];
    var ask = fbShouldAsk(mood, today);
    if (ask) say = ['Got a minute? Tell us what to make better', ''];
    $('bubble-main').textContent = say[0];
    $('bubble-sub').textContent = say[1];
    $('bubble-sub').hidden = !say[1];
    $('bubble-ask').hidden = $('bubble-x').hidden = !ask;
    document.querySelector('#home .bubble').classList.toggle('asking', ask);
    $('pet').setAttribute('aria-label', 'Your Summa pup, ' + (mood === 'hello' ? 'saying hi' : mood) + '. Tap to make it hop');
  }

  // ---- Subscriptions tab -------------------------------------------------

  function sortByNext(list) {
    return list.sort(function (a, b) {
      var x = a.next || '9999', y = b.next || '9999';
      return x < y ? -1 : x > y ? 1 : a.item.name.localeCompare(b.item.name);
    });
  }

  function renderSubs(today) {
    var subs = sortByNext(state.items.filter(function (it) { return it.type === 'subscription'; })
      .map(function (it) { return { item: it, next: L.nextDue(it, today, state.paid) }; }));

    $('subs-empty').hidden = subs.length > 0;
    $('subs-summary').hidden = $('subs-list').hidden = subs.length === 0;
    $('subs-month').textContent = eur.format(L.monthlyCost(subs.map(function (s) { return s.item; })));
    var yearly = subs.filter(function (s) { return s.item.period === 'year'; }).length;
    $('subs-meta').textContent = plural(subs.length, 'subscription', 'subscriptions') +
      (yearly ? ', yearly ones counted as 1/12' : '');

    var list = $('subs-list');
    list.textContent = '';
    subs.forEach(function (s) { list.appendChild(row(s.item, s.next, today, true)); });
  }

  // ---- Loans tab ---------------------------------------------------------

  function renderLoans(today) {
    var paid = state.paid;
    var loans = state.items.filter(function (it) { return it.type === 'loan'; });
    var active = sortByNext(loans.filter(function (it) { return L.paymentsLeft(it, today, paid) > 0; })
      .map(function (it) { return { item: it, next: L.nextDue(it, today, paid) }; }));
    var done = loans.filter(function (it) { return L.paymentsLeft(it, today, paid) === 0; })
      .sort(function (a, b) { return a.lastDate < b.lastDate ? 1 : -1; });

    $('loans-empty').hidden = loans.length > 0;
    $('loans-summary').hidden = $('loans-list').hidden = active.length === 0;
    $('loans-done').hidden = $('loans-done-h').hidden = done.length === 0;

    $('loans-month').textContent = eur.format(L.monthlyLoans(loans, today, paid));
    var left = active.reduce(function (s, a) { return s + L.leftToPay(a.item, today, paid); }, 0);
    var lastEnd = active.reduce(function (d, a) { return a.item.lastDate > d ? a.item.lastDate : d; }, '');
    $('loans-meta').textContent = active.length
      ? eur.format(Math.round(left * 100) / 100) + ' left to pay, last payment in ' + monthYear(lastEnd)
      : '';

    var list = $('loans-list');
    list.textContent = '';
    active.forEach(function (a) { list.appendChild(row(a.item, a.next, today)); });
    var dl = $('loans-done');
    dl.textContent = '';
    done.forEach(function (it) { dl.appendChild(row(it, null, today)); });
  }

  // ---- Invoices tab ------------------------------------------------------

  function renderInvoices(today) {
    var open = sortByNext(state.items.filter(function (it) { return it.type === 'invoice'; })
      .map(function (it) { return { item: it, next: L.nextDue(it, today, state.paid) }; })
      .filter(function (x) { return x.next; }));
    var late = open.filter(function (x) { return x.next < today; }).length;
    var total = open.reduce(function (s, x) { return s + x.item.amount; }, 0);

    $('inv-empty').hidden = open.length > 0;
    $('inv-summary').hidden = $('inv-list').hidden = open.length === 0;
    $('inv-total').textContent = eur.format(Math.round(total * 100) / 100);
    $('inv-meta').textContent = plural(open.length, 'invoice', 'invoices') + (late ? ', ' + late + ' overdue' : '');
    var list = $('inv-list');
    list.textContent = '';
    open.forEach(function (x) { list.appendChild(row(x.item, x.next, today)); });
  }

  // ---- Paid tab (history) --------------------------------------------------

  function renderPaid() {
    var groups = L.historyByMonth(state.paid);
    var box = $('paid-list');
    box.textContent = '';
    $('paid-empty').hidden = groups.length > 0;
    groups.forEach(function (g) {
      var h = el('h3', 'group-h month-h');
      h.appendChild(el('span', null, monthLong(g.month)));
      h.appendChild(el('span', 'month-total', eur.format(g.total)));
      box.appendChild(h);
      var ul = el('ul', 'pay-list glass');
      g.records.forEach(function (r) { ul.appendChild(historyRow(r)); });
      box.appendChild(ul);
    });
  }

  function historyRow(r) {
    var li = el('li', 'pay-row');
    var main = el('div', 'pay static');
    var icon = document.querySelector('.add-tile[data-add="' + r.type + '"] .tile-icon').cloneNode(true);
    icon.classList.add('small', 'done-icon');
    var text = el('span', 'pay-text');
    text.appendChild(el('span', 'pay-name', r.name));
    var meta = r.auto ? 'Paid automatically, ' + shortDate(r.dueDate)
      : 'Paid ' + shortDate(r.paidAt) + (r.dueDate !== r.paidAt ? ', was due ' + shortDate(r.dueDate) : '');
    text.appendChild(el('span', 'pay-meta', meta));
    main.appendChild(icon); main.appendChild(text);
    main.appendChild(el('span', 'pay-amt', eur.format(r.amount)));
    li.appendChild(main);
    // Undo, two taps so it can't happen by accident. For an automatic payment it also means
    // "this isn't paid automatically": the payment switches to paid by hand.
    var u = el('button', 'undo-btn', 'Undo');
    u.type = 'button';
    u.dataset.unpay = r.itemId + '|' + r.dueDate;
    if (r.auto) u.dataset.auto = '1';
    u.setAttribute('aria-label', 'Mark ' + r.name + ', ' + shortDate(r.dueDate) + ', as not paid');
    li.appendChild(u);
    return li;
  }

  // ---- Views (home and tabs) ---------------------------------------------

  var VIEWS = ['home', 'subs', 'loans', 'invoices', 'paid', 'guide', 'settings', 'feedback'];

  function currentView() {
    var v = location.hash.replace('#', '');
    return VIEWS.indexOf(v) > -1 ? v : 'home';
  }

  function showView() {
    var v = currentView();
    VIEWS.forEach(function (k) { $(k).hidden = k !== v; });
    document.querySelector('header.top').hidden = v !== 'home';   // the logo bar only on Home, other screens save the space
    document.querySelectorAll('.tab[data-view]').forEach(function (t) {
      var on = t.dataset.view === v;
      t.classList.toggle('on', on);
      if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
    });
    window.scrollTo(0, 0);
    if (typeof updateFab === 'function') updateFab();
  }

  function renderAll() {
    if (typeof updateFab === 'function') setTimeout(updateFab, 0);
    var today = L.todayISO();
    // Automatic payments that came due move to Paid by themselves.
    var settled = L.settleAuto(state.items, state.paid, today);
    if (settled.length) commit(function () { state.paid = state.paid.concat(settled); });
    renderHome(today); renderSubs(today); renderLoans(today); renderInvoices(today); renderPaid();
  }

  // ---- Feedback --------------------------------------------------------------
  // The pup asks once the person has used Summa a bit: 5 actions (added a payment or tapped Pay),
  // not on the first day. "Not now" asks again 10 actions later; at most twice; never after sending.
  var FB_KEY = 'summa.fb';
  var fb = (function () { try { return JSON.parse(localStorage.getItem(FB_KEY)) || {}; } catch (e) { return {}; } })();
  function fbSave() { try { localStorage.setItem(FB_KEY, JSON.stringify(fb)); } catch (e) { /* storage blocked */ } }
  if (!fb.first) { fb.first = L.todayISO(); fbSave(); }
  function fbCount() { fb.actions = (fb.actions || 0) + 1; fbSave(); }
  function fbShouldAsk(mood, today) {
    if (fb.sent || (fb.asked || 0) >= 2 || fb.first === today) return false;
    if (mood === 'worried' || mood === 'hello') return false;   // overdue news comes first
    return (fb.actions || 0) >= (fb.next || 5);
  }
  function fbPostpone() { fb.asked = (fb.asked || 0) + 1; fb.next = (fb.actions || 0) + 10; fbSave(); }

  var fbForm = { rating: 0, topic: '', shot: '' };
  function fbReset() {
    fbForm = { rating: 0, topic: '', shot: '' };
    fbShowShot();
    $('fb-text').value = '';
    $('fb-form').hidden = false; $('fb-thanks').hidden = true; $('fb-err').hidden = true;
    fbPaint();
  }
  // 4-5 stars: what they like most (chips) plus a free text. Otherwise just the text box: what to fix.
  var FB_GOOD = [['reminders', 'Reminders'], ['simple', 'Simple to use'], ['look', 'How it looks'], ['import', 'Adding from files']];
  var FB_PH_GOOD = 'For example: I like that Summa… or it would be even better if…';
  var FB_PH_FIX = "For example: I'd like Summa to… or I don't know how to find…";
  function fbTopics() {
    var good = fbForm.rating >= 4;
    $('fb-topic-l').hidden = $('fb-topics').hidden = !good;
    $('fb-text-l').textContent = good ? 'Tell us more' : 'What should we fix?';
    $('fb-text').placeholder = good ? FB_PH_GOOD : FB_PH_FIX;
    if (!good) fbForm.topic = '';
    document.querySelectorAll('#fb-topics .chip').forEach(function (c, i) { c.dataset.topic = FB_GOOD[i][0]; c.textContent = FB_GOOD[i][1]; });
  }
  function fbPaint() {
    fbTopics();
    document.querySelectorAll('#fb-stars button').forEach(function (b) {
      var n = +b.dataset.star;
      b.classList.toggle('on', n <= fbForm.rating);
      b.setAttribute('aria-checked', n === fbForm.rating ? 'true' : 'false');
    });
    document.querySelectorAll('#fb-topics .chip').forEach(function (c) {
      var on = c.dataset.topic === fbForm.topic;
      c.classList.toggle('on', on); c.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    $('fb-send').disabled = !(fbForm.rating || $('fb-text').value.trim() || fbForm.shot);
  }
  $('fb-stars').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    fbForm.rating = +b.dataset.star; fbPaint();
  });
  $('fb-topics').addEventListener('click', function (e) {
    var c = e.target.closest('.chip'); if (!c) return;
    fbForm.topic = fbForm.topic === c.dataset.topic ? '' : c.dataset.topic; fbPaint();
  });
  $('fb-text').addEventListener('input', fbPaint);

  // Screenshot: shrunk on the phone to a JPEG up to 1600px on the long side, so it uploads fast.
  function fbShowShot() {
    $('fb-shot').hidden = !fbForm.shot; $('fb-shot-btn').hidden = !!fbForm.shot;
    if (fbForm.shot) $('fb-shot-img').src = fbForm.shot; else $('fb-shot-img').removeAttribute('src');
  }
  $('fb-shot-file').addEventListener('change', function () {
    var f = this.files && this.files[0]; this.value = '';
    if (!f || !/^image\//.test(f.type)) return;
    var rd = new FileReader();
    rd.onload = function () {
      var img = new Image();
      img.onload = function () {
        var k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        fbForm.shot = c.toDataURL('image/jpeg', 0.8);
        fbShowShot(); fbPaint();
      };
      img.onerror = function () { $('fb-err').textContent = "Couldn't open this image. Try a PNG or JPEG screenshot"; $('fb-err').hidden = false; };
      img.src = rd.result;
    };
    rd.readAsDataURL(f);
  });
  function fbDevice() {
    var ua = navigator.userAgent;
    return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'ios'
      : /Android/.test(ua) ? 'android' : 'desktop';
  }
  function fbSend() {
    var cfg = window.SUMMA_SERVER || {};
    var body = {
      rating: fbForm.rating || null, topic: fbForm.topic || null, message: $('fb-text').value.trim().slice(0, 1000),
      version: APP_VERSION, device: fbDevice(), screenshot: fbForm.shot || null,
      standalone: (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true
    };
    $('fb-send').disabled = true; $('fb-send').textContent = 'Sending…'; $('fb-err').hidden = true;
    fetch(cfg.url + '/functions/v1/' + (cfg.feedbackFn || 'feedback'), {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.key }, body: JSON.stringify(body)
    }).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      fb.sent = true; fbSave();
      renderAll();   // the pup stops asking
      track('once', 'feedback-sent');
      $('fb-form').hidden = true; $('fb-thanks').hidden = false;
      SummaPet.render($('fb-pup'), 'happy');
      window.scrollTo(0, 0);
    }).catch(function () {
      $('fb-err').textContent = "Couldn't send. Check your connection and try again";
      $('fb-err').hidden = false;
    }).then(function () { $('fb-send').textContent = 'Send feedback'; fbPaint(); });
  }

  // ---- Paying --------------------------------------------------------------

  function pay(itemId, date) {
    var item = itemById(itemId);
    if (!item) return;
    var today = L.todayISO();
    var early = date > today && L.diffDays(today, date) > 7;
    var rec = L.payRecord(item, date, today);
    if (!commit(function () { state.paid.push(rec); })) return;
    fbCount();
    clearedNow = L.allClear(state.items, L.todayISO(), state.paid);
    happyUntil = Date.now() + 3500;
    if (!tips.pay) setTip('pay', true);
    renderAll();
    setTimeout(renderAll, 3600);
    toast(item.name + (item.type === 'invoice' ? ' marked as paid' : ': ' + monthShort(date) + (early ? ' marked as paid in advance' : ' marked as paid')),
          function () { unpay(itemId, date, true); }, 'No money was moved');
  }

  function unpay(itemId, date, quiet) {
    if (!commit(function () {
      state.paid = state.paid.filter(function (r) { return !(r.itemId === itemId && r.dueDate === date); });
    })) return;
    renderAll();
    if (!quiet) toast('Moved back to unpaid');
  }

  var armedUndo = null, undoTimer = null;
  function onUndoTap(btn) {
    if (armedUndo !== btn) {
      if (armedUndo) { armedUndo.textContent = 'Undo'; armedUndo.classList.remove('armed'); }
      armedUndo = btn;
      btn.textContent = 'Tap again';
      btn.classList.add('armed');
      clearTimeout(undoTimer);
      undoTimer = setTimeout(function () { if (armedUndo) { armedUndo.textContent = 'Undo'; armedUndo.classList.remove('armed'); armedUndo = null; } }, 4000);
      return;
    }
    armedUndo = null;
    var k = btn.dataset.unpay.split('|');
    if (btn.dataset.auto) unpayAuto(k[0], k[1]); else unpay(k[0], k[1]);
  }

  // An automatic payment that wasn't really automatic: switch the payment to paid by hand,
  // so this date becomes unpaid (overdue if it has passed) and future dates wait for Pay.
  function unpayAuto(itemId, date) {
    var item = state.items.find(function (it) { return it.id === itemId; });
    var rec = state.paid.find(function (r) { return r.itemId === itemId && r.dueDate === date; });
    if (!commit(function () {
      if (item) item.auto = false;
      state.paid = state.paid.filter(function (r) { return r !== rec; });
    })) return;
    renderAll();
    var name = item ? item.name : (rec && rec.name) || 'This payment';
    toast(item ? name + ' is now paid by hand' : 'Moved back to unpaid', function () {
      commit(function () {
        if (item) item.auto = true;
        if (rec && !item) state.paid.push(rec);
      });
      renderAll();
    }, item ? shortDate(date) + ' is unpaid. Tap Pay when it\'s done' : null);
  }

  // ---- Forms -------------------------------------------------------------
  // Each payment type has its own sheet; they share open/save/delete logic.

  var MSG = {
    name: { empty: 'Add a name', too_long: 'Keep it under 40 characters' },
    amount: { empty: 'Add the amount', not_a_number: 'Use numbers only, like 12,99', negative: 'The amount should be positive',
              zero: 'The amount should be more than 0', too_large: 'That looks too large' },
    period: { empty: 'Choose monthly or yearly' },
    nextDate: { empty: 'Pick the date', invalid: 'Pick a real date', too_old: 'Pick a date within the last year',
                too_far: 'Pick a date within a year' },
    firstDate: { empty: 'Pick the date', invalid: 'Pick a real date', too_old: 'Pick a date within the last year',
                 too_far: 'Pick a date within a year' },
    count: { empty: 'How many payments are left?', range: 'Use a whole number, 1 or more', too_many: 'That looks too many' },
    dueDate: { empty: 'Pick the due date', invalid: 'Pick a real date', too_old: 'Pick a date within the last year',
               too_far: 'Pick a date within a year' },
    endDate: { empty: 'Pick the date of the last payment', invalid: 'Pick a real date',
               too_far: 'That looks too far away', before_first: 'This is before the next payment' }
  };

  var FORMS = {
    subscription: {
      sheet: 'sheet-subscription', form: 'sub-form', title: 'sheet-h', submit: 'f-submit', del: 'f-delete',
      titles: ['New subscription', 'Edit subscription'], submits: ['Add subscription', 'Save changes'],
      fields: { name: ['f-name', 'e-name'], amount: ['f-amount', 'e-amount'], period: [null, 'e-period'], nextDate: ['f-date', 'e-date'] },
      fill: function (item, today) {
        $('f-date').value = item ? (L.nextDue(item, today, state.paid) || today) : today;
        $('f-auto').checked = item ? L.isAuto(item) : true;
        if (!item) return;
        $('f-name').value = item.name;
        $('f-amount').value = item.amount.toFixed(2).replace('.', ',');
        $('sub-form').querySelector('input[name="period"][value="' + item.period + '"]').checked = true;
      },
      read: function (today) {
        var p = $('sub-form').querySelector('input[name="period"]:checked');
        return L.validateSubscription({ name: $('f-name').value, amount: $('f-amount').value,
          period: p ? p.value : '', nextDate: $('f-date').value, auto: $('f-auto').checked }, today);
      }
    },
    loan: {
      sheet: 'sheet-loan', form: 'loan-form', title: 'loan-h', submit: 'l-submit', del: 'l-delete',
      titles: ['New loan or instalment', 'Edit loan or instalment'], submits: ['Add loan', 'Save changes'],
      fields: { name: ['l-name', 'le-name'], amount: ['l-amount', 'le-amount'], firstDate: ['l-first', 'le-first'],
                count: ['l-count', 'le-count'], endDate: ['l-end', 'le-end'] },
      fill: function (item, today) {
        $('l-first').value = today;
        $('l-auto').checked = item ? L.isAuto(item) : false;
        if (item) {
          var next = L.nextDue(item, today, state.paid);
          $('l-name').value = item.name;
          $('l-amount').value = item.amount.toFixed(2).replace('.', ',');
          $('l-first').value = next || today;
          $('loan-form').querySelector('input[name="mode"][value="' + (item.mode || 'count') + '"]').checked = true;
          $('l-count').value = Math.max(L.paymentsLeft(item, today, state.paid), 1);
          $('l-end').value = item.lastDate;
        }
        loanModeChanged();
      },
      read: function (today) {
        var m = $('loan-form').querySelector('input[name="mode"]:checked');
        return L.validateLoan({ name: $('l-name').value, amount: $('l-amount').value, firstDate: $('l-first').value,
          mode: m ? m.value : 'count', count: $('l-count').value, endDate: $('l-end').value, auto: $('l-auto').checked }, today);
      }
    }
  };

  FORMS.invoice = {
    sheet: 'sheet-invoice', form: 'inv-form', title: 'inv-h', submit: 'i-submit', del: 'i-delete',
    titles: ['New invoice', 'Edit invoice'], submits: ['Add invoice', 'Save changes'],
    fields: { name: ['i-name', 'ie-name'], amount: ['i-amount', 'ie-amount'], dueDate: ['i-date', 'ie-date'] },
    fill: function (item, today) {
      $('i-date').value = item ? item.dueDate : L.addDays(today, 14);
      invSetup(item);
      if (!item) return;
      $('i-name').value = item.name;
      $('i-amount').value = item.amount.toFixed(2).replace('.', ',');
    },
    read: function (today) {
      return L.validateInvoice({ name: $('i-name').value, amount: $('i-amount').value, dueDate: $('i-date').value }, today);
    }
  };

  var open = null;          // { type, id } of the sheet that's open
  var deleteArmed = false, deleteTimer = null;

  function cfg() { return FORMS[open.type]; }

  function clearErrors(c) {
    Object.keys(c.fields).forEach(function (k) {
      $(c.fields[k][1]).textContent = '';
      if (c.fields[k][0]) $(c.fields[k][0]).removeAttribute('aria-invalid');
    });
  }

  function disarmDelete() {
    deleteArmed = false;
    clearTimeout(deleteTimer);
    Object.keys(FORMS).forEach(function (t) {
      var d = $(FORMS[t].del);
      d.textContent = 'Delete';
      d.classList.remove('armed');
    });
  }

  function openSheet(type, item) {
    var c = FORMS[type];
    open = { type: type, id: item ? item.id : null };
    var today = L.todayISO();
    $(c.form).reset();
    clearErrors(c);
    disarmDelete();
    $(c.title).textContent = c.titles[item ? 1 : 0];
    $(c.submit).textContent = c.submits[item ? 1 : 0];
    $(c.del).hidden = !item;
    c.fill(item, today);
    if (SUGGEST[c.fields.name[0]]) suggestPaint(c.fields.name[0]);
    var sheet = $(c.sheet);
    if (sheet.showModal) sheet.showModal(); else sheet.setAttribute('open', '');
    sheet.focus({ preventScroll: true });
    setTimeout(function () { $(c.fields.name[0]).focus(); }, 50);
  }

  function openPicker() { var d = $('sheet-add'); if (d.showModal) d.showModal(); else d.setAttribute('open', '');
    d.focus({ preventScroll: true }); }
  function closePicker() { var d = $('sheet-add'); if (d.close) d.close(); else d.removeAttribute('open'); }

  function closeSheet() {
    if (!open) return;
    var sheet = $(cfg().sheet);
    if (sheet.close) sheet.close(); else sheet.removeAttribute('open');
    open = null;
  }

  function onSubmit(e) {
    e.preventDefault();
    if (!open) return;
    var c = cfg(), today = L.todayISO();
    clearErrors(c);
    var res = c.read(today);
    if (!res.ok) {
      var first = null;
      Object.keys(res.errors).forEach(function (k) {
        $(c.fields[k][1]).textContent = MSG[k][res.errors[k]];
        var input = c.fields[k][0] && $(c.fields[k][0]);
        if (input) { input.setAttribute('aria-invalid', 'true'); if (!first) first = input; }
      });
      if (first) first.focus();
      return;
    }
    var item = res.value, editing = open.id;
    var added = false;
    var fileJob = null;
    if (open.type === 'invoice') {
      var before = editing ? itemById(editing) : null;
      if (inv.pending) { item.file = inv.pending.meta; fileJob = 'put'; }
      else if (before && before.file && !inv.remove) item.file = before.file;
      else if (before && before.file && inv.remove) fileJob = 'del';
    }
    var ok = commit(function () {
      if (editing) {
        var old = itemById(editing);
        if (!old) return;
        item.id = editing;
        item.createdAt = old.createdAt;
        item.updatedAt = new Date().toISOString();
        state.items = state.items.map(function (it) { return it.id === editing ? item : it; });
      } else {
        item.id = newId();
        item.createdAt = new Date().toISOString();
        state.items.push(item);
        added = true;
      }
    });
    if (!ok) return;
    if (fileJob) saveInvoiceFile(item.id, fileJob === 'put' ? inv.pending : null);
    if (added) fbCount();
    closeSheet();
    happyUntil = Date.now() + 3500;
    renderAll();
    setTimeout(renderAll, 3600);
    toast(item.name + (editing ? ' saved' : ' added'));
  }

  /** Delete needs two taps: the first arms the button, the second deletes. History stays. */
  function onDelete() {
    if (!open || !open.id) return;
    var btn = $(cfg().del);
    if (!deleteArmed) {
      deleteArmed = true;
      btn.textContent = 'Tap again to delete';
      btn.classList.add('armed');
      deleteTimer = setTimeout(disarmDelete, 4000);
      return;
    }
    var id = open.id, item = itemById(id);
    if (!item) { closeSheet(); return; }
    if (!commit(function () { state.items = state.items.filter(function (it) { return it.id !== id; }); })) return;
    if (item.file && window.SummaFiles) SummaFiles.del(id).catch(function () {});
    closeSheet();
    renderAll();
    toast(item.name + ' deleted');
  }

  // Loan form: show the right "how long" field and a live preview of the schedule.
  function loanModeChanged() {
    var m = $('loan-form').querySelector('input[name="mode"]:checked');
    var byDate = m && m.value === 'date';
    $('l-count-wrap').hidden = byDate;
    $('l-date-wrap').hidden = !byDate;
    loanPreview();
  }

  function loanPreview() {
    var today = L.todayISO();
    var res = FORMS.loan.read(today);
    var v = res.value;
    if (!v) { $('l-preview').textContent = ''; return; }
    v.id = '_preview';
    var n = L.paymentsLeft(v, today, []);
    var late = L.overdue([v], [], today).length;
    $('l-preview').textContent = (n === 1
      ? 'One payment on ' + longDate(v.firstDate) + '.'
      : plural(n, 'payment', 'payments') + ', from ' + longDate(v.firstDate) + ' to ' + longDate(v.lastDate) +
        '. ' + eur.format(L.leftToPay(v, today, [])) + ' in total.') +
      (late ? ' ' + plural(late, 'payment is', 'payments are') + ' already overdue.' : '');
  }

  Object.keys(FORMS).forEach(function (t) {
    var c = FORMS[t];
    $(c.form).addEventListener('submit', onSubmit);
    $(c.sheet).addEventListener('click', function (e) { if (e.target === e.currentTarget) closeSheet(); });
    $(c.sheet).addEventListener('close', function () { open = null; });
    // An error disappears as soon as the person edits that field.
    $(c.form).addEventListener('input', function (e) {
      Object.keys(c.fields).forEach(function (k) {
        if (c.fields[k][0] === e.target.id) { $(c.fields[k][1]).textContent = ''; e.target.removeAttribute('aria-invalid'); }
      });
    });
    $(c.form).addEventListener('change', function (e) {
      if (e.target.type === 'radio') Object.keys(c.fields).forEach(function (k) { if (!c.fields[k][0]) $(c.fields[k][1]).textContent = ''; });
    });
  });
  $('loan-form').addEventListener('change', function (e) { if (e.target.name === 'mode') loanModeChanged(); else loanPreview(); });
  $('loan-form').addEventListener('input', loanPreview);

  // ---- Notifications: permission, server registration, test ---------------------
  // The server only stores this phone's push address. Texts are built on the phone (see sw.js).
  var SERVER = window.SUMMA_SERVER || {};
  var serverOn = !!(SERVER.url && SERVER.key);
  var registered = false;

  function pushStatus(t) { var p = $('push-status'); if (p) p.textContent = t; }
  function renderPushDiag() {
    var box = $('push-diag'); if (!box) return;
    var standalone = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
    var perm = 'Notification' in window ? Notification.permission : 'not available here';
    $('push-on').hidden = perm === 'granted' && registered;
    var rows = [
      ['App version', 'v' + APP_VERSION],
      ['Opened from home screen', standalone ? 'yes' : 'no'],
      ['Notifications', perm],
      ['Icon badge', navigator.setAppBadge ? 'supported, now ' + (lastBadge || 0) : 'not available here'],
      ['Background worker', 'serviceWorker' in navigator && navigator.serviceWorker.controller ? 'running' : 'not running'],
      ['Reminder server', !serverOn ? 'not set up' : registered ? 'this phone is registered' : 'not registered']
    ];
    box.textContent = '';
    rows.forEach(function (r) { var li = el('li', '', r[0] + ': '); li.appendChild(el('b', '', r[1])); box.appendChild(li); });
  }
  function swReady() {
    if (!('serviceWorker' in navigator)) return Promise.reject(new Error('no-sw'));
    return navigator.serviceWorker.ready;
  }
  function askPermission() {
    if (!('Notification' in window)) return Promise.reject(new Error('no-notifications'));
    return Notification.requestPermission().then(function (r) { if (r !== 'granted') throw new Error('denied'); });
  }
  function explain(err) {
    var m = err && err.message;
    pushStatus(m === 'no-notifications' ? 'Notifications work only when Summa is opened from its home screen icon.'
      : m === 'denied' ? 'Notifications are not allowed. Turn them on in iPhone Settings, Notifications, Summa.'
      : m === 'no-sw' ? 'This browser cannot run the background part of the app.'
      : m === 'server' ? 'Could not reach the reminder server. Try again later.'
      : 'Something went wrong: ' + (m || 'unknown error'));
  }
  function b64ToBytes(s) {
    var pad = '='.repeat((4 - s.length % 4) % 4), raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function serverCall(method, body) {
    return fetch(SERVER.url + '/functions/v1/subscribe', {
      method: method, headers: { apikey: SERVER.key, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) { if (!r.ok) throw new Error('server'); return r.json(); });
  }
  /** Subscribe this phone (permission must already be granted) and tell the server. Quiet on failure. */
  function registerPush() {
    if (!serverOn) return Promise.resolve(false);
    return swReady().then(function (reg) {
      if (!reg.pushManager) throw new Error('no-notifications');
      return reg.pushManager.getSubscription().then(function (sub) {
        if (sub) return sub;
        return serverCall('GET').then(function (k) {
          if (!k.publicKey) throw new Error('server');
          return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(k.publicKey) });
        });
      });
    }).then(function (sub) { return serverCall('POST', { subscription: sub.toJSON() }); })
      .then(function () { registered = true; track('once', 'push-on'); renderPushDiag(); return true; });
  }
  function turnOn() {
    askPermission().then(registerPush).then(function (ok) {
      pushStatus(ok ? 'Reminders are on.' : 'Notifications are on. Reminders from the server are not set up yet.');
      renderAll(); renderPushDiag();
    }, function (e) { explain(e); renderPushDiag(); });
  }
  function pushLocal() {
    askPermission().then(swReady).then(function (reg) {
      var n = L.notificationText(state.items, state.paid, L.todayISO());
      return reg.showNotification(n.title, { body: n.body, icon: 'icon-192.png', tag: 'summa-local' });
    }).then(function () { pushStatus('Sent. If you see only "Notification", check Show Previews in iPhone notification settings.'); renderPushDiag(); }, explain);
  }
  // Already allowed: refresh the registration quietly on every start.
  if ('Notification' in window && Notification.permission === 'granted') setTimeout(function () { registerPush().catch(function () {}); }, 1500);

  // ---- Import from a bank statement (read on the phone, never uploaded) -----------

  var SS = window.SummaStatement, found = [];
  var MONTHS_S = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function openImport() { closePicker(); var f = $('import-file'); f.value = ''; f.click(); }
  function showDialog(id) { var d = $(id); if (d.showModal) d.showModal(); else d.setAttribute('open', '');
    d.focus({ preventScroll: true }); }
  function hideDialog(id) { var d = $(id); if (d.close) d.close(); else d.removeAttribute('open'); }

  /** Any statement file → Promise of {transactions} or {error}. The type comes from the content, not the name. */
  function readStatement(buf) {
    var core = window.Statement, bytes = new Uint8Array(buf), kind = core.sniff(bytes);
    if (kind === 'pdf') {
      return window.PdfImport.read(buf).then(function (r) {
        if (!r.ok) return { error: r.error === 'pdf_locked' ? 'pdf_locked' : r.error === 'pdf_no_text' ? 'pdf_scan' : 'unreadable', lines: r.lines };
        var tx = SS.fromRows(r.rows, core); return tx ? { transactions: tx, lines: r.lines } : { error: 'unreadable', lines: r.lines };
      });
    }
    if (kind === 'xlsx' || kind === 'xls') {
      var x = (kind === 'xlsx' ? window.Xlsx : window.Xls).read(buf);
      var tx = x.ok ? SS.fromRows(x.rows, core) : null;
      return Promise.resolve(tx ? { transactions: tx } : { error: 'unreadable' });
    }
    // Text: UTF-16 if the file says so (Excel's "Unicode text"), else UTF-8, then the Baltic and Cyrillic Windows encodings banks still use.
    var encs = bytes[0] === 0xFF && bytes[1] === 0xFE ? ['utf-16le'] : bytes[0] === 0xFE && bytes[1] === 0xFF ? ['utf-16be'] : ['utf-8', 'windows-1257', 'windows-1251'];
    for (var i = 0; i < encs.length; i++) {
      var text; try { text = new TextDecoder(encs[i]).decode(bytes); } catch (e) { continue; }
      var p = SS.parseStatement(text, core);
      if (p && p.transactions.length) return Promise.resolve({ transactions: p.transactions });
      if (i === 0 && text.indexOf('\ufffd') === -1) break;     // valid UTF-8 and still nothing: other encodings won't help
    }
    return Promise.resolve({ error: 'unreadable' });
  }

  var IMPORT_ERR = {
    unreadable: "Couldn't find payments or an invoice in this file. Try the statement as CSV, Excel or PDF from your internet bank, or the invoice as a PDF",
    pdf_locked: 'This PDF has a password. Save it without one and try again',
    pdf_scan: "This PDF is a scan, so there is no text to read. Download the statement or the invoice as a PDF with text, not a photo or scan"
  };

  $('import-file').addEventListener('change', function () {
    var file = this.files && this.files[0]; if (!file) return;
    if (/^image\//.test(file.type)) { toast("Photos can't be read yet. Upload the PDF of the invoice or the statement file"); return; }
    if (/^(video|audio)\//.test(file.type)) { toast("That's not a statement or an invoice"); return; }
    if (file.size > 20 * 1024 * 1024) { toast('This file is too big for a statement'); return; }
    toast('Reading the file…');
    file.arrayBuffer().then(readStatement).then(function (r) {
      // An invoice uploaded here instead of on the Invoices tab: recognise it and offer to add it there.
      // Line items on an invoice can look like a few transactions, so only a long list counts as a statement.
      if (r.lines && (!r.transactions || r.transactions.length < 10) && window.SummaInvoice && SummaInvoice.looksLike(r.lines)) {
        $('toast').classList.remove('show');
        showFoundInvoice(SummaInvoice.parse(r.lines), file);
        return;
      }
      if (r.error) { toast(IMPORT_ERR[r.error]); return; }
      found = SS.findRegular(r.transactions, state.items, L.todayISO(), L.addMonths, window.Statement);
      $('toast').classList.remove('show');
      renderImport(r.transactions.length);
      showDialog('sheet-import');
    }, function () { toast("Couldn't open this file"); });
  });

  function renderImport(txCount) {
    var list = $('import-list'); list.textContent = '';
    $('import-sheet-h').textContent = found.length ? 'Found ' + plural(found.length, 'regular payment', 'regular payments') : 'Nothing regular found';
    $('import-lead').textContent = found.length
      ? 'Untick what you don\'t want. Check the dates, they are a guess from the statement.'
      : (txCount ? 'A statement for at least 3 months works best.' : 'No payments in this file. Is it the right statement?');
    $('import-add').hidden = !found.length;
    found.forEach(function (f, i) {
      var li = el('li', 'import-row');
      var cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = true; cb.id = 'imp-' + i; cb.dataset.i = i;
      var lab = el('label', 'import-main'); lab.htmlFor = cb.id;
      var top = el('span', 'import-top');
      top.appendChild(el('span', 'import-name', f.name));
      top.appendChild(el('span', 'import-amt', eur.format(f.amount)));
      lab.appendChild(top);
      var d = f.nextDate, when = (+d.slice(8, 10)) + ' ' + MONTHS_S[+d.slice(5, 7) - 1];
      lab.appendChild(el('span', 'import-meta', (f.type === 'loan' ? 'Loan' : f.period === 'year' ? 'Yearly' : 'Monthly') +
        ', next ' + when + (f.auto ? ', paid automatically' : '')));
      li.appendChild(cb); li.appendChild(lab);
      if (f.type === 'loan') {
        var wrap = el('div', 'import-count');
        var l2 = el('label', '', 'Payments left'); l2.htmlFor = 'imp-n-' + i;
        var n = document.createElement('input'); n.type = 'number'; n.inputMode = 'numeric'; n.min = '1'; n.id = 'imp-n-' + i; n.placeholder = 'e.g. 6';
        wrap.appendChild(l2); wrap.appendChild(n); wrap.appendChild(el('p', 'err', ''));
        li.appendChild(wrap);
      }
      list.appendChild(li);
    });
  }

  function addImported() {
    var today = L.todayISO(), add = [], bad = false;
    found.forEach(function (f, i) {
      if (!$('imp-' + i).checked) return;
      var res;
      if (f.type === 'loan') {
        var n = $('imp-n-' + i), err = n.parentNode.querySelector('.err');
        res = L.validateLoan({ name: f.name, amount: String(f.amount), firstDate: f.nextDate, mode: 'count', count: n.value, auto: f.auto }, today);
        err.textContent = res.ok ? '' : 'How many payments are left?';
        if (!res.ok) { bad = true; return; }
      } else {
        res = L.validateSubscription({ name: f.name, amount: String(f.amount), period: f.period, nextDate: f.nextDate, auto: f.auto }, today);
        if (!res.ok) return;
      }
      res.value.id = newId(); add.push(res.value);
    });
    if (bad) return;
    if (!add.length) { hideDialog('sheet-import'); return; }
    if (!commit(function () { state.items = state.items.concat(add); })) return;
    setTip('imported', true);
    hideDialog('sheet-import');
    happyUntil = Date.now() + 3500;
    renderAll(); setTimeout(renderAll, 3600);
    track('once', 'imported');
    toast('Added ' + plural(add.length, 'payment', 'payments'));
  }

  // ---- Waitlist: an email when accounts with sync are ready --------------------------
  // On this phone: { email, device }. device is a random id made when joining; only this phone can remove its entry.
  var WL_KEY = 'summa.wl';
  function wlGet() {
    var raw = ''; try { raw = localStorage.getItem(WL_KEY) || ''; } catch (e) {}
    if (!raw) return null;
    try { var v = JSON.parse(raw); if (v && v.email) return v; } catch (e) {}
    return { email: raw, device: '' };                       // saved by an early test build: no device id
  }
  function wlSaved() { var v = wlGet(); return v ? v.email : ''; }
  function newDeviceId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var a = new Uint8Array(16); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  }
  function wlDone(email, name) {
    $('wl-done-text').textContent = (name ? 'Thanks, ' + name + '! ' : 'Thanks! ') + "We'll write to " + email + ' when your account is ready. Changed your mind? Turn it off in Settings.';
    $('wl-form').hidden = true; $('wl-done').hidden = false;
  }
  function wlPaintLink() {
    var saved = wlSaved();
    $('wl-link').textContent = saved ? "You're on the list" : 'Get notified';
    $('wl-settings').hidden = !saved;
    if (saved) $('wl-settings-p').textContent = "We'll email " + saved + ' once, when accounts with sync are ready.';
  }
  function wlRemove() {
    var saved = wlGet(); if (!saved) return;
    var done = function () {
      try { localStorage.removeItem(WL_KEY); } catch (er) {}
      wlPaintLink();
      toast("Done. We won't email you about sync");
    };
    if (!saved.device) { done(); return; }                    // early test entry: nothing this phone can remove
    var cfg = window.SUMMA_SERVER || {};
    $('wl-remove').disabled = true; $('wl-remove').textContent = 'Removing…';
    fetch(cfg.url + '/functions/v1/' + (cfg.waitlistFn || 'waitlist'), {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.key }, body: JSON.stringify({ email: saved.email, device: saved.device, remove: true })
    }).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      done();
    }).catch(function () { toast("Couldn't remove it. Check your connection and try again"); })
      .then(function () { $('wl-remove').disabled = false; $('wl-remove').textContent = "Don't notify me about sync"; });
  }
  function openWaitlist() {
    var saved = wlSaved();
    $('wl-err').textContent = ''; $('wl-email').removeAttribute('aria-invalid');
    if (saved) wlDone(saved, '');
    else { $('wl-form').hidden = false; $('wl-done').hidden = true; }
    showDialog('sheet-waitlist');
    if (!saved) setTimeout(function () { $('wl-email').focus(); }, 60);
  }
  $('wl-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var email = $('wl-email').value.trim(), name = $('wl-name').value.trim().slice(0, 60);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      $('wl-err').textContent = 'Check the email, it looks incomplete';
      $('wl-email').setAttribute('aria-invalid', 'true'); $('wl-email').focus();
      return;
    }
    $('wl-err').textContent = ''; $('wl-email').removeAttribute('aria-invalid');
    var cfg = window.SUMMA_SERVER || {}, device = newDeviceId();
    $('wl-send').disabled = true; $('wl-send').textContent = 'Sending…';
    fetch(cfg.url + '/functions/v1/' + (cfg.waitlistFn || 'waitlist'), {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.key }, body: JSON.stringify({ email: email, name: name, device: device })
    }).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      try { localStorage.setItem(WL_KEY, JSON.stringify({ email: email.toLowerCase(), device: device })); } catch (er) {}
      track('once', 'waitlist-joined');
      wlPaintLink(); wlDone(email.toLowerCase(), name);
    }).catch(function () {
      $('wl-err').textContent = "Couldn't send. Check your connection and try again";
    }).then(function () { $('wl-send').disabled = false; $('wl-send').textContent = 'Notify me'; });
  });
  wlPaintLink();

  // ---- Name suggestions: popular services, so people don't have to type ----------------
  // Names only: prices differ from person to person, so the amount stays for them to fill in.
  var SUGGEST = {
    'f-name': ['Netflix', 'Spotify', 'YouTube Premium', 'Apple One', 'iCloud+', 'Google One', 'ChatGPT Plus', 'Disney+', 'HBO Max', 'Amazon Prime', 'Go3', 'Storytel', 'Telia', 'Elisa', 'Tele2', 'MyFitness'],
    'l-name': ['ESTO', 'Inbank', 'Klarna', 'LHV', 'Swedbank', 'SEB', 'Bigbank', 'Coop Pank', 'Luminor', 'Car loan', 'Home loan'],
    'i-name': ['Elisa', 'Telia', 'Tele2', 'Eesti Energia', 'Elektrum', 'Tallinna Vesi', 'Utilitas', 'Apartment association', 'Dentist']
  };
  function suggestPaint(id) {
    var box = $('sg-' + id), input = $(id);
    var q = input.value.trim().toLowerCase();
    if (open && open.id) { box.hidden = true; return; }       // editing: the name is already there
    var list = SUGGEST[id], picks;
    if (!q) picks = list.slice(0, 6);
    else {
      var starts = list.filter(function (n) { return n.toLowerCase().indexOf(q) === 0; });
      var has = list.filter(function (n) { var l = n.toLowerCase(); return l.indexOf(q) > 0 || l.split(' ').some(function (w, i) { return i && w.indexOf(q) === 0; }); });
      picks = starts.concat(has.filter(function (n) { return starts.indexOf(n) < 0; })).filter(function (n) { return n.toLowerCase() !== q; }).slice(0, 6);
    }
    box.textContent = '';
    picks.forEach(function (n) { var b = el('button', '', n); b.type = 'button'; b.dataset.suggest = n; box.appendChild(b); });
    box.hidden = !picks.length;
  }
  Object.keys(SUGGEST).forEach(function (id) {
    $(id).addEventListener('input', function () { suggestPaint(id); });
    $('sg-' + id).addEventListener('click', function (e) {
      var b = e.target.closest('[data-suggest]'); if (!b) return;
      var input = $(id);
      input.value = b.dataset.suggest; input.dispatchEvent(new Event('input', { bubbles: true }));
      $('sg-' + id).hidden = true;
      var next = input.form && input.form.querySelector('input[inputmode="decimal"], .money input');
      if (next) next.focus();
    });
  });

  // ---- Invoice files: fill the form from a PDF, keep the PDF on this phone -------------

  var MAX_INV_FILE = 5 * 1024 * 1024;
  // pending: a file chosen in the open invoice sheet, not saved yet. remove: the saved file is to be removed.
  var inv = { pending: null, remove: false, filled: [], item: null };
  var foundInv = null;

  function kb(n) { return n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1).replace('.0', '') + ' MB'; }
  function fileMetaText(m) { return 'PDF, ' + kb(m.size) + ', added ' + shortDate(m.added); }
  function fileRecord(file, buf) {
    var blob = new Blob([buf], { type: 'application/pdf' });
    return { blob: blob, meta: { name: file.name || 'invoice.pdf', size: file.size || blob.size, added: L.todayISO() } };
  }

  function invSetup(item) {
    inv = { pending: null, remove: false, filled: [], item: item || null };
    ['i-name', 'i-date'].forEach(function (id) { $(id).classList.remove('filled'); });
    $('i-amount').parentNode.classList.remove('filled');
    invRender();
  }

  function invRender() {
    var editing = !!inv.item;
    var saved = inv.item && inv.item.file && !inv.remove ? inv.item.file : null;
    var shown = inv.pending ? inv.pending.meta : saved;
    $('inv-upload').hidden = $('inv-or').hidden = editing || !!inv.pending;
    $('inv-chip').hidden = editing || !inv.pending;
    $('inv-att').hidden = !editing;
    $('att-card').hidden = $('att-links').hidden = !shown;
    $('att-add').hidden = !!shown;
    if (shown) { $('att-name').textContent = shown.name; $('att-meta').textContent = fileMetaText(shown); }
  }

  function markFilled(id) { var e = $(id); (id === 'i-amount' ? e.parentNode : e).classList.add('filled'); inv.filled.push(id); }

  /** Put what we read from the invoice into the form (only into the new-invoice form). */
  function invFill(p) {
    if (p.name) { $('i-name').value = p.name; markFilled('i-name'); $('sg-i-name').hidden = true; }
    if (p.amount) { $('i-amount').value = p.amount.toFixed(2).replace('.', ','); markFilled('i-amount'); }
    if (p.dueDate) { $('i-date').value = p.dueDate; markFilled('i-date'); }
  }

  $('inv-file-input').addEventListener('change', function () {
    var file = this.files && this.files[0]; if (!file || !open || open.type !== 'invoice') return;
    if (file.size > MAX_INV_FILE) { toast('This file is too big. Up to 5 MB'); return; }
    file.arrayBuffer().then(function (buf) {
      if (window.Statement.sniff(new Uint8Array(buf)) !== 'pdf') { toast('Choose a PDF file of the invoice'); return; }
      inv.pending = fileRecord(file, buf); inv.remove = false;
      if (inv.item) { invRender(); return; }          // editing: just attach
      $('inv-chip-name').textContent = inv.pending.meta.name;
      $('inv-chip-sub').textContent = 'Reading the invoice…';
      invRender();
      return window.PdfImport.read(buf.slice(0)).then(function (r) {
        var p = r.lines ? SummaInvoice.parse(r.lines) : { name: null, amount: null, dueDate: null };
        var any = p.name || p.amount || p.dueDate;
        if (any) invFill(p);
        $('inv-chip-sub').textContent = any ? 'We filled in the fields, check them before adding'
          : "We couldn't read the details, please fill them in. The file stays attached";
      });
    }).catch(function () { toast("Couldn't open this file"); });
  });

  function invRemoveFile() {
    if (inv.pending) {
      inv.pending = null;
      if (!inv.item) {                                  // new invoice: clear what the file filled in
        inv.filled.forEach(function (id) { $(id).value = id === 'i-date' ? L.addDays(L.todayISO(), 14) : ''; });
        invSetup(null);
        return;
      }
    } else if (inv.item && inv.item.file) inv.remove = true;
    invRender();
  }

  function openBlob(blob) {
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.target = '_blank'; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }

  function invOpen() {
    if (inv.pending) { openBlob(inv.pending.blob); return; }
    if (!inv.item || !window.SummaFiles) return;
    SummaFiles.get(inv.item.id).then(function (rec) {
      if (rec && rec.blob) openBlob(rec.blob); else toast('This file is no longer on this phone');
    }, function () { toast("Couldn't open the file"); });
  }

  /** After saving a payment: store its file, or delete the removed one. On failure the payment forgets the file. */
  function saveInvoiceFile(id, rec) {
    if (!window.SummaFiles) return;
    var job = rec ? SummaFiles.put(id, { blob: rec.blob, name: rec.meta.name, size: rec.meta.size, added: rec.meta.added }) : SummaFiles.del(id);
    if (rec) SummaFiles.persist();
    job.catch(function () {
      if (!rec) return;
      commit(function () { var it = itemById(id); if (it) delete it.file; });
      renderAll();
      toast("Couldn't keep the file on this phone. The invoice is saved without it");
    });
  }

  // An invoice that came in through "From a file"
  function showFoundInvoice(p, file) {
    foundInv = { p: p, file: file };
    $('if-name').textContent = p.name || 'Not found';
    $('if-amount').textContent = p.amount ? eur.format(p.amount) : 'Not found';
    $('if-date').textContent = p.dueDate ? longDate(p.dueDate) : 'Not found';
    showDialog('sheet-invfound');
  }

  function foundToForm() {
    var f = foundInv; if (!f) return;
    hideDialog('sheet-invfound');
    openSheet('invoice', null);
    return f.file.arrayBuffer().then(function (buf) {
      inv.pending = fileRecord(f.file, buf);
      invFill(f.p);
      $('inv-chip-name').textContent = inv.pending.meta.name;
      $('inv-chip-sub').textContent = 'We filled in the fields, check them before adding';
      invRender();
    });
  }

  function foundAdd() {
    var f = foundInv; if (!f) return;
    var p = f.p, res = L.validateInvoice({ name: p.name || '', amount: p.amount ? String(p.amount) : '', dueDate: p.dueDate || '' }, L.todayISO());
    if (!res.ok) { foundEdit(); return; }                  // something is missing: let the person fill it in
    f.file.arrayBuffer().then(function (buf) {
      var rec = fileRecord(f.file, buf), item = res.value;
      item.id = newId(); item.createdAt = new Date().toISOString(); item.file = rec.meta;
      if (!commit(function () { state.items.push(item); })) return;
      saveInvoiceFile(item.id, rec);
      hideDialog('sheet-invfound'); foundInv = null;
      fbCount(); happyUntil = Date.now() + 3500; renderAll(); setTimeout(renderAll, 3600);
      toast(item.name + ' added to Invoices');
    });
  }
  function foundEdit() { foundToForm(); foundInv = null; }

  // ---- Toast (with optional Undo) and buttons --------------------------------

  var toastTimer = null, toastUndo = null;
  function toast(text, undo, sub) {
    $('toast-text').textContent = text;
    $('toast-sub').textContent = sub || '';
    $('toast-sub').hidden = !sub;
    $('toast').classList.toggle('two', !!sub);
    toastUndo = undo || null;
    $('toast-undo').hidden = !undo;
    var t = $('toast');
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); toastUndo = null; }, undo ? 5000 : 2200);
  }
  $('toast-undo').addEventListener('click', function () {
    var fn = toastUndo;
    toastUndo = null;
    $('toast').classList.remove('show');
    if (fn) fn();
  });

  document.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b || b.id === 'toast-undo') return;
    if (b.id === 'pet' && lastMood === 'sleeping') {   // tap the sleeping pup: it wakes up for a while
      wakeUntil = Date.now() + 8000;
      renderAll();
      if (!reduceMotion) SummaPet.move(b, 'hop');
      clearTimeout(wakeTimer);
      wakeTimer = setTimeout(renderAll, 8100);
    }
    else if (b.id === 'pet') SummaPet.move(b, reduceMotion ? 'tilt' : 'hop');   // tap the pup: it hops
    else if (b.dataset.pay) pay(b.dataset.pay, b.dataset.date);
    else if (b.dataset.unpay) onUndoTap(b);
    else if (b.dataset.add && FORMS[b.dataset.add]) openSheet(b.dataset.add, null);
    else if (b.dataset.add) toast('The ' + b.querySelector('.tile-title').textContent.toLowerCase() + ' form is coming next');
    else if (b.dataset.edit) { var it = itemById(b.dataset.edit); if (it) openSheet(it.type, it); }
    else if (b.dataset.view) {
      if (currentView() === b.dataset.view) window.scrollTo(0, 0);
      else location.hash = b.dataset.view === 'home' ? '' : b.dataset.view;
    }
    else if (b.dataset.tab) toast('This tab is coming next');
    else if (b.dataset.action === 'close') closeSheet();
    else if (b.dataset.action === 'add') {
      // On a tab, add that kind straight away; elsewhere let the user pick.
      var direct = { subs: 'subscription', loans: 'loan', invoices: 'invoice' }[currentView()];
      if (direct) openSheet(direct, null); else openPicker();
    }
    else if (b.dataset.action === 'close-add') closePicker();
    else if (b.dataset.action === 'import') openImport();
    else if (b.dataset.action === 'import-no') { setTip('importNo', true); renderAll(); }
    else if (b.dataset.action === 'close-import') hideDialog('sheet-import');
    else if (b.dataset.action === 'inv-upload') { var fi = $('inv-file-input'); fi.value = ''; fi.click(); }
    else if (b.dataset.action === 'inv-file-remove') invRemoveFile();
    else if (b.dataset.action === 'inv-open') invOpen();
    else if (b.dataset.action === 'close-invfound') hideDialog('sheet-invfound');
    else if (b.dataset.action === 'invfound-add') foundAdd();
    else if (b.dataset.action === 'invfound-edit') foundEdit();
    else if (b.dataset.action === 'import-add') addImported();
    else if (b.dataset.pick) { closePicker(); openSheet(b.dataset.pick, null); }
    else if (b.dataset.action === 'delete') onDelete();
    else if (b.dataset.action === 'tip-pay') { setTip('pay', true); renderAll(); }
    else if (b.dataset.action === 'badge-no') { setTip('badge', true); renderAll(); }
    else if (b.dataset.action === 'badge-yes') {
      setTip('badge', true);
      askPermission().then(function () { toast('Reminders are on'); return registerPush(); })
        .catch(function (e) { if (e && e.message === 'denied') toast('Notifications are off, so no reminders'); })
        .then(function () { renderAll(); });
    }
    else if (b.dataset.action === 'intro-next') {
      var i = introIndex();
      if (i >= introTrack.children.length - 1) { track('once', 'intro-done'); hideIntro(); }
      else introTrack.scrollTo({ left: (i + 1) * introTrack.clientWidth, behavior: reduceMotion ? 'auto' : 'smooth' });
    }
    else if (b.dataset.action === 'intro-done') { track('once', 'intro-skip'); hideIntro(); }
    else if (b.dataset.action === 'intro-again') { location.hash = ''; showIntro(); }
    else if (b.dataset.action === 'feedback') { fbReset(); location.hash = 'feedback'; }
    else if (b.dataset.action === 'feedback-ask') { fbPostpone(); fbReset(); location.hash = 'feedback'; }
    else if (b.dataset.action === 'feedback-later') { fbPostpone(); renderAll(); }
    else if (b.dataset.action === 'feedback-send') fbSend();
    else if (b.dataset.action === 'feedback-shot') $('fb-shot-file').click();
    else if (b.dataset.action === 'feedback-shot-remove') { fbForm.shot = ''; fbShowShot(); fbPaint(); }
    else if (b.dataset.action === 'settings') { location.hash = 'settings'; setTimeout(renderPushDiag, 50); }
    else if (b.dataset.action === 'push-local') pushLocal();
    else if (b.dataset.action === 'push-on') turnOn();
    else if (b.dataset.action === 'sync') openWaitlist();
    else if (b.dataset.action === 'close-waitlist') hideDialog('sheet-waitlist');
    else if (b.dataset.action === 'waitlist-remove') wlRemove();
  });

  // Re-check after midnight or when the app comes back to the foreground.
  // Coming back after a while counts as a new visit: the pup wakes up.
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt > 10 * 60 * 1000) clearedNow = false;
    renderAll();
  });
  window.addEventListener('hashchange', function () { showView(); updateFab(); if (currentView() === 'settings') renderPushDiag(); });

  document.querySelectorAll('.version').forEach(function (v) { v.textContent = 'v' + APP_VERSION; });
  // The round add button joins the tab bar when the Add next to Coming up isn't on screen:
  // scrolled away, or on a tab without it. An empty home has its own add tiles, so no button there.
  var addInView = false;
  function updateFab() {
    // Only Home has the round button, once its "+ Add" has scrolled away. Subscriptions, Loans and
    // Invoices have their own "+ Add" by the heading; the round button is never shown there.
    var v = currentView();
    $('fab').hidden = v === 'home' ? (addInView || !state.items.length) : true;
  }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) { addInView = es[0].isIntersecting; updateFab(); }, { threshold: 0 }).observe($('head-add'));
  }

  mirrorForPush();
  renderAll();
  showView();
  track('start');

  // ---- First-open intro ----------------------------------------------------
  var INTRO_KEY = 'summa.intro';
  var introTrack = $('intro-track');
  function introIndex() { return Math.round(introTrack.scrollLeft / Math.max(1, introTrack.clientWidth)); }
  function introSync() {
    var i = introIndex(), n = introTrack.children.length;
    document.querySelectorAll('.intro-dots span').forEach(function (d, k) { d.classList.toggle('on', k === i); });
    document.querySelector('.intro-next').textContent = i >= n - 1 ? 'Get started' : 'Next';
  }
  function showIntro() {
    $('intro').hidden = false;
    document.body.style.overflow = 'hidden';
    SummaPet.render($('intro-pup'), 'idle');
    introTrack.scrollLeft = 0;
    introSync();
  }
  function hideIntro() {
    $('intro').hidden = true;
    document.body.style.overflow = '';
    try { localStorage.setItem(INTRO_KEY, '1'); } catch (e) { /* private mode: it shows again next time */ }
  }
  introTrack.addEventListener('scroll', introSync, { passive: true });
  function introSeen() { try { return localStorage.getItem(INTRO_KEY) === '1'; } catch (e) { return false; } }
  // Only for someone new: nothing added and nothing paid yet.
  if (!introSeen() && !state.items.length && !state.paid.length) showIntro();

  // Offline support. Skipped where service workers aren't allowed (e.g. the Claude preview).
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    try {
      navigator.serviceWorker.register('sw.js').then(function (reg) {
        // Check for a newer worker each time the app comes back, so push handling stays current.
        document.addEventListener('visibilitychange', function () { if (!document.hidden) reg.update().catch(function () {}); });
      }).catch(function () {});
    } catch (e) { /* not allowed here */ }
  }
})();
