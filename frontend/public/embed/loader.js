/* VanaDash booking embed loader. No dependencies.
 *
 *   <script src="https://dash.example.com/embed/loader.js" data-token="pk_book_..." data-mode="inline" async></script>
 *
 * data-mode:  inline (default: fills #vana-booking), floating (a fixed button), modal (nothing is
 *             drawn; any element with data-vana-booking-token="pk_book_..." opens the dialog).
 * Optional:   data-theme (light|dark|auto), data-accent (#rrggbb), data-lang (ro|en),
 *             data-label (floating button text), data-target (inline container selector).
 * Events:     document fires "vana-booking:confirmed" with { bookingId, startIso, endIso, visitorTimeZone }.
 */
(function () {
  'use strict'
  var script = document.currentScript
  if (!script || window.VanaBooking) return
  var base = new URL(script.src).origin
  var opts = {
    token: script.getAttribute('data-token'),
    mode: script.getAttribute('data-mode') || 'inline',
    theme: script.getAttribute('data-theme') || 'auto',
    accent: script.getAttribute('data-accent'),
    lang: script.getAttribute('data-lang'),
    label: script.getAttribute('data-label') || 'Book a call',
    target: script.getAttribute('data-target') || '#vana-booking',
  }
  var open = null

  function mount(host, token, layout, onClose) {
    var frame = document.createElement('iframe')
    frame.src = base + '/api/public/booking-embed/' + encodeURIComponent(token) + '/page' + (opts.lang ? '?lang=' + encodeURIComponent(opts.lang) : '')
    frame.title = 'Booking'
    frame.style.cssText = 'width:100%;border:0;display:block;height:' + (layout === 'inline' ? '420px' : '560px')
    frame.setAttribute('loading', 'lazy')
    function onMessage(event) {
      var msg = event.data
      if (event.origin !== base || event.source !== frame.contentWindow || !msg || msg.originator !== 'VANA') return
      if (msg.type === '__iframeReady') {
        var ui = { theme: opts.theme, layout: layout }
        if (opts.accent) ui.accentColor = opts.accent
        if (opts.lang) ui.locale = opts.lang
        frame.contentWindow.postMessage({ originator: 'VANA', type: 'ui', data: ui }, base)
      } else if (msg.type === '__dimensionChanged' && msg.data) {
        var max = layout === 'inline' ? Infinity : window.innerHeight * 0.9
        frame.style.height = Math.min(msg.data.height, max) + 'px'
      } else if (msg.type === 'bookingConfirmed') {
        document.dispatchEvent(new CustomEvent('vana-booking:confirmed', { detail: msg.data }))
      } else if (msg.type === 'closeModal' && onClose) {
        onClose()
      }
    }
    window.addEventListener('message', onMessage)
    host.appendChild(frame)
    return function () {
      window.removeEventListener('message', onMessage)
      frame.remove()
    }
  }

  function close() {
    if (open) open()
  }

  function openModal(token) {
    close()
    var dialog = document.createElement('dialog')
    dialog.style.cssText = 'width:min(560px,96vw);max-height:96vh;padding:0;border:0;border-radius:12px;overflow:hidden'
    var unmount = mount(dialog, token, 'modal', close)
    open = function () {
      unmount()
      dialog.close()
      dialog.remove()
      open = null
    }
    // Esc fires "cancel" then "close"; a click on the backdrop lands on the dialog itself.
    dialog.addEventListener('close', function () { if (open) open() })
    dialog.addEventListener('click', function (e) { if (e.target === dialog) close() })
    document.body.appendChild(dialog)
    dialog.showModal()
  }

  function start() {
    if (opts.mode === 'inline') {
      var container = document.querySelector(opts.target)
      if (container && opts.token) mount(container, opts.token, 'inline')
    } else if (opts.mode === 'floating' && opts.token) {
      var button = document.createElement('button')
      button.type = 'button'
      button.textContent = opts.label
      button.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483000;min-height:44px;padding:0 18px;font:600 15px system-ui,sans-serif;color:#fff;background:' + (opts.accent || '#2457c5') + ';border:0;border-radius:999px;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.25)'
      button.addEventListener('click', function () { openModal(opts.token) })
      document.body.appendChild(button)
    }
    document.addEventListener('click', function (e) {
      var trigger = e.target.closest && e.target.closest('[data-vana-booking-token]')
      if (!trigger) return
      e.preventDefault()
      openModal(trigger.getAttribute('data-vana-booking-token'))
    })
  }

  window.VanaBooking = { open: openModal, close: close }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start)
  else start()
})()
