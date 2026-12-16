/**
 * @license
 * SPDX-License-Identifier: ISC
 *
 * Shared Builder Context & Timeline Overview Composer for BOPP Vega-Lite Specs
 */

import type { BoppAnnotation, TabularRecord } from '../../types/bopp';
import { annotationToTabular } from '../boppParser';
import type { ConfidenceChannelMode } from '../confidenceGrammar';
import {
  getExtentTopology,
  resolveActiveGrouping,
  resolveDomainRange,
  type ExtentDomainBounds,
  type ResolvedGrouping,
} from '../extentTopology';
import { VEGA_LITE_SCHEMA, type VegaLiteBuilderOptions } from './viewHelpers';
import {
  detectPrimaryYField,
  downsampleTimelineRecords,
  LOD_DETAIL_DATASET,
  LOD_OVERVIEW_DATASET,
  MAX_DETAIL_POINTS,
  MAX_OVERVIEW_POINTS,
} from './lod';

export interface TimelineOverviewParams {
  data: any[];
  transforms: any[];
  detailLayers: any[];
  overviewLayers?: any[];
  xField: string;
  xTitle: string;
  minXVal: number;
  maxXVal: number;
  plotTitle?: any;
  detailPlotHeight?: number;
}

export interface VegaBuilderContext {
  annotation: BoppAnnotation;
  data: TabularRecord[];
  theme: 'light' | 'dark';
  colorScheme: string;
  confidenceChannel: ConfidenceChannelMode;
  minConfidenceFilter: number;
  maxConfidenceFilter: number;
  enableOverviewBrush: boolean;
  enableZoomPan: boolean;
  showLabels: boolean;
  currentTime: number | null;
  chartWidth: number | string;
  chartHeight: number;
  activeGroupingIndex?: number | null;
  extentTopology: ExtentDomainBounds;
  activeGrouping: ResolvedGrouping | null;
  groupColorScale: { scheme: string; domain: string[] } | undefined;
  groupTooltipFields: Array<{ field: string; type: string; title: string }>;
  resolvedWidth: number;
  extentType: string | undefined;
  payloadType: string;
  confidenceType: string | undefined;
  hasConfidence: boolean;
  isDark: boolean;
  textColor: string;
  gridColor: string;
  axisColor: string;
  cursorColor: string;
  textFill: string;
  baseConfig: Record<string, unknown>;
  transforms: Record<string, unknown>[];
  minX: number;
  maxX: number;
  makeCursorLayer: (timeField?: string) => Record<string, unknown> | null;
  makeZoomParam: () => Record<string, unknown>[];
  composeTimelineSpecWithOverview: (params: TimelineOverviewParams) => Record<string, unknown>;
}

