import React from 'react'
import {
  Svg,
  Path,
  Rect,
  Text,
  TSpan,
  Polyline,
  Line,
  Circle,
  Ellipse,
  Polygon,
  G,
} from 'react-native-svg'
import { element, renderers } from './runtime.js'

const types = {
  path: Path,
  rect: Rect,
  text: Text,
  tspan: TSpan,
  polyline: Polyline,
  line: Line,
  circle: Circle,
  ellipse: Ellipse,
  polygon: Polygon,
  g: G,
}
const camel = (key) => key.replace(/-([a-z])/g, (_, c) => c.toUpperCase())
const DRAWN = /^(fill|stroke|font|opacity)/
const DROPPED = /^(class|className|role|xmlns|style|aria-hidden)$/

function attributes(node) {
  const props = {}
  for (const [key, value] of Object.entries(node.attrs)) {
    if (DROPPED.test(key)) continue
    props[key === 'aria-label' ? 'accessibilityLabel' : camel(key)] = value
  }
  return props
}
renderers.svg = (root, key, styleOf, style) => {
  function draw(node, index) {
    if (typeof node !== 'object') return node
    const type = types[node.tag]
    if (!type) return null
    const css = styleOf(node)
    if (css.display === 'none') return null
    const props = { key: index, ...attributes(node) }
    for (const [name, value] of Object.entries(css)) if (DRAWN.test(name)) props[name] = value
    return React.createElement(type, props, ...node.children.map(draw))
  }
  const props = { key, accessibilityRole: 'image', ...attributes(root) }
  const css = styleOf(root)
  for (const [name, value] of Object.entries(css)) if (DRAWN.test(name)) props[name] = value
  const { color, ...box } = style
  // Android stops the app when an SVG size is not a number or a percentage.
  for (const side of ['width', 'height']) if (box[side] === 'auto') delete box[side]
  const [, , width, height] = String(root.attrs.viewBox ?? '').split(/[ ,]+/).map(Number)
  const isSet = (side) => box[side] != null || root.attrs[side] != null
  if (!isSet('width') && !isSet('height')) box.width = '100%'
  if (width > 0 && height > 0 && !(isSet('width') && isSet('height'))) box.aspectRatio ??= width / height
  props.color = color
  props.style = box
  for (const side of ['width', 'height']) if (box[side] != null) props[side] = box[side]
  return React.createElement(Svg, props, ...root.children.map(draw))
}

export const svg = (tag, attrs, ...children) => element(tag, attrs, ...children)
