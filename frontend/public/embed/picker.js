/* Booking picker inside the embed <iframe> (served at /api/public/booking-embed/:token/page).
 * No dependencies. Talks to its host page with the VANA postMessage envelope; see
 * docs-internal/booking-embed-v2.md. Every DOM write below goes through textContent. */
(function () {
  'use strict'
  var cfg = JSON.parse(document.getElementById('vana-config').textContent)
  var app = document.getElementById('app')
  var api = '/api/public/booking-embed/' + cfg.token
  var inFrame = window.parent !== window
  var allowed = cfg.allowedOrigins
  var locale = cfg.locale
  var layout = 'inline'
  var detectedZone = Intl.DateTimeFormat().resolvedOptions().timeZone || cfg.companyZone
  var state = { zone: detectedZone, slots: null, status: 'loading', day: null, slot: null, error: null, busy: false, done: null }

  function t(key, params) {
    var texts = cfg.strings[locale] || cfg.strings.ro
    return String(texts[key] || key).replace(/\{\{(\w+)\}\}/g, function (m, name) {
      return params && name in params ? params[name] : m
    })
  }
  function tag() {
    return locale === 'ro' ? 'ro-RO' : 'en-GB'
  }
  function fmt(iso, options) {
    options.timeZone = state.zone
    return new Intl.DateTimeFormat(tag(), options).format(new Date(iso))
  }
  function dayKey(iso) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: state.zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
  }
  function when(iso) {
    return fmt(iso, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
  }

  function h(name, attrs) {
    var el = document.createElement(name)
    for (var key in attrs || {}) {
      var value = attrs[key]
      if (value === false || value == null) continue
      if (key === 'text') el.textContent = value
      else if (key.slice(0, 2) === 'on') el.addEventListener(key.slice(2), value)
      else el.setAttribute(key, value === true ? '' : value)
    }
    for (var i = 2; i < arguments.length; i++) if (arguments[i]) el.appendChild(arguments[i])
    return el
  }

  // The host can only be one of the allowed origins (frame-ancestors), so '*' is the fallback
  // for browsers without ancestorOrigins, not an open door.
  function post(type, data) {
    if (!inFrame) return
    var ancestor = location.ancestorOrigins && location.ancestorOrigins[0]
    var target = ancestor && allowed.indexOf(ancestor) !== -1 ? ancestor : allowed.length === 1 ? allowed[0] : '*'
    window.parent.postMessage({ originator: 'VANA', type: type, data: data }, target)
  }

  function zones() {
    var list = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []
    ;[detectedZone, cfg.companyZone, state.zone].forEach(function (zone) {
      if (list.indexOf(zone) === -1) list = list.concat(zone)
    })
    return list
  }

  function load() {
    state.status = 'loading'
    render()
    fetch(api + '/slots?days=14')
      .then(function (res) { return res.ok ? res.json() : Promise.reject(res) })
      .then(function (body) {
        state.slots = body.data.slots
        state.status = state.slots.length ? 'ready' : 'empty'
        state.day = state.slots.length ? dayKey(state.slots[0].start) : null
        render()
      })
      .catch(function () {
        state.status = 'empty'
        render()
      })
  }

  function zoneField() {
    var select = h('select', { id: 'zone', onchange: function (e) { state.zone = e.target.value; state.day = state.slots.length ? dayKey(state.slots[0].start) : null; state.slot = null; render() } })
    zones().forEach(function (zone) {
      select.appendChild(h('option', { value: zone, text: zone, selected: zone === state.zone }))
    })
    return h('div', { class: 'zone' },
      h('label', { for: 'zone', text: t('zoneLabel') }),
      select,
      state.zone !== cfg.companyZone ? h('p', { class: 'hint', text: t('companyZone', { zone: cfg.companyZone }) }) : null,
    )
  }

  function days() {
    var order = []
    var byDay = {}
    state.slots.forEach(function (slot) {
      var key = dayKey(slot.start)
      if (!byDay[key]) { byDay[key] = []; order.push(key) }
      byDay[key].push(slot)
    })
    return { order: order, byDay: byDay }
  }

  function pickView() {
    var grouped = days()
    if (grouped.order.indexOf(state.day) === -1) state.day = grouped.order[0]
    var dayRow = h('div', { class: 'days', role: 'group', 'aria-label': t('dayLabel') })
    grouped.order.forEach(function (key) {
      var first = grouped.byDay[key][0].start
      dayRow.appendChild(h('button', {
        type: 'button', class: 'day', 'aria-pressed': String(key === state.day),
        onclick: function () { state.day = key; render() },
      }, h('span', { text: fmt(first, { weekday: 'short' }) }), h('strong', { text: fmt(first, { day: '2-digit', month: '2-digit' }) })))
    })
    var timeRow = h('div', { class: 'times', role: 'group', 'aria-label': t('timeLabel') })
    grouped.byDay[state.day].forEach(function (slot) {
      timeRow.appendChild(h('button', {
        type: 'button', class: 'time',
        onclick: function () { state.slot = slot; state.error = null; render() },
        text: fmt(slot.start, { hour: '2-digit', minute: '2-digit' }),
      }))
    })
    return h('div', null, zoneField(), h('h2', { text: t('dayLabel') }), dayRow, h('h2', { text: t('timeLabel') }), timeRow)
  }

  function field(name, label, control) {
    return h('div', { class: 'field' }, h('label', { for: 'f-' + name, text: label }), control)
  }

  function formView() {
    var error = state.error ? h('p', { class: 'error', role: 'alert', text: t(state.error) }) : null
    var form = h('form', { onsubmit: submit },
      h('div', { class: 'row' },
        h('h2', { text: t('formTitle', { when: when(state.slot.start) }) }),
        h('button', { type: 'button', class: 'link', text: t('change'), onclick: function () { state.slot = null; state.error = null; render() } }),
      ),
      state.zone !== cfg.companyZone ? h('p', { class: 'hint', text: state.zone + ' · ' + t('companyZone', { zone: cfg.companyZone }) }) : null,
      // Honeypot: hidden from people, filled by bots.
      h('input', { type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true', class: 'trap' }),
      field('name', t('name'), h('input', { id: 'f-name', name: 'name', autocomplete: 'name', required: true, minlength: '2', maxlength: '120' })),
      field('email', t('email'), h('input', { id: 'f-email', name: 'email', type: 'email', autocomplete: 'email', required: true, maxlength: '254' })),
      field('company', t('company'), h('input', { id: 'f-company', name: 'company', autocomplete: 'organization', maxlength: '160' })),
      field('topic', t('topic'), h('textarea', { id: 'f-topic', name: 'topic', rows: '3', required: true, minlength: '5', maxlength: '1000' })),
      h('label', { class: 'consent' }, h('input', { type: 'checkbox', name: 'consent', required: true }), h('span', { text: t('consent') })),
      error,
      h('button', { type: 'submit', class: 'primary', disabled: state.busy, text: state.busy ? t('submitting') : t('submit') }),
    )
    return form
  }

  function doneView() {
    return h('div', { class: 'done', role: 'status' },
      h('h2', { text: t('doneTitle') }),
      h('p', { text: t('doneBody', { when: when(state.done.start) }) }),
      layout !== 'inline' ? h('button', { type: 'button', class: 'primary', text: t('close'), onclick: function () { post('closeModal', {}) } }) : null,
    )
  }

  function render() {
    var view
    if (state.done) view = doneView()
    else if (state.status === 'loading') view = h('p', { role: 'status', class: 'hint', text: t('loading') })
    else if (state.status === 'empty') view = h('p', { class: 'hint', text: t('noSlots') })
    else view = state.slot ? formView() : pickView()
    app.textContent = ''
    if (layout !== 'inline' && !state.done) app.appendChild(h('button', { type: 'button', class: 'close', 'aria-label': t('close'), text: '\u00d7', onclick: function () { post('closeModal', {}) } }))
    app.appendChild(view)
    document.documentElement.lang = locale
  }

  function submit(event) {
    event.preventDefault()
    if (state.busy) return
    var data = new FormData(event.target)
    var start = state.slot.start
    state.busy = true
    state.error = null
    render()
    fetch(api + '/book', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        start: start,
        name: String(data.get('name')).trim(),
        email: String(data.get('email')).trim(),
        company: String(data.get('company')).trim() || undefined,
        topic: String(data.get('topic')).trim(),
        consent: true,
        locale: locale,
        visitorTimeZone: state.zone,
        website: String(data.get('website') || ''),
      }),
    })
      .then(function (res) { return res.json().then(function (body) { return { ok: res.ok, body: body } }) })
      .then(function (result) {
        state.busy = false
        if (result.ok) {
          state.done = { start: start }
          render()
          post('bookingConfirmed', { bookingId: result.body.data.bookingId, startIso: result.body.data.start, endIso: result.body.data.end || null, visitorTimeZone: state.zone })
          return
        }
        var code = result.body && result.body.error
        state.error = code === 'slot_taken' ? 'errorSlotTaken' : code === 'daily_cap' ? 'errorDailyCap' : code === 'validation' ? 'errorValidation' : 'errorGeneric'
        if (code === 'slot_taken') { state.slot = null; load(); return }
        render()
      })
      .catch(function () {
        state.busy = false
        state.error = 'errorGeneric'
        render()
      })
  }

  window.addEventListener('message', function (event) {
    var msg = event.data
    if (event.source !== window.parent || allowed.indexOf(event.origin) === -1) return
    if (!msg || msg.originator !== 'VANA' || msg.type !== 'ui' || !msg.data) return
    var ui = msg.data
    if (ui.theme === 'light' || ui.theme === 'dark' || ui.theme === 'auto') document.documentElement.setAttribute('data-theme', ui.theme)
    if (typeof ui.accentColor === 'string' && /^#[0-9a-f]{3,8}$/i.test(ui.accentColor)) document.documentElement.style.setProperty('--accent', ui.accentColor)
    if (ui.locale === 'ro' || ui.locale === 'en') locale = ui.locale
    if (ui.layout === 'inline' || ui.layout === 'modal' || ui.layout === 'floating') layout = ui.layout
    render()
  })

  if (typeof ResizeObserver === 'function') {
    var last = ''
    new ResizeObserver(function () {
      var size = { width: Math.ceil(document.body.getBoundingClientRect().width), height: Math.ceil(document.body.getBoundingClientRect().height) }
      if (JSON.stringify(size) !== last) {
        last = JSON.stringify(size)
        post('__dimensionChanged', size)
      }
    }).observe(document.body)
  }

  load()
  post('__iframeReady', { version: 2 })
})()
