/*
 * Summa landing page: draws the pup, puts the install steps for the visitor's phone first,
 * and warns when the page is open inside Instagram, Facebook, Threads or Telegram,
 * where "Add to Home Screen" isn't available.
 */
(function () {
  'use strict';

  function $(id) { return document.getElementById(id); }
  var ua = navigator.userAgent || '';

  // The pup says hi (it hops a few times, then sits).
  SummaPet.render($('pup'), 'hello');
  $('pup').addEventListener('click', function () { SummaPet.move($('pup'), 'hop'); });

  // Which phone? iPadOS reports itself as a Mac with a touch screen.
  var isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var isAndroid = /Android/.test(ua);
  // On a phone, its own steps come first and the computer note goes away.
  if (isIOS || isAndroid) {
    var ways = document.querySelector('.ways');
    var mine = $(isIOS ? 'way-ios' : 'way-android');
    ways.insertBefore(mine, ways.firstChild);
    mine.classList.add('mine');
    $('way-desktop').hidden = true;
  }

  // On a computer: show the address to open on the phone.
  $('addr').textContent = location.host + location.pathname.replace(/index\.html$/, '');

  // In-app browsers can't add to the home screen.
  var inApp = /Instagram/.test(ua) ? 'Instagram' : /FBAN|FBAV|FB_IAB/.test(ua) ? 'Facebook'
    : /Barcelona|Threads/.test(ua) ? 'Threads'
    // Telegram on iPhone doesn't say so in its user agent, but leaves this object on the page.
    : (/Telegram/.test(ua) || typeof window.TelegramWebviewProxy !== 'undefined' || typeof window.TelegramWebview !== 'undefined') ? 'Telegram'
    : null;
  if (inApp) {
    $('inapp-name').textContent = inApp + "'s";
    $('inapp-browser').textContent = isIOS ? 'Safari' : 'Chrome';
    $('inapp').hidden = false;
  }
})();
