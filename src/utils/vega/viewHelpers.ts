/**
 * @license
 * SPDX-License-Identifier: ISC
 *
 * Vega-Lite View Introspection, Layout Sizing, Axis & Color Scale Helpers
 */

import type { BoppAnnotation, TabularRecord } from '../../types/bopp';
import {
  chordToMirEvalColor,
  MIR_EVAL_COLORMAPS,
  registerMirEvalSchemes,
} from '../mirEvalColors';
import type { ConfidenceChannelMode } from '../confidenceGrammar';
import {
  isIntervalExtentType,
  getExtentTopology,
  resolveActiveGrouping,
} from '../extentTopology';

// Ensure mir_eval schemes are registered with Vega
registerMirEvalSchemes();

/**
 * Standard Vega-Lite v6 specification schema URL.
 */
export const VEGA_LITE_SCHEMA = 'https://vega.github.io/schema/vega-lite/v6.json';

export interface VegaLiteBuilderOptions {
  theme?: 'light' | 'dark';
  colorScheme?: string;
  confidenceChannel?: ConfidenceChannelMode;
  minConfidenceFilter?: number;
  maxConfidenceFilter?: number;
  enableOverviewBrush?: boolean;
  enableZoomPan?: boolean;
  showLabels?: boolean;
  currentTime?: number | null; // For synchronized playback head
  chartWidth?: number | string;
  chartHeight?: number;
  activeGroupingIndex?: number | null; // Index of active grouping in annotation.groupings, or null for ungrouped
}

/**
 * Compute the total pixel origin [originX, originY] of the Vega scenegraph
 * within its rendered <canvas> or <svg>.
 * Vega's `view.origin()` returns only `view._origin` and omits `view.padding()`,
 * whereas Vega's canvas renderer translates by `[padding.left + origin[0], padding.top + origin[1]]`.
 */
export function getVegaViewPlotOrigin(view: any): [number, number] {
  const origin = typeof view?.origin === 'function' ? view.origin() : [0, 0];
  const pad = typeof view?.padding === 'function' ? view.padding() : { left: 0, top: 0 };
  const ox = (typeof origin?.[0] === 'number' ? origin[0] : 0) + (typeof pad?.left === 'number' ? pad.left : 0);
  const oy = (typeof origin?.[1] === 'number' ? origin[1] : 0) + (typeof pad?.top === 'number' ? pad.top : 0);
  return [ox, oy];
}

/**
 * Resolve a sub-view group item from the root Vega scenegraph item by mark name
 * (e.g. 'concat_0_group' or 'concat_1_group'), falling back to index if unnamed.
 */
export function resolveVegaGroupItem(sgRoot: any, groupName: string, fallbackIndex: number): any {
  if (!sgRoot || !Array.isArray(sgRoot.items)) return sgRoot;
  const namedMark = sgRoot.items.find((m: any) => m?.name === groupName);
  const targetMark = namedMark || sgRoot.items[fallbackIndex];
  return targetMark?.items?.[0] || targetMark || sgRoot;
}

export function getScaleRangeSpan(scale: any, fallbackWidth: number): number {
  if (typeof scale?.range === 'function') {
    const rng = scale.range();
    if (Array.isArray(rng) && rng.length >= 2 && typeof rng[0] === 'number' && typeof rng[rng.length - 1] === 'number') {
      const span = Math.abs(rng[rng.length - 1] - rng[0]);
      if (span > 0) return span;
    }
  }
  return fallbackWidth;
}

/**
 * Resolves the active timeline scale and scenegraph group items from a live Vega View instance.
 * Supports single-view specs, vconcat (detail + overview brush), and hconcat (e.g. dynamic mood trajectory).
 */
