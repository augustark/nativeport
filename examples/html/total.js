export const totalRows = (rows) => [...rows].reduce((sum, row) => sum + Number(row.lastElementChild.textContent), 0)
