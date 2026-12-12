/*
 * Summa: read an invoice. Gets the text lines of a PDF (pdfimport.js) and looks for
 * who to pay, the amount to pay and the due date. Runs on the phone; nothing is uploaded.
 * Invoices have no common format, so every value is a guess the person checks before saving.
 * Pure functions, no DOM: tested in tests.js.
 */
(function (root) {
  'use strict';

  // Word boundaries that work for any alphabet (\b only knows Latin letters, so "счет" never matched).
  function words(list, flags) { return new RegExp('(?:^|[^\\p{L}])(?:' + list.join('|') + ')(?=$|[^\\p{L}])', 'u' + (flags || 'i')); }

  // "Invoice" in the languages people around the Baltic are likely to get bills in.
  var INVOICE_WORD = words([
    'invoice', 'bill', 'tax invoice',                                   // English
    'arve', 'arved', 'arvet', 'e-arve', 'arve nr',                      // Estonian
    'rēķins', 'rēķina', 'rekins', 'pavadzīme',                          // Latvian
    'sąskaita', 'sąskaitos', 'saskaita', 'sąskaita faktūra', 'pvm sąskaita faktūra', // Lithuanian
    'lasku', 'laskun', 'faktura', 'fakturan', 'fakturaen', 'rachunek',  // Finnish, Swedish, Danish, Norwegian, Polish
    'rechnung', 'factuur', 'facture', 'factura', 'fatura', 'fattura',   // German, Dutch, French, Spanish, Portuguese, Italian
    'счет', 'счёт', 'счета', 'счет-фактура', 'счёт-фактура', 'инвойс', 'квитанция', 'рахунок' // Russian, Ukrainian
  ]);
  var STATEMENT_WORD = /(konto ?väljavõte|kontoväljavõte|account statement|bank statement|выписка по сч|выписка со сч|algsaldo|opening balance|sākuma atlikums|pradinis likutis|alkusaldo|ingående saldo|anfangssaldo)/i;

  // Amount labels, the most specific first: "to pay" beats a plain "total".
  var AMOUNT_LABELS = [
    /tasumisele kuulub|kuulub tasumisele|kokku tasuda|tasuda kokku|maksmisele kuulub|summa tasumiseks|tasumisele/i,
    /amount due|total due|balance due|amount to pay|total to pay|to pay|please pay|amount payable|total payable/i,
    /к оплате|итого к оплате|сумма к оплате|сумма к уплате|до сплати|kopā apmaksai|summa apmaksai|apmaksai|mokėti iš viso|iš viso mokėti|mokėtina suma|maksettava yhteensä|maksettava|att betala|zu zahlen|zahlbetrag|rechnungsbetrag|montant à payer|net à payer|do zapłaty|total a pagar|importe a pagar|totale da pagare|te betalen/i,
    /arve summa|kokku käibemaksuga|kokku koos käibemaksuga|summa kokku|kokku|kopā|iš viso|yhteensä|summa|gesamtbetrag|gesamt|total ttc|razem|totale/i,
    /grand total|total/i,
    /итого|всего|разом/i
  ];
  var LAST_WINS = 3;   // from this label on, a subtotal can come first: take the last match on the page
  var DUE_LABELS = /maksetähtaeg|maksetähtpäev|tasumise tähtaeg|tasumistähtaeg|tähtaeg|due date|payment due|pay by|due on|payable by|срок оплаты|оплатить до|срок платежа|оплата до|сплатити до|термін оплати|apmaksāt līdz|samaksas termiņš|maksājuma termiņš|apmaksas termiņš|apmokėti iki|mokėjimo terminas|mokėti iki|eräpäivä|förfallodatum|förfallodag|betala senast|forfaldsdato|forfallsdato|fällig am|fälligkeitsdatum|zahlbar bis|zahlungsziel|date d'échéance|échéance|termin płatności|fecha de vencimiento|vencimiento|scadenza|vervaldatum/i;
  var PAYEE_LABELS = /^(makse saaja|maksesaaja|saaja|müüja|teenusepakkuja|seller|supplier|payee|beneficiary|recipient|from|получатель|продавец|поставщик|отримувач|saņēmējs|pārdevējs|piegādātājs|gavėjas|pardavėjas|tiekėjas|myyjä|betalningsmottagare|säljare|zahlungsempfänger|verkäufer|lieferant|sprzedawca|vendeur|proveedor)\s*:?\s*/iu;
  var COMPANY = /(^|[\s,])(AS|OÜ|OU|SA|MTÜ|FIE|UAB|SIA|AB|Oy|Oyj|ApS|A\/S|Ltd|LLC|GmbH|Inc|BV|ООО|S\.?A\.?)([\s,.]|$)/;
  var MONEY = /(?:€\s?)?[+\-]?\d{1,3}(?:[  .,]?\d{3})*[.,]\d{2}(?!\d)(?:\s?(?:€|EUR))?/gi;
  var DATE = /(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4}|\d{2})(?!\d)|(\d{4})-(\d{1,2})-(\d{1,2})/;
  var TITLE = /^(.{2,30}?)\s+(arve|invoice|bill|lasku|faktura|rechnung|rēķins|sąskaita|счет|счёт)$/iu;
  var GENERIC = /^(e-?|kreedit|ettemaksu|perioodi|tasumata|uus|teie|sinu|your|tax|proforma|ваш|новый)$/i;
  var BUYER = /^(ostja|klient|maksja|buyer|customer|bill to|покупатель|плательщик|клиент|pircējs|maksātājs|klients|pirkėjas|mokėtojas|klientas|ostaja|asiakas|köpare|kund|käufer|kunde|rechnungsempfänger|nabywca|acheteur|cliente)(?=$|[^\p{L}])/iu;

  function money(s) {
    var c = String(s).replace(/€|EUR|\s| /gi, '');
    var dot = c.lastIndexOf('.'), comma = c.lastIndexOf(',');
    var dec = Math.max(dot, comma);
    var whole = c.slice(0, dec).replace(/[.,]/g, ''), frac = c.slice(dec + 1);
    var n = parseFloat(whole + '.' + frac);
    return isFinite(n) ? Math.abs(n) : null;
  }

  function moneyIn(line) {
    // Dates first out: "18.12.2026" would otherwise read as 18,12
    var m = String(line).replace(/\d{1,2}[.\/-]\d{1,2}[.\/-]\d{2,4}|\d{4}-\d{1,2}-\d{1,2}/g, ' ').match(MONEY);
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
