import { h, button } from './dom.js'

const FILTERS = ['All', 'Open', 'Done']
let nextId = 3
const plural = (count) => count + (count === 1 ? ' task' : ' tasks')

export function taskBoard() {
  let tasks = [
    { id: 1, name: 'Water the plants', isDone: false, area: 'Home' },
    { id: 2, name: 'Send the quarterly invoice to the accountant before Friday', isDone: true, area: 'Work' },
  ]
  let filter = 'All'
  const summary = h('p', { className: 'summary', 'aria-live': 'polite' })
  const list = h('ul', { id: 'list', role: 'list' })
  const filters = h('div', { className: 'filters', role: 'group' })
  const name = h('input', { type: 'text', placeholder: 'New task', maxLength: 80, 'aria-label': 'Task name' })
  const area = h('select', { 'aria-label': 'Area' }, h('option', {}, 'Home'), h('option', {}, 'Work'))
  const urgent = h('input', { type: 'checkbox', 'aria-label': 'Urgent' })
  const message = h('p', { className: 'message', hidden: true })

  function row(task) {
    const remove = button('Remove', () => { tasks = tasks.filter((t) => t !== task); draw() }, { className: 'quiet' })
    const item = h('li', { className: 'task', 'data-id': task.id },
      h('span', { className: 'name' }, h('b', {}, task.area), ' ', task.name), remove)
    item.classList.toggle('done', task.isDone)
    return item
  }
  function draw() {
    const shown = tasks.filter((t) => filter === 'All' || t.isDone === (filter === 'Done'))
    list.replaceChildren(...shown.map(row))
    summary.textContent = plural(shown.length)
    filters.replaceChildren(...FILTERS.map((label) =>
      button(label, () => { filter = label; draw() }, { 'aria-pressed': label === filter })))
  }
  function add(event) {
    event.preventDefault()
    message.hidden = Boolean(name.value.trim())
    message.textContent = 'Enter a name first.'
    if (!name.value.trim()) return
    tasks.push({ id: nextId++, name: name.value + (urgent.checked ? '!' : ''), isDone: false, area: area.value })
    name.value = ''
    draw()
  }
  draw()
  return h('section', { className: 'board' },
    h('header', {}, h('h1', {}, 'Tasks'), h('a', { href: '#help' }, 'Help')),
    summary,
    filters,
    list,
    h('form', { onsubmit: add, noValidate: true, className: 'add' }, name, area, urgent, h('button', { className: 'main' }, 'Add'), message),
    h('div', { className: 'stats' },
      h('div', { className: 'stat' }, h('strong', {}, '12'), h('span', {}, 'this week')),
      h('div', { className: 'stat' }, h('strong', {}, '48'), h('span', {}, 'this month')),
      h('div', { className: 'stat' }, h('strong', {}, '3'), h('span', {}, 'late'))),
    h('details', { className: 'about' }, h('summary', {}, 'About this list'), h('p', {}, 'Tasks stay on this device.')))
}
