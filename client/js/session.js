// The signed-in session. "Stay signed in" keeps it in localStorage (survives closing the
// browser, until the 12-hour pass expires); otherwise it only lives in this tab.
(function () {
  var read = function (key) {
    var v = null
    try { v = sessionStorage.getItem(key) } catch (e) {}
    if (v === null) { try { v = localStorage.getItem(key) } catch (e) {} }
    return v
  }
  var write = function (store, token, user) {
    try { store.setItem('rm_token', token); store.setItem('rm_user', user); return true } catch (e) { return false }
  }
  var wipe = function (store) {
    try { store.removeItem('rm_token'); store.removeItem('rm_user') } catch (e) {}
  }

  window.RMSession = {
    token: function () { return read('rm_token') },
    user: function () { return read('rm_user') },
    set: function (token, user, remember) {
      if (remember) {
        wipe(sessionStorage)
        if (!write(localStorage, token, user)) write(sessionStorage, token, user)
      } else {
        write(sessionStorage, token, user)
      }
    },
    clear: function () { wipe(sessionStorage); wipe(localStorage) }
  }
})()
