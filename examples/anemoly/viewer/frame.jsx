import React from 'react'
import { createRoot } from 'react-dom/client'
import * as web from 'web-source/weightpage.js'
import { WeightPreview, sampleRecords } from './Weight.jsx'
const { source, side, mode, kg } = window.sample
const records = sampleRecords(mode, kg)
const container = document.querySelector('#content')
const openEditor = () => parent.postMessage('edit-sample', '*')
if (side === 'original') {
  const page = web[source](() => {})
  container.append(page.element)
  page.show(records)
  container.addEventListener(
    'click',
    (e) => {
      if (!e.target.closest('button,a')) return
      e.preventDefault()
      e.stopPropagation()
      if (
        e.target
          .closest('button')
          ?.getAttribute('aria-label')
          ?.includes('Today')
      )
        openEditor()
      else parent.postMessage('read-only', '*')
    },
    true,
  )
} else {
  createRoot(container).render(
    <WeightPreview
      {...window.sample}
      records={records}
      navigate={(route) => parent.postMessage({ route }, '*')}
      onSave={(sampleKg) => parent.postMessage({ sampleKg }, '*')}
    />,
  )
}
