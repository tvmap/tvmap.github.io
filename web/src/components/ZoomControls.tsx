import { Maximize2, Minus, Plus } from 'lucide-react';

interface ZoomControlsProps {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
}

export function ZoomControls({ onZoomIn, onZoomOut, onReset }: ZoomControlsProps) {
  return (
    <div className="zoom-controls" role="toolbar" aria-label="Map navigation controls">
      <div className="zoom-btn-group">
        <button type="button" className="zoom-btn" aria-label="Zoom in" onClick={onZoomIn}>
          <Plus size={16} />
        </button>
        <button type="button" className="zoom-btn" aria-label="Zoom out" onClick={onZoomOut}>
          <Minus size={16} />
        </button>
        <button type="button" className="zoom-btn" aria-label="Reset map view" onClick={onReset}>
          <Maximize2 size={15} />
        </button>
      </div>
    </div>
  );
}
