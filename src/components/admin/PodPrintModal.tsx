import { useEffect, useRef, useState } from 'react';
import { Download, Printer, RefreshCw, X } from 'lucide-react';
import {
  KoombiyoPodFormat,
  fetchKoombiyoBulkPodsBlob,
  fetchKoombiyoSinglePodBlob,
  triggerBlobDownload,
} from '../../lib/koombiyoService';

interface PodPrintModalProps {
  open: boolean;
  title: string;
  proxyUrl: string;
  waybillIds: string[];
  initialFormat?: KoombiyoPodFormat;
  onClose: () => void;
  onNotify: (text: string, tone: 'success' | 'error' | 'info') => void;
}

export function PodPrintModal({
  open,
  title,
  proxyUrl,
  waybillIds,
  initialFormat = 'A6',
  onClose,
  onNotify,
}: PodPrintModalProps) {
  const [format, setFormat] = useState<KoombiyoPodFormat>(initialFormat);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
  const [pdfFilename, setPdfFilename] = useState('koombiyo-labels.pdf');
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const waybillKey = waybillIds.join(',');

  useEffect(() => {
    setFormat(initialFormat);
  }, [initialFormat, open]);

  useEffect(() => {
    if (!open || waybillIds.length === 0) return;

    let cancelled = false;
    let activeObjectUrl: string | null = null;

    async function loadPdf() {
      setLoading(true);
      setErrorMsg('');
      setPdfBlob(null);
      setPdfUrl(null);
      try {
        const result =
          waybillIds.length === 1
            ? await fetchKoombiyoSinglePodBlob(proxyUrl, waybillIds[0], format)
            : await fetchKoombiyoBulkPodsBlob(proxyUrl, waybillIds, format);

        if (cancelled) return;
        activeObjectUrl = URL.createObjectURL(result.blob);
        setPdfBlob(result.blob);
        setPdfFilename(result.filename);
        setPdfUrl(activeObjectUrl);
      } catch (error) {
        if (cancelled) return;
        const msg = error instanceof Error ? error.message : 'Failed to load label PDF.';
        setErrorMsg(msg);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadPdf();

    return () => {
      cancelled = true;
      if (activeObjectUrl) {
        URL.revokeObjectURL(activeObjectUrl);
      }
    };
  }, [open, proxyUrl, waybillKey, format]);

  if (!open) return null;

  function handlePrint() {
    const win = iframeRef.current?.contentWindow;
    if (win) {
      try {
        win.focus();
        win.print();
        return;
      } catch {
        // Fallback below if browser restricts printing inside PDF iframe
      }
    }
    if (pdfBlob) {
      triggerBlobDownload(pdfBlob, pdfFilename);
      onNotify('PDF downloaded — open it to print (your browser blocked direct iframe print).', 'info');
    }
  }

  function handleDownload() {
    if (!pdfBlob) return;
    triggerBlobDownload(pdfBlob, pdfFilename);
    onNotify(`Downloaded ${pdfFilename}.`, 'success');
  }

  return (
    <div
      className="fixed inset-0 z-[150] bg-neutral-950/65 backdrop-blur-sm flex items-center justify-center p-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Print Koombiyo labels"
    >
      <div
        className="w-full max-w-4xl h-[88vh] bg-white rounded-2xl border border-neutral-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3 bg-[#faf9f7]">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-semibold text-neutral-900 truncate">
              {title}
            </h3>
            <p className="text-[11px] text-neutral-500">
              {waybillIds.length} label{waybillIds.length > 1 ? 's' : ''} · Print directly without opening Koombiyo
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              value={format}
              onChange={(e) => setFormat(e.target.value as KoombiyoPodFormat)}
              aria-label="Select label format"
              className="px-2.5 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg"
            >
              <option value="A6">A6 Label</option>
              <option value="THERMAL">Thermal</option>
              <option value="POD">Standard POD</option>
              <option value="DOT">Dot Matrix</option>
            </select>
            <button
              type="button"
              disabled={!pdfBlob || loading}
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-neutral-300 bg-white text-neutral-800 rounded-lg hover:bg-neutral-50 disabled:opacity-45 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Download</span>
            </button>
            <button
              type="button"
              disabled={!pdfUrl || loading}
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold bg-neutral-900 text-white rounded-lg hover:bg-neutral-800 disabled:opacity-45 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Labels</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close print preview"
              className="p-1.5 text-neutral-600 hover:bg-neutral-200/70 rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Preview Body */}
        <div className="flex-1 bg-neutral-100 relative overflow-hidden">
          {loading ? (
            <div className="h-full flex flex-col items-center justify-center gap-2 text-neutral-600">
              <RefreshCw className="w-6 h-6 animate-spin text-neutral-500" />
              <p className="text-sm font-medium">Loading Koombiyo {format} PDF...</p>
            </div>
          ) : errorMsg ? (
            <div className="h-full flex flex-col items-center justify-center gap-3 px-6 text-center">
              <p className="text-sm font-medium text-rose-700 max-w-md">{errorMsg}</p>
              {/no valid orders|order not found/i.test(errorMsg) && (
                <p className="text-xs text-neutral-600 max-w-md">
                  Send this order to Koombiyo first (Step 2 / &ldquo;Send&rdquo; button). Labels can only be printed after Koombiyo receives the order.
                </p>
              )}
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium bg-neutral-900 text-white rounded-lg cursor-pointer"
              >
                Close
              </button>
            </div>
          ) : pdfUrl ? (
            <iframe
              ref={iframeRef}
              src={pdfUrl}
              title={title}
              className="w-full h-full border-0 bg-white"
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
