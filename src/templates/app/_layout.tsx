import type { Context } from 'react';
import { useFonts } from 'expo-font';
import { router, Stack, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Linking } from 'react-native';
import { Navigation } from '@/dom';
import fonts from '@/fonts';
import { routes } from '@/routes';

type OpenLink = (href: string) => void;
const LinkContext = Navigation as unknown as Context<OpenLink | null>;

// Web links such as "#/weight" or "weight.html" open the screen with the same name.
const openLink: OpenLink = (href) => {
  if (/^[a-z][a-z+.-]*:/i.test(href)) return void Linking.openURL(href);
  const name = '/' + href.replace(/^[#./]+/, '').replace(/(\.html)?([?#].*)?$/, '');
  const route = routes.find(({ path }) => path === name || name.startsWith(path + '/'));
  if (route) router.push(route.path as Href);
  else if (__DEV__) console.warn(`No screen for the link ${href}`);
};

export default function RootLayout() {
  const [isLoaded, error] = useFonts(fonts);
  if (!isLoaded && !error) return null;
  return (
    <LinkContext.Provider value={openLink}>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false }} />
    </LinkContext.Provider>
  );
}
