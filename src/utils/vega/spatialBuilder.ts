/**
 * @license
 * SPDX-License-Identifier: ISC
 *
 * Vega-Lite Spec Builders for 2D/3D Spatial, Time-Frequency, and Text BOPP Extents
 */

import { resolveDomainRange } from '../extentTopology';
import { buildEmbeddedConfidenceMeterLayers } from '../confidenceGrammar';
import { VEGA_LITE_SCHEMA, resolveColorScale } from './viewHelpers';
import { buildBoundingBoxCornerLabelLayers } from './layerHelpers';
import { arrayMax } from './lod';
import type { VegaBuilderContext } from './context';

export function buildSpatialSpec(ctx: VegaBuilderContext): Record<string, unknown> | null {
  const {
    annotation,
    data,
    colorScheme,
    confidenceChannel,
    enableOverviewBrush,
    showLabels,
    currentTime,
    chartWidth,
    chartHeight,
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
  } = ctx;

  // =========================================================================
  // 5. TIME_FREQUENCY_BOX (Spectrogram TF Bounding Boxes)
  // =========================================================================
  if (extentType === 'time_frequency_box') {
    const colorScale = resolveColorScale(colorScheme, payloadType);
    transforms.push({
      calculate: 'datum.time + (datum.duration != null ? datum.duration : 0)',
      as: '_calc_end',
    });

    const freqMins = data.map(d => Number(d.freq_min)).filter(v => !isNaN(v));
    const freqMaxs = data.map(d => Number(d.freq_max)).filter(v => !isNaN(v));
    const obsMinFreq = freqMins.length ? Math.min(0, ...freqMins) : 0;
    const obsMaxFreq = freqMaxs.length ? Math.max(8000, ...freqMaxs) : 8000;

    const [tfMinTime, tfMaxTime] = resolveDomainRange(
      minX,
      Math.max(12.0, Math.ceil(maxX + 0.5)),
      extentTopology.min_time,
      extentTopology.max_time,
      0,
      12.0
    );
    const [tfMinFreq, tfMaxFreq] = resolveDomainRange(
      obsMinFreq,
      obsMaxFreq,
      extentTopology.min_freq,
      extentTopology.max_freq,
      0,
      8000
    );

    const layers: Record<string, unknown>[] = [
      {
        mark: {
          type: 'rect',
          fillOpacity: extentTopology.disjoint ? (isDark ? 0.65 : 0.6) : (isDark ? 0.42 : 0.35),
          strokeWidth: 2,
          cornerRadius: 2,
        },
        ...(makeZoomParam().length ? { params: makeZoomParam() } : {}),
        encoding: {
          x: { field: 'time', type: 'quantitative', title: 'Time (seconds)', scale: { domain: [tfMinTime, tfMaxTime] } },
          x2: { field: '_calc_end' },
          y: {
            field: 'freq_min',
            type: 'quantitative',
            title: 'Frequency (Hz)',
            scale: { domain: [tfMinFreq, tfMaxFreq], zero: tfMinFreq === 0 },
          },
          y2: { field: 'freq_max' },
          color: { field: 'value', type: 'nominal', title: 'Event / Sound Class', scale: colorScale },
          stroke: { field: 'value', type: 'nominal', scale: colorScale },
          tooltip: [
            { field: 'value', type: 'nominal', title: 'Class' },
            ...groupTooltipFields,
            { field: 'time', type: 'quantitative', format: '.3f', title: 'Start Time (s)' },
            { field: 'duration', type: 'quantitative', format: '.3f', title: 'Duration (s)' },
            { field: 'freq_min', type: 'quantitative', format: '.1f', title: 'Freq Min (Hz)' },
            { field: 'freq_max', type: 'quantitative', format: '.1f', title: 'Freq Max (Hz)' },
            ...(hasConfidence ? [{ field: 'confidence', type: 'quantitative', format: '.3f', title: 'Confidence' }] : []),
          ],
        },
      },
    ];

    if (activeGrouping) {
      layers.push({
        transform: [{ filter: 'datum._group_id >= 0' }],
        mark: {
          type: 'rect',
          fillOpacity: 0,
          strokeWidth: 3.5,
          strokeDash: [5, 2],
          cornerRadius: 2,
        },
        encoding: {
          x: { field: 'time', type: 'quantitative' },
          x2: { field: '_calc_end' },
          y: { field: 'freq_min', type: 'quantitative' },
          y2: { field: 'freq_max' },
          stroke: {
            field: '_group_label',
            type: 'nominal',
            title: activeGrouping.name,
            scale: groupColorScale,
          },
        },
      });
    }

    // Top-edge confidence meter overlay for bounding boxes
    if (hasConfidence && confidenceChannel === 'meter') {
      layers.push(
        ...buildEmbeddedConfidenceMeterLayers({
          xField: 'time',
          endField: '_calc_end',
          confX2Field: '_tf_conf_end',
          isDark,
          trackBackingFill: isDark ? 'rgba(0,0,0,0.6)' : 'rgba(0,0,0,0.25)',
          cornerRadius: 1,
          extraTransforms: [
            { calculate: 'datum.freq_max - max(80, (datum.freq_max - datum.freq_min) * 0.08)', as: '_tf_meter_bottom' },
          ],
          yEncoding: { field: '_tf_meter_bottom', type: 'quantitative' },
          y2Encoding: { field: 'freq_max' },
        })
      );
    }

    if (showLabels) {
      layers.push(
        ...buildBoundingBoxCornerLabelLayers({
          xField: 'time',
          yField: 'freq_max',
          labelField: '_tf_label',
          hasConfidence,
        })
      );
    }

    const cursor = makeCursorLayer('time');
    if (cursor) layers.push(cursor);

    const tfTitle = { text: `BOPP Time-Frequency Bounding Boxes: ${annotation.media_id}`, color: textColor };
    const tfOverviewLayers = [
      {
        mark: { type: 'rect', fillOpacity: 0.5, strokeWidth: 1 },
        encoding: {
          x: { field: 'time', type: 'quantitative' },
          x2: { field: '_calc_end' },
          y: { field: 'freq_min', type: 'quantitative', scale: { domain: [tfMinFreq, tfMaxFreq], zero: tfMinFreq === 0 }, axis: null },
          y2: { field: 'freq_max' },
          color: { field: 'value', type: 'nominal', scale: colorScale, legend: null },
        },
      },
    ];

    return composeTimelineSpecWithOverview({
      data,
      transforms,
      detailLayers: layers,
      overviewLayers: tfOverviewLayers,
      xField: 'time',
      xTitle: 'Time (seconds)',
      minXVal: tfMinTime,
      maxXVal: tfMaxTime,
      plotTitle: tfTitle,
      detailPlotHeight: chartHeight - 74,
    });
  }

  // =========================================================================
  // 6. PIXEL_BOX (Image / Optical Music Bounding Boxes)
  // =========================================================================
  if (extentType === 'pixel_box') {
    const colorScale = resolveColorScale(colorScheme, payloadType);
    const xVals = data.map(d => Number(d.x)).filter(v => !isNaN(v));
    const xEnds = data.map(d => (Number(d.x) || 0) + (Number(d.width) || 0)).filter(v => !isNaN(v));
    const yVals = data.map(d => Number(d.y)).filter(v => !isNaN(v));
    const yEnds = data.map(d => (Number(d.y) || 0) + (Number(d.height) || 0)).filter(v => !isNaN(v));
    const [minPxX, maxPxX] = resolveDomainRange(
      xVals.length ? Math.min(0, ...xVals) : 0,
      xEnds.length ? Math.max(100, ...xEnds) : 100,
      extentTopology.min_x,
      extentTopology.max_x,
      0,
      100
    );
    const [minPxY, maxPxY] = resolveDomainRange(
      yVals.length ? Math.min(0, ...yVals) : 0,
      yEnds.length ? Math.max(100, ...yEnds) : 100,
      extentTopology.min_y,
      extentTopology.max_y,
      0,
      100
    );
    const pxXDomain = extentTopology.min_x !== undefined || extentTopology.max_x !== undefined ? { domain: [minPxX, maxPxX] } : undefined;
    const pxYScale = extentTopology.min_y !== undefined || extentTopology.max_y !== undefined
      ? { reverse: true, domain: [minPxY, maxPxY] }
      : { reverse: true };

    const boxLayers: Record<string, unknown>[] = [
      {
        transform: [
          { calculate: 'datum.x + datum.width', as: 'x2' },
          { calculate: 'datum.y + datum.height', as: 'y2' },
        ],
        mark: {
          type: 'rect',
          fillOpacity: hasConfidence && confidenceChannel === 'opacity'
            ? undefined
            : extentTopology.disjoint
            ? (isDark ? 0.5 : 0.4)
            : (isDark ? 0.32 : 0.22),
          strokeWidth: 2,
        },
        ...(makeZoomParam().length ? { params: makeZoomParam() } : {}),
        encoding: {
          x: { field: 'x', type: 'quantitative', title: 'X (pixels)', ...(pxXDomain ? { scale: pxXDomain } : {}) },
          x2: { field: 'x2' },
          // Invert Y axis for image coordinates standard (top-left 0,0)
          y: { field: 'y', type: 'quantitative', title: 'Y (pixels)', scale: pxYScale },
          y2: { field: 'y2' },
          color: { field: 'value', type: 'nominal', title: 'Object Class', scale: colorScale },
          stroke: { field: 'value', type: 'nominal', scale: colorScale },
          ...(hasConfidence && confidenceChannel === 'opacity' ? {
            opacity: { field: 'confidence', type: 'quantitative', scale: { domain: [0, 1], range: [0.35, 1.0] }, title: 'Confidence' }
          } : {}),
          tooltip: [
            { field: 'value', type: 'nominal', title: 'Object' },
            ...groupTooltipFields,
            ...(hasConfidence ? [{ field: 'confidence', type: 'quantitative', format: '.1%', title: 'Confidence' }] : []),
            { field: 'x', type: 'quantitative', title: 'X' },
            { field: 'y', type: 'quantitative', title: 'Y' },
            { field: 'width', type: 'quantitative', title: 'Width' },
            { field: 'height', type: 'quantitative', title: 'Height' },
          ],
        },
      },
    ];

    if (activeGrouping) {
      boxLayers.push({
        transform: [
          { filter: 'datum._group_id >= 0' },
          { calculate: 'datum.x + datum.width', as: 'x2' },
          { calculate: 'datum.y + datum.height', as: 'y2' },
        ],
        mark: {
          type: 'rect',
          fillOpacity: 0,
          strokeWidth: 3.5,
          strokeDash: [5, 2],
        },
        encoding: {
          x: { field: 'x', type: 'quantitative' },
          x2: { field: 'x2' },
          y: { field: 'y', type: 'quantitative', scale: pxYScale },
          y2: { field: 'y2' },
          stroke: {
            field: '_group_label',
            type: 'nominal',
            title: activeGrouping.name,
            scale: groupColorScale,
          },
        },
      });
    }

    // Top-edge confidence meter for pixel bounding boxes
    if (hasConfidence && confidenceChannel !== 'none') {
      boxLayers.push(
        ...buildEmbeddedConfidenceMeterLayers({
          xField: 'x',
          endField: 'x2',
          confX2Field: '_pixel_conf_end',
          isDark,
          trackBackingFill: isDark ? 'rgba(0,0,0,0.7)' : 'rgba(255,255,255,0.75)',
          cornerRadius: 1,
          extraTransforms: [
            { calculate: 'datum.x + datum.width', as: 'x2' },
            { calculate: 'datum.y + max(4, min(10, datum.height * 0.15))', as: '_pixel_meter_bottom' },
          ],
          yEncoding: { field: 'y', type: 'quantitative', scale: pxYScale },
          y2Encoding: { field: '_pixel_meter_bottom' },
        })
      );
    }

    if (showLabels) {
      boxLayers.push(
        ...buildBoundingBoxCornerLabelLayers({
          xField: 'x',
          yField: 'y',
          yScale: pxYScale,
          labelField: '_box_label',
          hasConfidence,
        })
      );
    }

    return {
      $schema: VEGA_LITE_SCHEMA,
      width: chartWidth,
      height: chartHeight,
      title: { text: `BOPP Pixel Bounding Boxes: ${annotation.media_id}`, color: textColor },
      data: { values: data },
      transform: transforms,
      config: baseConfig,
      layer: boxLayers,
      resolve: { scale: { color: 'independent', stroke: 'independent' } },
    };
  }

  // =========================================================================
  // 6b. PIXEL (2D Point Coordinates in Pixel Space)
  // =========================================================================
  if (extentType === 'pixel') {
    const colorScale = resolveColorScale(colorScheme, payloadType);
    const canConnectLine = extentTopology.disjoint || Boolean(activeGrouping && activeGrouping.disjoint);
    const pixelLayers: Record<string, unknown>[] = [];

    if (canConnectLine) {
      pixelLayers.push({
        mark: {
          type: 'line',
          strokeDash: [4, 4],
          opacity: 0.45,
          stroke: isDark ? '#94a3b8' : '#64748b',
          strokeWidth: 1.5,
        },
        encoding: {
          x: { field: 'x', type: 'quantitative', title: 'X (pixels)' },
          y: { field: 'y', type: 'quantitative', title: 'Y (pixels)', scale: { reverse: true } },
          order: { field: '__index', type: 'quantitative' },
          ...(activeGrouping ? { detail: { field: '_group_id', type: 'nominal' } } : {}),
        },
      });
    }

    // 2D Pixel point markers
    pixelLayers.push({
      mark: {
        type: 'circle',
        size: 110,
        stroke: isDark ? '#ffffff' : '#0f172a',
        strokeWidth: 1.5,
        opacity: 0.9,
      },
      ...(makeZoomParam().length ? { params: makeZoomParam() } : {}),
      encoding: {
        x: { field: 'x', type: 'quantitative', title: 'X (pixels)' },
        y: { field: 'y', type: 'quantitative', title: 'Y (pixels)', scale: { reverse: true } },
        color: { field: 'value', type: 'nominal', title: 'Label / Class', scale: colorScale },
        tooltip: [
          { field: 'value', type: 'nominal', title: 'Observation' },
          ...groupTooltipFields,
          { field: 'x', type: 'quantitative', title: 'X' },
          { field: 'y', type: 'quantitative', title: 'Y' },
          ...(hasConfidence ? [{ field: 'confidence', type: 'quantitative', format: '.1%', title: 'Confidence' }] : []),
        ],
      },
    });

    if (activeGrouping) {
      pixelLayers.push({
        transform: [{ filter: 'datum._group_id >= 0' }],
        mark: { type: 'point', filled: false, size: 170, strokeWidth: 2.5 },
        encoding: {
          x: { field: 'x', type: 'quantitative' },
          y: { field: 'y', type: 'quantitative', scale: { reverse: true } },
          stroke: {
            field: '_group_label',
            type: 'nominal',
            title: activeGrouping.name,
            scale: groupColorScale,
          },
        },
      });
    }

    if (showLabels) {
      pixelLayers.push({
        mark: {
          type: 'text',
          align: 'left',
          baseline: 'bottom',
          dx: 8,
          dy: -6,
          fontSize: 10,
          fontWeight: 'bold',
          color: textColor,
        },
        encoding: {
          x: { field: 'x', type: 'quantitative' },
          y: { field: 'y', type: 'quantitative', scale: { reverse: true } },
          text: { field: 'value', type: 'nominal' },
        },
      });
    }

    return {
      $schema: VEGA_LITE_SCHEMA,
      width: chartWidth,
      height: chartHeight,
      title: { text: `BOPP 2D Pixel Coordinates: ${annotation.media_id}`, color: textColor },
      data: { values: data },
      transform: transforms,
      config: baseConfig,
      layer: pixelLayers,
      resolve: { scale: { color: 'independent', stroke: 'independent' } },
    };
  }

  // =========================================================================
  // 6c. TEXT & TEXT_INTERVAL (Character Offset Highlighting & Spans)
  // =========================================================================
  if (extentType === 'text' || extentType === 'text_interval') {
    const isInterval = extentType === 'text_interval';
    const colorScale = resolveColorScale(colorScheme, payloadType);
    const textTransforms = [...transforms];

    const obsMaxOffset = Math.max(
      ...data.map(d => Number(d._offset_end) || (Number(d.offset) || 0) + (Number(d.length) || 1)),
      10
    );
    const [minOff, maxOffset] = resolveDomainRange(
      0,
      obsMaxOffset + 2,
      extentTopology.min_offset,
      extentTopology.max_offset,
      0,
      12
    );

    const textLayers: Record<string, unknown>[] = [];

    if (isInterval) {
      const isGroupDisjoint = Boolean(activeGrouping && activeGrouping.disjoint);
      const useSingleRow = Boolean(!isGroupDisjoint && extentTopology.disjoint);
      const maxLane = arrayMax(data.map(d => Number(d._lane) || 0), 0);
      const numLanes = isGroupDisjoint ? activeGrouping!.orderedGroupLabels.length : useSingleRow ? 1 : maxLane + 1;
      const textPlotHeight = Math.max(160, numLanes * 50 + 80);

      if (useSingleRow) {
        textTransforms.push({ calculate: "'Text Spans'", as: '_single_text_row' });
      }
      const yField = isGroupDisjoint ? '_group_label' : useSingleRow ? '_single_text_row' : '_lane';
      const yEncoding = isGroupDisjoint
        ? {
            field: '_group_label',
            type: 'nominal',
            title: activeGrouping!.name,
            sort: activeGrouping!.orderedGroupLabels,
            scale: { domain: activeGrouping!.orderedGroupLabels },
          }
        : {
            field: yField,
            type: 'ordinal',
            title: null,
            axis: null,
          };

      // Horizontal interval span pill
      textLayers.push({
        mark: {
          type: 'rect',
          cornerRadius: 4,
          stroke: isDark ? '#38bdf8' : '#0284c7',
          strokeWidth: 1.5,
          opacity: 0.85,
        },
        ...(makeZoomParam().length ? { params: makeZoomParam() } : {}),
        encoding: {
          x: {
            field: 'offset',
            type: 'quantitative',
            title: 'Document Character Offset',
            scale: { domain: [minOff, maxOffset], zero: minOff === 0 },
          },
          x2: { field: '_offset_end' },
          y: yEncoding,
          color: { field: 'value', type: 'nominal', title: 'Category', scale: colorScale },
          tooltip: [
            { field: 'value', type: 'nominal', title: 'Text Span' },
            ...groupTooltipFields,
            { field: 'offset', type: 'quantitative', title: 'Start Offset' },
            { field: '_offset_end', type: 'quantitative', title: 'End Offset' },
            { field: 'length', type: 'quantitative', title: 'Length (chars)' },
            ...(hasConfidence ? [{ field: 'confidence', type: 'quantitative', format: '.1%', title: 'Confidence' }] : []),
          ],
        },
      });

      // Centered text label inside the pill (uses _mid_offset without invalid x2)
      textLayers.push({
        mark: {
          type: 'text',
          align: 'center',
          baseline: 'middle',
          fontSize: 11,
          fontWeight: 'bold',
          fill: isDark ? '#ffffff' : '#0f172a',
        },
        encoding: {
          x: { field: '_mid_offset', type: 'quantitative' },
          y: yEncoding,
          text: { field: 'value', type: 'nominal' },
        },
      });

      return {
        $schema: VEGA_LITE_SCHEMA,
        width: chartWidth,
        height: textPlotHeight,
        title: { text: `BOPP Text Spans & Offsets: ${annotation.media_id}`, color: textColor },
        data: { values: data },
        transform: textTransforms,
        config: baseConfig,
        layer: textLayers,
      };
    } else {
      // Point / tick markers at character offset with pin caret and label
      textLayers.push(
        // Vertical pin stem
        {
          mark: {
            type: 'rule',
            strokeWidth: 2,
            stroke: isDark ? '#38bdf8' : '#0284c7',
          },
          ...(makeZoomParam().length ? { params: makeZoomParam() } : {}),
          encoding: {
            x: {
              field: 'offset',
              type: 'quantitative',
              title: 'Document Character Offset',
              scale: { domain: [minOff, maxOffset], zero: minOff === 0 },
            },
            y: { datum: 15 },
            y2: { datum: 65 },
            tooltip: [
              { field: 'value', type: 'nominal', title: 'Token Label' },
              ...groupTooltipFields,
              { field: 'offset', type: 'quantitative', title: 'Char Offset' },
              ...(hasConfidence ? [{ field: 'confidence', type: 'quantitative', format: '.1%', title: 'Confidence' }] : []),
            ],
          },
        },
        // Pin head marker
        {
          mark: {
            type: 'point',
            shape: 'triangle-down',
            size: 110,
            filled: true,
            color: isDark ? '#38bdf8' : '#0284c7',
          },
          encoding: {
            x: { field: 'offset', type: 'quantitative' },
            y: { datum: 65 },
          },
        },
        // Token label badge above the pin
        {
          mark: {
            type: 'text',
            align: 'center',
            baseline: 'bottom',
            dy: -6,
            fontSize: 10,
            fontWeight: 'bold',
            fill: textColor,
          },
          encoding: {
            x: { field: 'offset', type: 'quantitative' },
            y: { datum: 15 },
            text: { field: 'value', type: 'nominal' },
          },
        }
      );

      return {
        $schema: VEGA_LITE_SCHEMA,
        width: chartWidth,
        height: 180,
        title: { text: `BOPP Token Offsets & Boundaries: ${annotation.media_id}`, color: textColor },
        data: { values: data },
        transform: textTransforms,
        config: baseConfig,
        layer: textLayers,
      };
    }
  }

  // =========================================================================
  // 6d. SPHERICAL, SPHERICAL_TIME, SPHERICAL_TIME_INTERVAL (Polar Coordinates)
  // =========================================================================
  if (extentType === 'spherical' || extentType === 'spherical_time' || extentType === 'spherical_time_interval') {
    const isTemporal = extentType === 'spherical_time' || extentType === 'spherical_time_interval';
    const canConnectLine = extentTopology.disjoint || Boolean(activeGrouping && activeGrouping.disjoint);
    const totalWidth = typeof chartWidth === 'number' && chartWidth > 0 ? chartWidth : 760;
    const totalHeight = typeof chartHeight === 'number' && chartHeight > 0 ? chartHeight : 340;
    const availableHeight = totalHeight - (isTemporal && enableOverviewBrush ? 86 : 40);
    const availableWidth = Math.max(260, Math.floor((totalWidth - 80) / 2));
    const polarSize = Math.max(260, Math.min(availableWidth, availableHeight));

    const obsMaxR = arrayMax(data.map(d => Number(d.radius) || 1), 1);
    const [, maxR] = resolveDomainRange(0, obsMaxR, extentTopology.min_radius, extentTopology.max_radius, 0, 1);
    const rLimit = +(maxR * 1.2).toFixed(2);
    const rStep = +(rLimit / 3).toFixed(2);
    const ringRadii = [rStep, +(rStep * 2).toFixed(2), rLimit];
    const maxCoord = +(rLimit * 1.25).toFixed(2);

    // Background polar grid range rings
    const ringPoints: { ring: number; x: number; y: number; order: number }[] = [];
    for (const r of ringRadii) {
      for (let a = 0; a <= 360; a += 10) {
        const rad = (a * Math.PI) / 180;
        ringPoints.push({
          ring: r,
          x: +(r * Math.sin(rad)).toFixed(3),
          y: +(r * Math.cos(rad)).toFixed(3),
          order: a,
        });
      }
    }

    // Background polar radial spokes
    const spokePoints: { spoke: number; x: number; y: number; order: number }[] = [];
    for (const a of [0, 45, 90, 135, 180, 225, 270, 315]) {
      const rad = (a * Math.PI) / 180;
      spokePoints.push({ spoke: a, x: 0, y: 0, order: 0 });
      spokePoints.push({ spoke: a, x: +(rLimit * Math.sin(rad)).toFixed(3), y: +(rLimit * Math.cos(rad)).toFixed(3), order: 1 });
    }

    // Outer compass direction labels for Azimuth Plan View
    const azCompassLabels: { text: string; x: number; y: number }[] = [
      { text: '0° (Front)', x: 0, y: +(rLimit * 1.14).toFixed(3) },
      { text: '+45°', x: +(rLimit * 0.707 * 1.14).toFixed(3), y: +(rLimit * 0.707 * 1.14).toFixed(3) },
      { text: '+90° (Right)', x: +(rLimit * 1.14).toFixed(3), y: 0 },
      { text: '+135°', x: +(rLimit * 0.707 * 1.14).toFixed(3), y: +(-rLimit * 0.707 * 1.14).toFixed(3) },
      { text: '180° (Back)', x: 0, y: +(-rLimit * 1.14).toFixed(3) },
      { text: '-135°', x: +(-rLimit * 0.707 * 1.14).toFixed(3), y: +(-rLimit * 0.707 * 1.14).toFixed(3) },
      { text: '-90° (Left)', x: +(-rLimit * 1.14).toFixed(3), y: 0 },
      { text: '-45°', x: +(-rLimit * 0.707 * 1.14).toFixed(3), y: +(rLimit * 0.707 * 1.14).toFixed(3) },
    ];

    // Outer compass direction labels for Elevation View
    const elCompassLabels: { text: string; x: number; y: number }[] = [
      { text: '0° (Front)', x: +(rLimit * 1.14).toFixed(3), y: 0 },
      { text: '+45° (Up)', x: +(rLimit * 0.707 * 1.14).toFixed(3), y: +(rLimit * 0.707 * 1.14).toFixed(3) },
      { text: '+90° (Zenith)', x: 0, y: +(rLimit * 1.14).toFixed(3) },
      { text: '+135°', x: +(-rLimit * 0.707 * 1.14).toFixed(3), y: +(rLimit * 0.707 * 1.14).toFixed(3) },
      { text: '180° (Back)', x: +(-rLimit * 1.14).toFixed(3), y: 0 },
      { text: '-135°', x: +(-rLimit * 0.707 * 1.14).toFixed(3), y: +(-rLimit * 0.707 * 1.14).toFixed(3) },
      { text: '-90° (Nadir)', x: 0, y: +(-rLimit * 1.14).toFixed(3) },
      { text: '-45° (Down)', x: +(rLimit * 0.707 * 1.14).toFixed(3), y: +(-rLimit * 0.707 * 1.14).toFixed(3) },
    ];

    const sphericalTransforms = [
      ...transforms,
      {
        calculate: '(datum.radius != null ? datum.radius : 1) * sin(datum.azimuth * PI / 180)',
        as: '_x_polar_az',
      },
      {
        calculate: '(datum.radius != null ? datum.radius : 1) * cos(datum.azimuth * PI / 180)',
        as: '_y_polar_az',
      },
      {
        calculate: '(datum.radius != null ? datum.radius : 1) * cos(datum.elevation * PI / 180)',
        as: '_x_polar_el',
      },
      {
        calculate: '(datum.radius != null ? datum.radius : 1) * sin(datum.elevation * PI / 180)',
        as: '_y_polar_el',
      },
    ];

    const hoverConditions = (activeVal: any, defaultVal: any) => ({
      condition: [
        { param: 'obs_hover_sph_1', empty: false, value: activeVal },
        { param: 'obs_hover_sph_2', empty: false, value: activeVal },
      ],
      value: defaultVal,
    });

    const pointColorEncoding = isTemporal
      ? {
          field: 'time',
          type: 'quantitative',
          title: 'Time (s)',
          scale: { domain: [minX, maxX], scheme: 'viridis' },
        }
      : activeGrouping
      ? {
          field: '_group_label',
          type: 'nominal',
          title: activeGrouping.name,
          scale: groupColorScale,
        }
      : { value: isDark ? '#38bdf8' : '#0284c7' };

    const sharedPointEncoding = {
      size: hoverConditions(220, 85),
      opacity: hoverConditions(1.0, 0.8),
      stroke: activeGrouping
        ? {
            condition: { test: 'datum._group_id >= 0', field: '_group_label', type: 'nominal', title: activeGrouping.name, scale: groupColorScale },
            value: isDark ? '#ffffff' : '#0f172a',
          }
        : { value: isDark ? '#ffffff' : '#0f172a' },
      strokeWidth: hoverConditions(3.0, activeGrouping ? 2.2 : 1.2),
      tooltip: [
        { field: 'value', type: 'nominal', title: 'Observation' },
        ...groupTooltipFields,
        { field: 'azimuth', type: 'quantitative', format: '.1f', title: 'Azimuth θ (°)' },
        { field: 'elevation', type: 'quantitative', format: '.1f', title: 'Elevation φ (°)' },
        { field: 'radius', type: 'quantitative', format: '.2f', title: 'Radius r (meters)' },
        ...(isTemporal ? [{ field: 'time', type: 'quantitative', format: '.2f', title: 'Time (s)' }] : []),
        ...(hasConfidence ? [{ field: 'confidence', type: 'quantitative', format: '.1%', title: 'Confidence' }] : []),
      ],
    };

    // Subplot 1: Azimuth θ vs Distance (Plan View) - Fixed aspect ratio 1
    const polarAzPanel: Record<string, unknown> = {
      title: { text: 'Azimuth θ vs Distance (Plan View)', color: textColor, fontSize: 12 },
      width: polarSize,
      height: polarSize,
      layer: [
        // Concentric range rings
        {
          data: { values: ringPoints },
          mark: { type: 'line', strokeDash: [3, 3], stroke: isDark ? '#64748b' : '#94a3b8', opacity: 0.35 },
          encoding: {
            x: {
              field: 'x',
              type: 'quantitative',
              title: 'Lateral Distance (meters: r · sin θ)',
              scale: { domain: [-maxCoord, maxCoord] },
            },
            y: {
              field: 'y',
              type: 'quantitative',
              title: 'Frontal Distance (meters: r · cos θ)',
              scale: { domain: [-maxCoord, maxCoord] },
            },
            detail: { field: 'ring', type: 'nominal' },
            order: { field: 'order', type: 'quantitative' },
          },
        },
        // Radial compass spokes
        {
          data: { values: spokePoints },
          mark: { type: 'line', strokeDash: [2, 2], stroke: isDark ? '#64748b' : '#94a3b8', opacity: 0.25 },
          encoding: {
            x: { field: 'x', type: 'quantitative' },
            y: { field: 'y', type: 'quantitative' },
            detail: { field: 'spoke', type: 'nominal' },
            order: { field: 'order', type: 'quantitative' },
          },
        },
        // Perimeter direction labels
        {
          data: { values: azCompassLabels },
          mark: { type: 'text', fontSize: 10, fontWeight: 'bold', fill: isDark ? '#94a3b8' : '#64748b', align: 'center', baseline: 'middle' },
          encoding: {
            x: { field: 'x', type: 'quantitative' },
            y: { field: 'y', type: 'quantitative' },
            text: { field: 'text', type: 'nominal' },
          },
        },
        // Sound source trajectory path in polar space (only when disjoint / per-group disjoint)
        ...(canConnectLine
          ? [
              {
                ...(isTemporal && enableOverviewBrush ? { transform: [{ filter: { param: 'brush' } }] } : {}),
                mark: { type: 'line', interpolate: 'monotone', strokeWidth: 2, opacity: 0.6, stroke: isDark ? '#38bdf8' : '#0284c7' },
                encoding: {
                  x: { field: '_x_polar_az', type: 'quantitative' },
                  y: { field: '_y_polar_az', type: 'quantitative' },
                  order: { field: '__index', type: 'quantitative' },
                  ...(activeGrouping ? { detail: { field: '_group_id', type: 'nominal' } } : {}),
                },
              },
            ]
          : []),
        // Observation points
        {
          ...(isTemporal && enableOverviewBrush ? { transform: [{ filter: { param: 'brush' } }] } : {}),
          params: [
            { name: 'obs_hover_sph_1', select: { type: 'point', on: 'pointerover', fields: ['__index'], clear: 'pointerout' } },
          ],
          mark: { type: 'circle' },
          encoding: {
            x: { field: '_x_polar_az', type: 'quantitative' },
            y: { field: '_y_polar_az', type: 'quantitative' },
            color: pointColorEncoding,
            ...sharedPointEncoding,
          },
        },
      ],
    };

    // Subplot 2: Elevation φ vs Distance (Elevation View) - Fixed aspect ratio 1
    const polarElPanel: Record<string, unknown> = {
      title: { text: 'Elevation φ vs Distance (Elevation View)', color: textColor, fontSize: 12 },
      width: polarSize,
      height: polarSize,
      layer: [
        // Concentric range rings
        {
          data: { values: ringPoints },
          mark: { type: 'line', strokeDash: [3, 3], stroke: isDark ? '#64748b' : '#94a3b8', opacity: 0.35 },
          encoding: {
            x: {
              field: 'x',
              type: 'quantitative',
              title: 'Horizon Distance (meters: r · cos φ)',
              scale: { domain: [-maxCoord, maxCoord] },
            },
            y: {
              field: 'y',
              type: 'quantitative',
              title: 'Vertical Height (meters: r · sin φ)',
              scale: { domain: [-maxCoord, maxCoord] },
            },
            detail: { field: 'ring', type: 'nominal' },
            order: { field: 'order', type: 'quantitative' },
          },
        },
        // Radial compass spokes
        {
          data: { values: spokePoints },
          mark: { type: 'line', strokeDash: [2, 2], stroke: isDark ? '#64748b' : '#94a3b8', opacity: 0.25 },
          encoding: {
            x: { field: 'x', type: 'quantitative' },
            y: { field: 'y', type: 'quantitative' },
            detail: { field: 'spoke', type: 'nominal' },
            order: { field: 'order', type: 'quantitative' },
          },
        },
        // Perimeter direction labels
        {
          data: { values: elCompassLabels },
          mark: { type: 'text', fontSize: 10, fontWeight: 'bold', fill: isDark ? '#94a3b8' : '#64748b', align: 'center', baseline: 'middle' },
          encoding: {
            x: { field: 'x', type: 'quantitative' },
            y: { field: 'y', type: 'quantitative' },
            text: { field: 'text', type: 'nominal' },
          },
        },
        // Sound source trajectory path in polar space
        ...(canConnectLine
          ? [
              {
                ...(isTemporal && enableOverviewBrush ? { transform: [{ filter: { param: 'brush' } }] } : {}),
                mark: { type: 'line', interpolate: 'monotone', strokeWidth: 2, opacity: 0.6, stroke: isDark ? '#38bdf8' : '#0284c7' },
                encoding: {
                  x: { field: '_x_polar_el', type: 'quantitative' },
                  y: { field: '_y_polar_el', type: 'quantitative' },
                  order: { field: '__index', type: 'quantitative' },
                  ...(activeGrouping ? { detail: { field: '_group_id', type: 'nominal' } } : {}),
                },
              },
            ]
          : []),
        // Observation points
        {
          ...(isTemporal && enableOverviewBrush ? { transform: [{ filter: { param: 'brush' } }] } : {}),
          params: [
            { name: 'obs_hover_sph_2', select: { type: 'point', on: 'pointerover', fields: ['__index'], clear: 'pointerout' } },
          ],
          mark: { type: 'circle' },
          encoding: {
            x: { field: '_x_polar_el', type: 'quantitative' },
            y: { field: '_y_polar_el', type: 'quantitative' },
            color: pointColorEncoding,
            ...sharedPointEncoding,
          },
        },
      ],
    };

    const vconcatWidth = typeof chartWidth === 'number' && chartWidth > 0 ? chartWidth : undefined;
    if (isTemporal && enableOverviewBrush && data.length > 0) {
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
        value: { time: [minX, maxX] },
      };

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
        layer: [
          {
            mark: { type: 'tick', thickness: 3, opacity: 0.85 },
            encoding: {
              x: {
                field: 'time',
                type: 'quantitative',
                title: 'Time (seconds)',
                scale: { domain: [minX, maxX], nice: false },
              },
              color: activeGrouping
                ? { field: '_group_label', type: 'nominal', scale: groupColorScale, legend: null }
                : { field: 'time', type: 'quantitative', scale: { domain: [minX, maxX], scheme: 'viridis' }, legend: null },
            },
          },
        ],
      };

      return {
        $schema: VEGA_LITE_SCHEMA,
        title: { text: `BOPP Spherical Polar Coordinates: ${annotation.media_id}`, color: textColor },
        data: { values: data },
        transform: sphericalTransforms,
        config: baseConfig,
        vconcat: [
          {
            hconcat: [polarAzPanel, polarElPanel],
            resolve: { scale: { color: 'shared' } },
          },
          overviewUnit,
        ],
        resolve: { scale: { color: 'shared' } },
      };
    }

    return {
      $schema: VEGA_LITE_SCHEMA,
      title: { text: `BOPP Spherical Polar Coordinates: ${annotation.media_id}`, color: textColor },
      data: { values: data },
      transform: sphericalTransforms,
      config: baseConfig,
      hconcat: [polarAzPanel, polarElPanel],
      resolve: { scale: { color: 'shared' } },
    };
  }

  // =========================================================================
  // 6e. CARTESIAN, CARTESIAN_TIME, CARTESIAN_TIME_INTERVAL (Planar Trajectory & Front View)
  // =========================================================================
  if (extentType === 'cartesian' || extentType === 'cartesian_time' || extentType === 'cartesian_time_interval') {
    const isTemporal = extentType === 'cartesian_time' || extentType === 'cartesian_time_interval';
    const canConnectLine = extentTopology.disjoint || Boolean(activeGrouping && activeGrouping.disjoint);
    const totalWidth = typeof chartWidth === 'number' && chartWidth > 0 ? chartWidth : 760;
    const totalHeight = typeof chartHeight === 'number' && chartHeight > 0 ? chartHeight : 340;
    const availableHeight = totalHeight - (isTemporal && enableOverviewBrush ? 86 : 40);
    const availableWidth = Math.max(260, Math.floor((totalWidth - 80) / 2));
    const cartSize = Math.max(260, Math.min(availableWidth, availableHeight));

    const hoverConditions = (activeVal: any, defaultVal: any) => ({
      condition: [
        { param: 'obs_hover_cart_1', empty: false, value: activeVal },
        { param: 'obs_hover_cart_2', empty: false, value: activeVal },
      ],
      value: defaultVal,
    });

    const pointColorEncoding = isTemporal
      ? {
          field: 'time',
          type: 'quantitative',
          title: 'Time (s)',
          scale: { domain: [minX, maxX], scheme: 'viridis' },
        }
      : activeGrouping
      ? {
          field: '_group_label',
          type: 'nominal',
          title: activeGrouping.name,
          scale: groupColorScale,
        }
      : { value: isDark ? '#38bdf8' : '#0284c7' };

    const sharedPointEncoding = {
      size: hoverConditions(220, 85),
      opacity: hoverConditions(1.0, 0.8),
      stroke: activeGrouping
        ? {
            condition: { test: 'datum._group_id >= 0', field: '_group_label', type: 'nominal', title: activeGrouping.name, scale: groupColorScale },
            value: isDark ? '#ffffff' : '#0f172a',
          }
        : { value: isDark ? '#ffffff' : '#0f172a' },
      strokeWidth: hoverConditions(3.0, activeGrouping ? 2.2 : 1.2),
      tooltip: [
        { field: 'value', type: 'nominal', title: 'Observation' },
        ...groupTooltipFields,
        { field: 'x', type: 'quantitative', format: '.2f', title: 'Lateral Position X (m)' },
        { field: 'y', type: 'quantitative', format: '.2f', title: 'Forward Position Y (m)' },
        { field: 'z', type: 'quantitative', format: '.2f', title: 'Vertical Height Z (m)' },
        ...(isTemporal ? [{ field: 'time', type: 'quantitative', format: '.2f', title: 'Time (s)' }] : []),
        ...(hasConfidence ? [{ field: 'confidence', type: 'quantitative', format: '.1%', title: 'Confidence' }] : []),
      ],
    };

    // Subplot 1: XY Plane (Lateral X vs Forward Y)
    const mapXYPanel: Record<string, unknown> = {
      title: { text: 'Spatial Trajectory (XY Plane)', color: textColor, fontSize: 12 },
      width: cartSize,
      height: cartSize,
      layer: [
        ...(canConnectLine
          ? [
              {
                ...(isTemporal && enableOverviewBrush ? { transform: [{ filter: { param: 'brush' } }] } : {}),
                mark: { type: 'line', interpolate: 'monotone', strokeWidth: 2, opacity: 0.5, stroke: isDark ? '#94a3b8' : '#64748b' },
                encoding: {
                  x: { field: 'x', type: 'quantitative', title: 'Lateral Position X (meters)' },
                  y: { field: 'y', type: 'quantitative', title: 'Forward Position Y (meters)' },
                  order: { field: '__index', type: 'quantitative' },
                  ...(activeGrouping ? { detail: { field: '_group_id', type: 'nominal' } } : {}),
                },
              },
            ]
          : []),
        {
          ...(isTemporal && enableOverviewBrush ? { transform: [{ filter: { param: 'brush' } }] } : {}),
          params: [
            { name: 'obs_hover_cart_1', select: { type: 'point', on: 'pointerover', fields: ['__index'], clear: 'pointerout' } },
          ],
          mark: { type: 'circle' },
          encoding: {
            x: { field: 'x', type: 'quantitative', title: 'Lateral Position X (meters)' },
            y: { field: 'y', type: 'quantitative', title: 'Forward Position Y (meters)' },
            color: pointColorEncoding,
            ...sharedPointEncoding,
          },
        },
      ],
    };

    // Subplot 2: XZ Plane (Lateral X vs Vertical Z)
    const mapXZPanel: Record<string, unknown> = {
      title: { text: 'Vertical Profile (XZ Plane)', color: textColor, fontSize: 12 },
      width: cartSize,
      height: cartSize,
      layer: [
        ...(canConnectLine
          ? [
              {
                ...(isTemporal && enableOverviewBrush ? { transform: [{ filter: { param: 'brush' } }] } : {}),
                mark: { type: 'line', interpolate: 'monotone', strokeWidth: 2, opacity: 0.5, stroke: isDark ? '#94a3b8' : '#64748b' },
                encoding: {
                  x: { field: 'x', type: 'quantitative', title: 'Lateral Position X (meters)' },
                  y: { field: 'z', type: 'quantitative', title: 'Vertical Height Z (meters)' },
                  order: { field: '__index', type: 'quantitative' },
                  ...(activeGrouping ? { detail: { field: '_group_id', type: 'nominal' } } : {}),
                },
              },
            ]
          : []),
        {
          ...(isTemporal && enableOverviewBrush ? { transform: [{ filter: { param: 'brush' } }] } : {}),
          params: [
            { name: 'obs_hover_cart_2', select: { type: 'point', on: 'pointerover', fields: ['__index'], clear: 'pointerout' } },
          ],
          mark: { type: 'circle' },
          encoding: {
            x: { field: 'x', type: 'quantitative', title: 'Lateral Position X (meters)' },
            y: { field: 'z', type: 'quantitative', title: 'Vertical Height Z (meters)' },
            color: pointColorEncoding,
            ...sharedPointEncoding,
          },
        },
      ],
    };

    const vconcatWidth = typeof chartWidth === 'number' && chartWidth > 0 ? chartWidth : undefined;
    if (isTemporal && enableOverviewBrush && data.length > 0) {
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
        value: { time: [minX, maxX] },
      };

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
        layer: [
          {
            mark: { type: 'tick', thickness: 3, opacity: 0.85 },
            encoding: {
              x: {
                field: 'time',
                type: 'quantitative',
                title: 'Time (seconds)',
                scale: { domain: [minX, maxX], nice: false },
              },
              color: activeGrouping
                ? { field: '_group_label', type: 'nominal', scale: groupColorScale, legend: null }
                : { field: 'time', type: 'quantitative', scale: { domain: [minX, maxX], scheme: 'viridis' }, legend: null },
            },
          },
        ],
      };

      return {
        $schema: VEGA_LITE_SCHEMA,
        title: { text: `BOPP 3D Cartesian Coordinates: ${annotation.media_id}`, color: textColor },
        data: { values: data },
        transform: transforms,
        config: baseConfig,
        vconcat: [
          {
            hconcat: [mapXYPanel, mapXZPanel],
            resolve: { scale: { color: 'shared' } },
          },
          overviewUnit,
        ],
        resolve: { scale: { color: 'shared' } },
      };
    }

    return {
      $schema: VEGA_LITE_SCHEMA,
      title: { text: `BOPP 3D Cartesian Coordinates: ${annotation.media_id}`, color: textColor },
      data: { values: data },
      transform: transforms,
      config: baseConfig,
      hconcat: [mapXYPanel, mapXZPanel],
      resolve: { scale: { color: 'shared' } },
    };
  }


  return null;
}
