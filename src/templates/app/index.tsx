import { Link, type Href } from 'expo-router';
import { Text } from 'react-native';
import { PreviewPage, usePageColors } from '@/components/preview';
import { routes } from '@/routes';

// A list of every converted screen. Replace it with your first real screen.
export default function Home() {
  const { ink } = usePageColors();
  return (
    <PreviewPage title="APP_TITLE" isHome>
      {routes.map(({ path, title }) => (
        <Link key={path} href={path as Href} style={{ paddingVertical: 14 }}>
          <Text style={{ color: ink, fontSize: 17 }}>{title}</Text>
        </Link>
      ))}
    </PreviewPage>
  );
}
