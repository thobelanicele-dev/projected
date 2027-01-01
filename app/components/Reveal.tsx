"use client";

import { useEffect, useRef, useState } from "react";

export function Reveal({
  children,
  className = "",
  delay = 0,
  spotlight = false,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  /** Adds a soft glow that follows the mouse across the block (see .spotlight in globals.css). */
  spotlight?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    // Normally 15% of the block has to be on screen. A block taller than the
    // screen only needs to fill 15% of the screen: on a phone held sideways,
    // 15% of a very tall block never fits, so it would stay hidden for good.
    const threshold = 0.15 * Math.min(1, window.innerHeight / Math.max(el.offsetHeight, 1));

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  function onMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    const el = ref.current;
    if (!spotlight || !el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${e.clientX - rect.left}px`);
    el.style.setProperty("--my", `${e.clientY - rect.top}px`);
  }

  return (
    <div
      ref={ref}
      onMouseMove={spotlight ? onMouseMove : undefined}
      className={`reveal ${visible ? "is-visible" : ""} ${spotlight ? "spotlight" : ""} ${className}`}
      style={{ transitionDelay: visible ? `${delay}ms` : "0ms" }}
    >
      {children}
    </div>
  );
}
