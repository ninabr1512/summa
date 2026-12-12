// Run: node tests.js
'use strict';
var L = require('./app/logic.js');
var pass = 0, fail = 0;
function eq(name, got, want) {
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) pass++; else { fail++; console.log('FAIL ' + name + '\n  got  ' + g + '\n  want ' + w); }
}
function sub(name, amount, period, nextDate) {
  return { type: 'subscription', name: name, amount: amount, period: period, nextDate: nextDate };
}

// --- Notification text
(function () {
  var T = '2026-12-10';
  var gym = { id: 'g', type: 'subscription', name: 'Gym', amount: 45, period: 'month', nextDate: '2026-12-08', auto: false };
  var esto = { id: 'e', type: 'loan', name: 'ESTO 3', amount: 63.3, day: 10, firstDate: '2026-12-10', lastDate: '2027-02-10', auto: false };
  var net = { id: 'n', type: 'subscription', name: 'Netflix', amount: 12.99, period: 'month', nextDate: '2026-12-10', auto: true };
  var dent = { id: 'd', type: 'invoice', name: 'Dentist', amount: 90, dueDate: '2026-12-10' };
  eq('notify: nothing -> test', L.notificationText([], [], T).kind, 'test');
  eq('notify: auto payment today is not a reminder', L.notificationText([net], [], T).kind, 'test');
  var one = L.notificationText([gym, esto], [], T);
  eq('notify: overdue wins over today', one.title, '\ud83d\ude1f Payment overdue');
  eq('notify: overdue body', one.body, 'Gym: \u20ac45.00, overdue since 8 Dec');
  eq('notify: two overdue', L.notificationText([gym, Object.assign({}, gym, { id: 'g2', name: 'Pool' })], [], T).title, '\ud83d\ude1f 2 payments overdue');
  eq('notify: one due today', [L.notificationText([esto], [], T).title, L.notificationText([esto], [], T).body], ['\u23f0 Payment due today', 'ESTO 3: \u20ac63.30 due today']);
  var two = L.notificationText([esto, dent], [], T);
  eq('notify: two due today', [two.title, two.body], ['\u23f0 2 payments due today', 'Dentist and ESTO 3, \u20ac153.30 in total']);
  var paidGym = [L.payRecord(gym, '2026-12-08', T)];
  var longOne = Object.assign({}, gym, { name: 'Anthropic Claude Sub 94104 San Francisco' });
  eq('notify: long name cut in the body', L.notificationText([longOne], [], T).body, 'Anthropic Claude Sub 94104 San\u2026: \u20ac45.00, overdue since 8 Dec');
  eq('shortName: short stays, one long word cut', [L.shortName('Netflix'), L.shortName('Supercalifragilisticexpialidocious')], ['Netflix', 'Supercalifragil\u2026']);
  eq('notify: paid overdue is gone', L.notificationText([gym], paidGym, T).kind, 'test');
})();

