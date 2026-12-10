// Guest list on event, invite and pass pages. Everyone sees initials; a visitor holding an entry pass for
// this event sees full names. The pass key is kept on this device only, after the pass page has been opened.
(function () {
  'use strict';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function hue(s) { var h = 7; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360; return h; }
  function av(g, n) { return '<span aria-hidden="true" style="--h:' + hue(g.n || g.i) + ';--n:' + n + '">' + esc(g.i) + '</span>'; }
  window.MLGuests = function (box, eventId, o) {
    o = o || {}; var p = o.pass || '';
    try { if (p) localStorage.setItem('ml-pass-' + eventId, p); else p = localStorage.getItem('ml-pass-' + eventId) || ''; } catch (e) {}
    var q = '/api/public/guests?e=' + encodeURIComponent(eventId) + (p ? '&p=' + encodeURIComponent(p) : '') + (o.invite ? '&t=' + encodeURIComponent(o.invite) : '');
    fetch(q).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.enabled || !j.going) return;
      // The page shows a few faces and a count; everybody else is one tap away, in a card of its own.
      var listed = j.guests.reduce(function (n, g) { return n + (g.g || 1); }, 0), more = j.going - listed, SHOW = 6;
      var head = '<h2><b>' + j.going + '</b> going</h2>';
      if (!j.guests.length) { box.innerHTML = head + '<small>Names are visible to confirmed guests.</small>'; box.hidden = false; return; }
      var rest = j.going - Math.min(j.guests.length, SHOW);
      box.innerHTML = head + '<button type="button" class="g-peek" aria-haspopup="dialog"><span class="g-av">' + j.guests.slice(0, SHOW).map(av).join('') + (rest > 0 ? '<span class="more" style="--n:' + SHOW + '">+' + rest + '</span>' : '') + '</span><span class="g-see">See more</span></button>';
      var card = null;
      function open() {
        if (!card) {
          card = document.createElement('dialog'); card.className = 'g-card'; card.setAttribute('aria-label', 'Guest list');
          card.innerHTML = '<div class="g-card-in"><div class="g-card-top"><h2><b>' + j.going + '</b> going</h2><button type="button" class="g-x" aria-label="Close">×</button></div>' +
            (j.names ? '<ul class="g-names">' + j.guests.map(function (g) { return '<li>' + av(g, 0) + '<span class="nm">' + esc(g.n) + (g.g > 1 ? ' +' + (g.g - 1) : '') + '</span></li>'; }).join('') + '</ul>' + (more > 0 ? '<small>and ' + more + ' more</small>' : '')
              : '<div class="g-av all">' + j.guests.map(function (g) { return av(g, 0); }).join('') + '</div>' + (more > 0 ? '<small>and ' + more + ' more</small>' : '') + '<small>Names are visible to confirmed guests.</small>') + '</div>';
          document.body.appendChild(card);
          card.querySelector('.g-x').addEventListener('click', function () { card.close(); });
          card.addEventListener('click', function (ev) { if (ev.target === card) card.close(); }); // a tap outside the card
        }
        if (card.showModal) card.showModal(); else card.setAttribute('open', '');
      }
      box.querySelector('.g-peek').addEventListener('click', open);
      box.hidden = false;
    }).catch(function () {});
  };
})();