export function resolveVegaTimelineScaleInfo(view: any): {
  scaleNames: string[];
  detailScaleName: string | undefined;
  detailYScaleName: string | undefined;
  overviewScaleName: string | undefined;
  isVConcat: boolean;
  detailGroup: any;
  overviewGroup: any;
} {
  const scaleNames = Object.keys(view?._runtime?.scales || {});
  const concatXIndices = scaleNames
    .map(k => {
      const m = k.match(/^concat_(\d+)_x$/);
      return m ? parseInt(m[1], 10) : -1;
    })
    .filter(idx => idx >= 0)
    .sort((a, b) => a - b);

  const isVConcat = concatXIndices.length >= 2 || (scaleNames.includes('concat_1_x') && scaleNames.some(k => k.startsWith('concat_0_')));
  const overviewIndex = concatXIndices.length >= 2
    ? concatXIndices[concatXIndices.length - 1]
    : scaleNames.includes('concat_1_x')
    ? 1
    : undefined;

  let detailScaleName = ['concat_0_x', 'x', 'layer_0_x', ...scaleNames.filter(k => k.endsWith('_x'))].find(k =>
    scaleNames.includes(k)
  );
  if (detailScaleName === 'concat_0_x' && scaleNames.includes('concat_1_x') && !isVConcat) {
    const s0 = typeof view?.scale === 'function' ? view.scale('concat_0_x') : null;
    const d0 = s0 && typeof s0.domain === 'function' ? s0.domain() : null;
    // If concat_0_x is a non-time scale with negative values (e.g. mood valence [-1.2, 1.2])
    if (d0 && typeof d0[0] === 'number' && d0[0] < -0.1) {
      detailScaleName = 'concat_1_x';
    }
  }

  const detailYScaleName = ['concat_0_y', 'y', 'layer_0_y', ...scaleNames.filter(k => k.endsWith('_y'))].find(k =>
    scaleNames.includes(k)
  );
  const overviewScaleName = overviewIndex !== undefined
    ? `concat_${overviewIndex}_x`
    : ['concat_1_x', ...scaleNames.filter(k => k.includes('concat_1') && k.endsWith('_x'))].find(
        k => scaleNames.includes(k)
      );

  const sgRoot = view?.scenegraph?.()?.root?.items?.[0];
  const detailGroup = isVConcat
    ? resolveVegaGroupItem(sgRoot, 'concat_0_group', 0)
    : detailScaleName === 'concat_1_x'
    ? resolveVegaGroupItem(sgRoot, 'concat_1_group', 1)
    : sgRoot;
  const overviewGroup = isVConcat && overviewIndex !== undefined
    ? resolveVegaGroupItem(sgRoot, `concat_${overviewIndex}_group`, overviewIndex)
    : null;

  return {
    scaleNames,
    detailScaleName,
    detailYScaleName,
    overviewScaleName,
    isVConcat,
    detailGroup,
    overviewGroup,
  };
}

/**
 * Computes the optimal default chart height for a BOPP annotation across both the React viewer and JupyterLab widget.
 */
export function computeOptimalChartHeight(
  annotation: BoppAnnotation,
  rowCount: number,
  options: {
    effectiveMultiRow?: boolean;
    isGlobalNoConfGenres?: boolean;
    filteredRowCount?: number;
    containerWidth?: number;
    activeGroupingIndex?: number | null;
  } = {}
): number {
  const {
    isGlobalNoConfGenres = false,
    filteredRowCount = rowCount,
    containerWidth = 760,
    activeGroupingIndex = 0,
  } = options;
  const pType = annotation.payload?.payload_type as string | undefined;
  const eType = annotation.extent?.extent_type as string | undefined;
  const topology = getExtentTopology(annotation.extent);
  const activeGrouping = resolveActiveGrouping(annotation, activeGroupingIndex);
  const hasActiveGrouping = Boolean(activeGrouping && activeGrouping.nonNegativeGroupIds.length > 0);
  const effectiveMultiRow =
    options.effectiveMultiRow ??
    Boolean(!topology.disjoint || (hasActiveGrouping && activeGrouping?.disjoint));

  if (pType === 'key_mode') {
    if (eType?.includes('interval')) {
      if (hasActiveGrouping && activeGrouping?.disjoint) {
        return Math.max(240, activeGrouping.orderedGroupLabels.length * 64 + 80);
      }
      return effectiveMultiRow ? 340 : 220;
    }
    return 540;
  }
  if (pType === 'note_midi' || pType === 'note') return 460;
  if (pType === 'chord') {
    if (hasActiveGrouping && activeGrouping?.disjoint) {
      return Math.max(260, activeGrouping.orderedGroupLabels.length * 56 + 90);
    }
    return effectiveMultiRow ? 420 : 320;
  }
  if (pType === 'tag') {
    if (!eType || eType === 'none') {
      if (hasActiveGrouping && activeGrouping) {
        return Math.max(220, activeGrouping.orderedGroupLabels.length * 140 + 60);
      }
      if (isGlobalNoConfGenres) {
        const numCols = Math.max(1, Math.min(filteredRowCount, Math.floor((containerWidth - 80) / 194)));
        const numRows = Math.ceil(filteredRowCount / numCols);
        return Math.max(120, numRows * 50 + 70);
      }
      return Math.max(180, Math.min(420, rowCount * 44 + 80));
    }
    if (hasActiveGrouping && activeGrouping) {
      if (activeGrouping.disjoint && eType.includes('interval')) {
        return Math.max(220, activeGrouping.orderedGroupLabels.length * 56 + 80);
      }
      return Math.max(260, activeGrouping.orderedGroupLabels.length * 150 + 70);
    }
    return effectiveMultiRow ? 360 : 240;
  }
  if (pType === 'frequency_hz') return 380;
  if (!eType || eType === 'none') return 440;
  return effectiveMultiRow ? 420 : 340;
}

export interface ResolvedExtentAxis {
  isMidi: boolean;
  isScore: boolean;
  isTime: boolean;
  isInterval: boolean;
  isInstantaneous: boolean;
  xField: 'time' | 'tick' | 'quarter' | '__index';
  xTitle: string;
  xFormat: string;
}

/**
 * Resolves the horizontal extent axis field, title, format, and interval/instantaneous flags for a BOPP annotation.
 */
