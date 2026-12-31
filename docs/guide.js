const links = [...document.querySelectorAll('nav a')]
function markSection() {
  const current =
    links
      .filter((link) => document.querySelector(link.hash).getBoundingClientRect().top <= 130)
      .at(-1) ?? links[0]
  for (const link of links) {
    if (link === current) link.setAttribute('aria-current', 'location')
    else link.removeAttribute('aria-current')
  }
}
addEventListener('scroll', markSection, { passive: true })
markSection()
for (const block of document.querySelectorAll('pre')) {
  const code = block.querySelector('code')
  const button = document.createElement('button')
  button.textContent = 'Copy'
  button.setAttribute('aria-live', 'polite')
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(code.textContent)
      button.textContent = 'Copied'
    } catch {
      window.getSelection().selectAllChildren(code)
      button.textContent = 'Selected'
    }
    setTimeout(() => (button.textContent = 'Copy'), 1600)
  }
  block.append(button)
}
