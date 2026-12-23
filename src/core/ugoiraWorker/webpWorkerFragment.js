/// <reference lib="webworker" />
let resolveModule;
const moduleLoaded = new Promise((resolve) => {
    resolveModule = resolve;
});
let webpApi = {};
Module.onRuntimeInitialized = () => {
    webpApi = {
        init: Module.cwrap('init', '', ['number', 'number', 'number']),
        createBuffer: Module.cwrap('createBuffer', 'number', ['number']),
        addFrame: Module.cwrap('addFrame', 'number', ['number', 'number', 'number']),
        generate: Module.cwrap('generate', 'number', []),
        freeResult: Module.cwrap('freeResult', '', []),
        getResultPointer: Module.cwrap('getResultPointer', 'number', []),
        getResultSize: Module.cwrap('getResultSize', 'number', [])
    };
    resolveModule();
};
function isBlobArray(frames) {
    return frames[0] instanceof Blob;
}
onmessage = async (evt) => {
    await moduleLoaded;
    const { frames, delays, lossless = 0, quality = 95, method = 4 } = evt.data;
    webpApi.init(lossless, quality, method);
    const bitmaps = isBlobArray(frames)
        ? await Promise.all(frames.map((frame) => createImageBitmap(frame)))
        : frames;
    const width = bitmaps[0].width;
    const height = bitmaps[0].height;
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    for (let i = 0; i < bitmaps.length; i++) {
        ctx?.drawImage(bitmaps[i], 0, 0);
        bitmaps[i].close();
        const webpBlob = await canvas.convertToBlob({
            type: 'image/webp',
            quality: lossless ? 1 : quality / 100
        });
        const buffer = await webpBlob.arrayBuffer();
        const u8a = new Uint8Array(buffer);
        const pointer = webpApi.createBuffer(u8a.length);
        Module.HEAPU8.set(u8a, pointer);
        webpApi.addFrame(pointer, u8a.length, delays[i]);
        postMessage(((i + 1) / bitmaps.length) * 100);
    }
    webpApi.generate();
    const resultPointer = webpApi.getResultPointer();
    const resultSize = webpApi.getResultSize();
    const result = new Uint8Array(Module.HEAP8.buffer, resultPointer, resultSize);
    // ArrayBuffer at index 0 is not detachable and could not be transferred.
    postMessage(result);
    webpApi.freeResult();
};
