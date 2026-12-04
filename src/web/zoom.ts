/**
 * Zoom window shared by the time charts (timeline, strip plot), as the
 * dataZoom start/end % of the axis. It outlives an option rebuild, so a new
 * time mode or bin keeps the same part of the fight in view; a new boss resets it.
 */
import { useSyncExternalStore } from "react";

export interface ZoomWindow {
  start: number;
  end: number;
}

export const FULL: ZoomWindow = { start: 0, end: 100 };
let current: ZoomWindow = FULL;
const listeners = new Set<() => void>();

const same = (a: ZoomWindow, b: ZoomWindow) => Math.abs(a.start - b.start) < 1e-6 && Math.abs(a.end - b.end) < 1e-6;

export function getZoom(): ZoomWindow {
  return current;
}

export function setZoom(z: ZoomWindow): void {
  const next = { start: clamp(z.start), end: clamp(z.end) };
  if (same(next, current)) return;
  current = next;
  for (const l of listeners) l();
}

export function resetZoom(): void {
  setZoom(FULL);
}

export function subscribeZoom(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function isZoomed(z: ZoomWindow): boolean {
  return z.start > 0.01 || z.end < 99.99;
}

export function useZoom(): ZoomWindow {
  return useSyncExternalStore(subscribeZoom, getZoom);
}

/** Option with every dataZoom component set to the window (so a rebuilt chart keeps the zoom). */
export function withZoom<T extends Record<string, unknown>>(option: T, z: ZoomWindow): T {
  const dz = option.dataZoom;
  if (!Array.isArray(dz)) return option;
  return { ...option, dataZoom: dz.map((d: Record<string, unknown>) => ({ ...d, start: z.start, end: z.end })) };
}

const clamp = (v: number) => Math.max(0, Math.min(100, Number.isFinite(v) ? v : 0));