// --- Bank statements (made-up data)
(function () {
  var S = require('./app/statement.js'), core = require('./app/bankrows.js');
  var T = '2026-12-03';
  var swed = [
    '"Kliendi konto";"Reatüüp";"Kuupäev";"Saaja/Maksja";"Selgitus";"Summa";"Valuuta";"Deebet/Kreedit";"Arhiveerimistunnus";"Tehingu tüüp";"Viitenumber";"Dokumendi number"',
    '"EE001";"10";"01.09.2026";"";"Algsaldo";"500,00";"EUR";"K";"";"AS";"";""',
    '"EE001";"20";"12.09.2026";"";"\'NETFLIX.COM\' 12.09.26 Amsterdam";"12,99";"EUR";"D";"1";"K";"";""',
    '"EE001";"20";"12.10.2026";"";"\'NETFLIX.COM\' 12.10.26 Amsterdam";"12,99";"EUR";"D";"2";"K";"";""',
    '"EE001";"20";"12.11.2026";"";"\'NETFLIX.COM\' 12.11.26 Amsterdam";"12,99";"EUR";"D";"3";"K";"";""',
    '"EE001";"20";"08.09.2026";"ESTO AS";"Otsekorraldus leping 123";"63,30";"EUR";"D";"4";"MK";"";""',
    '"EE001";"20";"08.10.2026";"ESTO AS";"Otsekorraldus leping 123";"63,30";"EUR";"D";"5";"MK";"";""',
    '"EE001";"20";"09.11.2026";"ESTO AS";"Otsekorraldus leping 123";"63,30";"EUR";"D";"6";"MK";"";""',
    '"EE001";"20";"05.09.2026";"RIMI EESTI FOOD AS";"Toit";"23,10";"EUR";"D";"7";"K";"";""',
    '"EE001";"20";"19.10.2026";"RIMI EESTI FOOD AS";"Toit";"81,45";"EUR";"D";"8";"K";"";""',
    '"EE001";"20";"21.11.2026";"RIMI EESTI FOOD AS";"Toit";"9,99";"EUR";"D";"9";"K";"";""',
    '"EE001";"20";"25.09.2026";"TÖÖANDJA OÜ";"Palk";"1500,00";"EUR";"K";"10";"MK";"";""',
    '"EE001";"20";"25.10.2026";"TÖÖANDJA OÜ";"Palk";"1500,00";"EUR";"K";"11";"MK";"";""',
    '"EE001";"86";"30.11.2026";"";"Lõppsaldo";"900,00";"EUR";"K";"";"LS";"";""'
  ].join('\r\n');
  var p = S.parseStatement(swed, core);
  eq('statement: swedbank csv read', [p.format, p.transactions.length], ['csv', 11]);
  var f = S.findRegular(p.transactions, [], T, L.addMonths);
  eq('statement: finds netflix and esto, not groceries or salary', f.map(function (x) { return x.name; }), ['Esto', 'Netflix']);
  var esto = f[0], net = f[1];
  eq('statement: esto is a loan, direct debit means auto', [esto.type, esto.auto, esto.amount, esto.nextDate], ['loan', true, 63.3, '2026-12-09']);
  eq('statement: card subscription is automatic', net.auto, true);
  var pn = function (x) { return S.payeeName({ name: x, details: '' }); };
  eq('payee: postal code and city cut', pn('ANTHROPIC CLAUDE SUB 94104 SAN FRANCISCO'), 'Anthropic Claude');
  eq('payee: reference code and city cut', pn('SPOTIFY P1A2B3C4D5 STOCKHOLM'), 'Spotify');
  eq('payee: country code cut', pn('Netflix.com Amsterdam NL'), 'Netflix Amsterdam');
  eq('payee: plain names stay', [pn('Telia Eesti AS'), pn('ESTO'), pn('Google One'), pn('7-Eleven')], ['Telia Eesti', 'Esto', 'Google One', '7-Eleven']);
  eq('statement: netflix monthly subscription', [net.type, net.period, net.amount, net.nextDate], ['subscription', 'month', 12.99, '2026-12-12']);
  eq('statement: skips what is already in Summa', S.findRegular(p.transactions, [{ name: 'Netflix' }], T, L.addMonths).length, 1);

  var lhv = [
    'Customer account no,Document no,Date,Sender/receiver account,Sender/receiver name,Sender bank code,Empty,Debit/Credit (D/C),Amount,Reference number,Archiving code,Description,Fee,Currency',
    'EE002,1,2026-08-03,EE99,Spotify AB,,,D,-10.99,,a,Spotify Premium,0,EUR',
    'EE002,2,2026-09-03,EE99,Spotify AB,,,D,-10.99,,b,Spotify Premium,0,EUR',
    'EE002,3,2026-10-03,EE99,Spotify AB,,,D,-11.99,,c,Spotify Premium,0,EUR',
    'EE002,4,2026-11-03,EE99,Spotify AB,,,D,-11.99,,d,Spotify Premium,0,EUR'
  ].join('\n');
  var q = S.findRegular(S.parseStatement(lhv, core).transactions, [], T, L.addMonths);
  eq('statement: lhv csv, price rise still counts', [q.length, q[0] && q[0].name, q[0] && q[0].amount, q[0] && q[0].nextDate], [1, 'Spotify', 11.99, '2026-12-03']);

  var camt = '<?xml version="1.0"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt><Stmt>' +
    ['2026-09-20', '2026-10-20', '2026-11-20'].map(function (d) {
      return '<Ntry><Amt Ccy="EUR">25.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><BookgDt><Dt>' + d + '</Dt></BookgDt>' +
        '<NtryDtls><TxDtls><RltdPties><Cdtr><Nm>Telia Eesti AS</Nm></Cdtr></RltdPties><RmtInf><Ustrd>Arve</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>';
    }).join('') + '</Stmt></BkToCstmrStmt></Document>';
  var c = S.parseStatement(camt, core);
  var cf = S.findRegular(c.transactions, [], T, L.addMonths);
  eq('statement: camt.053', [c.format, cf.length, cf[0] && cf[0].name, cf[0] && cf[0].nextDate], ['camt.053', 1, 'Telia Eesti', '2026-12-20']);
  eq('statement: a bill paid by transfer is not automatic', cf[0] && cf[0].auto, false);
  eq('statement: pdf is recognised, not read', S.parseStatement('%PDF-1.7 ...', core).format, 'pdf');
  eq('statement: random text is not a statement', S.parseStatement('hello\nworld', core), null);
  eq('statement: amounts', [S.parseNumber('1 234,56'), S.parseNumber('1,234.56'), S.parseNumber('-12.99')], [1234.56, 1234.56, -12.99]);
})();

