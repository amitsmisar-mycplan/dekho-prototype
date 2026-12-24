import { ImageResponse } from 'next/og';
import { GeneratedPosterSvg } from '@/components/poster/PosterArtwork';
import { brand } from '@/lib/brand';
import { watchShareCopy } from '@/.generated/copy/watchShare';
import { formatCopy } from '@/lib/copy';
import { fitTitle } from '@/lib/poster-art';
import { readWatchPreview } from '@/lib/watch-shares/preview';

const size = { width: 1200, height: 630 };
const verdictColors = { loved: '#FF9BBB', liked: brand.colors.teal, skip: '#F6C883' };
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const preview = await readWatchPreview((await params).id);
  const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };
  if (!preview) return new Response(null, { status: 404, headers });

  const { artwork, rating, title } = preview;
  const fit = fitTitle(title, artwork ? 690 : 1040, 36, 76);
  const posterFit = fitTitle(title);
  return new ImageResponse(
    <div style={{ display: 'flex', alignItems: 'center', width: '100%', height: '100%', background: brand.colors.bg, color: brand.colors.text, padding: 64, gap: 48 }}>
      {artwork && <div style={{ display: 'flex', position: 'relative', width: 300, height: 450, flexShrink: 0, borderRadius: 20, overflow: 'hidden' }}>
        <GeneratedPosterSvg title={artwork} definitionId="watch-share-art" showTypography={false}/>
        <div style={{ display: 'flex', flexDirection: 'column', position: 'absolute', bottom: 48, left: 24, right: 24, fontWeight: 800, fontSize: posterFit.fontSize, lineHeight: 1.03 }}>
          {posterFit.lines.map((line, i) => <div key={i} style={{ display: 'flex' }}>{line}</div>)}
        </div>
      </div>}
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, gap: 24 }}>
        <div style={{ display: 'flex', fontSize: 34, fontWeight: 800 }}>{brand.name}<span style={{ color: brand.colors.marigold }}>{formatCopy(watchShareCopy.separator)}</span></div>
        <div style={{ display: 'flex', alignSelf: 'flex-start', borderRadius: 24, border: `1px solid ${verdictColors[rating]}`, padding: '10px 20px', color: verdictColors[rating], fontSize: 33, fontWeight: 700 }}>{formatCopy(watchShareCopy[rating])}</div>
        <div style={{ display: 'flex', flexDirection: 'column', fontSize: fit.fontSize, lineHeight: 1.05, fontWeight: 800 }}>{fit.lines.map((line, i) => <div style={{ display: 'flex' }} key={i}>{line}</div>)}</div>
      </div>
    </div>, { ...size, headers }
  );
}
