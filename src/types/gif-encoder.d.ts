declare module 'gif.js/src/GIFEncoder.js' {
  export default class GIFEncoder {
    constructor(width: number, height: number);
    setRepeat(repeat: number): void;
    firstFrame: boolean;
    colorTab: number[];
    writeLSD(): void;
    writePalette(): void;
    writeNetscapeExt(): void;
    writeGraphicCtrlExt(): void;
    writeImageDesc(): void;
    writeHeader(): void;
    setDelay(milliseconds: number): void;
    finish(): void;
    stream(): {
      pages: Uint8Array<ArrayBuffer>[];
      cursor: number;
      writeBytes(bytes: Uint8Array): void;
    };
  }
}

declare module 'gif.js/src/TypedNeuQuant.js' {
  export default class NeuQuant {
    constructor(rgb: Uint8Array, sample: number);
    buildColormap(checkpoint: () => Promise<void>): Promise<void>;
    getColormap(): number[];
    lookupRGB(r: number, g: number, b: number): number;
  }
}

declare module 'gif.js/src/LZWEncoder.js' {
  import type GIFEncoder from 'gif.js/src/GIFEncoder.js';
  export default class LZWEncoder {
    constructor(width: number, height: number, indices: Uint8Array, colorDepth: number);
    encode(stream: ReturnType<GIFEncoder['stream']>, checkpoint: () => Promise<void>): Promise<void>;
  }
}
