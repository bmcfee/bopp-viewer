/**
 * @license
 * SPDX-License-Identifier: ISC
 *
 * Level-of-Detail (LOD) decimation and safe array min/max utilities for
 * high-density / long-duration BOPP annotations (e.g. 10-minute 100 Hz F0 tracks).
 */

import type { TabularRecord } from '../../types/bopp';

export const LOD_DETAIL_DATASET = 'bopp_detail_data';
export const LOD_OVERVIEW_DATASET = 'bopp_overview_data';

/** Maximum records rendered simultaneously in the interactive detail plot. */
export const MAX_DETAIL_POINTS = 4000;

/** Maximum records rendered in the timeline overview navigator strip. */
export const MAX_OVERVIEW_POINTS = 1500;

/** Threshold above which dense per-point decorative marks (whiskers, circles, splines) are simplified. */
export const DENSE_MARK_THRESHOLD = 400;

/**
 * Stack-safe minimum over a potentially huge array of numbers (avoids Math.min(...arr) stack overflow).
 */
export function arrayMin(values: readonly number[], fallback = 0): number {
  let min = Infinity;
  let found = false;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (typeof v === 'number' && Number.isFinite(v)) {
      if (v < min) min = v;
      found = true;
    }
  }
  return found ? min : fallback;
}

/**
 * Stack-safe maximum over a potentially huge array of numbers (avoids Math.max(...arr) stack overflow).
 */
export function arrayMax(values: readonly number[], fallback = 0): number {
  let max = -Infinity;
  let found = false;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (typeof v === 'number' && Number.isFinite(v)) {
      if (v > max) max = v;
      found = true;
    }
  }
  return found ? max : fallback;
}

/**
 * Resolves the primary numeric Y field used for min-max envelope decimation.
 */
export function detectPrimaryYField(
  payloadType?: string,
  sample?: TabularRecord
): string | undefined {
  if (payloadType === 'frequency_hz') return 'hz';
  if (payloadType === 'note_midi' || payloadType === 'note') return 'midi';
  if (payloadType === 'tempo') return 'value';
  if (payloadType === 'mood_thayer') return 'valence';
  if (sample) {
    if (typeof sample.hz === 'number') return 'hz';
    if (typeof sample.midi === 'number') return 'midi';
    if (typeof sample.value === 'number') return 'value';
  }
  return undefined;
}

/**
 * Reads the numeric X coordinate from a record for the given xField.
 */
function getRecordX(rec: TabularRecord, xField: string): number {
  const v = rec[xField];
  return typeof v === 'number' && Number.isFinite(v) ? v : NaN;
}

/**
 * Reads the numeric end coordinate for interval records (or start X for point records).
 */
function getRecordEndX(rec: TabularRecord, xField: string): number {
  const x = getRecordX(rec, xField);
  const d = rec.duration;
  return typeof d === 'number' && Number.isFinite(d) && d > 0 ? x + d : x;
}

/**
 * Reads the numeric Y coordinate for min-max envelope preservation.
 */
function getRecordY(rec: TabularRecord, yField?: string): number {
  if (!yField) return NaN;
  const v = rec[yField];
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (yField === 'hz') {
    const alt = rec.frequency ?? rec.value;
    if (typeof alt === 'number' && Number.isFinite(alt)) return alt;
  }
  return NaN;
}

/**
 * Downsamples a temporal/metric TabularRecord array to at most `maxPoints` records
 * using O(N) per-group min-max bucket decimation (preserving local peaks, valleys,
 * and viewport boundary continuity).
 *
 * When the slice intersecting `domain` already has `<= maxPoints` records, returns
 * the exact un-decimated records (full resolution when zoomed in).
 */
