import { describe, expect, it } from 'vitest';
import {
  DEFAULT_UGOIRA_CONVERT_SETTINGS,
  parseUgoiraConvertSettings,
  parseUgoiraFrameMeta,
  readUgoiraFrames,
  readUgoiraZipEntries,
  withUgoiraOutputExtension,
} from './ugoira';

async function deflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as unknown as BlobPart])
    .stream()
    .pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function makeZip(
  entries: Array<{ name: string; data: Uint8Array; deflatedData?: Uint8Array }>,
): Blob {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const data = entry.deflatedData ?? entry.data;
    const method = entry.deflatedData ? 8 : 0;
    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(8, method, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, entry.data.length, true);
    localView.setUint16(26, name.length, true);
    local.set(name, 30);
    localParts.push(local, data);

    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(10, method, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, entry.data.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, offset, true);
    central.set(name, 46);
    centralParts.push(central);
    offset += local.length + data.length;
  }
  const centralSize = centralParts.reduce((total, part) => total + part.length, 0);
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(10, entries.length, true);
  eocdView.setUint32(12, centralSize, true);
  eocdView.setUint32(16, offset, true);
  return new Blob([...localParts, ...centralParts, eocd] as BlobPart[]);
}

describe('ugoira conversion settings', () => {
  it('defaults to no conversion and the Pixiv Downloader quality defaults', () => {
    expect(parseUgoiraConvertSettings(undefined)).toEqual(DEFAULT_UGOIRA_CONVERT_SETTINGS);
    expect(DEFAULT_UGOIRA_CONVERT_SETTINGS).toEqual({
      format: 'zip',
      mp4Bitrate: 20,
      gifQuality: 10,
    });
  });

  it('restores valid values and falls back for invalid fields', () => {
    const parsed = parseUgoiraConvertSettings({
      format: 'mp4',
      mp4Bitrate: 31,
      gifQuality: 20,
    });
    expect(parsed).toEqual({ format: 'mp4', mp4Bitrate: 31, gifQuality: 20 });
    expect(
      parseUgoiraConvertSettings({ format: 'bogus', mp4Bitrate: 100, gifQuality: 0 }),
    ).toMatchObject({
      format: 'zip',
      mp4Bitrate: 20,
      gifQuality: 10,
    });
  });

  it('falls back to zip for removed formats and ignores their saved settings', () => {
    expect(
      parseUgoiraConvertSettings({
        format: 'webm',
        webmBitrate: 120,
        pngColor: 0,
        losslessWebp: true,
        webpQuality: 100,
        webpMethod: 6,
      }),
    ).toEqual(DEFAULT_UGOIRA_CONVERT_SETTINGS);
  });
});

describe('ugoira frame metadata', () => {
  it('reads frame delays and MIME type from Danbooru media_metadata', () => {
    const data = {
      media_metadata: {
        metadata: {
          'Ugoira:FrameCount': 2,
          'Ugoira:FrameDelays': [70, 80],
          'Ugoira:FrameMimeType': 'image/jpeg',
          'Ugoira:FrameOffsets': [0, 100],
        },
      },
    };
    expect(parseUgoiraFrameMeta(data)).toEqual({
      delays: [70, 80],
      mimeType: 'image/jpeg',
      offsets: [0, 100],
      count: 2,
    });
  });

  it('rejects missing or inconsistent frame metadata', () => {
    expect(parseUgoiraFrameMeta({ media_metadata: { metadata: {} } })).toBeNull();
    expect(
      parseUgoiraFrameMeta({ media_metadata: { metadata: { 'Ugoira:FrameDelays': [] } } }),
    ).toBeNull();
    expect(
      parseUgoiraFrameMeta({
        media_metadata: { metadata: { 'Ugoira:FrameDelays': [1], 'Ugoira:FrameCount': 2 } },
      }),
    ).toBeNull();
    expect(parseUgoiraFrameMeta(null)).toBeNull();
  });

  it('replaces the ZIP extension with the selected output format', () => {
    expect(withUgoiraOutputExtension('danbooru[artist]_123.zip', 'mp4')).toBe(
      'danbooru[artist]_123.mp4',
    );
    expect(withUgoiraOutputExtension('danbooru[artist]_123', 'gif')).toBe(
      'danbooru[artist]_123.gif',
    );
    expect(withUgoiraOutputExtension('danbooru[artist]_123.gif', 'zip')).toBe(
      'danbooru[artist]_123.zip',
    );
  });
});

describe('ugoira ZIP frames', () => {
  it('reads stored and deflated entries in local-header order', async () => {
    const compressed = await deflateRaw(Uint8Array.from([9, 8, 7]));
    const zip = makeZip([
      { name: '000000.jpg', data: Uint8Array.from([1, 2, 3]) },
      { name: '000001.jpg', data: Uint8Array.from([9, 8, 7]), deflatedData: compressed },
    ]);
    const entries = await readUgoiraZipEntries(zip);
    expect(entries.map((entry) => entry.name)).toEqual(['000000.jpg', '000001.jpg']);
    expect([...entries[0].data]).toEqual([1, 2, 3]);
    expect([...entries[1].data]).toEqual([9, 8, 7]);
  });

  it('turns entries into frame blobs and rejects count mismatches', async () => {
    const zip = makeZip([
      { name: '000000.jpg', data: Uint8Array.from([1]) },
      { name: '000001.jpg', data: Uint8Array.from([2]) },
    ]);
    const frames = await readUgoiraFrames(zip, {
      delays: [70, 70],
      mimeType: 'image/jpeg',
      offsets: [],
      count: 2,
    });
    expect(frames).toHaveLength(2);
    expect(frames[0].type).toBe('image/jpeg');
    await expect(
      readUgoiraFrames(zip, {
        delays: [70],
        mimeType: 'image/jpeg',
        offsets: [],
        count: 1,
      }),
    ).rejects.toThrow('帧数量不一致');
  });
});
