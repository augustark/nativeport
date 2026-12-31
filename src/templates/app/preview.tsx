import { Component, type ComponentType, type ReactNode } from 'react';
import { router } from 'expo-router';
import { Pressable, ScrollView, Text, useColorScheme, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { pageColors } from '@/dom';
import samples from '@/samples';

export type Sample = {
  /** Input for the original function. */
  args?: unknown[];
  /** Input for its show() method. */
  showArgs?: unknown[];
  /** Replacements for helpers that need a browser. */
  dependencies?: Record<string, unknown>;
};
const samplesById: Record<string, Sample> = samples;

const LINE = '#88888855';

export function usePageColors() {
  const isDark = useColorScheme() === 'dark';
  const { background, color } = pageColors();
  if (background) return { page: background, ink: color ?? '#17201c' };
  return isDark ? { page: '#101312', ink: '#e8ecea' } : { page: '#ffffff', ink: '#17201c' };
}

type PageProps = { title: string; isHome?: boolean; children: ReactNode };

export function PreviewPage({ title, isHome = false, children }: PageProps) {
  const { page, ink } = usePageColors();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: page }}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 8 }} keyboardShouldPersistTaps="handled">
        {!isHome && (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.navigate('/')}
            style={{ paddingVertical: 10, alignSelf: 'flex-start' }}
          >
            <Text style={{ color: ink, fontSize: 15 }}>All screens</Text>
          </Pressable>
        )}
        <Text accessibilityRole="header" style={{ color: ink, fontSize: 26, fontWeight: '700' }}>
          {title}
        </Text>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

class Boundary extends Component<{ color: string; children: ReactNode }, { problem?: string }> {
  state: { problem?: string } = {};
  static getDerivedStateFromError(error: unknown) {
    return { problem: String(error) };
  }
  render() {
    const { color, children } = this.props;
    return this.state.problem ? <Text style={{ color }}>Failed: {this.state.problem}</Text> : children;
  }
}

function missingFrom(sample: Sample | undefined, needs: string[]) {
  const hasInput = Boolean(sample?.args ?? sample?.showArgs);
  return needs.filter((name) => !hasInput && sample?.dependencies?.[name] === undefined);
}

type PreviewProps = {
  /** The web module these views came from. With the view name, it is the key in samples.ts. */
  source: string;
  views: Record<string, ComponentType<any>>;
  /** Input and helpers that each view cannot run without. */
  needs: Record<string, string[]>;
};

/** Draws every converted view in a module, or says what it needs first. */
export function Preview({ source, views, needs }: PreviewProps) {
  const { ink } = usePageColors();
  return Object.entries(views).map(([name, View_]) => {
    const sample = samplesById[`${source}#${name}`];
    const missing = missingFrom(sample, needs[name] ?? []);
    return (
      <View key={name} style={{ borderTopWidth: 1, borderTopColor: LINE, paddingVertical: 16, gap: 12 }}>
        <Text style={{ color: ink, fontSize: 13 }}>{name}</Text>
        {missing.length > 0 ? (
          <Text style={{ color: ink }}>Needs {missing.join(', ')}. Add them in src/samples.ts.</Text>
        ) : (
          <Boundary color={ink}>
            <View_ {...sample} />
          </Boundary>
        )}
      </View>
    );
  });
}
