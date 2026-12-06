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


  // iPhone steps: iOS 26 moved Share behind the ••• button. Safari 26 says "Version/26" in its user agent.
  function iosTab(newer) {
    $('ios-new').hidden = !newer; $('ios-old').hidden = newer;
    [['ios-new-t', newer], ['ios-old-t', !newer]].forEach(function (t) {
      $(t[0]).classList.toggle('on', t[1]); $(t[0]).setAttribute('aria-selected', t[1] ? 'true' : 'false');
    });
  }
  var safariVer = +((/Version\/(\d+)/.exec(ua) || [])[1] || 0);
  if (isIOS && safariVer && safariVer < 26) iosTab(false);
  $('ios-new-t').addEventListener('click', function () { iosTab(true); });
  $('ios-old-t').addEventListener('click', function () { iosTab(false); });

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

// Landing taps for analytics (production only, once per device).
(function () {
  var T = window.SummaTrack;
  if (!T) return;
  var get = document.querySelector('.hero .pill');
  if (get) get.addEventListener('click', function () { T.once('tap-get-app'); });
  var web = document.querySelector('.web-try a');
  if (web) web.addEventListener('click', function (e) {
    T.once('tap-browser-link');
    e.preventDefault();                       // give the ping a moment before leaving the page
    var href = web.href;
    setTimeout(function () { location.href = href; }, 150);
  });
})();