// --- Amounts
eq('amount: comma decimal', L.parseAmount('9,99').value, 9.99);
eq('amount: dot decimal', L.parseAmount('9.99').value, 9.99);
eq('amount: euro sign and spaces', L.parseAmount(' €1 000,50 ').value, 1000.5);
eq('amount: EU thousands', L.parseAmount('1.000,50').value, 1000.5);
eq('amount: empty', L.parseAmount('').error, 'empty');
eq('amount: zero is not a payment', L.parseAmount('0').error, 'zero');
eq('amount: negative', L.parseAmount('-5').error, 'negative');
eq('amount: letters', L.parseAmount('ten').error, 'not_a_number');
eq('amount: two commas', L.parseAmount('1,2,3').error, 'not_a_number');
eq('amount: rounds to cents', L.parseAmount('9.999').value, 10);

// --- Dates
eq('addMonths: normal', L.addMonths('2026-12-15', 1), '2027-01-15');
eq('addMonths: 31 Jan -> 28 Feb', L.addMonths('2027-01-31', 1), '2027-02-28');
eq('addMonths: anchor kept, 31 Jan +2 -> 31 Mar', L.addMonths('2027-01-31', 2), '2027-03-31');
eq('addMonths: leap year', L.addMonths('2028-01-31', 1), '2028-02-29');
eq('addMonths: year rollover', L.addMonths('2026-11-30', 3), '2027-02-28');
eq('addMonths: yearly from 29 Feb', L.addMonths('2028-02-29', 12), '2029-02-28');
eq('addDays: across month', L.addDays('2026-12-30', 3), '2027-01-02');
eq('diffDays', L.diffDays('2026-12-02', '2026-12-25'), 23);
eq('diffDays across DST change', L.diffDays('2027-03-27', '2027-03-30'), 3);
eq('todayISO uses local calendar', L.todayISO(new Date(2026, 11, 2, 23, 59)), '2026-12-02');
eq('isValidISO: 31 Feb is not a date', L.isValidISO('2027-02-31'), false);

