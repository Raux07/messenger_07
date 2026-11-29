// Chat colors: ready-made themes and custom colors. Loaded in <head>, so the
// saved theme is applied before the page is drawn (no flash of the old colors).
(function () {
  var PRESETS = [
    { id: 'mint',     name: 'Night Mint',  bg: '#020a2f', panel: '#122c4d', accent: '#689691' },
    { id: 'silver',   name: 'Night Silver', bg: '#020a2f', panel: '#122c4d', accent: '#a2a7b5' },
    { id: 'ocean',    name: 'Ocean Blue',  bg: '#021428', panel: '#0c3558', accent: '#4aa8ff' },
    { id: 'violet',   name: 'Violet',      bg: '#0d0a24', panel: '#231b4a', accent: '#9a8cff' },
    { id: 'forest',   name: 'Forest',      bg: '#04120d', panel: '#12332a', accent: '#4fb286' },
    { id: 'sunset',   name: 'Sunset',      bg: '#1a0b0e', panel: '#3a1a22', accent: '#e0805a' },
    { id: 'rose',     name: 'Rose',        bg: '#1c0a17', panel: '#43183a', accent: '#e879b9' },
    { id: 'graphite', name: 'Graphite',    bg: '#0b0c10', panel: '#1f2229', accent: '#c9ccd6' }
  ]
  var DEFAULT = PRESETS[0]
  var KEY = 'rm_theme'
  var HEX = /^#[0-9a-f]{6}$/i

  var toRgb = function (hex) {
    var n = parseInt(hex.slice(1), 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  }
  var toHex = function (c) {
    return '#' + c.map(function (v) {
      return Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')
    }).join('')
  }
  // Relative brightness, 0 (black) to 1 (white).
  var lum = function (hex) {
    var c = toRgb(hex).map(function (v) {
      v /= 255
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
    })
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  }
  // Too light a background would make the white text unreadable: darken it.
  var limit = function (hex, max) {
    var c = toRgb(hex)
    var k = 1
    while (lum(toHex(c.map(function (v) { return v * k }))) > max && k > 0.04) k -= 0.04
    return toHex(c.map(function (v) { return v * k }))
  }
  // Text on top of the accent color: dark or white, whichever reads better.
  var onAccent = function (accent) { return lum(accent) > 0.186 ? '#020a2f' : '#ffffff' }

  var presetById = function (id) {
    for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === id) return PRESETS[i]
    return null
  }

  // Accepts what was saved and returns a safe, complete theme.
  var clean = function (t) {
    if (!t || typeof t !== 'object') return DEFAULT
    if (t.id && t.id !== 'custom') return presetById(t.id) || DEFAULT
    if (HEX.test(t.bg) && HEX.test(t.panel) && HEX.test(t.accent)) {
      return { id: 'custom', name: 'Custom', bg: t.bg.toLowerCase(), panel: t.panel.toLowerCase(), accent: t.accent.toLowerCase() }
    }
    return DEFAULT
  }

  var load = function () {
    try {
      var saved = JSON.parse(localStorage.getItem(KEY))
      if (saved) return clean(saved)
      if (localStorage.getItem('rm_accent') === 'silver') return presetById('silver') // from the older setting
    } catch (e) {}
    return DEFAULT
  }

  var save = function (t) {
    try { localStorage.setItem(KEY, JSON.stringify(t.id === 'custom' ? t : { id: t.id })) } catch (e) {}
  }

  var apply = function (t) {
    t = clean(t)
    var bg = limit(t.bg, 0.06)
    var panel = limit(t.panel, 0.15)
    var style = document.documentElement.style
    style.setProperty('--color-night', bg)
    style.setProperty('--color-ocean', panel)
    style.setProperty('--color-mint', t.accent)
    style.setProperty('--bg-rgb', toRgb(bg).join(', '))
    style.setProperty('--panel-rgb', toRgb(panel).join(', '))
    style.setProperty('--accent-rgb', toRgb(t.accent).join(', '))
    style.setProperty('--on-accent', onAccent(t.accent))
    return t
  }

  window.RMTheme = { PRESETS: PRESETS, DEFAULT: DEFAULT, apply: apply, load: load, save: save, clean: clean, lum: lum, limit: limit }
  apply(load())
})()
