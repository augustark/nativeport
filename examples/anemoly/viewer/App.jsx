import React, { useState } from 'react'
import { ScrollView, Text, useColorScheme, StatusBar } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { WeightPreview, sampleRecords } from './Weight.jsx'

const screens = {
  overview: ['Overview', 'WeightOverview'],
  historyView: ['History', 'WeightHistoryView'],
  patternsView: ['Patterns', 'WeightPatternsView'],
}
export default function App() {
  const [source, navigate] = useState('overview')
  const [kg, setKg] = useState(70)
  const dark = useColorScheme() === 'dark'
  const [title, name] = screens[source]
  const color = dark ? '#e4e8e9' : '#1e3123'
  return (
    <SafeAreaProvider>
      <SafeAreaView
        style={{ flex: 1, backgroundColor: dark ? '#0f1611' : '#f1f3f3' }}
      >
        <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
        <ScrollView
          key={source}
          contentContainerStyle={{ padding: 19, paddingBottom: 44 }}
          keyboardShouldPersistTaps="handled"
        >
          <Text
            accessibilityRole="header"
            style={{ color, fontSize: 30, fontWeight: '800' }}
          >
            Weight
          </Text>
          <Text style={{ color, marginVertical: 8 }}>
            {title} / Sample data
          </Text>
          <WeightPreview
            source={source}
            name={name}
            mode="full"
            kg={kg}
            dark={dark}
            records={sampleRecords('full', kg)}
            navigate={navigate}
            onSave={setKg}
          />
        </ScrollView>
      </SafeAreaView>
    </SafeAreaProvider>
  )
}
