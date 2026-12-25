import React, { useState } from 'react';
import { X, ZoomIn, ZoomOut } from 'lucide-react';

export const ImageLightbox: React.FC<{
  url: string | null;
  title?: string;
  onClose: () => void;
}> = ({ url, title, onClose }) => {
  const [zoom, setZoom] = useState(1);
  if (!url) return null;

  const isPdf = url.toLowerCase().endsWith('.pdf');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[90vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-700 bg-slate-900 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="text-sm font-semibold text-white truncate">
            {title || 'Document Inspector'}
          </div>
          <div className="flex items-center gap-2">
            {!isPdf && (
              <>
                <button
                  onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
                  className="btn-secondary !p-1.5"
                >
                  <ZoomOut className="h-4 w-4" />
                </button>
                <span className="text-xs text-slate-300 w-10 text-center">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  onClick={() => setZoom((z) => Math.min(3, z + 0.25))}
                  className="btn-secondary !p-1.5"
                >
                  <ZoomIn className="h-4 w-4" />
                </button>
              </>
            )}
            <button onClick={onClose} className="btn-secondary !p-1.5">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-auto flex items-center justify-center bg-slate-950 p-4">
          {isPdf ? (
            <iframe src={url} title={title} className="h-[70vh] w-full rounded-lg bg-white" />
          ) : (
            <img
              src={url}
              alt={title || 'Document'}
              style={{ transform: `scale(${zoom})`, transformOrigin: 'center' }}
              className="max-h-[72vh] rounded-lg object-contain transition-transform duration-150"
            />
          )}
        </div>
      </div>
    </div>
  );
};
