import React from 'react'
import { View, Text, Pressable, TextInput, Modal } from 'react-native'
import styles from './styles.js'

export const Navigation = React.createContext(null)
function Link({ href, ...props }) {
  const navigate = React.useContext(Navigation)
  return React.createElement(Pressable, {
    ...props,
    accessibilityRole: 'link',
    onPress: () => navigate?.(href),
  })
}

export function element(tag, attrs = {}, ...children) {
  return {
    tag,
    attrs,
    children,
    replaceChildren(...next) {
      this.children = next
    },
    classList: {
      contains: (name) =>
        String(attrs.className ?? '')
          .split(/\s+/)
          .includes(name),
    },
  }
}

function textStyle(style) {
  return Object.fromEntries(
    Object.entries(style).filter(([k]) =>
      /^(color|font\w+|letterSpacing|lineHeight|textAlign)$/.test(k),
    ),
  )
}

export function display(value, key = 0, inline = false, parent = {}) {
  if (Array.isArray(value))
    return value
      .flat(Infinity)
      .map((item, i) => display(item, i, inline, parent))
  if (value == null || typeof value === 'boolean') return null
  if (React.isValidElement(value))
    return value.key == null ? React.cloneElement(value, { key }) : value
  if (typeof value !== 'object')
    return inline
      ? value
      : React.createElement(
          Text,
          { key, style: parent.font ?? styles.$body },
          value,
        )
  const { tag, attrs: a, children } = value
  if (!tag || !a) throw new Error('Provide a React element or NativePort node')
  if (value.hidden ?? a.hidden) return null
  const submit = a.onsubmit ?? a.onSubmit ?? parent.submit
  const press =
    a.onclick ??
    a.onClick ??
    (a.type === 'submit' && submit
      ? () => submit({ preventDefault() {} })
      : undefined)
  let type =
    tag === 'a' && a.href
      ? Link
      : tag === 'button' || press
        ? Pressable
        : /^(span|p|strong|small|label|h[1-6]|b)$/.test(tag)
          ? Text
          : /^(input|textarea)$/.test(tag)
            ? TextInput
            : View
  if (type === Text && children.some((child) => child?.tag === 'button'))
    type = View
  const classes = String(a.className ?? '')
    .split(/\s+/)
    .filter(Boolean)
  const style = { ...styles['$' + tag] }
  for (const name of classes)
    if (Object.hasOwn(styles, name)) Object.assign(style, styles[name])
  if (tag === 'tr') style.flexDirection = 'row'
  if (tag === 'td' || tag === 'th')
    Object.assign(style, { flex: 1, paddingVertical: 6 })
  if (tag === 'th') style.fontWeight = '700'
  const selectors = [
    tag,
    ...classes.map((c) => '.' + c),
    ...classes.map((c) => tag + '.' + c),
  ]
  for (const name of parent.ancestors ?? []) {
    for (const sel of selectors)
      Object.assign(style, styles['$.' + name + ' ' + sel])
  }
  for (const name of parent.classes ?? []) {
    for (const sel of selectors)
      Object.assign(style, styles['$.' + name + ' > ' + sel])
  }
  if (tag === 'button') style.justifyContent ??= 'center'
  if (typeof a.style === 'object') Object.assign(style, a.style)
  else if (
    typeof a.style === 'string' &&
    /^left: [\d.]+%; translate: -[\d.]+%$/.test(a.style)
  ) {
    const [offset, shift] = a.style.match(/[\d.]+/g).map(Number)
    Object.assign(style, {
      position: 'absolute',
      left: offset + '%',
      transform: [{ translateX: -shift + '%' }],
    })
  } else if (
    typeof a.style === 'string' &&
    /^(left|width): [\d.]+%$/.test(a.style)
  ) {
    const [field, value] = a.style.split(': ')
    style[field] = value
  } else if (/^opacity:\s*[\d.]+$/.test(a.style))
    style.opacity = Number(a.style.split(':')[1])
  const { gridLabel, gridColumns } = style
  delete style.gridLabel
  delete style.gridColumns
  const font = {
    ...(parent.font ?? textStyle(styles.$body ?? {})),
    ...textStyle(style),
  }
  const context = {
    classes,
    ancestors: [...(parent.ancestors ?? []), ...classes],
    font,
    submit,
  }
  const props = {
    key: a.key ?? key,
    style: type === Text ? { ...font, ...style } : style,
    accessibilityLabel: a['aria-label'],
  }
  if (tag === 'dialog')
    return React.createElement(
      Modal,
      { key, visible: Boolean(a.open), onRequestClose: a.onclose },
      React.createElement(View, props, display(children, 0, false, context)),
    )
  if (type === Link) props.href = a.href
  if (type === Pressable)
    Object.assign(props, {
      onPress: press,
      disabled: a.disabled,
      accessibilityRole: 'button',
    })
  if (type === TextInput) {
    const change = a.oninput ?? a.onchange ?? a.onChange
    return React.createElement(type, {
      ...props,
      style: { ...font, ...style },
      multiline: tag === 'textarea',
      editable: !a.disabled,
      keyboardType:
        a.type === 'number'
          ? 'decimal-pad'
          : a.type === 'email'
            ? 'email-address'
            : 'default',
      placeholder: a.placeholder,
      defaultValue: a.value == null ? undefined : String(a.value),
      onSubmitEditing: submit && (() => submit({ preventDefault() {} })),
      onChangeText:
        change &&
        ((text) =>
          change({ target: { value: text }, currentTarget: { value: text } })),
    })
  }
  if (gridColumns && gridLabel) {
    const nodes = children.flat(Infinity),
      rows = []
    for (let i = 0; i < nodes.length; i += gridColumns + 1) {
      const cells = nodes
        .slice(i, i + gridColumns + 1)
        .map((item, j) =>
          React.createElement(
            View,
            { key: j, style: j ? { flex: 1 } : { width: gridLabel } },
            display(item, j, false, context),
          ),
        )
      rows.push(
        React.createElement(
          View,
          {
            key: i,
            style: {
              flexDirection: 'row',
              alignItems: 'center',
              columnGap: style.columnGap,
            },
          },
          cells,
        ),
      )
    }
    style.alignItems = 'stretch'
    return React.createElement(View, props, rows)
  }
  return React.createElement(
    type,
    props,
    display(children, 0, type === Text, context),
  )
}

const empty = []
export function useFactory(build, props) {
  const { args = empty, showArgs = empty, dependencies } = props
  const [, update] = React.useReducer((n) => n + 1, 0)
  const view = React.useMemo(() => {
    let ready = false
    function create(...values) {
      const node = element(...values)
      node.attrs = { ...node.attrs }
      node.addEventListener = (event, handler) => {
        const key = 'on' + event
        const previous = node.attrs[key]
        node.attrs[key] = (e) => {
          previous?.(e)
          handler(e)
        }
      }
      Object.defineProperty(node, 'textContent', {
        get: () => node.children.map((c) => c?.textContent ?? c).join(''),
        set: (value) =>
          node.replaceChildren(value == null ? '' : String(value)),
      })
      node.replaceChildren = (...next) => {
        node.children = next
        if (ready) update()
      }
      return node
    }
    const result = build(create, dependencies ?? {}, args)
    if (result.show) result.show(...showArgs)
    ready = true
    return result.element ?? result
  }, [args, showArgs, dependencies, build])
  return display(view)
}
