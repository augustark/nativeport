// Browser globals that React Native also provides.
export const NATIVE_GLOBALS = new Set([
  'console', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame',
  'cancelAnimationFrame', 'fetch', 'performance', 'queueMicrotask', 'AbortController',
])
// Element members with no counterpart in templates/runtime.js: markup strings and layout measurement.
export const UNSUPPORTED_DOM =
  /^(innerHTML|outerHTML|insertAdjacentHTML|insertAdjacentElement|cloneNode|attachShadow|getBoundingClientRect|getClientRects|(offset|client|scroll)(Width|Height|Top|Left)|setPointerCapture|releasePointerCapture)$/
export const UNSUPPORTED_TAGS = /^(canvas|video|audio|iframe|object|embed|script|style|template|slot|map|area)$/
export const UNSUPPORTED_INPUTS = /^(file|range|color|image)$/
export const SUPPORTED_EVENTS =
  /^(click|input|change|submit|reset|close|toggle|focus|blur|keydown)$/
