import { useEffect, useRef, useState } from 'react';
import { useStore } from '../../store';
import { uploadArt } from '../../workshop';
import { Icon } from '../icons';
import { artUrl } from '../bits';

const MAX_FILE = 10 * 1024 * 1024;
const VIEW = 280;
const OUT = 256;

/** Token image field: upload, crop to a circle, or remove. */
export function ArtPick({ value, onChange, ringColor }: { value?: string; onChange: (id: string | undefined) => void; ringColor: string }) {
  const file = useRef<HTMLInputElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const toast = useStore((s) => s.toast);

  const open = (f: File) => {
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return toast('Pick a PNG, JPG or WebP image.', 'error');
    if (f.size > MAX_FILE) return toast('That image is over 10 MB.', 'error');
    const url = URL.createObjectURL(f);
    const im = new Image();
    im.onload = () => setImg(im);
    im.onerror = () => {
      URL.revokeObjectURL(url);
      toast('That image couldn’t be read.', 'error');
    };
    im.src = url;
  };

  return (
    <span className="ws-art">
      <span className="ws-art-thumb" style={{ boxShadow: `0 0 0 2px ${ringColor}` }}>
        {value ? <img src={artUrl(value)} alt="" /> : <Icon name="upload" size={16} />}
      </span>
      <button type="button" className="btn ghost small" onClick={() => file.current?.click()}>
        {value ? 'Replace' : 'Upload'}
      </button>
      {value && (
        <button type="button" className="btn ghost small" onClick={() => onChange(undefined)}>
          Remove
        </button>
      )}
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) open(f);
        }}
      />
      {img && (
        <CropDialog
          img={img}
          ringColor={ringColor}
          onCancel={() => {
            URL.revokeObjectURL(img.src);
            setImg(null);
          }}
          onDone={(id) => {
            URL.revokeObjectURL(img.src);
            setImg(null);
            onChange(id);
          }}
        />
      )}
    </span>
  );
}

function CropDialog({ img, ringColor, onCancel, onDone }: { img: HTMLImageElement; ringColor: string; onCancel: () => void; onDone: (id: string) => void }) {
  const toast = useStore((s) => s.toast);
  const base = VIEW / Math.min(img.naturalWidth, img.naturalHeight);
  const [zoom, setZoom] = useState(1);
  const scale = base * zoom;
  const clamp = (x: number, y: number, sc = scale) => ({
    x: Math.min(0, Math.max(VIEW - img.naturalWidth * sc, x)),
    y: Math.min(0, Math.max(VIEW - img.naturalHeight * sc, y)),
  });
  const [pos, setPos] = useState(() => clamp((VIEW - img.naturalWidth * base) / 2, (VIEW - img.naturalHeight * base) / 2, base));
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const setZoomKeepCentre = (z: number) => {
    const nz = Math.min(4, Math.max(1, z));
    const cx = (VIEW / 2 - pos.x) / scale;
    const cy = (VIEW / 2 - pos.y) / scale;
    const ns = base * nz;
    setZoom(nz);
    setPos(clamp(VIEW / 2 - cx * ns, VIEW / 2 - cy * ns, ns));
  };

  const apply = async () => {
    setBusy(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = OUT;
      canvas.height = OUT;
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, -pos.x / scale, -pos.y / scale, VIEW / scale, VIEW / scale, 0, 0, OUT, OUT);
      let blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', 0.9));
      if (!blob || blob.type !== 'image/webp') blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
      if (!blob) throw new Error('Couldn’t make the image.');
      onDone(await uploadArt(blob));
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(false);
    }
  };

  return (
    <div className="ws-modal-bg" onClick={onCancel}>
      <div className="ws-modal panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Crop the token image">
        <h3>Crop the token</h3>
        <p className="muted small" style={{ margin: '0 0 10px' }}>
          Drag to move the picture, and zoom with the slider or the mouse wheel. The circle is what shows on the board.
        </p>
        <div
          className="ws-crop"
          style={{ width: VIEW, height: VIEW }}
          onPointerDown={(e) => {
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (d) setPos(clamp(d.px + e.clientX - d.x, d.py + e.clientY - d.y));
          }}
          onPointerUp={() => (drag.current = null)}
          onWheel={(e) => setZoomKeepCentre(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))}
        >
          <img
            src={img.src}
            alt=""
            draggable={false}
            style={{ width: img.naturalWidth * scale, height: img.naturalHeight * scale, transform: `translate(${pos.x}px, ${pos.y}px)` }}
          />
          <span className="ws-crop-ring" style={{ borderColor: ringColor }} />
        </div>
        <div className="ws-row" style={{ marginTop: 10 }}>
          <Icon name="minus" size={14} />
          <input type="range" min={1} max={4} step={0.01} value={zoom} onChange={(e) => setZoomKeepCentre(Number(e.target.value))} style={{ flex: 1 }} aria-label="Zoom" />
          <Icon name="plus" size={14} />
        </div>
        <div className="ws-modal-actions">
          <button className="btn primary" disabled={busy} onClick={apply}>
            {busy ? 'Saving…' : 'Use this crop'}
          </button>
          <button className="btn ghost" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
