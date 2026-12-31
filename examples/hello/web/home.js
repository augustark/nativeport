import { el } from './dom.js'
import { greeting } from './message.js'

export function welcome() {
  const element = el('section', { className: 'card' })
  return {
    element,
    show(name) {
      element.replaceChildren(el('h2', { className: 'title' }, greeting(name)))
    },
  }
}
