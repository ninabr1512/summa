/*
 * Summa: find regular payments in a bank statement. Runs on the phone; the file never leaves it.
 * Files are turned into rows by the readers from budget-check (bankrows.js for CSV and HTML tables,
 * xlsx.js, xls.js, pdfimport.js); this file adds camt.053 XML, turns rows into transactions
 * and finds the payments that repeat. Pure functions, no DOM: tested in tests.js.
 */
(function (root) {
  'use strict';

  // ---- Rows → transactions (rows come from a CSV, an HTML table, Excel or a PDF) ----

  var SKIP = /algsaldo|lõppsaldo|loppsaldo|käive|kaive|opening balance|closing balance|turnover|начальный (баланс|остаток)|конечный (баланс|остаток)|обороты|sākuma atlikums|beigu atlikums/i;
  function iso(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }

  /** core: bankrows.js (budget-check). Returns transactions, or null when no date and amount columns are found. */
  function fromRows(rows, core) {
    rows = (rows || []).map(function (r) { return r.map(function (v) { return v == null ? '' : String(v); }); });
    var map = core.mapColumns(rows);
    if (!map) return null;
    var out = [];
    for (var i = map.headerRow + 1; i < rows.length; i++) {
      var row = rows[i];
      var get = function (k) { return map[k] !== undefined ? (row[map[k]] || '').trim() : ''; };
      if (map.rowtype !== undefined && get('rowtype') && get('rowtype') !== '20') continue;   // Swedbank: 20 = a transaction
      var payee = get('payee'), desc = get('desc');
      if (SKIP.test(payee + ' ' + desc)) continue;
      var d = core.parseDate(get('date')), amt = core.parseSigned(get('amount'));
      if (map.amount === undefined) {                       // separate money out / money in columns
        var o = core.parseSigned(get('debit')), n = core.parseSigned(get('credit'));
        amt = (o === null && n === null) ? null : (n ? Math.abs(n) : 0) - (o ? Math.abs(o) : 0);
      }
      if (!d || amt === null || amt === 0) continue;
      var dc = get('dc').toLowerCase();
      out.push({ date: iso(d), amount: Math.abs(amt), out: dc ? dc === 'd' : amt < 0, name: payee, details: desc });
    }
    return out;
  }

  function parseNumber(s) {
    s = String(s || '').replace(/\s| /g, '').replace(/[€$]/g, '');
    if (!s) return NaN;
    if (s.indexOf(',') > -1 && s.indexOf('.') > -1) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else s = s.replace(',', '.');
    return parseFloat(s);
  }

  // ---- camt.053 XML ------------------------------------------------------------

  function tag(xml, name) {
    var m = xml.match(new RegExp('<(?:\\w+:)?' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?' + name + '>'));
    return m ? m[1] : '';
  }
  function decodeXML(s) {
    return s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim();
  }
  function parseCamt(xml) {
    var out = [], re = /<(?:\w+:)?Ntry(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?Ntry>/g, m;
    while ((m = re.exec(xml))) {
      var e = m[1];
      var amtM = e.match(/<(?:\w+:)?Amt(?:\s+Ccy="([A-Z]{3})")?[^>]*>([^<]+)</);
      if (!amtM || (amtM[1] && amtM[1] !== 'EUR')) continue;
      var out_ = decodeXML(tag(e, 'CdtDbtInd')) === 'DBIT';
      var raw = decodeXML(tag(tag(e, 'BookgDt'), 'Dt')) || decodeXML(tag(tag(e, 'ValDt'), 'Dt'));
      var date = /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : null;
      var parties = tag(e, 'RltdPties');
      var who = decodeXML(tag(tag(parties, out_ ? 'Cdtr' : 'Dbtr'), 'Nm'));
      var details = decodeXML(tag(e, 'Ustrd')) || decodeXML(tag(e, 'AddtlNtryInf'));
      if (date) out.push({ date: date, amount: Math.abs(parseFloat(amtM[2])), out: out_, name: who, details: details });
    }
    return out;
  }

  /** Text file → {format, transactions}, or null when it isn't a statement we can read. core: bankrows.js. */
  function parseStatement(text, core) {
    text = String(text || '').replace(/^﻿/, '');
    if (/<(\w+:)?BkToCstmrStmt|<(\w+:)?Ntry[\s>]/.test(text)) return { format: 'camt.053', transactions: parseCamt(text) };
    if (/^%PDF/.test(text)) return { format: 'pdf', transactions: [] };
    var table = /<table\b/i.test(text.slice(0, 5000));
    var t = fromRows(table ? core.htmlTableRows(text) : core.parseCSV(text).rows, core);
    return t ? { format: table ? 'html' : 'csv', transactions: t } : null;
  }

  // ---- Finding regular payments --------------------------------------------------

  var LENDERS = /\b(esto|inbank|klarna|bigbank|holm|mokilizingas|iute|credit24|liisi|bondora|monefit|ferratum|lhv\s*j(ä|a)relmaks|j(ä|a)relmaks|liising|leasing|laen|kodulaen|hüpoteek|loan|кредит|лизинг)\b/i;
  var AUTO = /(otsekorraldus|püsimakse|p(ü|u)simakse|direct debit|standing order|recurring|автоплат|регулярн)/i;

  /** A readable payee name from the counterparty or, for card payments, the description. */
  function payeeName(t) {
    var n = t.name && !/^\d+$/.test(t.name) ? t.name.split(' \u00b7 ')[0] : '';   // PDF line mode joins name · description
    if (!n) {
      var q = t.details.match(/'([^']{2,})'/);    // Swedbank card rows: 'NETFLIX.COM' 12.11.26 ...
      n = q ? q[1] : t.details.split(/\s{2,}|\s\d{2}[./]\d{2}/)[0];
    }
    n = n.replace(/\*+/g, ' ').replace(/\b(www\.|\.com|\.ee|\.eu|\.net)\b/gi, ' ').replace(/(^|\s)(as|oü|ou|ltd|ab|gmbh|inc|llc|sia|uab)\.?(?=\s|$)/gi, ' ');
    // Card rows add the place: 'ANTHROPIC CLAUDE SUB 94104 SAN FRANCISCO', 'SPOTIFY P1A2B3C4D5 STOCKHOLM', 'NETFLIX AMSTERDAM NL'
    n = n.replace(/(\S)\s+\d{4,6}(\s.*)?$/, '$1');                        // postal code and the city after it
    n = n.replace(/(\S)\s+(?=[A-Za-z]*\d)[A-Za-z0-9]{6,}(\s.*)?$/, '$1');   // reference codes like P1A2B3C4D5
    n = n.replace(/\s+(US|USA|IE|GB|UK|NL|LU|SE|DE|FI|EE|LV|LT|FR|ES|CY|MT|DK|NO|PL|IT|BE|AT|CH)$/, '');  // country code (in capitals only)
    n = n.replace(/\s+(sub|subs|subscr|subscription)\.?$/i, '');
    n = n.replace(/\s+\d[\d\s/-]*$/, '').replace(/\s+/g, ' ').trim();
    if (!n) return '';
    if (n === n.toUpperCase()) n = n.toLowerCase().replace(/(^|\s|-)(\S)/g, function (m, a, b) { return a + b.toUpperCase(); });
    return n.slice(0, 40);
  }
  var key = function (s) { return s.toLowerCase().replace(/[^a-zа-я0-9õäöü]/g, ''); };

  function median(a) { var s = a.slice().sort(function (x, y) { return x - y; }), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; }
  function days(a, b) { return Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 864e5); }

  /**
   * Outgoing payments to the same payee that repeat monthly (or yearly) for a similar amount.
   * existing: items already in Summa, skipped by name. addMonths: from logic.js.
   * core (bankrows.js, optional): its categories leave out groceries, transport and own transfers.
   * Returns [{name, amount, type, period, nextDate, auto, times, lastDate}].
   */
  // Spending that repeats but isn't a bill: groceries, cafés, transport, moving money between own accounts.
  var NOT_BILLS = { food: 1, transport: 1, ignore: 1, invest: 1 };

  function findRegular(transactions, existing, today, addMonths, core) {
    var groups = {};
    transactions.forEach(function (t) {
      if (!t.out || !(t.amount > 0)) return;
      if (core && core.categorize && NOT_BILLS[core.categorize(t.name + ' ' + t.details)]) return;
      var n = payeeName(t); if (!n) return;
      var k = key(n); if (!k) return;
      (groups[k] = groups[k] || { name: n, list: [] }).list.push(t);
    });
    var have = {};
    (existing || []).forEach(function (it) { have[key(it.name || '')] = true; });

    var found = [];
    Object.keys(groups).forEach(function (k) {
      if (have[k]) return;
      var g = groups[k], list = g.list.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      // One payment per month at most: keep the largest when a payee shows up twice in a month.
      var byMonth = {};
      list.forEach(function (t) { var m = t.date.slice(0, 7); if (!byMonth[m] || t.amount > byMonth[m].amount) byMonth[m] = t; });
      list = Object.keys(byMonth).sort().map(function (m) { return byMonth[m]; });
      if (list.length < 2) return;
      var gaps = [];
      for (var i = 1; i < list.length; i++) gaps.push(days(list[i - 1].date, list[i].date));
      var gap = median(gaps), period = gap >= 25 && gap <= 35 ? 'month' : gap >= 350 && gap <= 380 ? 'year' : null;
      if (!period) return;
      var amounts = list.map(function (t) { return t.amount; }), mid = median(amounts);
      var steady = amounts.filter(function (a) { return Math.abs(a - mid) <= Math.max(1, mid * 0.15); }).length;
      if (steady < Math.max(2, Math.ceil(list.length * 0.7))) return;      // amounts jump around: shopping, not a bill
      var last = list[list.length - 1];
      var next = addMonths(last.date, period === 'year' ? 12 : 1), step = 1;
      while (next < today && step < 60) { step++; next = addMonths(last.date, (period === 'year' ? 12 : 1) * step); }
      var text = g.name + ' ' + list.map(function (t) { return t.details; }).join(' ');
      var loan = LENDERS.test(text);
      // Card payments (no counterparty account, merchant in the description) and direct debits run by themselves;
      // a plain transfer, like paying an e-invoice by hand, doesn't.
      var card = list.some(function (t) { return !t.name || /'[^']{2,}'/.test(t.details); });
      found.push({
        name: g.name, amount: Math.round(last.amount * 100) / 100, type: loan ? 'loan' : 'subscription',
        period: period, nextDate: next, auto: AUTO.test(text) || (!loan && card), times: list.length, lastDate: last.date
      });
    });
    return found.sort(function (a, b) { return a.nextDate < b.nextDate ? -1 : a.nextDate > b.nextDate ? 1 : 0; });
  }

  var api = { parseStatement: parseStatement, fromRows: fromRows, findRegular: findRegular, payeeName: payeeName, parseNumber: parseNumber };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SummaStatement = api;
})(this);
