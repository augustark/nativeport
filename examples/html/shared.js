const byId = (id) => document.getElementById(id);
function greet(name) { byId('message').textContent = `Hello, ${name}`; }
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') byId('about').close(); });
