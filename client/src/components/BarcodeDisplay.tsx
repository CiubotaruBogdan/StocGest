import React, { useEffect, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import { Download } from 'lucide-react';
import { BarcodeFormat } from '../types';

interface BarcodeDisplayProps {
  value: string;
  format?: BarcodeFormat;
  height?: number;
  width?: number;
  compact?: boolean;
  showDownloads?: boolean;
  label?: string;
}

export const BarcodeDisplay: React.FC<BarcodeDisplayProps> = ({
  value,
  format = 'CODE128',
  height = 56,
  width = 1.8,
  compact = false,
  showDownloads = false,
  label,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    if (!value || !value.trim()) return;

    if (format === 'QR') {
      if (canvasRef.current) {
        QRCode.toCanvas(
          canvasRef.current,
          value.trim(),
          {
            width: compact ? 76 : 132,
            margin: 1,
            color: { dark: '#0f172a', light: '#ffffff' },
          },
          (err) => {
            if (err) setError('Cod QR invalid.');
          }
        );
      }
      return;
    }

    if (svgRef.current) {
      try {
        JsBarcode(svgRef.current, value.trim(), {
          format: format === 'EAN13' ? 'EAN13' : format === 'CODE39' ? 'CODE39' : 'CODE128',
          width: compact ? 1.3 : width,
          height: compact ? 36 : height,
          displayValue: true,
          fontSize: compact ? 11 : 13,
          margin: compact ? 4 : 8,
          background: '#ffffff',
          lineColor: '#0f172a',
        });
      } catch {
        // Fallback to CODE128 if user typed custom text incompatible with EAN13/CODE39
        try {
          JsBarcode(svgRef.current, value.trim(), {
            format: 'CODE128',
            width: compact ? 1.3 : width,
            height: compact ? 36 : height,
            displayValue: true,
            fontSize: compact ? 11 : 13,
            margin: compact ? 4 : 8,
            background: '#ffffff',
            lineColor: '#0f172a',
          });
          setError(`Formatul ${format} nu acceptă acest șir; afișat temporar ca CODE128.`);
        } catch {
          setError('Nu se poate genera codul de bare pentru această valoare.');
        }
      }
    }
  }, [value, format, height, width, compact]);

  const downloadSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svgRef.current);
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `barcode-${value}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadPng = () => {
    if (format === 'QR' && canvasRef.current) {
      const url = canvasRef.current.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `qrcode-${value}.png`;
      a.click();
      return;
    }
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(svgRef.current);
    const img = new Image();
    const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const scale = 2;
      canvas.width = (img.width || 300) * scale;
      canvas.height = (img.height || 100) * scale;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0);
        const pngUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `barcode-${value}.png`;
        a.click();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  if (!value) return null;

  return (
    <div className="inline-flex flex-col items-center">
      {/* Always keep crisp white contrast behind barcode so optical scanners read cleanly even in Night Mode */}
      <div className="bg-white rounded-xl border border-slate-200 px-3 py-2 flex flex-col items-center justify-center">
        {label && (
          <div className="text-[11px] font-medium text-slate-700 mb-1 max-w-[220px] truncate">
            {label}
          </div>
        )}
        {format === 'QR' ? (
          <div className="flex flex-col items-center">
            <canvas ref={canvasRef} />
            <span className="font-mono text-[11px] text-slate-800 mt-1">{value}</span>
          </div>
        ) : (
          <svg ref={svgRef} className="max-w-full h-auto" />
        )}
      </div>

      {error && <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">{error}</p>}

      {showDownloads && (
        <div className="flex items-center gap-2 mt-2">
          <button type="button" onClick={downloadPng} className="btn-soft text-xs py-1 px-2.5">
            <Download className="w-3.5 h-3.5" /> PNG
          </button>
          {format !== 'QR' && (
            <button type="button" onClick={downloadSvg} className="btn-soft text-xs py-1 px-2.5">
              <Download className="w-3.5 h-3.5" /> SVG
            </button>
          )}
        </div>
      )}
    </div>
  );
};
