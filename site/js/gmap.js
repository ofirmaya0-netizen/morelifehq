// The members' map drawn by Google, behind the few functions the page already uses on its own map (MapLibre), so the page does
// not care which of the two is under it. Zooms are the page's: Google counts one more.
(function () {
  var R = 128 / Math.PI, X = function (lng) { return 128 + lng * Math.PI / 180 * R; }, Y = function (lat) { var s = Math.sin(lat * Math.PI / 180); return 128 - R * .5 * Math.log((1 + s) / (1 - s)); };
  var LAT = function (y) { return (2 * Math.atan(Math.exp((128 - y) / R)) - Math.PI / 2) * 180 / Math.PI; };
  // pale stone, white streets, no shops of others: the same drawing as our own map
  var LOOK = [['geometry', '#dfdcd5'], ['labels.text.fill', '#8e8a82'], ['labels.text.stroke', '#efece5']].map(function (x) { return { elementType: x[0], stylers: [{ color: x[1] }] }; }).concat([
    { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] }, { featureType: 'poi', stylers: [{ visibility: 'off' }] }, { featureType: 'poi.park', elementType: 'geometry', stylers: [{ visibility: 'on' }, { color: '#d3d3c8' }] }, { featureType: 'transit', stylers: [{ visibility: 'off' }] },
    { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#c3c8c8' }] }, { featureType: 'road.local', elementType: 'geometry', stylers: [{ color: '#eceae4' }] }, { featureType: 'road.arterial', elementType: 'geometry', stylers: [{ color: '#f4f2ed' }] }, { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#faf9f6' }] },
    { featureType: 'administrative', elementType: 'geometry', stylers: [{ visibility: 'off' }] }, { featureType: 'administrative.locality', elementType: 'labels.text.fill', stylers: [{ color: '#7d7970' }] }]);
  function GMap(o) {
    var me = this; this.box = o.container; this.pad = { top: 0, bottom: 0 }; this.g = new google.maps.Map(o.container, { center: { lng: o.center[0], lat: o.center[1] }, zoom: Math.round(o.zoom + 1), minZoom: o.minZoom + 1, maxZoom: o.maxZoom + 1, styles: LOOK, backgroundColor: '#dfdcd5', disableDefaultUI: true, clickableIcons: false, keyboardShortcuts: false, gestureHandling: 'greedy' });
    this.ev = {}; this.on('error', function () {}); this.g.addListener('bounds_changed', function () { me.say('move'); }); this.g.addListener('idle', function () { me.say('moveend'); });
  }
  GMap.prototype = {
    on: function (n, f) { (this.ev[n] = this.ev[n] || []).push(f); }, say: function (n) { (this.ev[n] || []).forEach(function (f) { f(); }); }, getContainer: function () { return this.box; }, getZoom: function () { return this.g.getZoom() - 1; }, setPadding: function (p) { this.pad = p; },
    // the wanted point goes to the middle of what the cards leave free
    mid: function (c, z) { var k = Math.pow(2, z), dy = ((this.pad.bottom || 0) - (this.pad.top || 0)) / 2 / k; return { lng: c[0], lat: LAT(Y(c[1]) + dy) }; },
    jumpTo: function (o) { var z = Math.round(o.zoom === undefined ? this.g.getZoom() : o.zoom + 1); this.g.setZoom(z); this.g.setCenter(this.mid(o.center, z)); },
    flyTo: function (o) { var z = Math.round(o.zoom === undefined ? this.g.getZoom() : o.zoom + 1); if (z !== this.g.getZoom()) this.g.setZoom(z); this.g.panTo(this.mid(o.center, z)); },
    project: function (l) { var c = this.g.getCenter(), k = Math.pow(2, this.g.getZoom()); return { x: this.box.clientWidth / 2 + (X(l[0]) - X(c.lng())) * k, y: this.box.clientHeight / 2 + (Y(l[1]) - Y(c.lat())) * k }; },
    addControl: function () {}, touchZoomRotate: { disableRotation: function () {} }, remove: function () { google.maps.event.clearInstanceListeners(this.g); this.ev = {}; this.box.innerHTML = ''; }
  };
  function Marker(o) { this.el = o.element; this.el.style.position = 'absolute'; this.el.style.left = '0'; this.el.style.top = '0'; }
  Marker.prototype = {
    setLngLat: function (l) { this.l = l; return this; }, getLngLat: function () { return this.l; }, getElement: function () { return this.el; }, remove: function () { if (this.v) this.v.setMap(null); this.v = null; },
    addTo: function (m) { var me = this, v = this.v = new google.maps.OverlayView(); v.onAdd = function () { v.getPanes().overlayMouseTarget.appendChild(me.el); google.maps.OverlayView.preventMapHitsFrom(me.el); }; v.draw = function () { var p = v.getProjection().fromLatLngToDivPixel(new google.maps.LatLng(me.l[1], me.l[0])); if (p) me.el.style.transform = 'translate(-50%,-50%) translate(' + Math.round(p.x) + 'px,' + Math.round(p.y) + 'px)'; }; v.onRemove = function () { me.el.remove(); }; v.setMap(m.g); return this; }
  };
  var wait = null;
  window.GMaps = { Map: GMap, Marker: Marker, load: function (key, lang, refused) {
    window.gm_authFailure = refused; // a key Google does not accept: said after the map is up
    return wait || (wait = new Promise(function (ok, no) { var j = document.createElement('script'), late = setTimeout(function () { wait = null; no(new Error('google maps')); }, 9000); window.gmapReady = function () { clearTimeout(late); ok(); }; j.async = true; j.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(key) + '&v=weekly&loading=async&callback=gmapReady&region=TR&language=' + lang; j.onerror = function () { clearTimeout(late); wait = null; no(new Error('google maps')); }; document.head.appendChild(j); }));
  } };
})();
