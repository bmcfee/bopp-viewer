/**
 * @license
 * SPDX-License-Identifier: ISC
 *
 * Composable Vega-Lite Mark & Layer Builders (Labels, Circumplex, Key Donut, Modal Split)
 */

import {
  keyToMirEvalColor,
  getSplitKeyColors,
  parseKeyMode,
  FIFTHS_ORDER_12_ROOTS,
  CHROMATIC_ROOT_MAP,
  MIR_EVAL_COLORMAPS,
} from '../mirEvalColors';
import {
  type ConfidenceChannelMode,
  buildEmbeddedConfidenceMeterLayers,
} from '../confidenceGrammar';

/**
 * Extracts base chord label without inversion (e.g. C:maj/3 -> C:maj, G:7/5 -> G:7)
 * to group chord rows cleanly without inversions causing redundant vertical rows.
 */
export function getBaseChordLabel(chord: string): string {
  if (!chord) return '';
  return chord.replace(/\/[a-zA-Z0-9#b_]+$/, '');
}

/**
 * Composable helper that builds centered text labels (with optional high-contrast dark halo)
 * inside horizontal interval patches, automatically clipping to the rendered patch pixel width.
 */
export function buildIntervalCenteredLabelLayers(params: {
  xField: string;
  endField?: string;
  midField?: string;
  fallbackHalfDur?: number;
  minDuration?: number;
  minPixelWidth?: number;
  paddingPx?: number;
  yEncoding: Record<string, unknown>;
  fgYEncoding?: Record<string, unknown>;
  textField: string;
  font?: string;
  fontSize?: number;
  textColor?: string;
  withHalo?: boolean;
}): Record<string, unknown>[] {
  const {
    xField,
    endField = '_calc_end',
    midField = 'x_mid',
    fallbackHalfDur = 0,
    minDuration,
    minPixelWidth = 10,
    paddingPx = 4,
    yEncoding,
    fgYEncoding,
    textField,
    font = 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize = 11,
    textColor = '#ffffff',
    withHalo = true,
  } = params;

  const pixelWidthExpr = `(scale('concat_0_x', datum.${endField}) != null ? scale('concat_0_x', datum.${endField}) : scale('x', datum.${endField})) - (scale('concat_0_x', datum.${xField}) != null ? scale('concat_0_x', datum.${xField}) : scale('x', datum.${xField}))`;
  const limitExpr = `max(0.001, ${pixelWidthExpr} - ${paddingPx})`;
  const testExpr = `(${pixelWidthExpr}) <= ${minPixelWidth}`;

  const labelTransforms: Record<string, unknown>[] = [
    {
      calculate: `datum.${xField} + (datum.duration != null ? datum.duration / 2 : ${fallbackHalfDur})`,
      as: midField,
    },
    ...(typeof minDuration === 'number'
      ? [{ filter: `datum.duration == null || datum.duration >= ${minDuration}` }]
      : []),
  ];

  const textEncoding = {
    condition: {
      test: testExpr,
      value: '',
    },
    field: textField,
    type: 'nominal',
  };

  const out: Record<string, unknown>[] = [];
  if (withHalo) {
    out.push({
      transform: labelTransforms,
      mark: {
        type: 'text',
        align: 'center',
        baseline: 'middle',
        fill: 'transparent',
        stroke: 'rgba(0,0,0,0.85)',
        strokeWidth: 3,
        strokeJoin: 'round',
        fontWeight: 'bold',
        fontSize,
        font,
        clip: true,
        limit: { expr: limitExpr },
      },
      encoding: {
        x: { field: midField, type: 'quantitative' },
        y: yEncoding,
        text: textEncoding,
      },
    });
  }

  out.push({
    transform: labelTransforms,
    mark: {
      type: 'text',
      align: 'center',
      baseline: 'middle',
      fill: textColor,
      fontWeight: 'bold',
      fontSize,
      font,
      clip: true,
      limit: { expr: limitExpr },
    },
    encoding: {
      x: { field: midField, type: 'quantitative' },
      y: fgYEncoding ?? yEncoding,
      text: textEncoding,
    },
  });

  return out;
}

/**
 * Composable 2-layer corner label (halo backdrop + crisp white foreground) for 2D bounding boxes
 * (`time_frequency_box` and `pixel_box`).
 */
export function buildBoundingBoxCornerLabelLayers(params: {
  xField: string;
  yField: string;
  yScale?: Record<string, unknown>;
  labelField: string;
  hasConfidence: boolean;
}): Record<string, unknown>[] {
  const { xField, yField, yScale, labelField, hasConfidence } = params;
  const calcTransform = {
    calculate: hasConfidence
      ? "datum.value + (datum.confidence != null ? ' · ' + round(datum.confidence * 100) + '%' : '')"
      : 'datum.value',
    as: labelField,
  };
  const yEnc: Record<string, unknown> = {
    field: yField,
    type: 'quantitative',
    ...(yScale ? { scale: yScale } : {}),
  };

  return [
    {
      transform: [calcTransform],
      mark: {
        type: 'text',
        align: 'left',
        baseline: 'top',
        dx: 4,
        dy: 4,
        fontSize: 10,
        fontWeight: 'bold',
        fill: 'transparent',
        stroke: 'rgba(0,0,0,0.85)',
        strokeWidth: 3,
        strokeJoin: 'round',
      },
      encoding: {
        x: { field: xField, type: 'quantitative' },
        y: yEnc,
        text: { field: labelField, type: 'nominal' },
      },
    },
    {
      transform: [calcTransform],
      mark: {
        type: 'text',
        align: 'left',
        baseline: 'top',
        dx: 4,
        dy: 4,
        fontSize: 10,
        fontWeight: 'bold',
        fill: '#ffffff',
      },
      encoding: {
        x: { field: xField, type: 'quantitative' },
        y: yEnc,
        text: { field: labelField, type: 'nominal' },
      },
    },
  ];
}

/**
 * Composable quadrant axes and emotion labels for Russell Circumplex 2D affect plots.
 */
export function buildCircumplexQuadrantLayers(gridColor: string, axisColor: string): Record<string, unknown>[] {
  return [
    {
      data: { values: [{ x: 0 }] },
      mark: { type: 'rule', stroke: gridColor, strokeWidth: 1.5 },
      encoding: { x: { field: 'x', type: 'quantitative', scale: { domain: [-1.1, 1.1] } } },
    },
    {
      data: { values: [{ y: 0 }] },
      mark: { type: 'rule', stroke: gridColor, strokeWidth: 1.5 },
      encoding: { y: { field: 'y', type: 'quantitative', scale: { domain: [-1.1, 1.1] } } },
    },
    {
      data: {
        values: [
          { x: 0.7, y: 0.8, label: 'Happy / Excited' },
          { x: -0.7, y: 0.8, label: 'Angry / Tense' },
          { x: -0.7, y: -0.8, label: 'Sad / Depressed' },
          { x: 0.7, y: -0.8, label: 'Calm / Relaxed' },
        ],
      },
      mark: { type: 'text', fontSize: 10, fill: axisColor, fontWeight: 'bold' },
      encoding: {
        x: { field: 'x', type: 'quantitative' },
        y: { field: 'y', type: 'quantitative' },
        text: { field: 'label', type: 'nominal' },
      },
    },
  ];
}

/**
 * Composable data builder for a 12-sector Circle-of-Fifths donut ring (Major outer ring or Minor inner ring).
 */
export function buildKeyDonutRingData(params: {
  isMinorRing: boolean;
  sortedCandidates: Array<{
    fullKey: string;
    root: string;
    semitone: number;
    isMinor: boolean;
    isMode: boolean;
    parsed: ReturnType<typeof parseKeyMode>;
    confidence: number | null;
    tonicColor: string;
    relMajColor: string;
    label: string;
  }>;
  mode: 'fifths' | 'pitch';
  isDark: boolean;
  confidenceChannel: ConfidenceChannelMode;
}): Record<string, unknown>[] {
  const { isMinorRing, sortedCandidates, mode, isDark, confidenceChannel } = params;
  const palette = isMinorRing
    ? mode === 'pitch'
      ? MIR_EVAL_COLORMAPS.pitch_dark
      : MIR_EVAL_COLORMAPS.fifths_dark
    : mode === 'pitch'
    ? MIR_EVAL_COLORMAPS.pitch
    : MIR_EVAL_COLORMAPS.fifths;

  const ringLabel = isMinorRing ? 'Inner (Minor)' : 'Outer (Major)';
  const modeDefaultLabel = isMinorRing ? 'Minor' : 'Major';
  const inactiveOpacity = isMinorRing ? (isDark ? 0.25 : 0.35) : isDark ? 0.28 : 0.38;

  return FIFTHS_ORDER_12_ROOTS.map((k, i) => {
    const kSem = CHROMATIC_ROOT_MAP[k] ?? 0;
    const allMatches = sortedCandidates.filter(c => c.semitone === kSem && Boolean(c.isMinor) === isMinorRing);
    const matchingCand = allMatches[0];
    const isActive = Boolean(matchingCand);
    const isMultiMode = allMatches.length > 1;
    const candConf = matchingCand?.confidence ?? null;

    const sliceColor = palette[kSem];
    const isSplit = Boolean(isActive && matchingCand?.isMode);
    const outerColor = isSplit && matchingCand ? matchingCand.tonicColor : sliceColor;
    const innerColor = isSplit && matchingCand ? matchingCand.relMajColor : sliceColor;

    const confPct = candConf !== null ? `${Math.round(candConf * 100)}%` : '';
    const badgeText = isMultiMode
      ? allMatches
          .map(m => (m.confidence !== null ? `${Math.round(m.confidence * 100)}%` : ''))
          .filter(Boolean)
          .join('/')
      : isActive && candConf !== null
      ? confPct
      : '';

    const theta0 = -Math.PI / 12 + i * (Math.PI / 6);
    const theta1 = Math.PI / 12 + i * (Math.PI / 6);
    const margin = 0.015;
    const meterStart = theta0 + margin;
    const meterTrackEnd = theta1 - margin;
    const totalSpan = meterTrackEnd - meterStart;
    const confVal = typeof candConf === 'number' ? Math.max(0, Math.min(1, candConf)) : 0;
    const meterFillEnd = meterStart + confVal * totalSpan;
    const hasMeter = Boolean(isActive && typeof candConf === 'number' && confidenceChannel !== 'none');

    const multiModeDescription = isMultiMode
      ? allMatches
          .map(m => `${m.label} (${m.confidence !== null ? Math.round(m.confidence * 100) + '%' : 'detected'})`)
          .join(' + ')
      : candConf !== null
      ? `${matchingCand?.label} (${confPct})`
      : `Detected ${matchingCand?.label}`;

    return {
      key: k,
      displayKey: isMinorRing ? k.toLowerCase() : k,
      ring: ringLabel,
      fifths: i,
      count: 1,
      color: sliceColor,
      outerColor,
      innerColor,
      isSplit,
      isMultiMode,
      active: isActive,
      activeOpacity: isActive ? 1.0 : 0.0,
      activeStroke: isActive ? (isDark ? '#ffffff' : '#0f172a') : 'transparent',
      activeStrokeWidth: isActive ? 3 : 0,
      stroke: isActive ? (isDark ? '#ffffff' : '#0f172a') : isDark ? '#334155' : '#cbd5e1',
      strokeWidth: isActive ? 2.5 : 1,
      opacity: isActive ? Math.max(0.85, Math.min(1.0, 0.55 + (candConf ?? 1.0) * 0.45)) : inactiveOpacity,
      textColor: isActive ? (isDark ? '#ffffff' : '#0f172a') : isDark ? '#94a3b8' : '#64748b',
      fullKey: isMultiMode
        ? allMatches.map(m => m.fullKey).join(' / ')
        : matchingCand?.fullKey ?? `${k}:${isMinorRing ? 'min' : 'maj'}`,
      label: isMultiMode
        ? allMatches.map(m => m.label).join(' / ')
        : matchingCand?.label ?? `${k} ${modeDefaultLabel}`,
      modeName: isMultiMode
        ? allMatches.map(m => m.parsed?.mode ?? modeDefaultLabel).join(' + ')
        : matchingCand?.isMode
        ? matchingCand.parsed?.mode
        : modeDefaultLabel,
      confidence: candConf,
      confPct,
      badge: badgeText,
      badgeOpacity: isActive && badgeText ? 1.0 : 0.0,
      meterStart,
      meterTrackEnd,
      meterFillEnd,
      hasMeter,
      confVal,
      status: isActive ? multiModeDescription : `${modeDefaultLabel} Sector`,
    };
  });
}

/**
 * Composable Vega-Lite layer builder for a single Circle-of-Fifths donut ring
 * (split tonic/relative-major sectors, perimeter border, active highlight, rim confidence meter, and badge).
 */
export function buildKeyDonutRingLayers(params: {
  ringValues: Record<string, unknown>[];
  innerRadius: number;
  splitRadius: number;
  outerRadius: number;
  meterInnerRadius: number;
  meterOuterRadius: number;
  meterCornerRadius: number;
  badgeRadius: number;
  badgeFontSize: number;
  isDark: boolean;
  trackAlphaDark?: number;
  trackStrokeAlphaDark?: number;
}): Record<string, unknown>[] {
  const {
    ringValues,
    innerRadius,
    splitRadius,
    outerRadius,
    meterInnerRadius,
    meterOuterRadius,
    meterCornerRadius,
    badgeRadius,
    badgeFontSize,
    isDark,
    trackAlphaDark = 0.18,
    trackStrokeAlphaDark = 0.25,
  } = params;

  const thetaEncoding = {
    field: 'count',
    type: 'quantitative',
    stack: true,
    scale: { range: [-Math.PI / 12, 2 * Math.PI - Math.PI / 12] },
  };
  const sectorTooltip = [
    { field: 'ring', type: 'nominal', title: 'Ring' },
    { field: 'key', type: 'nominal', title: 'Tonic Root' },
    { field: 'modeName', type: 'nominal', title: 'Mode' },
    { field: 'fullKey', type: 'nominal', title: 'Chord/Key' },
    { field: 'status', type: 'nominal', title: 'Status' },
  ];
  const meterTooltip = [
    { field: 'fullKey', type: 'nominal', title: 'Chord / Key' },
    { field: 'confPct', type: 'nominal', title: 'Confidence' },
    { field: 'status', type: 'nominal', title: 'Status' },
  ];

  return [
    // Outer 80% of sector (Tonic color)
    {
      data: { values: ringValues },
      encoding: {
        theta: thetaEncoding,
        order: { field: 'fifths', type: 'quantitative' },
        color: { field: 'outerColor', type: 'nominal', scale: null },
        opacity: { field: 'opacity', type: 'quantitative', scale: null },
        tooltip: sectorTooltip,
      },
      mark: { type: 'arc', innerRadius: splitRadius, outerRadius },
    },
    // Inner 20% of sector (Relative Major color for modes, Tonic for simple keys)
    {
      data: { values: ringValues },
      encoding: {
        theta: thetaEncoding,
        order: { field: 'fifths', type: 'quantitative' },
        color: { field: 'innerColor', type: 'nominal', scale: null },
        opacity: { field: 'opacity', type: 'quantitative', scale: null },
        tooltip: sectorTooltip,
      },
      mark: { type: 'arc', innerRadius, outerRadius: splitRadius },
    },
    // Perimeter boundary around entire sector
    {
      data: { values: ringValues },
      encoding: {
        theta: thetaEncoding,
        order: { field: 'fifths', type: 'quantitative' },
        color: { value: 'transparent' },
        stroke: { field: 'stroke', type: 'nominal', scale: null },
        strokeWidth: { field: 'strokeWidth', type: 'quantitative', scale: null },
      },
      mark: { type: 'arc', innerRadius, outerRadius },
    },
    // Active candidate accent highlight border
    {
      data: { values: ringValues },
      encoding: {
        theta: thetaEncoding,
        order: { field: 'fifths', type: 'quantitative' },
        color: { value: 'transparent' },
        opacity: { field: 'activeOpacity', type: 'quantitative', scale: null },
        stroke: { field: 'activeStroke', type: 'nominal', scale: null },
        strokeWidth: { field: 'activeStrokeWidth', type: 'quantitative', scale: null },
      },
      mark: { type: 'arc', innerRadius, outerRadius },
    },
    // Confidence meter track along outer rim
    {
      data: { values: ringValues },
      transform: [{ filter: 'datum.hasMeter === true' }],
      mark: {
        type: 'arc',
        innerRadius: meterInnerRadius,
        outerRadius: meterOuterRadius,
        cornerRadius: meterCornerRadius,
      },
      encoding: {
        theta: { field: 'meterStart', type: 'quantitative', scale: null },
        theta2: { field: 'meterTrackEnd' },
        color: { value: isDark ? `rgba(255,255,255,${trackAlphaDark})` : 'rgba(15,23,42,0.15)' },
        stroke: { value: isDark ? `rgba(255,255,255,${trackStrokeAlphaDark})` : 'rgba(15,23,42,0.2)' },
        strokeWidth: { value: 0.8 },
        tooltip: meterTooltip,
      },
    },
    // Confidence meter fill arc along outer rim
    {
      data: { values: ringValues },
      transform: [{ filter: 'datum.hasMeter === true' }],
      mark: {
        type: 'arc',
        innerRadius: meterInnerRadius,
        outerRadius: meterOuterRadius,
        cornerRadius: meterCornerRadius,
      },
      encoding: {
        theta: { field: 'meterStart', type: 'quantitative', scale: null },
        theta2: { field: 'meterFillEnd' },
        color: { value: isDark ? '#ffffff' : '#0f172a' },
        tooltip: meterTooltip,
      },
    },
    // Confidence percentage badge on active slices
    {
      data: { values: ringValues },
      encoding: {
        theta: thetaEncoding,
        order: { field: 'fifths', type: 'quantitative' },
        text: { field: 'badge', type: 'nominal' },
        opacity: { field: 'badgeOpacity', type: 'quantitative', scale: null },
      },
      mark: {
        type: 'text',
        radius: badgeRadius,
        fontSize: badgeFontSize,
        fontWeight: 'bold',
        fill: isDark ? '#ffffff' : '#0f172a',
      },
    },
  ];
}

/**
 * Composable 80%/20% modal split interval patch builder for `key_mode` intervals
 * (used for both single-row disjoint tracks and multi-row overlapping tracks).
 */
export function buildModalSplitIntervalLayers(params: {
  trackHeight: number;
  cornerRadius: number;
  xField: string;
  xTitle: string;
  minX: number;
  maxX: number;
  durField: string;
  isMidi: boolean;
  isDark: boolean;
  hasConfidence: boolean;
  confidenceChannel: ConfidenceChannelMode;
  zoomParams: Record<string, unknown>[];
  containerYEncoding: Record<string, unknown>;
  patchYEncoding: Record<string, unknown>;
  includeRowKeyTooltip?: boolean;
  includeSingleRowPctBadge?: boolean;
}): Record<string, unknown>[] {
  const {
    trackHeight,
    cornerRadius,
    xField,
    xTitle,
    minX,
    maxX,
    durField,
    isMidi,
    isDark,
    hasConfidence,
    confidenceChannel,
    zoomParams,
    containerYEncoding,
    patchYEncoding,
    includeRowKeyTooltip = false,
    includeSingleRowPctBadge = false,
  } = params;

  const tonicHeight = Math.round(trackHeight * 0.8);
  const relMajHeight = trackHeight - tonicHeight;
  const tonicOffset = -trackHeight / 2 + tonicHeight / 2;
  const relMajOffset = trackHeight / 2 - relMajHeight / 2;

  const opacityEncoding =
    hasConfidence && confidenceChannel === 'opacity'
      ? { field: 'confidence', type: 'quantitative', scale: { domain: [0, 1], range: [0.35, 1.0] } }
      : { value: 1.0 };

  const layers: Record<string, unknown>[] = [
    // Outer bounding container / border
    {
      mark: {
        type: 'rect',
        height: trackHeight,
        stroke: isDark ? '#ffffff' : '#0f172a',
        strokeWidth: 1.5,
        cornerRadius,
        fill: 'transparent',
      },
      ...(zoomParams.length ? { params: zoomParams } : {}),
      encoding: {
        x: {
          field: xField,
          type: 'quantitative',
          title: xTitle,
          scale: { domain: [minX, maxX] },
        },
        x2: { field: '_calc_end' },
        y: containerYEncoding,
        opacity: opacityEncoding,
        tooltip: [
          { field: '_display_value', type: 'nominal', title: 'Key / Mode' },
          { field: '_rel_maj_key', type: 'nominal', title: 'Relative Major' },
          ...(includeRowKeyTooltip ? [{ field: '_row_key', type: 'nominal', title: 'Tonic Row' }] : []),
          { field: xField, type: 'quantitative', format: isMidi ? 'd' : '.3f', title: 'Start' },
          { field: durField, type: 'quantitative', format: isMidi ? 'd' : '.3f', title: 'Duration' },
          ...(hasConfidence ? [{ field: 'confidence', type: 'quantitative', format: '.1%', title: 'Confidence' }] : []),
        ],
      },
    },
    // Top 80% patch: colored to tonic
    {
      mark: {
        type: 'rect',
        height: tonicHeight,
        yOffset: tonicOffset,
        cornerRadiusTopLeft: cornerRadius,
        cornerRadiusTopRight: cornerRadius,
      },
      encoding: {
        x: { field: xField, type: 'quantitative' },
        x2: { field: '_calc_end' },
        y: patchYEncoding,
        color: { field: '_color_tonic', type: 'nominal', scale: null },
        opacity: opacityEncoding,
      },
    },
    // Bottom 20% patch: colored to relative major tonic for modes, or tonic for simple keys
    {
      mark: {
        type: 'rect',
        height: relMajHeight,
        yOffset: relMajOffset,
        cornerRadiusBottomLeft: cornerRadius,
        cornerRadiusBottomRight: cornerRadius,
      },
      encoding: {
        x: { field: xField, type: 'quantitative' },
        x2: { field: '_calc_end' },
        y: patchYEncoding,
        color: {
          condition: { test: 'datum._is_mode === true', field: '_color_rel', type: 'nominal', scale: null },
          field: '_color_tonic',
          type: 'nominal',
          scale: null,
        },
        opacity: opacityEncoding,
      },
    },
  ];

  if (hasConfidence && confidenceChannel !== 'none') {
    layers.push(
      ...buildEmbeddedConfidenceMeterLayers({
        xField,
        endField: '_calc_end',
        confX2Field: '_conf_end',
        isDark,
        trackBackingFill: isDark ? 'rgba(0,0,0,0.65)' : 'rgba(0,0,0,0.25)',
        cornerRadius: 1,
        yEncoding: patchYEncoding,
        markProps: {
          height: 3,
          yOffset: -trackHeight / 2 + 2.5,
          stroke: isDark ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.15)',
          strokeWidth: 0.5,
        },
        activeMarkProps: {
          stroke: isDark ? '#ffffff' : '#09090b',
          strokeWidth: 0.5,
        },
      })
    );

    if (includeSingleRowPctBadge) {
      layers.push({
        transform: [
          { filter: 'datum.confidence != null && (datum.duration == null || datum.duration >= 8)' },
          { calculate: `datum.${xField} + (datum.duration != null ? datum.duration / 2 : 0.5)`, as: 'x_mid' },
          { calculate: "round(datum.confidence * 100) + '%'", as: '_conf_pct_str' },
        ],
        mark: {
          type: 'text',
          align: 'center',
          baseline: 'middle',
          yOffset: -trackHeight / 2 + 10,
          fontSize: 9.5,
          fontWeight: 'bold',
          fill: isDark ? '#ffffff' : '#0f172a',
          font: 'ui-monospace, monospace',
        },
        encoding: {
          x: { field: 'x_mid', type: 'quantitative' },
          y: patchYEncoding,
          text: { field: '_conf_pct_str', type: 'nominal' },
        },
      });
    }
  }

  return layers;
}

