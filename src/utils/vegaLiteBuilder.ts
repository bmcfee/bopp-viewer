/**
 * @license
 * SPDX-License-Identifier: ISC
 *
 * Vega-Lite Specification Builder Facade for BOPP Annotations.
 * Routes annotations to focused visualizers under ./vega/ while preserving a single public API.
 */

import type { BoppAnnotation, TabularRecord } from '../types/bopp';
import { createVegaBuilderContext } from './vega/context';
import { buildGlobalSpec } from './vega/globalBuilder';
import { buildSpatialSpec } from './vega/spatialBuilder';
import { buildHarmonicOrPitchSpec } from './vega/harmonicAndPitchBuilder';
import { buildTimelineOrFallbackSpec } from './vega/timelineBuilder';
import type { VegaLiteBuilderOptions } from './vega/viewHelpers';

export {
  VEGA_LITE_SCHEMA,
  type VegaLiteBuilderOptions,
  type ResolvedExtentAxis,
  getVegaViewPlotOrigin,
  resolveVegaGroupItem,
  getScaleRangeSpan,
  resolveVegaTimelineScaleInfo,
  computeOptimalChartHeight,
  resolveExtentAxis,
  resolveColorScale,
} from './vega/viewHelpers';

export {
  arrayMax,
  arrayMin,
  attachBrushLodListener,
  detectPrimaryYField,
  downsampleTimelineRecords,
  LOD_DETAIL_DATASET,
  LOD_OVERVIEW_DATASET,
  MAX_DETAIL_POINTS,
  MAX_OVERVIEW_POINTS,
} from './vega/lod';

export function buildBoppVegaLiteSpec(
  annotation: BoppAnnotation,
  data?: TabularRecord[],
  options: VegaLiteBuilderOptions = {}
): Record<string, unknown> {
  const ctx = createVegaBuilderContext(annotation, data, options);

  // 1. Global (no-extent) annotations
  const globalSpec = buildGlobalSpec(ctx);
  if (globalSpec) return globalSpec;

  // 2. 2D/3D spatial, time-frequency, and text extents take precedence over 1D-temporal payload layouts
  const spatialSpec = buildSpatialSpec(ctx);
  if (spatialSpec) return spatialSpec;

  // 3. Harmonic (chord, key_mode) and pitch (note, note_midi, frequency_hz) timelines
  const harmonicOrPitchSpec = buildHarmonicOrPitchSpec(ctx);
  if (harmonicOrPitchSpec) return harmonicOrPitchSpec;

  // 4. Rhythm, segments, mood, score, tempo, and general fallback
  return buildTimelineOrFallbackSpec(ctx);
}
