import { staticFile } from "remotion";
import type { Asset } from "./schema";

/** URL for an asset: http(s) URLs pass through, anything else is a file in public/. */
export function assetUrl(asset: Pick<Asset, "src">): string {
  return /^https?:\/\//i.test(asset.src) ? asset.src : staticFile(asset.src);
}

export type PanSources = Record<string, Record<string, string>>;

let panSources: PanSources = {};

/** The panned WAVs the app made, by asset id and pan ("-0.35"), as URLs the page can play. */
export function setPanSources(map: PanSources | undefined | null) {
  panSources = map ?? {};
}

export function panKey(pan: number): string {
  return pan.toFixed(2);
}

/** The panned WAV for a clip, when the app has one ready; undefined means play the asset. */
export function panAudioUrl(clip: { assetId: string; pan?: number }): string | undefined {
  if (typeof clip.pan !== "number" || Math.abs(clip.pan) < 0.005) return undefined;
  return panSources[clip.assetId]?.[panKey(clip.pan)];
}

export function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}