export function downsampleTimelineRecords(
  records: TabularRecord[],
  xField: string,
  yField: string | undefined,
  maxPoints: number,
  domain?: [number, number] | null
): TabularRecord[] {
  if (records.length === 0) return records;

  // 1. Optional viewport slice with 1-record boundary margin on each side
  let slice: TabularRecord[];
  if (domain && Number.isFinite(domain[0]) && Number.isFinite(domain[1])) {
    const d0 = Math.min(domain[0], domain[1]);
    const d1 = Math.max(domain[0], domain[1]);
    const pad = Math.max(0, (d1 - d0) * 0.02);
    const lo = d0 - pad;
    const hi = d1 + pad;

    slice = [];
    let lastBefore: TabularRecord | null = null;
    let firstAfter: TabularRecord | null = null;
    let lastBeforeX = -Infinity;
    let firstAfterX = Infinity;

    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      const x0 = getRecordX(r, xField);
      const x1 = getRecordEndX(r, xField);
      if (Number.isNaN(x0)) continue;
      if (x1 < lo) {
        if (x0 > lastBeforeX) {
          lastBeforeX = x0;
          lastBefore = r;
        }
      } else if (x0 > hi) {
        if (x0 < firstAfterX) {
          firstAfterX = x0;
          firstAfter = r;
        }
      } else {
        slice.push(r);
      }
    }

    if (lastBefore) slice.unshift(lastBefore);
    if (firstAfter) slice.push(firstAfter);

    // Fallback if viewport falls entirely outside data range
    if (slice.length === 0) return [];
  } else {
    slice = records;
  }

  // Exact full-resolution return when slice already fits in budget
  if (slice.length <= maxPoints) {
    return slice;
  }

  // 2. Determine slice X range in O(N)
  let minX = Infinity;
  let maxX = -Infinity;
  let hasGroups = false;
  for (let i = 0; i < slice.length; i++) {
    const r = slice[i];
    const x = getRecordX(r, xField);
    if (Number.isFinite(x)) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
    }
    if (typeof r._group_id === 'number') {
      hasGroups = true;
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(maxX) || maxX <= minX) {
    // Even stride fallback when X is constant or non-numeric
    const step = Math.ceil(slice.length / maxPoints);
    const out: TabularRecord[] = [];
    for (let i = 0; i < slice.length; i += step) {
      out.push(slice[i]);
    }
    if (out[out.length - 1] !== slice[slice.length - 1]) {
      out.push(slice[slice.length - 1]);
    }
    return out;
  }

  // 3. Partition into per-group streams if grouped, otherwise single stream
  const groups = new Map<number, TabularRecord[]>();
  if (hasGroups) {
    for (let i = 0; i < slice.length; i++) {
      const r = slice[i];
      const gid = typeof r._group_id === 'number' ? r._group_id : -1;
      let arr = groups.get(gid);
      if (!arr) {
        arr = [];
        groups.set(gid, arr);
      }
      arr.push(r);
    }
  } else {
    groups.set(0, slice);
  }

  const perGroupBudget = Math.max(64, Math.floor(maxPoints / Math.max(1, groups.size)));
  const span = maxX - minX;
  const result: TabularRecord[] = [];

  for (const stream of groups.values()) {
    if (stream.length <= perGroupBudget) {
      for (let i = 0; i < stream.length; i++) result.push(stream[i]);
      continue;
    }

    // Min-max envelope decimation: 2 records per bucket (min-Y and max-Y, or first/last if non-numeric Y)
    const numBuckets = Math.max(32, Math.floor(perGroupBudget / 2));
    const bucketMinRec: (TabularRecord | null)[] = new Array(numBuckets).fill(null);
    const bucketMaxRec: (TabularRecord | null)[] = new Array(numBuckets).fill(null);
    const bucketMinIdx = new Int32Array(numBuckets).fill(-1);
    const bucketMaxIdx = new Int32Array(numBuckets).fill(-1);
    const bucketMinY = new Float64Array(numBuckets).fill(Infinity);
    const bucketMaxY = new Float64Array(numBuckets).fill(-Infinity);

    for (let i = 0; i < stream.length; i++) {
      const r = stream[i];
      const x = getRecordX(r, xField);
      if (!Number.isFinite(x)) continue;
      const b = Math.min(numBuckets - 1, Math.max(0, Math.floor(((x - minX) / span) * numBuckets)));
      const y = getRecordY(r, yField);

      if (Number.isFinite(y)) {
        if (y < bucketMinY[b]) {
          bucketMinY[b] = y;
          bucketMinRec[b] = r;
          bucketMinIdx[b] = i;
        }
        if (y > bucketMaxY[b]) {
          bucketMaxY[b] = y;
          bucketMaxRec[b] = r;
          bucketMaxIdx[b] = i;
        }
      } else {
        // Non-numeric Y (e.g. beats, markers, tags): preserve first & last in bucket
        if (bucketMinIdx[b] === -1) {
          bucketMinRec[b] = r;
          bucketMinIdx[b] = i;
        }
        bucketMaxRec[b] = r;
        bucketMaxIdx[b] = i;
      }
    }

    // Emit in original index order within each bucket to preserve monotonic time ordering
    for (let b = 0; b < numBuckets; b++) {
      const rMin = bucketMinRec[b];
      const rMax = bucketMaxRec[b];
      if (!rMin && !rMax) continue;
      if (rMin && rMax && bucketMinIdx[b] !== bucketMaxIdx[b]) {
        if (bucketMinIdx[b] < bucketMaxIdx[b]) {
          result.push(rMin, rMax);
        } else {
          result.push(rMax, rMin);
        }
      } else {
        result.push((rMin || rMax)!);
      }
    }
  }

  return result;
}