export function resolveExtentAxis(
  extentType: string | undefined,
  data: TabularRecord[],
  options: { scoreTitle?: string } = {}
): ResolvedExtentAxis {
  const isMidi = Boolean(
    extentType?.includes('midi') ||
      extentType?.includes('tick') ||
      (data.length > 0 && typeof data[0].tick === 'number')
  );
  const isScore = Boolean(
    extentType?.includes('score') ||
      extentType?.includes('quarter') ||
      (data.length > 0 && typeof data[0].quarter === 'number')
  );
  const isTime = Boolean(extentType?.includes('time') || (data.length > 0 && typeof data[0].time === 'number'));
  const isInterval = Boolean(
    isIntervalExtentType(extentType) || data.some(d => typeof d.duration === 'number')
  );
  const isInstantaneous = Boolean(
    extentType === 'time' ||
      extentType === 'time_uniform' ||
      extentType === 'midi_tick' ||
      extentType === 'score_quarter' ||
      extentType === 'score_quarter_float' ||
      !isInterval
  );
  const xField: 'time' | 'tick' | 'quarter' | '__index' = isMidi
    ? 'tick'
    : isScore
    ? 'quarter'
    : isTime
    ? 'time'
    : '__index';
  const xTitle = isMidi
    ? 'MIDI Tick'
    : isScore
    ? options.scoreTitle || 'Score Time (Quarter Notes)'
    : isTime
    ? 'Time (seconds)'
    : 'Observation Index';
  const xFormat = isMidi ? 'd' : '.2f';

  return { isMidi, isScore, isTime, isInterval, isInstantaneous, xField, xTitle, xFormat };
}

/**
 * Safely resolves a color scale specification for Vega-Lite.
 * Guarantees that Vega will NEVER fail with "Unrecognized scheme name".
 * Honors palette switcher for chords and all nominal payloads.
 */
export function resolveColorScale(
  schemeName: string,
  payloadType?: string,
  uniqueValues?: string[]
): Record<string, unknown> {
  const isMirEvalFifths = schemeName === 'mir_eval_fifths' || schemeName === 'fifths';
  const isMirEvalPitch = schemeName === 'mir_eval_pitch' || schemeName === 'pitch';
  const isMirEval = isMirEvalFifths || isMirEvalPitch;
  const mirPalette = isMirEvalPitch ? MIR_EVAL_COLORMAPS.pitch : MIR_EVAL_COLORMAPS.fifths;

  const validVegaSchemes = new Set([
    'tableau10', 'tableau20', 'category10', 'category20', 'category20b', 'category20c',
    'accent', 'dark2', 'paired', 'pastel1', 'pastel2', 'set1', 'set2', 'set3',
    'viridis', 'magma', 'inferno', 'plasma', 'cividis', 'blues', 'tealblues', 'greens',
    'purples', 'reds', 'oranges', 'spectral', 'warm', 'cool', 'turbo'
  ]);
  const normalizedScheme = schemeName.toLowerCase();
  const isStandardVegaScheme = validVegaSchemes.has(normalizedScheme);

  if (payloadType === 'chord') {
    if (isMirEval) {
      const mode = isMirEvalPitch ? 'pitch' : 'fifths';
      return uniqueValues && uniqueValues.length > 0
        ? { domain: uniqueValues, range: uniqueValues.map(c => chordToMirEvalColor(c, mode)) }
        : { range: mirPalette };
    }
    return isStandardVegaScheme ? { scheme: normalizedScheme } : { range: MIR_EVAL_COLORMAPS.fifths };
  }

  const isPitchPayload =
    payloadType === 'note_midi' ||
    payloadType === 'frequency_hz' ||
    payloadType === 'note';

  if (isPitchPayload) {
    if (isMirEval) {
      if (uniqueValues && uniqueValues.length > 0) {
        return {
          domain: uniqueValues,
          range: uniqueValues.map(v => {
            const num = Number(v);
            const pc = isNaN(num) ? 0 : ((Math.round(num) % 12) + 12) % 12;
            return mirPalette[pc];
          }),
        };
      }
      return { range: mirPalette };
    }
    return isStandardVegaScheme ? { scheme: normalizedScheme } : { range: MIR_EVAL_COLORMAPS.fifths };
  }

  if (isMirEval) {
    return uniqueValues && uniqueValues.length > 0
      ? { domain: uniqueValues, range: uniqueValues.map((_, i) => mirPalette[i % 12]) }
      : { range: mirPalette };
  }

  if (isStandardVegaScheme) {
    return uniqueValues && uniqueValues.length > 0
      ? { domain: uniqueValues, scheme: normalizedScheme }
      : { scheme: normalizedScheme };
  }

  return uniqueValues && uniqueValues.length > 0
    ? { domain: uniqueValues, range: uniqueValues.map((_, i) => MIR_EVAL_COLORMAPS.fifths[i % 12]) }
    : { range: MIR_EVAL_COLORMAPS.fifths };
}

