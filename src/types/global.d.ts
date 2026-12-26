declare function GM_openInTab(
  url: string,
  options?: { active?: boolean; insert?: boolean; setParent?: boolean },
): unknown;

declare function GM_download(
  details:
    | string
    | {
        url: string;
        name?: string;
        saveAs?: boolean;
        onload?: () => void;
        onerror?: (error: unknown) => void;
        ontimeout?: () => void;
      },
): unknown;

declare function GM_getValue<T = unknown>(name: string, defaultValue?: T): T;

declare function GM_listValues(): string[];
declare function GM_deleteValue(name: string): void;
declare function GM_getValues(keys: string[]): Record<string, unknown>;
declare function GM_setValues(values: Record<string, unknown>): void;
declare function GM_deleteValues(keys: string[]): void;
declare function GM_addValueChangeListener(
  name: string, listener: (name: string, previous: unknown, next: { id?: string } | undefined, remote: boolean) => void,
): number;

declare function GM_setValue(name: string, value: unknown): void;

declare function GM_xmlhttpRequest(details: {
  method: 'GET';
  url: string;
  timeout: number;
  anonymous: boolean;
  headers: Record<string, string>;
  onload: (response: { status: number; responseText: string }) => void;
  onerror: () => void;
  ontimeout: () => void;
  onabort: () => void;
}): unknown;