export function createVegaBuilderContext(
  annotation: BoppAnnotation,
  data?: TabularRecord[],
  options: VegaLiteBuilderOptions = {}
): VegaBuilderContext {
  const {
    theme = 'dark',
    colorScheme = 'mir_eval_fifths',
    confidenceChannel = 'meter',
    minConfidenceFilter = 0,
    maxConfidenceFilter = 1,
    enableOverviewBrush = true,
    enableZoomPan = true,
    showLabels = true,
    currentTime = null,
    chartWidth = 760,
    chartHeight = 320,
    activeGroupingIndex,
  } = options;

  const extentTopology = getExtentTopology(annotation.extent);
  const activeGrouping = resolveActiveGrouping(annotation, activeGroupingIndex);

  const rawData = (data && data.length > 0) ? data : annotationToTabular(annotation, activeGroupingIndex);
  data = activeGrouping
    ? rawData.map((d, idx) => {
        const rowIdx = typeof d.__index === 'number' ? d.__index : idx;
        const gid = activeGrouping.grouping.ids[rowIdx] ?? -1;
        return {
          ...d,
          _group_id: gid,
          _group_label: activeGrouping.getLabelForId(gid),
          _group_order: activeGrouping.getOrderForId(gid),
        };
      })
    : rawData.map(d => {
        if ('_group_id' in d || '_group_label' in d || '_group_order' in d) {
          const { _group_id: _gid, _group_label: _gl, _group_order: _go, ...rest } = d;
          return rest;
        }
        return d;
      });

  const groupColorScale = activeGrouping
    ? {
        scheme: 'category10',
        domain:
          activeGrouping.nonNegativeGroupLabels.length > 0
            ? activeGrouping.nonNegativeGroupLabels
            : activeGrouping.orderedGroupLabels,
      }
    : undefined;

  const groupTooltipFields = activeGrouping
    ? [
        { field: '_group_label', type: 'nominal', title: `Group (${activeGrouping.name})` },
        { field: '_group_id', type: 'quantitative', title: 'Group ID' },
      ]
    : [];

  const resolvedWidth = typeof chartWidth === 'number' && chartWidth > 0 ? chartWidth : 760;

  const extentType = annotation.extent?.extent_type;
  const payloadType = annotation.payload.payload_type;
  const confidenceType = annotation.confidence?.confidence_type;
  const hasConfidence = Boolean(confidenceType);

  const isDark = theme === 'dark';
  // High contrast typography and borders for white and dark backgrounds
  const textColor = isDark ? '#f8fafc' : '#0f172a';
  const gridColor = isDark ? '#1e293b' : '#e2e8f0';
  const axisColor = isDark ? '#94a3b8' : '#334155';
  const cursorColor = '#ef4444';

  // Crisp text fill without outlines for 100% legibility on any colored mark or background
  const textFill = isDark ? '#f8fafc' : '#0f172a';

  // Base Vega-Lite config (transparent for time-frequency charts to allow underlying spectrogram overlay)
  const isTimeFrequencyPlot = extentType === 'time_frequency_box' || payloadType === 'frequency_hz';
  const baseConfig = {
    autosize: {
      type: (chartWidth === 'container' ? 'fit-x' : 'pad') as 'fit-x' | 'pad',
      contains: 'padding' as const,
    },
    padding: { left: 28, right: 28, top: 16, bottom: 16 },
    background: isTimeFrequencyPlot ? 'transparent' : isDark ? '#0f172a' : '#ffffff',
    axis: {
      domainColor: axisColor,
      tickColor: axisColor,
      labelColor: textColor,
      titleColor: textColor,
      gridColor: gridColor,
      labelFont: 'system-ui, -apple-system, sans-serif',
      titleFont: 'system-ui, -apple-system, sans-serif',
      labelFontSize: 11,
      titleFontSize: 12,
      titleFontWeight: 'bold' as const,
      titlePadding: 10,
      labelPadding: 6,
    },
    legend: {
      labelColor: textColor,
      titleColor: textColor,
      labelFont: 'system-ui, -apple-system, sans-serif',
      titleFont: 'system-ui, -apple-system, sans-serif',
      orient: 'top',
    },
    view: {
      stroke: isDark ? '#334155' : '#cbd5e1',
      fill: isTimeFrequencyPlot ? 'transparent' : undefined,
    },
  };

  // Base data transform (bidirectional confidence filtering)
  const transforms: Record<string, unknown>[] = [];
  if (hasConfidence) {
    const hasMin = typeof minConfidenceFilter === 'number' && minConfidenceFilter > 0;
    const hasMax = typeof maxConfidenceFilter === 'number' && maxConfidenceFilter < 1;
    if (hasMin && hasMax) {
      transforms.push({
        filter: `datum.confidence == null || (datum.confidence >= ${minConfidenceFilter} && datum.confidence <= ${maxConfidenceFilter})`,
      });
    } else if (hasMin) {
      transforms.push({
        filter: `datum.confidence == null || datum.confidence >= ${minConfidenceFilter}`,
      });
    } else if (hasMax) {
      transforms.push({
        filter: `datum.confidence == null || datum.confidence <= ${maxConfidenceFilter}`,
      });
    }
  }

  // Pre-calculate primary axis domain, incorporating explicit extent min_*/max_* bounds (stack-safe O(N))
  let minX = 0;
  let maxX = 10;
  if (data.length > 0) {
    let foundAny = false;
    let minStart = 0;
    let maxEnd = -Infinity;
    for (let i = 0; i < data.length; i++) {
      const d = data[i];
      const start =
        typeof d.time === 'number'
          ? d.time
          : typeof d.quarter === 'number'
          ? d.quarter
          : typeof d.tick === 'number'
          ? d.tick
          : 0;
      const dur = typeof d.duration === 'number' ? d.duration : 0;
      const end = start + dur;
      if (start < minStart) minStart = start;
      if (end > maxEnd) maxEnd = end;
      foundAny = true;
    }
    if (foundAny) {
      minX = minStart;
      maxX = maxEnd;
      if (maxX <= minX) maxX = minX + 1;
    }
  }
  [minX, maxX] = resolveDomainRange(minX, maxX, extentTopology.minPrimary, extentTopology.maxPrimary);
  if (maxX <= minX) maxX = minX + 1;

  // Helper for playback cursor layer (converts currentTime to continuous axis unit)
  const makeCursorLayer = (timeField = 'time') => {
    if (currentTime === null || currentTime === undefined) return null;
    let cursorVal = currentTime;
    if (timeField === 'tick') {
      cursorVal = currentTime * 960; // Standard 480 PPQ @ 120 BPM
    } else if (timeField === 'quarter') {
      cursorVal = currentTime * 2; // 120 BPM = 2 quarters/s
    }

    return {
      data: { values: [{ [timeField]: cursorVal }] },
      mark: {
        type: 'rule',
        color: cursorColor,
        size: 2.5,
        strokeDash: [4, 2],
        zIndex: 100,
      },
      encoding: {
        x: { field: timeField, type: 'quantitative' },
      },
    };
  };

  // Helper for zoom/pan params on the primary mark layer (binds strictly continuous X, requires Shift for wheel zoom)
  const makeZoomParam = () =>
    enableZoomPan
      ? [
          {
            name: 'grid',
            select: {
              type: 'interval' as const,
              encodings: ['x'],
              zoom: 'wheel![event.shiftKey]',
            },
            bind: 'scales',
          },
        ]
      : [];

  /**
   * Modular timeline spec composer for any plot with a time-like axis:
   * Provides consistent overview/zoom mode across chords, keys, piano roll, beats, segments, pitch contours, tempo, and scores.
   */
  const composeTimelineSpecWithOverview = ({
    data: plotData,
    transforms: plotTransforms,
    detailLayers,
    overviewLayers,
    xField,
    xTitle,
    minXVal,
    maxXVal,
    plotTitle,
    detailPlotHeight,
  }: {
    data: any[];
    transforms: any[];
    detailLayers: any[];
    overviewLayers?: any[];
    xField: string;
    xTitle: string;
    minXVal: number;
    maxXVal: number;
    plotTitle?: any;
    detailPlotHeight?: number;
  }) => {
    const hasTimeExtent = typeof minXVal === 'number' && typeof maxXVal === 'number' && maxXVal > minXVal;
    const vconcatWidth = typeof chartWidth === 'number' && chartWidth > 0 ? chartWidth : undefined;
    const useLod = plotData.length > MAX_DETAIL_POINTS;
    const primaryYField = useLod ? detectPrimaryYField(payloadType, plotData[0]) : undefined;
    const baseTitle = plotTitle || { text: `BOPP: ${annotation.media_id}`, color: textColor };
    const finalTitle = useLod
      ? {
          ...(typeof baseTitle === 'string' ? { text: baseTitle, color: textColor } : baseTitle),
          subtitle: `Adaptive LOD (${plotData.length.toLocaleString()} observations) — brush or zoom in for full resolution`,
          subtitleColor: axisColor,
          subtitleFontSize: 10.5,
        }
      : baseTitle;

    if (enableOverviewBrush && hasTimeExtent && plotData.length > 0) {
      const topHeight = detailPlotHeight ?? Math.max(160, chartHeight - 74);

      // Strip conflicting wheel/drag zoom params from detail layers so brush selection has authoritative control
      // Bind scale to 'brush' across all layers encoding x so Vega-Lite establishes domainRaw bound to the brush signal
      const applyBrushScale = (layer: Record<string, any>): Record<string, any> => {
        if (Array.isArray(layer.layer)) {
          return {
            ...layer,
            layer: layer.layer.map(applyBrushScale),
          };
        }
        const { params: _p, ...cleanLayer } = layer;
        const enc = (cleanLayer.encoding as Record<string, any>) || {};
        if (enc.x && typeof enc.x === 'object') {
          return {
            ...cleanLayer,
            encoding: {
              ...enc,
              x: {
                ...enc.x,
                scale: { domain: { param: 'brush' } },
              },
            },
          };
        }
        return cleanLayer;
      };
      const cleanDetailLayers = detailLayers.map(applyBrushScale);

      const brushParam = {
        name: 'brush',
        select: {
          type: 'interval',
          encodings: ['x'],
          mark: {
            fill: isDark ? '#38bdf8' : '#0284c7',
            fillOpacity: isDark ? 0.38 : 0.28,
            stroke: isDark ? '#38bdf8' : '#0284c7',
            strokeWidth: 3,
          },
          zoom: true,
          clear: false,
        },
        value: { [xField]: [minXVal, maxXVal] },
      };

      // Fallback overview layer if custom not provided
      const resolvedOverviewLayers = (overviewLayers && overviewLayers.length > 0)
        ? overviewLayers
        : [
            {
              mark: { type: 'rect', opacity: 0.65, cornerRadius: 2 },
              encoding: {
                x: { field: xField, type: 'quantitative' },
                x2: { field: '_calc_end' },
                y: activeGrouping
                  ? { field: '_group_label', type: 'nominal', sort: activeGrouping.orderedGroupLabels, scale: { domain: activeGrouping.orderedGroupLabels }, axis: null }
                  : { value: 2 },
                ...(activeGrouping ? {} : { y2: { value: 50 } }),
                color: activeGrouping
                  ? { field: '_group_label', type: 'nominal', scale: groupColorScale, legend: null }
                  : { field: 'value', type: 'nominal', legend: null },
              },
            },
          ];

      const overviewUnit = {
        width: vconcatWidth,
        height: 56,
        title: {
          text: '🔍 TIMELINE NAVIGATOR: Drag window to pan · Drag edges or scroll wheel to zoom · Click & drag to select window',
          color: axisColor,
          fontSize: 10.5,
          fontWeight: 'bold',
        },
        params: [brushParam],
        layer: resolvedOverviewLayers.map(ol => ({
          ...ol,
          encoding: {
            ...ol.encoding,
            x: {
              field: xField,
              type: 'quantitative',
              title: xTitle,
              scale: { domain: [minXVal, maxXVal], nice: false },
              ...(ol.encoding?.x?.axis ? { axis: ol.encoding.x.axis } : {}),
            },
          },
        })),
      };

      if (useLod) {
        const detailData = downsampleTimelineRecords(plotData, xField, primaryYField, MAX_DETAIL_POINTS);
        const overviewData = downsampleTimelineRecords(plotData, xField, primaryYField, MAX_OVERVIEW_POINTS);
        return {
          $schema: VEGA_LITE_SCHEMA,
          datasets: {
            [LOD_DETAIL_DATASET]: detailData,
            [LOD_OVERVIEW_DATASET]: overviewData,
          },
          config: baseConfig,
          vconcat: [
            {
              width: vconcatWidth,
              height: topHeight,
              title: finalTitle,
              data: { name: LOD_DETAIL_DATASET },
              transform: plotTransforms,
              layer: cleanDetailLayers,
              resolve: {
                scale: { color: 'independent', stroke: 'independent' },
              },
            },
            {
              ...overviewUnit,
              data: { name: LOD_OVERVIEW_DATASET },
              transform: plotTransforms,
            },
          ],
          resolve: {
            scale: { color: 'independent', stroke: 'independent' },
          },
        };
      }

      return {
        $schema: VEGA_LITE_SCHEMA,
        data: { values: plotData },
        transform: plotTransforms,
        config: baseConfig,
        vconcat: [
          {
            width: vconcatWidth,
            height: topHeight,
            title: finalTitle,
            layer: cleanDetailLayers,
            resolve: {
              scale: { color: 'independent', stroke: 'independent' },
            },
          },
          overviewUnit,
        ],
        resolve: {
          scale: { color: 'independent', stroke: 'independent' },
        },
      };
    }

    // Single-unit fallback (also downsample when very dense)
    const fallbackData = useLod
      ? downsampleTimelineRecords(plotData, xField, primaryYField, MAX_DETAIL_POINTS)
      : plotData;
    return {
      $schema: VEGA_LITE_SCHEMA,
      width: chartWidth,
      height: chartHeight,
      title: finalTitle,
      data: { values: fallbackData },
      transform: plotTransforms,
      config: baseConfig,
      layer: detailLayers,
      resolve: {
        scale: { color: 'independent', stroke: 'independent' },
      },
    };
  };

  return {
    annotation,
    data,
    theme,
    colorScheme,
    confidenceChannel,
    minConfidenceFilter,
    maxConfidenceFilter,
    enableOverviewBrush,
    enableZoomPan,
    showLabels,
    currentTime,
    chartWidth,
    chartHeight,
    activeGroupingIndex,
    extentTopology,
    activeGrouping,
    groupColorScale,
    groupTooltipFields,
    resolvedWidth,
    extentType,
    payloadType,
    confidenceType,
    hasConfidence,
    isDark,
    textColor,
    gridColor,
    axisColor,
    cursorColor,
    textFill,
    baseConfig,
    transforms,
    minX,
    maxX,
    makeCursorLayer,
    makeZoomParam,
    composeTimelineSpecWithOverview,
  };
}
