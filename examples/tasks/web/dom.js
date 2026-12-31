export function h(tag, properties = {}, ...children) {
  const node = document.createElement(tag)
  for (const [name, value] of Object.entries(properties)) {
    if (name in node) node[name] = value
    else node.setAttribute(name, value)
  }
  node.append(...children)
  return node
}
export const button = (text, onclick, properties = {}) =>
  h('button', { type: 'button', onclick, ...properties }, text)
