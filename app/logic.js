/*
 * Summa: calculation logic.
 * Pure functions only: no DOM, no storage, no network. Tested in tests.js.
 * Dates are plain 'YYYY-MM-DD' strings in the user's local calendar,
 * so time zones and daylight saving never shift a payment by a day.
 *
 * Model
 *   item:    a subscription, a loan or a one-off invoice the user added (when and how much they pay).
 *   payment: one occurrence of an item on a date ("Inbank, 25 Dec").
 *   paid:    records of payments that are done: { itemId, dueDate, paidAt, auto, name, type, amount }.
 *            A payment is open until there's a record for it.
 *   auto:    items paid automatically (direct debit) get a record by themselves on the due date;
 *            the others wait for the user to tap Pay and become overdue after the due date.
 */
(function (root) {
  'use strict';

  /**
   * Parse a typed amount. Accepts "9,99", "9.99", "1 000,50", "1.000,50", "€12".
   * Returns { value: number|null, error: null|'empty'|'not_a_number'|'negative'|'zero'|'too_large' }.
   */
  function parseAmount(raw) {
    var s = raw == null ? '' : String(raw).trim();
    if (s === '') return { value: null, error: 'empty' };
    s = s.replace(/[\s  ']/g, '').replace(/€/g, '');
    if (s.charAt(0) === '-') return { value: null, error: 'negative' };
    if (!/^[0-9.,]+$/.test(s)) return { value: null, error: 'not_a_number' };

    var lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.');
    if (lastComma > -1 && lastDot > -1) {
      var dec = lastComma > lastDot ? ',' : '.';
      var thou = dec === ',' ? '.' : ',';
      s = s.split(thou).join('').replace(dec, '.');
    } else if (lastComma > -1) {
      if (s.split(',').length > 2) return { value: null, error: 'not_a_number' };
      s = s.replace(',', '.');
    } else if (s.split('.').length > 2) {
      return { value: null, error: 'not_a_number' };
    }

    var n = Number(s);
    if (!isFinite(n)) return { value: null, error: 'not_a_number' };
    if (n === 0) return { value: null, error: 'zero' };
    if (n > 1e6) return { value: null, error: 'too_large' };
    return { value: Math.round(n * 100) / 100, error: null };
  }

  // ---- Dates -------------------------------------------------------------

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function toISO(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }   // m is 1..12
  function parts(iso) { var p = iso.split('-'); return { y: +p[0], m: +p[1], d: +p[2] }; }
  function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }

  function isValidISO(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return false;
    var p = parts(iso);
    return p.m >= 1 && p.m <= 12 && p.d >= 1 && p.d <= daysInMonth(p.y, p.m);
  }

  /** Today in the user's local calendar. */
  function todayISO(now) {
    var t = now || new Date();
    return toISO(t.getFullYear(), t.getMonth() + 1, t.getDate());
  }

  function addDays(iso, n) {
    var p = parts(iso);
    var t = new Date(Date.UTC(p.y, p.m - 1, p.d + n));
    return toISO(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  }

  function diffDays(a, b) {   // b - a, in whole days
    var pa = parts(a), pb = parts(b);
    return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 864e5);
  }

  /**
   * Move `iso` forward by `months`, keeping the original day where possible.
   * The 31st becomes the last day of shorter months (31 Jan -> 28 Feb -> 31 Mar),
   * because we always count from the anchor date, not from the previous result.
   */
  function addMonths(iso, months) {
    var p = parts(iso);
    var total = (p.m - 1) + months;
    var y = p.y + Math.floor(total / 12), m = ((total % 12) + 12) % 12 + 1;
    return toISO(y, m, Math.min(p.d, daysInMonth(y, m)));
  }

  function monthBounds(iso) {
    var p = parts(iso);
    return { from: toISO(p.y, p.m, 1), to: toISO(p.y, p.m, daysInMonth(p.y, p.m)) };
  }

  // ---- Items and their payment dates --------------------------------------

  /** Loans: payment `k` counted from the first one, always on the same day of the month. */
  function loanDate(firstDate, day, k) {
    var p = parts(addMonths(toISO(parts(firstDate).y, parts(firstDate).m, 1), k));
    return toISO(p.y, p.m, Math.min(day, daysInMonth(p.y, p.m)));
  }

  /** Date of the n-th payment from the first one (n = 1 is the first). */
  function lastLoanDate(firstDate, n) { return loanDate(firstDate, parts(firstDate).d, n - 1); }

  /** The first payment date the user gave us. Nothing before it is ever generated. */
  function startOf(item) {
    return item.type === 'loan' ? item.firstDate : item.type === 'invoice' ? item.dueDate : item.nextDate;
  }

  /** Paid automatically? Old saved items have no flag: subscriptions yes, loans no. */
  function isAuto(item) {
    if (item.type === 'invoice') return false;   // an invoice is always paid by hand
    return item.auto == null ? item.type === 'subscription' : !!item.auto;
  }

  /**
   * All payment dates of one item between `from` and `to` (inclusive).
   * Subscription: { type:'subscription', amount, period:'month'|'year', nextDate }.
   * Loan: { type:'loan', amount, day, firstDate, lastDate }: monthly on `day`, first to last inclusive.
   */
  function occurrences(item, from, to) {
    var out = [];
    if (item.type === 'loan') {
      var end = item.lastDate < to ? item.lastDate : to;
      for (var j = 0; j < 1200; j++) {
        var ld = loanDate(item.firstDate, item.day, j);
        if (ld > end) break;
        if (ld >= from) out.push({ date: ld, amount: item.amount, item: item });
      }
    } else if (item.type === 'invoice') {
      // One payment only.
      if (item.dueDate >= from && item.dueDate <= to) out.push({ date: item.dueDate, amount: item.amount, item: item });
    } else if (item.type === 'subscription') {
      var step = item.period === 'year' ? 12 : 1;
      for (var k = 0; k < 600; k++) {
        var d = addMonths(item.nextDate, k * step);
        if (d > to) break;
        if (d >= from) out.push({ date: d, amount: item.amount, item: item });
      }
    }
    return out;
  }

  // ---- Paid or open --------------------------------------------------------

  function key(itemId, date) { return itemId + '|' + date; }

  function paidKeys(paid) {
    var s = {};
    (paid || []).forEach(function (r) { s[key(r.itemId, r.dueDate)] = true; });
    return s;
  }

  /** Payments of `items` between from and to that have no paid record. */
  function openPayments(items, paid, from, to) {
    var done = paidKeys(paid), list = [];
    items.forEach(function (it) {
      var f = from < startOf(it) ? startOf(it) : from;
      occurrences(it, f, to).forEach(function (o) { if (!done[key(it.id, o.date)]) list.push(o); });
    });
    return list.sort(byDateThenName);
  }

  function byDateThenName(a, b) {
    return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.item.name || '').localeCompare(b.item.name || '');
  }

  function record(o, paidAt, auto) {
    return { itemId: o.item.id, type: o.item.type, name: o.item.name, amount: o.amount,
             dueDate: o.date, paidAt: paidAt, auto: !!auto };
  }

  /**
   * Automatic payments that have come due and have no record yet.
   * They count as paid on their due date. Returns new records to add.
   */
  function settleAuto(items, paid, today) {
    var auto = items.filter(isAuto);
    return openPayments(auto, paid, '0000-01-01', today).map(function (o) { return record(o, o.date, true); });
  }

  /** Record for the user tapping Pay on one payment. */
  function payRecord(item, dueDate, today) {
    return record({ item: item, date: dueDate, amount: item.amount }, today, false);
  }

  /** Manual payments whose date has passed and that aren't paid. Oldest first, with days late. */
  function overdue(items, paid, today) {
    var manual = items.filter(function (it) { return !isAuto(it); });
    return openPayments(manual, paid, '0000-01-01', addDays(today, -1)).map(function (o) {
      o.daysLate = diffDays(o.date, today);
      return o;
    });
  }

  // ---- Summaries -----------------------------------------------------------

  function sum(list) {
    return Math.round(list.reduce(function (s, o) { return s + o.amount; }, 0) * 100) / 100;
  }

  /** What's still open from today to the end of this month (overdue is shown separately). */
  function monthSummary(items, today, paid) {
    var list = openPayments(items, paid, today, monthBounds(today).to);
    return { total: sum(list), count: list.length };
  }

  /**
   * Open payments for the next `days` days, sorted by date,
   * each tagged with a group: today, tomorrow, week (2-7 days), later.
   */
  function upcoming(items, today, days, paid) {
    var list = openPayments(items, paid, today, addDays(today, days == null ? 30 : days));
    list.forEach(function (o) {
      var n = diffDays(today, o.date);
      o.inDays = n;
      o.group = n === 0 ? 'today' : n === 1 ? 'tomorrow' : n <= 7 ? 'week' : 'later';
    });
    return list;
  }

  /** The next open payment of an item: the oldest unpaid one (may be overdue), else from today. */
  function nextDue(item, today, paid) {
    var from = isAuto(item) ? today : '0000-01-01';
    var far = addMonths(today, 1200);
    var o = openPayments([item], paid, from, far);
    return o.length ? o[0].date : null;
  }

  /** Loan payments still to make: everything unpaid from the first to the last one. */
  function paymentsLeft(item, today, paid) {
    if (item.type !== 'loan') return null;
    return openPayments([item], paid, isAuto(item) ? today : '0000-01-01', item.lastDate).length;
  }

  function leftToPay(item, today, paid) {
    return Math.round(item.amount * paymentsLeft(item, today, paid) * 100) / 100;
  }

  /** Monthly payment of loans that still have something to pay. */
  function monthlyLoans(items, today, paid) {
    var t = 0;
    items.forEach(function (it) { if (it.type === 'loan' && paymentsLeft(it, today, paid) > 0) t += it.amount; });
    return Math.round(t * 100) / 100;
  }

  /** What subscriptions cost per month on average: yearly ones count as 1/12. */
  function monthlyCost(items) {
    var t = 0;
    items.forEach(function (it) {
      if (it.type === 'subscription') t += it.period === 'year' ? it.amount / 12 : it.amount;
    });
    return Math.round(t * 100) / 100;
  }

  /** Paid records grouped by the month they were paid in, newest first. */
  function historyByMonth(paid) {
    var groups = {}, order = [];
    paid.slice().sort(function (a, b) {
      return a.paidAt < b.paidAt ? 1 : a.paidAt > b.paidAt ? -1 : (a.dueDate < b.dueDate ? 1 : -1);
    }).forEach(function (r) {
      var m = r.paidAt.slice(0, 7);
      if (!groups[m]) { groups[m] = []; order.push(m); }
      groups[m].push(r);
    });
    return order.map(function (m) { return { month: m, total: sum(groups[m]), records: groups[m] }; });
  }

  /** Nothing overdue and nothing due in the next 7 days. */
  function allClear(items, today, paid) {
    return !overdue(items, paid, today).length && !upcoming(items, today, 7, paid).length;
  }

  /**
   * Which mood the pup is in. First match wins (see summa-design.md).
   * justActed: the user has just added a payment or marked one paid.
   * clearedNow: in this visit the user paid and that left nothing to do. Only then the pup naps:
   * when the app opens it's always awake.
   */
  function petState(items, today, justActed, paid, clearedNow) {
    if (!items.length) return 'hello';
    if (overdue(items, paid, today).length) return 'worried';
    if (justActed) return 'happy';
    if (clearedNow && allClear(items, today, paid)) return 'sleeping';
    return 'idle';
  }

  // ---- Forms -------------------------------------------------------------

  function checkName(input, errors) {
    var name = (input.name || '').trim();
    if (!name) errors.name = 'empty';
    else if (name.length > 40) errors.name = 'too_long';
    return name;
  }

  /** A payment date may be up to a year back (to log something overdue) and a year ahead. */
  function checkDate(date, today, errors, field) {
    if (!date) errors[field] = 'empty';
    else if (!isValidISO(date)) errors[field] = 'invalid';
    else if (diffDays(date, today) > 366) errors[field] = 'too_old';
    else if (diffDays(today, date) > 366) errors[field] = 'too_far';
  }

  /** Check a subscription form. Returns { ok, errors: {field: code}, value }. */
  function validateSubscription(input, today) {
    var errors = {};
    var name = checkName(input, errors);
    var a = parseAmount(input.amount);
    if (a.error) errors.amount = a.error;
    var period = input.period === 'year' ? 'year' : input.period === 'month' ? 'month' : null;
    if (!period) errors.period = 'empty';
    checkDate(input.nextDate || '', today, errors, 'nextDate');

    var ok = Object.keys(errors).length === 0;
    return {
      ok: ok, errors: errors,
      value: ok ? { type: 'subscription', name: name, amount: a.value, period: period,
                    nextDate: input.nextDate, auto: input.auto !== false } : null
    };
  }

  /**
   * Check a loan form.
   * input: { name, amount, firstDate, mode: 'count'|'date', count, endDate, auto }.
   * firstDate is the first payment that isn't paid yet; it may be in the past (overdue).
   * The payment day of the month is taken from it.
   */
  function validateLoan(input, today) {
    var errors = {};
    var name = checkName(input, errors);
    var a = parseAmount(input.amount);
    if (a.error) errors.amount = a.error;
    var first = input.firstDate || '';
    checkDate(first, today, errors, 'firstDate');

    var mode = input.mode === 'date' ? 'date' : 'count';
    var last = null, day = errors.firstDate ? null : parts(first).d;
    if (mode === 'count') {
      var cRaw = String(input.count == null ? '' : input.count).trim();
      var n = Number(cRaw);
      if (cRaw === '') errors.count = 'empty';
      else if (!/^\d+$/.test(cRaw) || n < 1) errors.count = 'range';
      else if (n > 600) errors.count = 'too_many';
      else if (day) last = lastLoanDate(first, n);
    } else {
      var end = input.endDate || '';
      if (!end) errors.endDate = 'empty';
      else if (!isValidISO(end)) errors.endDate = 'invalid';
      else if (diffDays(today, end) > 366 * 50) errors.endDate = 'too_far';
      else if (day && end < first) errors.endDate = 'before_first';
      else if (day) {
        // The last payment is the last payment day on or before the end date.
        var k = 0;
        while (loanDate(first, day, k + 1) <= end) k++;
        last = loanDate(first, day, k);
      }
    }

    var ok = Object.keys(errors).length === 0;
    return {
      ok: ok, errors: errors,
      value: ok ? { type: 'loan', name: name, amount: a.value, day: day, mode: mode,
                    firstDate: first, lastDate: last, auto: !!input.auto } : null
    };
  }

  /** Check an invoice form: { name, amount, dueDate }. The due date may have passed (overdue). */
  function validateInvoice(input, today) {
    var errors = {};
    var name = checkName(input, errors);
    var a = parseAmount(input.amount);
    if (a.error) errors.amount = a.error;
    checkDate(input.dueDate || '', today, errors, 'dueDate');
    var ok = Object.keys(errors).length === 0;
    return {
      ok: ok, errors: errors,
      value: ok ? { type: 'invoice', name: name, amount: a.value, dueDate: input.dueDate } : null
    };
  }

  // ---- Notification text -----------------------------------------------------
  // Built on the phone from the user's own data, so a push from a server never carries names or sums.

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function eur(n) { return '\u20ac' + (Math.round(n * 100) / 100).toFixed(2); }
  function shortDay(iso) { var p = parts(iso); return p.d + ' ' + MONTHS[p.m - 1]; }
  /** Long names cut at a word with an ellipsis, so the end of a sentence ("is overdue") still fits on one line. */
  function shortName(name, max) {
    var n = String(name || '').replace(/\s+/g, ' ').trim();
    max = max || 16;
    if (n.length <= max) return n;
    var cut = n.slice(0, max), sp = n.slice(0, max + 1).lastIndexOf(' ');
    return (sp >= 4 ? cut.slice(0, sp) : cut.slice(0, max - 1)).replace(/[\s,.\-–]+$/, '') + '\u2026';
  }

  function names(list) {
    var n = list.map(function (o) { return shortName(o.item.name); });
    if (n.length > 3) return n.slice(0, 2).join(', ') + ' and ' + (n.length - 2) + ' more';
    return n.length > 1 ? n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1] : n[0];
  }

  /** {title, body}: overdue first, then manual payments due today, otherwise a plain test line. */
  function notificationText(items, paid, today) {
    // iOS glues "from <app name>" to the title, so the title stays short and the details go to the body.
    var late = overdue(items, paid, today);
    if (late.length === 1) {
      return { kind: 'overdue', title: '\ud83d\ude1f Payment overdue',
               body: shortName(late[0].item.name, 30) + ': ' + eur(late[0].amount) + ', overdue since ' + shortDay(late[0].date) };
    }
    if (late.length > 1) {
      return { kind: 'overdue', title: '\ud83d\ude1f ' + late.length + ' payments overdue', body: names(late) + ', ' + eur(sum(late)) + ' in total' };
    }
    var due = openPayments(items.filter(function (it) { return !isAuto(it); }), paid, today, today);
    if (due.length === 1) {
      return { kind: 'today', title: '\u23f0 Payment due today', body: shortName(due[0].item.name, 30) + ': ' + eur(due[0].amount) + ' due today' };
    }
    if (due.length > 1) {
      return { kind: 'today', title: '\u23f0 ' + due.length + ' payments due today', body: names(due) + ', ' + eur(sum(due)) + ' in total' };
    }
    return { kind: 'test', title: '\ud83e\uddea Test', body: 'Nothing is due or late today' };
  }

  var api = {
    notificationText: notificationText, shortName: shortName,
    parseAmount: parseAmount, isValidISO: isValidISO, todayISO: todayISO,
    addDays: addDays, diffDays: diffDays, addMonths: addMonths, monthBounds: monthBounds,
    lastLoanDate: lastLoanDate, startOf: startOf, isAuto: isAuto, occurrences: occurrences,
    openPayments: openPayments, settleAuto: settleAuto, payRecord: payRecord, overdue: overdue,
    monthSummary: monthSummary, upcoming: upcoming, nextDue: nextDue,
    paymentsLeft: paymentsLeft, leftToPay: leftToPay, monthlyLoans: monthlyLoans, monthlyCost: monthlyCost,
    historyByMonth: historyByMonth, allClear: allClear, petState: petState,
    validateSubscription: validateSubscription, validateLoan: validateLoan, validateInvoice: validateInvoice
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SummaLogic = api;
})(this);
