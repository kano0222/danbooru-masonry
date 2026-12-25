import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_UGOIRA_CONVERT_SETTINGS,
  fetchUgoiraFrameMeta,
  parseUgoiraConvertSettings,
  parseUgoiraFrameMeta,
  readUgoiraAnimation,
  readUgoiraZipEntries,
  withUgoiraOutputExtension,
} from './ugoira';

it('stops a stalled metadata request on cancellation or timeout', async () => {
  vi.useFakeTimers();
  const signals: AbortSignal[] = [];
  vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
    signals.push(init.signal!);
    return new Promise(() => {});
  });
  try {
    const controller = new AbortController();
    const pending = fetchUgoiraFrameMeta('', '1', controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(signals[0].aborted).toBe(true);
    const timeout = expect(fetchUgoiraFrameMeta('', '2')).rejects.toThrow('超时');
    await vi.advanceTimersByTimeAsync(15000);
    await timeout;
    expect(signals[1].aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it('releases a pending ZIP read on cancellation', async () => {
  const zip = new Blob();
  vi.spyOn(zip, 'arrayBuffer').mockReturnValue(new Promise(() => {}));
  const controller = new AbortController();
  const read = readUgoiraAnimation(zip, null, undefined, controller.signal);
  controller.abort();
  await expect(read).rejects.toMatchObject({ name: 'AbortError' });
});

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
        format: 'webp',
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
  const first = { name: '000000.jpg', data: new Uint8Array([1]) };
  const second = { name: '000001.jpg', data: new Uint8Array([2]) };
  const list = [{ file: second.name, delay: 100 }, { file: first.name, delay: 500 }];
  const json = (value: unknown) => ({
    name: 'animation.json',
    data: new TextEncoder().encode(JSON.stringify(value)),
  });
  const meta = { delays: [70, 90], count: 2, offsets: [0, 41], mimeType: 'image/jpeg' };

  it('finds the ZIP directory with a maximum-length comment', async () => {
    const archive = await makeZip([first]).arrayBuffer();
    new DataView(archive).setUint16(archive.byteLength - 2, 0xffff, true);
    const entries = await readUgoiraZipEntries(new Blob([archive, new Uint8Array(0xffff)]));
    expect(entries.map(entry => entry.name)).toEqual([first.name]);
  });

  it('shares identical frames but distinguishes images of the same size', async () => {
    const zip = makeZip([first, second, { ...second, name: '000002.jpg' }]);
    const { frames } = await readUgoiraAnimation(zip, { ...meta, count: 3, delays: [20, 30, 40] });
    expect(frames[0]).not.toBe(frames[1]);
    expect(frames[1]).toBe(frames[2]);
  });

  it('uses API offsets and delays before the trailing manifest', async () => {
    const zip = makeZip([first, second, json({ frames: list })]);
    const { frames, delays } = await readUgoiraAnimation(zip, meta);
    expect(frames).toHaveLength(2);
    expect(Array.from(new Uint8Array(await frames[0].arrayBuffer()))).toEqual([1]);
    expect(delays).toEqual(meta.delays);
  });

  it('maps offsets to local headers rather than sorting by filename', async () => {
    const { frames } = await readUgoiraAnimation(makeZip([first, second]), { ...meta, offsets: [41, 0] });
    expect(Array.from(new Uint8Array(await frames[0].arrayBuffer()))).toEqual([2]);
  });

  it('uses the leading manifest with invalid offsets or unavailable API data', async () => {
    for (const value of [list, { frames: list }, { ugokuIllustData: { frames: list } }]) {
      const zip = makeZip([json(value), first, second]);
      for (const metadata of [null, meta, { ...meta, offsets: [0, 0] }]) {
        const { frames, delays } = await readUgoiraAnimation(zip, metadata);
        expect(Array.from(new Uint8Array(await frames[0].arrayBuffer()))).toEqual([2]);
        expect(delays).toEqual([100, 500]);
      }
    }
  });

  it('does not replace a missing frame with JSON or accept a duplicate name', async () => {
    await expect(readUgoiraAnimation(makeZip([first, json(list)]), meta)).rejects.toThrow('帧数量不一致');
    await expect(readUgoiraAnimation(makeZip([first, second, json([list[0], list[0]])]), null))
      .rejects.toThrow('不匹配');
  });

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
    const { frames } = await readUgoiraAnimation(zip, {
      delays: [70, 70],
      mimeType: 'image/jpeg',
      offsets: [],
      count: 2,
    });
    expect(frames).toHaveLength(2);
    expect(frames[0].type).toBe('image/jpeg');
    await expect(
      readUgoiraAnimation(zip, {
        delays: [70],
        mimeType: 'image/jpeg',
        offsets: [],
        count: 1,
      }),
    ).rejects.toThrow('帧数量不一致');
  });
});
