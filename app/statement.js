/*
 * Summa: find regular payments in a bank statement. Runs on the phone; the file never leaves it.
 * Reads CSV exports of Estonian banks (Swedbank, SEB, LHV, Coop, Luminor and similar, matched by
 * column names in Estonian, English or Russian) and ISO 20022 camt.053 XML statements.
 * Pure functions, no DOM: tested in tests.js.
 */
(function (root) {
  'use strict';

  // ---- CSV ---------------------------------------------------------------------

  function splitCSV(text, sep) {
    var rows = [], row = [], cell = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (q) {
        if (ch === '"') { if (text.charAt(i + 1) === '"') { cell += '"'; i++; } else q = false; }
        else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text.charAt(i + 1) === '\n') i++;
        row.push(cell); cell = ''; if (row.length > 1 || row[0] !== '') rows.push(row); row = [];
      } else cell += ch;
    }
    row.push(cell); if (row.length > 1 || row[0] !== '') rows.push(row);
    return rows;
  }

  function guessSep(firstLine) {
    var best = ';', n = -1;
    [';', ',', '\t'].forEach(function (s) { var k = firstLine.split(s).length; if (k > n) { n = k; best = s; } });
    return best;
  }

  var norm = function (s) { return String(s || '').toLowerCase().replace(/[^a-zа-яёõäöüšž0-9/]+/g, ' ').trim(); };
  // Column name patterns, checked against the header row.
  var COLS = {
    rowType: /^(reat(ü|u)(ü|u)p|row type|тип строки)$/,
    date: /(^|\s)(kuup(ä|a)ev|date|дата|tehingu kuup)/,
    name: /(saaja\s*\/?\s*maksja|maksja\s*\/?\s*saaja|saaja nimi|maksja nimi|receiver|beneficiary|payee|counterparty|sender\s*\/\s*receiver name|получатель|плательщик|контрагент)/,
    details: /(selgitus|kirjeldus|details|description|explanation|пояснение|описание|назначение)/,
    amount: /^(summa|amount|сумма|tehingu summa)/,
    dc: /(deebet\s*\/\s*kreedit|debit\s*\/\s*credit|d\s*\/\s*k|d\s*\/\s*c|дебет\s*\/\s*кредит|^d\/k$)/,
    currency: /^(valuuta|currency|валюта)$/
  };

  function findCols(header) {
    var h = header.map(norm), out = {};
    Object.keys(COLS).forEach(function (k) {
      for (var i = 0; i < h.length; i++) if (out[k] == null && COLS[k].test(h[i])) out[k] = i;
    });
    // "Sender/receiver name" beats "Sender/receiver account" when both match loosely.
    if (out.name != null && /account|konto|счёт|счет/.test(h[out.name])) {
      for (var j = 0; j < h.length; j++) if (/name|nimi|имя|наименование/.test(h[j]) && COLS.name.test(h[j] + ' receiver')) { out.name = j; break; }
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

  function parseDate(s) {
    s = String(s || '').trim();
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
    if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
    return null;
  }

  function parseCSV(text) {
    var firstLine = text.split(/\r?\n/)[0];
    var rows = splitCSV(text, guessSep(firstLine));
    // The header is the first row where date and amount columns are found.
    for (var hi = 0; hi < Math.min(rows.length, 15); hi++) {
      var c = findCols(rows[hi]);
      if (c.date != null && c.amount != null && (c.name != null || c.details != null)) break;
    }
    if (hi >= Math.min(rows.length, 15)) return null;
    var out = [];
    rows.slice(hi + 1).forEach(function (r) {
      if (c.rowType != null && r[c.rowType] && String(r[c.rowType]).trim() !== '20') return;   // Swedbank: 20 = a transaction
      var date = parseDate(r[c.date]), amt = parseNumber(r[c.amount]);
      if (!date || isNaN(amt)) return;
      var dc = c.dc != null ? String(r[c.dc] || '').trim().toUpperCase() : '';
      var outgoing = dc ? (dc === 'D' || dc === 'DEBIT' || dc === 'DEEBET' || dc === 'Д') : amt < 0;
      if (c.currency != null && r[c.currency] && String(r[c.currency]).trim().toUpperCase() !== 'EUR') return;
      out.push({ date: date, amount: Math.abs(amt), out: outgoing,
                 name: c.name != null ? String(r[c.name] || '').trim() : '',
                 details: c.details != null ? String(r[c.details] || '').trim() : '' });
    });
    return out;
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
      var date = parseDate(decodeXML(tag(tag(e, 'BookgDt'), 'Dt')) || decodeXML(tag(tag(e, 'ValDt'), 'Dt')));
      var parties = tag(e, 'RltdPties');
      var who = decodeXML(tag(tag(parties, out_ ? 'Cdtr' : 'Dbtr'), 'Nm'));
      var details = decodeXML(tag(e, 'Ustrd')) || decodeXML(tag(e, 'AddtlNtryInf'));
      if (date) out.push({ date: date, amount: Math.abs(parseFloat(amtM[2])), out: out_, name: who, details: details });
    }
    return out;
  }

  /** {format, transactions} or null when the file isn't a statement we can read. */
  function parseStatement(text) {
    text = String(text || '').replace(/^﻿/, '');
    if (/<(\w+:)?BkToCstmrStmt|<(\w+:)?Ntry[\s>]/.test(text)) return { format: 'camt.053', transactions: parseCamt(text) };
    if (/^%PDF/.test(text)) return { format: 'pdf', transactions: [] };
    var t = parseCSV(text);
    return t ? { format: 'csv', transactions: t } : null;
  }

  // ---- Finding regular payments --------------------------------------------------

  var LENDERS = /\b(esto|inbank|klarna|bigbank|holm|mokilizingas|iute|credit24|liisi|bondora|monefit|ferratum|lhv\s*j(ä|a)relmaks|j(ä|a)relmaks|liising|leasing|laen|kodulaen|hüpoteek|loan|кредит|лизинг)\b/i;
  var AUTO = /(otsekorraldus|püsimakse|p(ü|u)simakse|direct debit|standing order|recurring|автоплат|регулярн)/i;

  /** A readable payee name from the counterparty or, for card payments, the description. */
  function payeeName(t) {
    var n = t.name && !/^\d+$/.test(t.name) ? t.name : '';
    if (!n) {
      var q = t.details.match(/'([^']{2,})'/);    // Swedbank card rows: 'NETFLIX.COM' 12.11.26 ...
      n = q ? q[1] : t.details.split(/\s{2,}|\s\d{2}[./]\d{2}/)[0];
    }
    n = n.replace(/\*+/g, ' ').replace(/\b(www\.|\.com|\.ee|\.eu|\.net)\b/gi, ' ').replace(/\b(as|oü|ou|ltd|ab|gmbh|inc|llc|sia|uab)\b\.?/gi, ' ');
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
   * Returns [{name, amount, type, period, nextDate, auto, times, lastDate}].
   */
  function findRegular(transactions, existing, today, addMonths) {
    var groups = {};
    transactions.forEach(function (t) {
      if (!t.out || !(t.amount > 0)) return;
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

  var api = { parseStatement: parseStatement, findRegular: findRegular, payeeName: payeeName, parseNumber: parseNumber };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SummaStatement = api;
})(this);
