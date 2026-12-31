import React from 'react'
import {
  Svg,
  Path,
  Rect,
  Text,
  Polyline,
  Line,
  Circle,
  Ellipse,
  Polygon,
  G,
} from 'react-native-svg'
import styles from './styles.js'

const types = {
  svg: Svg,
  path: Path,
  rect: Rect,
  text: Text,
  polyline: Polyline,
  line: Line,
  circle: Circle,
  ellipse: Ellipse,
  polygon: Polygon,
  g: G,
}
const camel = (key) => key.replace(/-([a-z])/g, (_, c) => c.toUpperCase())

export function svg(tag, attrs = {}, ...children) {
  const node = { tag, attrs, children }
  if (tag !== 'svg') return node
  const classes = String(attrs.class ?? '').split(/\s+/)
  function draw(item, key) {
    if (typeof item !== 'object') return item
    const { tag, attrs, children } = item
    if (!types[tag]) throw Error('Unsupported SVG element ' + tag)
    const props = { key }
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class' || k === 'role') continue
      props[k === 'aria-label' ? 'accessibilityLabel' : camel(k)] = v
    }
    if (tag === 'svg') {
      const [, , width, height] = String(attrs.viewBox).split(/[ ,]+/).map(Number)
      props.accessibilityRole = 'image'
      props.style = classes.map((c) => styles[c])
      if (width > 0 && height > 0 && attrs.height == null) {
        props.width = '100%'
        props.style.push({ aspectRatio: width / height })
      }
    } else {
      const selectors = [
        tag,
        ...String(attrs.class ?? '')
          .split(/\s+/)
          .filter(Boolean)
          .map((c) => '.' + c),
      ]
      for (const c of classes)
        for (const sel of selectors) {
          const css = styles['$.' + c + ' ' + sel]
          if (css)
            for (const [k, v] of Object.entries(css))
              if (/^(fill|stroke|font)/.test(k)) props[k] = v
        }
    }
    return React.createElement(types[tag], props, ...children.flat().map(draw))
  }
  return draw(node, 0)
}
