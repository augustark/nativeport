import React from 'react'
import { View, Text, Pressable, TextInput, Modal, Platform, KeyboardAvoidingView } from 'react-native'
import * as generated from 'native-output/screens/app/weightpage.js.jsx'
import {
  shiftDay,
  dayLabel,
  localDate,
} from 'native-output/core/app/trackers.js'
import {
  readingsOf,
  recentMedian,
  monthMedians,
  WEIGHT_NORMAL_READINGS,
  WEIGHT_MONTH_READINGS,
} from 'native-output/core/app/facts.js'
import { inShownUnit } from 'native-output/core/app/units.js'
import { startOfWeek } from 'native-output/core/app/workout.js'
import { dayAndMonth, monthName } from 'native-output/core/app/due.js'
import { display, element, Navigation } from 'native-output/drafts/runtime.js'
import styles, { setTheme } from 'native-output/drafts/styles.js'

export function sampleRecords(mode, kg, today = localDate()) {
  const days =
    mode === 'empty'
      ? []
      : mode === 'single'
        ? [0]
        : Array.from({ length: 32 }, (_, i) => 31 - i).filter(
            (i) => ![26, 21, 17, 11, 5, 4].includes(i),
          )
  return days.map((i) => {
    const date = shiftDay(today, -i)
    return {
      id: date + '/weight',
      trackerId: 'weight',
      date,
      value: i
        ? Number((70 + i * 0.045 + Math.sin(i * 1.6) * 0.48).toFixed(1))
        : kg,
    }
  })
}
export function WeightPreview({
  source,
  name,
  mode,
  kg,
  dark,
  records,
  onSave,
  navigate,
}) {
  const today = localDate()
  setTheme(dark ? 'dark' : 'light')

  const ink = styles.$body.color,
    muted = styles.muted.color
  const label = (text, style = {}) => (
    <Text
      style={{
        fontFamily: Platform.OS === 'web' ? 'Satoshi, sans-serif' : undefined,
        fontSize: 16,
        lineHeight: 23,
        color: ink,
        ...style,
      }}
    >
      {text}
    </Text>
  )
  const small = (text) =>
    label(text, { fontSize: 14, color: muted, marginTop: 9, lineHeight: 20 })
  const heading = (text) =>
    label(text, {
      fontFamily:
        Platform.OS === 'web' ? 'Bricolage Grotesque, sans-serif' : undefined,
      fontWeight: 700,
      fontSize: 20,
      marginTop: 22,
      marginBottom: 10,
    })
  const kilos = (n, u = 'kg') =>
    n == null ? 'Not yet' : n.toFixed(1) + ' ' + u
  const weightsIn = (rows) => readingsOf(inShownUnit(rows), 'weight', today)
  const row = (name, value) => (
    <View
      style={{
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingVertical: 13,
        borderBottomWidth: 1,
        borderColor: muted + '33',
      }}
    >
      {label(name)}
      {label(value, { fontWeight: '700' })}
    </View>
  )
  function historyWeeks(rows, openEditor) {
    if (!rows.length) return [label('No weights yet.')]
    const groups = new Map()
    for (const entry of [...weightsIn(rows)].reverse()) {
      const week = startOfWeek(entry[0])
      if (!groups.has(week)) groups.set(week, [])
      groups.get(week).push(entry)
    }
    return [...groups].map(([start, week]) => {
      const end = shiftDay(start, 6)
      const from =
        start.slice(0, 7) === end.slice(0, 7)
          ? Number(start.slice(8))
          : dayAndMonth(start)
      return (
        <View key={start}>
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'baseline',
            }}
          >
            {heading(from + ' to ' + dayAndMonth(end))}
            {small(week.length + ' reading' + (week.length === 1 ? '' : 's'))}
          </View>
          {week.map(([date, n]) => (
            <Pressable
              key={date}
              disabled={date !== today}
              onPress={openEditor}
            >
              {row(dayLabel(date, today), kilos(n))}
            </Pressable>
          ))}
        </View>
      )
    })
  }
  function usualSection(rows) {
    const readings = weightsIn(rows)
    const medians = monthMedians(readings, today, WEIGHT_MONTH_READINGS)
    return (
      <View>
        {heading('What is usual')}
        {row(
          'Normal weight',
          kilos(recentMedian(readings, today, WEIGHT_NORMAL_READINGS)),
        )}
        {row(
          'Middle of ' + monthName(today).split(' ')[0],
          kilos(medians.thisMonth),
        )}
        {row(
          'Middle of ' +
            monthName(shiftDay(today.slice(0, 7) + '-01', -1)).split(' ')[0],
          kilos(medians.lastMonth),
        )}
      </View>
    )
  }
  const dependencies = {
    usualSection,
    findingLink: () => null,
    findingsSection: () => small('Findings unavailable in preview.'),
  }

  const [editing, setEditing] = React.useState(false)
  const [value, setValue] = React.useState(String(kg))
  const valid =
    /^\d{1,3}(?:\.\d)?$/.test(value) &&
    Number(value) >= 1 &&
    Number(value) <= 999
  const save = () => {
    if (valid) {
      onSave(Number(value))
      setEditing(false)
    }
  }
  const Screen = generated[name]
  return (
    <View>
      <Screen
        key={source + kg + dark}
        dependencies={{
          ...dependencies,
          historyWeeks: (rows) => historyWeeks(rows, () => setEditing(true)),
        }}
        showArgs={[records]}
      />
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          setValue(String(kg))
          setEditing(true)
        }}
        style={{
          marginVertical: 22,
          backgroundColor: ink,
          padding: 13,
          borderRadius: 24,
          alignItems: 'center',
        }}
      >
        {label(mode === 'empty' ? 'Add weight' : 'Edit today’s weight', {
          color: dark ? '#0f1611' : '#fff',
        })}
      </Pressable>
      <Navigation.Provider value={(route) => navigate(route)}>
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-around',
            paddingBottom: 18,
          }}
        >
          {display(
            [
              ['overview', 'Overview'],
              ['historyView', 'History'],
              ['patternsView', 'Patterns'],
            ]
              .filter(([route]) => route !== source)
              .map(([href, text]) => element('a', { href }, text)),
          )}
        </View>
      </Navigation.Provider>
      <Modal
        onRequestClose={() => setEditing(false)}
        visible={editing}
        transparent
      >
        <KeyboardAvoidingView behavior="padding"
          style={{
            flex: 1,
            backgroundColor: '#0006',
            justifyContent: 'flex-end',
          }}
        >
          <View
            style={{
              padding: 22,
              backgroundColor: dark ? '#1a241d' : '#fff',
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
            }}
          >
            {heading('Today’s weight')}
            <TextInput
              accessibilityLabel="Weight in kg"
              keyboardType="decimal-pad"
              value={value}
              onChangeText={setValue}
              onSubmitEditing={save}
              style={{
                padding: 14,
                fontSize: 22,
                color: ink,
                borderColor: muted,
                borderWidth: 1,
                borderRadius: 12,
              }}
            />
            {small(
              valid
                ? 'Kilograms · Sample only'
                : 'Enter 1 to 999 kg with at most one decimal.',
            )}
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                marginTop: 20,
              }}
            >
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setValue(String(kg))
                  setEditing(false)
                }}
              >
                {label('Cancel')}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={!valid}
                onPress={save}
              >
                {label('Save sample', {
                  fontWeight: '700',
                  opacity: valid ? 1 : 0.4,
                })}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  )
}
