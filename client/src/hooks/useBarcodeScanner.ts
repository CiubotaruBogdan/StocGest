import { useEffect, useRef, useState, useCallback } from 'react';

interface UseBarcodeScannerOptions {
  enabled?: boolean;
  minLength?: number;
  maxKeystrokeDelayMs?: number;
  onScan: (code: string, source: 'hid' | 'serial') => void;
}

interface SerialPortLike {
  open: (opts: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  readable?: ReadableStream<Uint8Array>;
}

export function useBarcodeScanner({
  enabled = true,
  minLength = 3,
  maxKeystrokeDelayMs = 65,
  onScan,
}: UseBarcodeScannerOptions) {
  const bufferRef = useRef('');
  const lastTimeRef = useRef(0);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const [serialConnected, setSerialConnected] = useState(false);
  const [serialError, setSerialError] = useState<string | null>(null);
  const [lastKeystrokeSpeed, setLastKeystrokeSpeed] = useState<number | null>(null);
  const portRef = useRef<SerialPortLike | null>(null);
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);

  const webSerialSupported = typeof navigator !== 'undefined' && 'serial' in navigator;

  // 1. Hardware USB HID / Bluetooth Keyboard-Wedge Listener
  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore shortcuts with Ctrl/Alt/Meta
      if (e.ctrlKey || e.altKey || e.metaKey) return;

      const target = e.target as HTMLElement | null;
      const isTextInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      // If user is typing inside a normal input (that is NOT explicitly marked as scanner input),
      // let them type normally unless it's clearly a fast hardware scanner burst.
      const isScannerInput = target?.getAttribute('data-scanner-input') === 'true';

      const now = performance.now();
      const delta = lastTimeRef.current ? now - lastTimeRef.current : 0;

      if (e.key === 'Enter' || e.key === 'Tab') {
        const code = bufferRef.current.trim();
        if (code.length >= minLength && (!isTextInput || isScannerInput)) {
          e.preventDefault();
          bufferRef.current = '';
          lastTimeRef.current = 0;
          onScanRef.current(code, 'hid');
          return;
        }
        bufferRef.current = '';
        lastTimeRef.current = 0;
        return;
      }

      if (e.key.length === 1) {
        if (isTextInput && !isScannerInput) {
          // Don't hijack normal form inputs
          bufferRef.current = '';
          lastTimeRef.current = 0;
          return;
        }

        if (lastTimeRef.current && delta > maxKeystrokeDelayMs) {
          // Too slow to be part of the same barcode burst — start fresh
          bufferRef.current = e.key;
        } else {
          bufferRef.current += e.key;
          if (delta > 0) setLastKeystrokeSpeed(Math.round(delta));
        }
        lastTimeRef.current = now;
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [enabled, minLength, maxKeystrokeDelayMs]);

  // 2. Direct USB-Serial / RS-232 COM Reader Connection via Web Serial API
  const disconnectSerial = useCallback(async () => {
    try {
      if (readerRef.current) {
        await readerRef.current.cancel();
        readerRef.current.releaseLock();
        readerRef.current = null;
      }
      if (portRef.current) {
        await portRef.current.close();
        portRef.current = null;
      }
    } catch {
      // ignore close errors
    } finally {
      setSerialConnected(false);
    }
  }, []);

  const connectSerial = useCallback(
    async (baudRate = 9600) => {
      setSerialError(null);
      if (!webSerialSupported) {
        setSerialError(
          'Browserul nu suportă Web Serial API (folosiți Chrome/Edge pe localhost sau modul standard USB HID Tastatură, care este deja activ).'
        );
        return;
      }

      try {
        const nav = navigator as unknown as {
          serial: { requestPort: () => Promise<SerialPortLike> };
        };
        const port = await nav.serial.requestPort();
        await port.open({ baudRate });
        portRef.current = port;
        setSerialConnected(true);

        if (!port.readable) return;
        const decoder = new TextDecoder();
        const reader = port.readable.getReader();
        readerRef.current = reader;

        let lineBuf = '';
        (async () => {
          try {
            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              if (value) {
                lineBuf += decoder.decode(value, { stream: true });
                const parts = lineBuf.split(/\r\n|\n|\r/);
                lineBuf = parts.pop() || '';
                for (const part of parts) {
                  const trimmed = part.trim();
                  if (trimmed.length >= minLength) {
                    onScanRef.current(trimmed, 'serial');
                  }
                }
              }
            }
          } catch {
            // port disconnected
          } finally {
            setSerialConnected(false);
          }
        })();
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Conectarea cititorului Serial a fost anulată.';
        if (!msg.toLowerCase().includes('no port selected')) {
          setSerialError(msg);
        }
      }
    },
    [webSerialSupported, minLength]
  );

  useEffect(() => {
    return () => {
      disconnectSerial();
    };
  }, [disconnectSerial]);

  return {
    webSerialSupported,
    serialConnected,
    serialError,
    lastKeystrokeSpeed,
    connectSerial,
    disconnectSerial,
  };
}
