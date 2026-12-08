/*
 * Summa: read an invoice. Gets the text lines of a PDF (pdfimport.js) and looks for
 * who to pay, the amount to pay and the due date. Runs on the phone; nothing is uploaded.
 * Invoices have no common format, so every value is a guess the person checks before saving.
 * Pure functions, no DOM: tested in tests.js.
 */
(function (root) {
  'use strict';

  var INVOICE_WORD = /\b(arve|arve nr|invoice|bill|счет|счёт|счет-фактура|faktura|rēķins|sąskaita)\b/i;
  var STATEMENT_WORD = /(konto ?väljavõte|account statement|выписка по сч|algsaldo|opening balance)/i;

  // Amount labels, the most specific first: "to pay" beats a plain "total".
  var AMOUNT_LABELS = [
    /tasumisele kuulub|kuulub tasumisele|kokku tasuda|tasuda kokku|maksmisele kuulub|summa tasumiseks|tasumisele/i,
    /amount due|total due|balance due|amount to pay|to pay|please pay/i,
    /к оплате|итого к оплате|сумма к оплате/i,
    /arve summa|kokku käibemaksuga|kokku koos käibemaksuga|summa kokku|kokku/i,
    /grand total|total/i,
    /итого|всего/i
  ];
  var LAST_WINS = 3;   // from this label on, a subtotal can come first: take the last match on the page
  var DUE_LABELS = /maksetähtaeg|maksetähtpäev|tasumise tähtaeg|tasumistähtaeg|tähtaeg|due date|payment due|pay by|due on|срок оплаты|оплатить до|срок платежа/i;
  var PAYEE_LABELS = /^(makse saaja|maksesaaja|saaja|müüja|teenusepakkuja|seller|supplier|payee|beneficiary|recipient|from|получатель|продавец|поставщик)\s*:?\s*/i;
  var COMPANY = /(^|[\s,])(AS|OÜ|OU|SA|MTÜ|FIE|UAB|SIA|AB|Oy|Ltd|LLC|GmbH|Inc|BV|S\.?A\.?)([\s,.]|$)/;
  var MONEY = /(?:€\s?)?[+\-]?\d{1,3}(?:[  .,]?\d{3})*[.,]\d{2}(?!\d)(?:\s?(?:€|EUR))?/gi;
  var DATE = /(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4}|\d{2})(?!\d)|(\d{4})-(\d{1,2})-(\d{1,2})/;
  var TITLE = /^(.{2,30}?)\s+(arve|invoice|счет|счёт)$/i;
  var GENERIC = /^(e-?|kreedit|ettemaksu|perioodi|tasumata|uus|teie|sinu|your|tax|proforma|ваш|новый)$/i;
  var BUYER = /^(ostja|klient|maksja|buyer|customer|bill to|покупатель|плательщик|клиент)\b/i;

  function money(s) {
    var c = String(s).replace(/€|EUR|\s| /gi, '');
    var dot = c.lastIndexOf('.'), comma = c.lastIndexOf(',');
    var dec = Math.max(dot, comma);
    var whole = c.slice(0, dec).replace(/[.,]/g, ''), frac = c.slice(dec + 1);
    var n = parseFloat(whole + '.' + frac);
    return isFinite(n) ? Math.abs(n) : null;
  }

  function moneyIn(line) {
    var m = String(line).match(MONEY);
    if (!m) return null;
    var vals = m.map(money).filter(function (v) { return v !== null && v > 0; });
    return vals.length ? vals[vals.length - 1] : null;   // the last number on a line is usually the sum
  }

  function dateIn(line) {
    var m = String(line).match(DATE);
    if (!m) return null;
    var y, mo, d;
    if (m[4]) { y = +m[4]; mo = +m[5]; d = +m[6]; }
    else { d = +m[1]; mo = +m[2]; y = +m[3]; if (y < 100) y += 2000; }
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
    return y + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2);
  }

  /** The value after a label: on the same line after it, or on the next line. */
  function afterLabel(lines, re, pick, fromEnd) {
    for (var j = 0; j < lines.length; j++) {
      var i = fromEnd ? lines.length - 1 - j : j;
      var l = lines[i], m = l.match(re);
      if (!m) continue;
      var v = pick(l.slice(m.index + m[0].length));
      if (v === null && i + 1 < lines.length) v = pick(lines[i + 1]);
      if (v !== null) return v;
    }
    return null;
  }

  function cleanName(s) {
    s = String(s).replace(PAYEE_LABELS, '').replace(/\s+/g, ' ').trim();
    s = s.replace(/\s*(reg\.? ?(nr|kood)|registrikood|kmkr|vat).*$/i, '').replace(/[,;:]+$/, '').trim();
    if (s.length > 40) s = s.slice(0, 40).replace(/\s+\S*$/, '');
    return s.length >= 2 && /[A-Za-zÀ-žЀ-ӿ]/.test(s) ? s : null;
  }

  /** "Elisa Eesti AS Swedbank EE08…" → "Elisa Eesti AS": the name ends with its legal form. */
  function companyName(line) {
    var m = String(line).match(/^(.*?[^\s,]\s+(AS|OÜ|OU|SA|MTÜ|FIE|UAB|SIA|AB|Oy|Ltd|LLC|GmbH|Inc|BV))(?=[\s,.]|$)/);
    return cleanName(m ? m[1] : String(line).split(',')[0]);
  }

  function payee(lines) {
    for (var i = 0; i < lines.length; i++) {
      if (!PAYEE_LABELS.test(lines[i])) continue;
      var rest = cleanName(lines[i]);
      if (rest) return rest;
      if (i + 1 < lines.length) { var next = cleanName(lines[i + 1]); if (next) return next; }
    }
    // A title like "Elisa arve" or "Telia invoice": the seller's name is before the word.
    for (var t = 0; t < Math.min(lines.length, 15); t++) {
      var tm = lines[t].match(TITLE);
      if (tm && !GENERIC.test(tm[1])) { var tn = cleanName(tm[1]); if (tn) return tn; }
    }
    // No label: the first company name in the top part of the page, skipping the buyer's block.
    var top = lines.slice(0, Math.max(12, Math.ceil(lines.length * 0.4))), buyer = false;
    for (var j = 0; j < top.length; j++) {
      if (BUYER.test(top[j])) { buyer = true; continue; }
      if (buyer) { buyer = false; continue; }   // the line right after "Buyer:" is the buyer
      if (COMPANY.test(top[j]) && !INVOICE_WORD.test(top[j].split(/\s+/)[0])) { var n = companyName(top[j]); if (n) return n; }
    }
    // Still nothing: big companies put their legal name in the footer ("Elisa Eesti AS, Reg.nr …").
    for (var f = lines.length - 1; f >= top.length; f--) {
      if (COMPANY.test(lines[f]) && !BUYER.test(lines[f])) { var fn = companyName(lines[f]); if (fn) return fn; }
    }
    return null;
  }

  /** lines: text lines of the document, top to bottom. → { name, amount, dueDate } with null where not found. */
  function parse(lines) {
    lines = (lines || []).map(function (l) { return String(l).replace(/\s+/g, ' ').trim(); }).filter(Boolean);
    var amount = null;
    for (var k = 0; k < AMOUNT_LABELS.length && amount === null; k++) amount = afterLabel(lines, AMOUNT_LABELS[k], moneyIn, k >= LAST_WINS);
    return { name: payee(lines), amount: amount, dueDate: afterLabel(lines, DUE_LABELS, dateIn) };
  }

  /** Does this text read like an invoice (not a bank statement)? */
  function looksLike(lines) {
    var text = (lines || []).join('\n');
    if (STATEMENT_WORD.test(text)) return false;
    var p = parse(lines);
    return INVOICE_WORD.test(text) && p.amount !== null && (p.dueDate !== null || p.name !== null);
  }

  var api = { parse: parse, looksLike: looksLike, money: money, dateIn: dateIn };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SummaInvoice = api;
})(this);