// --- Occurrences
var netflix = sub('Netflix', 12.99, 'month', '2026-12-10');
eq('monthly: three in a quarter',
   L.occurrences(netflix, '2026-12-01', '2027-02-28').map(function (o) { return o.date; }),
   ['2026-12-10', '2027-01-10', '2027-02-10']);
eq('monthly: nothing before nextDate', L.occurrences(netflix, '2026-11-01', '2026-11-30').length, 0);
var domain = sub('Domain', 15, 'year', '2027-03-01');
eq('yearly: one per year', L.occurrences(domain, '2026-12-01', '2028-12-31').map(function (o) { return o.date; }),
   ['2027-03-01', '2028-03-01']);

// --- Month summary (counts from today to end of month)
var today = '2026-12-02';
var items = [netflix, sub('Gym', 45, 'month', '2026-12-28'), domain];
eq('month: only this month, yearly not included', L.monthSummary(items, today), { total: 57.99, count: 2 });
eq('month: payment today counts', L.monthSummary([sub('A', 5, 'month', today)], today), { total: 5, count: 1 });
eq('month: float sums stay in cents', L.monthSummary([sub('A', 0.1, 'month', today), sub('B', 0.2, 'month', today)], today).total, 0.3);
eq('month: empty', L.monthSummary([], today), { total: 0, count: 0 });

// --- Upcoming groups
var up = L.upcoming([sub('T', 1, 'month', '2026-12-02'), sub('Tm', 1, 'month', '2026-12-03'),
                     sub('W', 1, 'month', '2026-12-09'), sub('Lt', 1, 'month', '2026-12-10')], today, 30);
eq('groups: today, tomorrow, week (day 7), later (day 8)', up.map(function (o) { return o.group; }),
   ['today', 'tomorrow', 'week', 'later']);
eq('upcoming: 30-day window includes day 30', L.upcoming([sub('X', 1, 'month', '2027-01-01')], today, 30).length, 1);
eq('upcoming: excludes day 31', L.upcoming([sub('X', 1, 'year', '2027-01-02')], today, 30).length, 0);
eq('upcoming: same date sorted by name',
   L.upcoming([sub('b', 1, 'month', '2026-12-05'), sub('a', 1, 'month', '2026-12-05')], today, 30).map(function (o) { return o.item.name; }),
   ['a', 'b']);

// --- Next due and monthly cost
eq('nextDue: future nextDate as is', L.nextDue(netflix, today), '2026-12-10');
eq('nextDue: stored date has passed, rolls forward', L.nextDue(sub('Old', 5, 'month', '2026-10-31'), today), '2026-12-31');
eq('nextDue: due today stays today', L.nextDue(sub('T', 5, 'month', today), today), today);
eq('nextDue: yearly that passed', L.nextDue(sub('Y', 5, 'year', '2026-03-01'), today), '2027-03-01');
eq('monthlyCost: yearly counts as 1/12', L.monthlyCost([sub('A', 10, 'month', today), sub('B', 120, 'year', today)]), 20);
eq('monthlyCost: rounds to cents', L.monthlyCost([sub('B', 100, 'year', today)]), 8.33);
eq('monthlyCost: empty', L.monthlyCost([]), 0);

// --- Pup
eq('pup: empty app says hello', L.petState([], today, false), 'hello');
eq('pup: just added -> happy', L.petState([netflix], today, true), 'happy');
eq('pup: on opening, awake even with nothing due', L.petState([netflix], today, false), 'idle');
eq('pup: naps after paying everything off', L.petState([netflix], today, false, [], true), 'sleeping');
eq('pup: no nap if something is due this week', L.petState([sub('A', 1, 'month', '2026-12-05')], today, false, [], true), 'idle');
eq('pup: something this week -> idle', L.petState([sub('A', 1, 'month', '2026-12-05')], today, false), 'idle');

