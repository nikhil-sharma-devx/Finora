import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { useCallback, useRef, useState, type ComponentType, type Ref } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView as WebViewBase, type WebViewMessageEvent } from 'react-native-webview';

import type { PdfTextItem } from './text-to-table';

export class PdfPasswordError extends Error {
  constructor(public readonly incorrect: boolean) {
    super(incorrect ? 'That password is not correct.' : 'This PDF is password-protected.');
    this.name = 'PdfPasswordError';
  }
}

/**
 * react-native-webview's cross-platform type merges the iOS, Android and Windows prop types, which
 * conflict and collapse to `never` with current React types. Finora targets Android, so describe just
 * the props and handle used here.
 */
interface WebViewHandle {
  injectJavaScript: (script: string) => void;
}
const WebView = WebViewBase as unknown as ComponentType<{
  ref?: Ref<WebViewHandle>;
  originWhitelist: string[];
  source: { html: string };
  injectedJavaScriptBeforeContentLoaded: string;
  onMessage: (event: WebViewMessageEvent) => void;
  javaScriptEnabled?: boolean;
  cacheEnabled?: boolean;
  incognito?: boolean;
}>;

type Pending = { resolve: (items: PdfTextItem[]) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> };

const TIMEOUT_MS = 60_000;

/** Runs inside the WebView once pdf.js is loaded; answers each request with text items or an error. */
const BRIDGE = `
  (function () {
    var post = function (msg) { window.ReactNativeWebView.postMessage(JSON.stringify(msg)); };
    window.finoraExtract = async function (id, base64, password) {
      try {
        var binary = atob(base64);
        var data = new Uint8Array(binary.length);
        for (var i = 0; i < binary.length; i++) data[i] = binary.charCodeAt(i);
        var doc = await pdfjsLib.getDocument({ data: data, password: password || undefined, isEvalSupported: false }).promise;
        var items = [];
        for (var p = 1; p <= doc.numPages; p++) {
          var page = await doc.getPage(p);
          var content = await page.getTextContent();
          content.items.forEach(function (it) {
            if (!it.str || !it.str.trim()) return;
            items.push({ page: p, x: it.transform[4], y: it.transform[5], width: it.width, height: it.height || Math.abs(it.transform[3]), text: it.str });
          });
        }
        post({ id: id, ok: true, items: items });
      } catch (e) {
        var password = e && e.name === 'PasswordException';
        post({ id: id, ok: false, password: password, incorrect: password && e.code === 2, error: String((e && e.message) || e) });
      }
    };
    post({ ready: true });
  })();
  true;
`;

async function loadText(module: number): Promise<string> {
  const asset = Asset.fromModule(module);
  await asset.downloadAsync();
  return new File(asset.localUri ?? asset.uri).text();
}

/**
 * Reads the text (with positions) of a PDF entirely on the phone, using
 * pdf.js inside a hidden WebView. Render `element` somewhere on the screen and
 * call `extract`. pdf.js is only loaded the first time a PDF is read.
 */
export function usePdfExtractor() {
  const webView = useRef<WebViewHandle>(null);
  const pending = useRef(new Map<string, Pending>());
  const ready = useRef<Promise<void> | null>(null);
  const markReady = useRef<(() => void) | null>(null);
  const [source, setSource] = useState<string | null>(null);

  const ensureLoaded = useCallback(() => {
    if (!ready.current) {
      ready.current = new Promise<void>((resolve, reject) => {
        markReady.current = resolve;
        Promise.all([
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          loadText(require('@/assets/pdfjs/pdf.min.js.txt')),
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          loadText(require('@/assets/pdfjs/pdf.worker.min.js.txt')),
        ])
          .then(([library, worker]) => {
            setSource(
              `${library}\n;pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([${JSON.stringify(worker)}], { type: 'text/javascript' }));\n${BRIDGE}`,
            );
          })
          .catch((e) => {
            ready.current = null;
            reject(e);
          });
      });
    }
    return ready.current;
  }, []);

  const onMessage = useCallback((event: WebViewMessageEvent) => {
    const msg = JSON.parse(event.nativeEvent.data) as {
      ready?: boolean;
      id?: string;
      ok?: boolean;
      items?: PdfTextItem[];
      password?: boolean;
      incorrect?: boolean;
      error?: string;
    };
    if (msg.ready) {
      markReady.current?.();
      return;
    }
    const request = msg.id ? pending.current.get(msg.id) : undefined;
    if (!request) return;
    pending.current.delete(msg.id!);
    clearTimeout(request.timer);
    if (msg.ok) request.resolve(msg.items ?? []);
    else request.reject(msg.password ? new PdfPasswordError(Boolean(msg.incorrect)) : new Error(`Could not read this PDF: ${msg.error}`));
  }, []);

  const extract = useCallback(
    async (base64: string, password?: string): Promise<PdfTextItem[]> => {
      await ensureLoaded();
      const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      return new Promise<PdfTextItem[]>((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.current.delete(id);
          reject(new Error('Reading the PDF took too long. Try a smaller statement (fewer months).'));
        }, TIMEOUT_MS);
        pending.current.set(id, { resolve, reject, timer });
        webView.current?.injectJavaScript(`window.finoraExtract(${JSON.stringify(id)}, ${JSON.stringify(base64)}, ${JSON.stringify(password ?? '')}); true;`);
      });
    },
    [ensureLoaded],
  );

  const element = source ? (
    <View style={styles.hidden} pointerEvents="none">
      <WebView
        ref={webView}
        originWhitelist={['*']}
        source={{ html: '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>' }}
        injectedJavaScriptBeforeContentLoaded={source}
        onMessage={onMessage}
        javaScriptEnabled
        // Nothing is cached or kept: the PDF and its text stay in memory only while it is read.
        cacheEnabled={false}
        incognito
      />
    </View>
  ) : null;

  return { element, extract };
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' },
});
