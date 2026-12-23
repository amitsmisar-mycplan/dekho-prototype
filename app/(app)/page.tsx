import { dataSource } from '@/lib/data';
import type { Metadata } from 'next';
import { formatCopy } from '@/lib/copy';
import { commonCopy } from '@/.generated/copy/common';
import { brand } from '@/lib/brand';
import { HomeScreen } from '@/components/home-screen';
const description = formatCopy(commonCopy.core_line);
export const metadata: Metadata = { openGraph: { title: brand.name, description, url: '/' }, twitter: { card: 'summary', title: brand.name, description } };
export default async function Home() {
  const [titles, providers] = await Promise.all([dataSource.listTitles(), dataSource.listProviders()]);
  return <HomeScreen titles={titles} providers={providers}/>;
}
