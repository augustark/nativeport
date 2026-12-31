import React, { useState } from 'react'
import { View, Text, ScrollView, Pressable, StatusBar, useColorScheme } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import views from './views.js'
import samples from './samples.js'
import fonts from './fonts.js'
import { useFonts } from 'expo-font'

class Boundary extends React.Component {
  state = { error: null }
  static getDerivedStateFromError(error) {
    return { error: String(error) }
  }
  render() {
    return this.state.error ? (
      <Text style={{ color: '#ce5338' }}>Render failed {this.state.error}</Text>
    ) : (
      this.props.children
    )
  }
}
function Preview({ view, color }) {
  const sample = samples[view.id]
  if (!sample) return <Text style={{ color }}>Needs fixture</Text>
  const missing = view.required.filter((k) => sample.dependencies?.[k] === undefined)
  if (missing.length) return <Text style={{ color }}>Missing adapters {missing.join(', ')}</Text>
  return <view.Screen {...sample} />
}
export default function App() {
  const [index, setIndex] = useState(0)
  const [hasFonts, fontError] = useFonts(fonts)
  const dark = useColorScheme() === 'dark'
  const color = dark ? '#e4e8e9' : '#1e3123'
  const view = views[index]
  if (!hasFonts && !fontError) return null
  if (!view) return <Text>No generated views</Text>
  function move(offset, label) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => setIndex((index + offset + views.length) % views.length)}
        style={{ padding: 14 }}
      >
        <Text style={{ color, fontWeight: '700' }}>{label}</Text>
      </Pressable>
    )
  }
  return (
    <SafeAreaProvider>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
      <SafeAreaView style={{ flex: 1, backgroundColor: dark ? '#0f1611' : '#f1f3f3' }}>
        <View
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
        >
          {move(-1, 'Previous')}
          <Text style={{ color }}>
            Sample {index + 1} of {views.length}
          </Text>
          {move(1, 'Next')}
        </View>
        <Text style={{ color, fontWeight: '700', fontSize: 20, paddingHorizontal: 16 }}>
          {view.name}
        </Text>
        <Text style={{ color, padding: 16 }}>
          {view.required.length
            ? 'Adapters: ' + view.required.join(', ')
            : 'No unlinked references'}
        </Text>
        <ScrollView key={view.id} contentContainerStyle={{ padding: 16 }}>
          <Boundary>
            <Preview view={view} color={color} />
          </Boundary>
        </ScrollView>
      </SafeAreaView>
    </SafeAreaProvider>
  )
}