/**
 * Attaches a debounced Vega `brush` signal listener that dynamically updates the
 * `bopp_detail_data` named dataset when zooming or panning a large LOD timeline.
 * Returns a cleanup callback to detach the listener and clear pending timers.
 */
export function attachBrushLodListener(
  view: any,
  allRecords: TabularRecord[],
  xField: string,
  yField: string | undefined,
  maxDetailPoints: number = MAX_DETAIL_POINTS
): () => void {
  if (!view || allRecords.length <= maxDetailPoints) {
    return () => {};
  }

  // Only attach if the compiled Vega view actually contains the LOD dataset and brush signal
  try {
    if (typeof view.data !== 'function' || !view.data(LOD_DETAIL_DATASET)) {
      return () => {};
    }
  } catch {
    return () => {};
  }

  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let lastDomainKey = '';
  let disposed = false;

  const updateDetailForDomain = (domain: [number, number] | null) => {
    if (disposed) return;
    const key = domain ? `${domain[0].toFixed(4)}:${domain[1].toFixed(4)}` : 'full';
    if (key === lastDomainKey) return;
    lastDomainKey = key;

    const nextSlice = downsampleTimelineRecords(allRecords, xField, yField, maxDetailPoints, domain);
    try {
      view.data(LOD_DETAIL_DATASET, nextSlice);
      void view.runAsync();
    } catch {
      // View may have been finalized concurrently
    }
  };

  const listener = (_name: string, value: any) => {
    if (disposed) return;
    const rawRange = value && typeof value === 'object' ? value[xField] : null;
    const domain: [number, number] | null =
      Array.isArray(rawRange) &&
      rawRange.length === 2 &&
      typeof rawRange[0] === 'number' &&
      typeof rawRange[1] === 'number' &&
      Number.isFinite(rawRange[0]) &&
      Number.isFinite(rawRange[1])
        ? [rawRange[0], rawRange[1]]
        : null;

    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      updateDetailForDomain(domain);
    }, 60);
  };

  try {
    view.addSignalListener('brush', listener);
  } catch {
    return () => {};
  }

  return () => {
    disposed = true;
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    try {
      view.removeSignalListener('brush', listener);
    } catch {
      // Ignore if view already finalized
    }
  };
}