// --- Validation
var ok = L.validateSubscription({ name: ' Netflix ', amount: '12,99', period: 'month', nextDate: '2026-12-10' }, today);
eq('valid subscription, auto by default', ok.value, { type: 'subscription', name: 'Netflix', amount: 12.99, period: 'month', nextDate: '2026-12-10', auto: true });
var bad = L.validateSubscription({ name: '', amount: 'abc', period: '', nextDate: '2025-11-30' }, today);
eq('all errors at once', bad.errors, { name: 'empty', amount: 'not_a_number', period: 'empty', nextDate: 'too_old' });
eq('past date is allowed (overdue)', L.validateSubscription({ name: 'a', amount: '1', period: 'month', nextDate: '2026-11-20', auto: false }, today).ok, true);
eq('date over a year ahead', L.validateSubscription({ name: 'a', amount: '1', period: 'year', nextDate: '2028-01-01' }, today).errors.nextDate, 'too_far');
eq('name too long', L.validateSubscription({ name: new Array(42).join('x'), amount: '1', period: 'month', nextDate: today }, today).errors.name, 'too_long');

// --- Loans
function loan(name, amount, first, n, auto) {
  return { id: name, type: 'loan', name: name, amount: amount, day: +first.slice(8), firstDate: first, lastDate: L.lastLoanDate(first, n), auto: !!auto };
}
eq('loan: day 31 keeps the 31st after February',
   L.occurrences(loan('X', 10, '2027-01-31', 4), '2027-01-01', '2027-12-31').map(function (o) { return o.date; }),
   ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
var esto3 = loan('ESTO 3', 33.33, '2026-12-10', 3);
eq('ESTO 3: three payments', L.occurrences(esto3, today, '2030-01-01').map(function (o) { return o.date; }),
   ['2026-12-10', '2027-01-10', '2027-02-10']);
eq('loan: payments left', L.paymentsLeft(esto3, today, []), 3);
eq('loan: payments left after paying one', L.paymentsLeft(esto3, today, [L.payRecord(esto3, '2026-12-10', today)]), 2);
eq('loan: left to pay', L.leftToPay(esto3, today, []), 99.99);
eq('loan: monthly of loans with something left',
   L.monthlyLoans([esto3, loan('Done', 50, '2026-10-01', 1)], today, [{ itemId: 'Done', dueDate: '2026-10-01' }]), 33.33);

var lv = L.validateLoan({ name: ' Inbank ', amount: '89,50', firstDate: '2026-12-15', mode: 'count', count: '24' }, today);
eq('loan form: count mode', [lv.ok, lv.value.day, lv.value.lastDate, lv.value.auto], [true, 15, '2028-11-15', false]);
var ld = L.validateLoan({ name: 'Car', amount: '200', firstDate: '2026-12-05', mode: 'date', endDate: '2027-06-20' }, today);
eq('loan form: end date mode, last payment on or before the end date', ld.value.lastDate, '2027-06-05');
eq('loan form: end date before the first payment',
   L.validateLoan({ name: 'a', amount: '1', firstDate: '2026-12-20', mode: 'date', endDate: '2026-12-10' }, today).errors.endDate, 'before_first');
eq('loan form: overdue first payment is allowed',
   L.validateLoan({ name: 'a', amount: '1', firstDate: '2026-11-25', mode: 'count', count: '3' }, today).ok, true);
eq('loan form: count zero', L.validateLoan({ name: 'a', amount: '1', firstDate: today, mode: 'count', count: '0' }, today).errors.count, 'range');
eq('loan form: all empty', Object.keys(L.validateLoan({ mode: 'count' }, today).errors), ['name', 'amount', 'firstDate', 'count']);

// --- Paying, auto payments, overdue
var inb = loan('Inbank', 89.5, '2026-11-25', 12);                     // manual, first payment already missed
var nf = sub('Netflix', 12.99, 'month', '2026-11-20'); nf.id = 'nf';  // auto, started in the past
eq('overdue: missed manual payment', L.overdue([inb, nf], [], today).map(function (o) { return [o.item.name, o.date, o.daysLate]; }),
   [['Inbank', '2026-11-25', 7]]);
eq('overdue: not for auto payments', L.overdue([nf], [], today).length, 0);
eq('settleAuto: past auto payments become paid on their date',
   L.settleAuto([nf, inb], [], today).map(function (r) { return [r.name, r.dueDate, r.paidAt, r.auto]; }),
   [['Netflix', '2026-11-20', '2026-11-20', true]]);
eq('settleAuto: nothing twice', L.settleAuto([nf], L.settleAuto([nf], [], today), today).length, 0);
eq('settleAuto: payment due today is settled', L.settleAuto([sub('T', 1, 'month', today)].map(function (x) { x.id = 't'; return x; }), [], today).length, 1);
var payInb = L.payRecord(inb, '2026-11-25', today);
eq('pay: overdue gone after paying', L.overdue([inb], [payInb], today).length, 0);
eq('pay: record keeps a snapshot', [payInb.name, payInb.amount, payInb.dueDate, payInb.paidAt, payInb.auto], ['Inbank', 89.5, '2026-11-25', today, false]);
eq('nextDue: manual loan starts with the overdue one', L.nextDue(inb, today, []), '2026-11-25');
eq('nextDue: after paying it, the next month', L.nextDue(inb, today, [payInb]), '2026-12-25');
eq('upcoming: paid early drops out', L.upcoming([inb], today, 30, [payInb, L.payRecord(inb, '2026-12-25', today)]).length, 0);
eq('month: paid early is not still due', L.monthSummary([inb], today, [payInb, L.payRecord(inb, '2026-12-25', today)]).total, 0);
eq('pup: overdue -> worried, even right after an action', L.petState([inb], today, true, []), 'worried');
eq('pup: paid up -> happy', L.petState([inb], today, true, [payInb]), 'happy');
eq('isAuto: old saved items default by type', [L.isAuto({ type: 'subscription' }), L.isAuto({ type: 'loan' })], [true, false]);

// --- History
var hist = L.historyByMonth([
  { name: 'A', amount: 10, dueDate: '2026-11-20', paidAt: '2026-11-20' },
  { name: 'B', amount: 5, dueDate: '2026-11-25', paidAt: '2026-12-02' },
  { name: 'C', amount: 2.5, dueDate: '2026-12-01', paidAt: '2026-12-01' }
]);
eq('history: months newest first with totals', hist.map(function (g) { return [g.month, g.total, g.records.map(function (r) { return r.name; })]; }),
   [['2026-12', 7.5, ['B', 'C']], ['2026-11', 10, ['A']]]);

// --- Invoices
var dent = { id: 'd', type: 'invoice', name: 'Dentist', amount: 120, dueDate: '2026-12-09' };
eq('invoice: one payment only', L.occurrences(dent, '2026-01-01', '2030-01-01').map(function (o) { return o.date; }), ['2026-12-09']);
eq('invoice: never automatic, even if flagged', L.isAuto({ type: 'invoice', auto: true }), false);
eq('invoice: in upcoming (day 7 is this week)', L.upcoming([dent], today, 30, []).map(function (o) { return o.group; }), ['week']);
eq('invoice: in month total', L.monthSummary([dent], today, []).total, 120);
var lateInv = { id: 'e', type: 'invoice', name: 'Elektrum', amount: 40.2, dueDate: '2026-11-28' };
eq('invoice: overdue', L.overdue([lateInv], [], today).map(function (o) { return o.daysLate; }), [4]);
eq('invoice: not settled automatically', L.settleAuto([lateInv], [], today).length, 0);
eq('invoice: paid -> gone', L.overdue([lateInv], [L.payRecord(lateInv, '2026-11-28', today)], today).length, 0);
eq('invoice: nextDue is its due date until paid', [L.nextDue(lateInv, today, []), L.nextDue(lateInv, today, [L.payRecord(lateInv, '2026-11-28', today)])], ['2026-11-28', null]);
eq('invoice form: ok', L.validateInvoice({ name: ' Dentist ', amount: '120', dueDate: '2026-12-09' }, today).value,
   { type: 'invoice', name: 'Dentist', amount: 120, dueDate: '2026-12-09' });
eq('invoice form: errors', L.validateInvoice({ name: '', amount: '0', dueDate: '' }, today).errors, { name: 'empty', amount: 'zero', dueDate: 'empty' });

// --- Invoices (made-up data)
(function () {
  var I = require('./app/invoice.js');
  var et = ['Hambakliinik Dental OÜ', 'Reg. kood 12345678', 'Tartu mnt 10, Tallinn', 'ARVE nr 10482', 'Kuupäev 07.12.2026',
    'Maksetähtaeg 18.12.2026', 'Ostja:', 'Mari Maasikas', 'Hambaravi 1 70,83', 'Kokku km-ta 70,83', 'Käibemaks 24% 14,17', 'Tasumisele kuulub 85,00 EUR', 'Viitenumber 1234567'];
  eq('invoice: estonian', I.parse(et), { name: 'Hambakliinik Dental OÜ', amount: 85, dueDate: '2026-12-18' });
  eq('invoice: estonian looks like an invoice', I.looksLike(et), true);
  var en = ['INVOICE', 'Seller: Fix It Ltd', 'Bill to', 'Smith Holdings Ltd', 'Invoice date 2026-12-01', 'Due date', '2026-12-20', 'Subtotal 1 000.00', 'Total 1 240.00', 'Amount due €1,240.00'];
  eq('invoice: english, label on its own line, buyer skipped', I.parse(en), { name: 'Fix It Ltd', amount: 1240, dueDate: '2026-12-20' });
  var ru = ['Счет № 55 от 01.12.2026', 'Получатель: Ремонт Плюс OÜ', 'Итого 50,00', 'НДС 12,00', 'Итого к оплате 62,00', 'Срок оплаты: 15.12.26'];
  eq('invoice: russian', I.parse(ru), { name: 'Ремонт Плюс OÜ', amount: 62, dueDate: '2026-12-15' });
  var subtotal = ['Arve 7', 'Firma AS', 'Kokku km-ta 10,00', 'Kokku 12,40'];
  eq('invoice: plain total takes the last one', I.parse(subtotal).amount, 12.4);
  eq('invoice: a statement is not an invoice', I.looksLike(['Konto väljavõte', 'Algsaldo 100,00', 'Arve 12 Kokku 5,00', 'Tähtaeg 01.01.2027']), false);
  var elisa = ['1 / 2', 'Elisa arve', 'Periood 1. november - 30. november 2026', 'MARI MAASIKAS', 'Arve nr 2053679998', 'Kuupäev 01.12.2026',
    'Maksetähtaeg 18.12.2026', 'Viitenumber 201284324 (maksekorraldusele)', 'Laekumised novembris 81,12', 'Perioodi arve (maksetähtaeg 18.12.2026) 38,69',
    'Kuulub tasumisele 38,69 €', 'Internetiteenused 25,461 6,111 31,572', 'Arve kokku EUR Summa Käibemaksumäär Käibemaks Summa kokku', 'Elisa Eesti AS Swedbank EE08', 'Reg.nr 10069659'];
  eq('invoice: elisa, name from the title, "kuulub tasumisele"', I.parse(elisa), { name: 'Elisa', amount: 38.69, dueDate: '2026-12-18' });
  eq('invoice: name from the footer', I.parse(['ARVE 12', 'Maksetähtaeg 01.01.2027', 'Kokku 10,00', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'Telia Eesti AS, Mustamäe tee 3']).name, 'Telia Eesti AS, Mustamäe tee 3'.split(',')[0]);
  eq('invoice: nothing found', I.parse(['Hello', 'World']), { name: null, amount: null, dueDate: null });
})();

// --- More CSV shapes and invoice languages (made-up data)
(function () {
  var S = require('./app/statement.js'), core = require('./app/bankrows.js'), I = require('./app/invoice.js');
  function tx(csv) { var p = S.parseStatement(csv, core); return p ? p.transactions : null; }
  var rev = ['Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance',
    'CARD_PAYMENT,Current,2026-09-12 10:01:02,2026-09-13 08:00:00,Spotify,-10.99,0.00,EUR,COMPLETED,100.00',
    'CARD_PAYMENT,Current,2026-10-12 10:01:02,2026-10-13 08:00:00,Spotify,-10.99,0.00,EUR,COMPLETED,89.01'].join('\n');
  var r = tx(rev);
  eq('csv: revolut, comma, english, iso dates with time', r && [r.length, r[0].date, r[0].amount, r[0].out, r[0].details], [2, '2026-09-12', 10.99, true, 'Spotify']);
  var meta = ['Account statement for EE12 3456, generated 01.12.2026', 'Period: 01.09.2026 - 30.11.2026', '',
    'Date;Description;Money out;Money in;Balance',
    '12.09.26;Netflix;12,99 EUR;;100,00', '01.10.26;Salary;;1 500,00 EUR;1600,00'].join('\n');
  r = tx(meta);
  eq('csv: info lines on top, money out and in columns, EUR in amounts, 2-digit years',
    r && r.map(function (x) { return [x.date, x.amount, x.out]; }), [['2026-09-12', 12.99, true], ['2026-10-01', 1500, false]]);
  var tab = 'Kuupäev\tSaaja\tSumma\n31. jaan 2026\tElisa\t-38,69\n28 Feb 2026\tElisa\t-38,69';
  r = tx(tab);
  eq('csv: tabs and month names', r && r.map(function (x) { return x.date; }), ['2026-01-31', '2026-02-28']);
  var de = 'Buchungstag;Zahlungsempfänger;Betrag\n2026.09.01;Telekom;12,50-\n2026.10.01;Telekom;12,50-';
  r = tx(de);
  eq('csv: german headers, yyyy.mm.dd, trailing minus', r && [r.length, r[0].name, r[0].out, r[1].amount], [2, 'Telekom', true, 12.5]);
  eq('csv: amount parsing', ['EUR 12,50', '1\'234.50', '12.50-', '−8,00'].map(core.parseSigned), [12.5, 1234.5, -12.5, -8]);

  var langs = {
    latvian: ['Rēķins Nr. 77', 'SIA Tele Labs', 'Apmaksāt līdz 20.12.2026', 'Kopā apmaksai 19,90 EUR'],
    lithuanian: ['PVM sąskaita faktūra Nr. 5', 'Pardavėjas: UAB Šviesa', 'Apmokėti iki 2026-12-21', 'Mokėti iš viso 44,00 €'],
    finnish: ['Lasku 123', 'Myyjä: Sähkö Oy', 'Eräpäivä 22.12.2026', 'Maksettava yhteensä 61,20 €'],
    german: ['Rechnung Nr. 9', 'Verkäufer: Muster GmbH', 'Zahlbar bis 23.12.2026', 'Zu zahlen 99,00 EUR'],
    russian: ['Счёт № 12 от 01.12.2026', 'Получатель: Ремонт OÜ', 'Оплатить до 24.12.2026', 'Итого к оплате 15,00']
  };
  Object.keys(langs).forEach(function (k) {
    var p = I.parse(langs[k]);
    eq('invoice: ' + k + ' recognised with amount and due date', [I.looksLike(langs[k]), p.amount !== null, p.dueDate !== null, !!p.name], [true, true, true, true]);
  });
  eq('invoice: a date on the "to pay" line is not read as money', I.parse(['Arve', 'Tasumisele kuulub kuni 18.12.2026: 38,69']).amount, 38.69);
  eq('invoice: a statement mentioning "arve" is still a statement', I.looksLike(['Konto väljavõte', 'Algsaldo 100,00', 'ELISA arve 123 38,69', 'Maksetähtaeg 18.12.2026']), false);
})();

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
