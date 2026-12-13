import { useRef, type ReactNode } from 'react';
import { create } from 'zustand';
import { KEYWORDS } from '../../content/keywords';

interface TipState {
  content: ReactNode | null;
  x: number;
  y: number;
  show(content: ReactNode, rect: DOMRect): void;
  hide(): void;
}

const useTip = create<TipState>((set) => ({
  content: null,
  x: 0,
  y: 0,
  show: (content, rect) => set({ content, x: rect.left + rect.width / 2, y: rect.top }),
  hide: () => set({ content: null }),
}));

/** Wrap anything to give it a hover tooltip. */
export function Tip({ content, children, className, as = 'span', delay = 250 }: { content: ReactNode; children: ReactNode; className?: string; as?: 'span' | 'div'; delay?: number }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const Tag = as;
  return (
    <Tag
      className={className}
      onMouseEnter={(e) => {
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => useTip.getState().show(content, rect), delay);
      }}
      onMouseLeave={() => {
        if (timer.current) clearTimeout(timer.current);
        useTip.getState().hide();
      }}
      onMouseDown={() => {
        if (timer.current) clearTimeout(timer.current);
        useTip.getState().hide();
      }}
    >
      {children}
    </Tag>
  );
}

/** A glossary term with its tooltip. */
export function Kw({ k, children }: { k: keyof typeof KEYWORDS | string; children?: ReactNode }) {
  const kw = KEYWORDS[k];
  if (!kw) return <>{children}</>;
  return (
    <Tip
      className="kw"
      content={
        <>
          <b>{kw.term}</b>
          {kw.text}
        </>
      }
    >
      {children ?? kw.term}
    </Tip>
  );
}

export function TipLayer() {
  const { content, x, y } = useTip();
  if (!content) return null;
  const left = Math.max(160, Math.min(window.innerWidth - 160, x));
  const above = y > 140;
  return (
    <div
      className="tip"
      style={{
        left,
        top: above ? y - 10 : y + 34,
        transform: `translate(-50%, ${above ? '-100%' : '0'})`,
      }}
    >
      {content}
    </div>
  );
}
