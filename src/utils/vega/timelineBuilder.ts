/**
 * @license
 * SPDX-License-Identifier: ISC
 *
 * Vega-Lite Spec Builders for Rhythm (Beat, Marker, Tempo), Segments, Mood, Score, and General Fallback
 */

import {
  buildIntervalConfidenceLayers,
  buildInstantaneousConfidenceLayers,
  buildVarianceErrorBarLayers,
} from '../confidenceGrammar';
import { VEGA_LITE_SCHEMA, resolveExtentAxis, resolveColorScale } from './viewHelpers';
import { buildCircumplexQuadrantLayers } from './layerHelpers';
import { DENSE_MARK_THRESHOLD } from './lod';
import type { VegaBuilderContext } from './context';

export function buildTimelineOrFallbackSpec(ctx: VegaBuilderContext): Record<string, unknown> {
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
  // 2. TIME + BEAT (e.g., longbeats.bopp benchmark)
  // =========================================================================
  if (extentType === 'time' && payloadType === 'beat') {
    const isDownbeat = 'datum.value == 1';
    const downbeatColor = isDark ? '#38bdf8' : '#0284c7';
    const regularColor = isDark ? '#475569' : '#94a3b8';

    const layers: Record<string, unknown>[] = [
      // Rules for beats
      {
        mark: { type: 'rule', size: 2 },
        ...(makeZoomParam().length ? { params: makeZoomParam() } : {}),
        encoding: {
          x: {
            field: 'time',
            type: 'quantitative',
            title: 'Time (seconds)',
            scale: { domain: [minX, maxX] },
          },
          y: {
            condition: { test: isDownbeat, value: 20 },
            value: 60,
          },
          y2: { value: chartHeight - 40 },
          color: {
            condition: { test: isDownbeat, value: downbeatColor },
            value: regularColor,
          },
          tooltip: [
            { field: 'value', type: 'nominal', title: 'Beat Number' },
            { field: 'time', type: 'quantitative', format: '.3f', title: 'Timestamp (s)' },
            ...groupTooltipFields,
            ...(hasConfidence ? [{ field: 'confidence', type: 'quantitative', title: 'Confidence' }] : []),
          ],
        },
      },
      // Accent circle badge on downbeats
      {
        transform: [{ filter: isDownbeat }],
        mark: { type: 'point', filled: true, size: 70, color: downbeatColor },
        encoding: {
          x: { field: 'time', type: 'quantitative' },
          y: { value: 20 },
        },
      },
    ];

    if (activeGrouping) {
      layers.push({
        transform: [{ filter: 'datum._group_id >= 0' }],
        mark: { type: 'point', filled: false, size: 140, strokeWidth: 2.5 },
        encoding: {
          x: { field: 'time', type: 'quantitative' },
          y: { condition: { test: isDownbeat, value: 20 }, value: 60 },
          stroke: {
            field: '_group_label',
            type: 'nominal',
            title: activeGrouping.name,
            scale: groupColorScale,
          },
        },
      });
    }

    if (hasConfidence && confidenceChannel !== 'none') {
      layers.push(...buildInstantaneousConfidenceLayers({
        xField: 'time',
        chartHeight,
        isDark,
        confidenceType: confidenceType as any,
        channelMode: confidenceChannel,
        showTextLabels: false,
      }));
    }

    if (showLabels) {
      layers.push({
        transform: [{ filter: isDownbeat }],
        mark: {
          type: 'text',
          align: 'center',
          baseline: 'bottom',
          dy: -6,
          fill: downbeatColor,
          fontSize: 10,
          fontWeight: 'bold',
        },
        encoding: {
          x: { field: 'time', type: 'quantitative' },
          y: { value: 20 },
          text: { value: '1' },
        },
      });
    }

    const cursor = makeCursorLayer('time');
    if (cursor) layers.push(cursor);

    const beatTitle = { text: `BOPP Beats: ${annotation.media_id}`, color: textColor };
    const overviewLayers = [
      {
        mark: { type: 'rule', size: 1.5, stroke: downbeatColor, opacity: 0.75 },
        encoding: {
          x: { field: 'time', type: 'quantitative' },
          y: { value: 4 },
          y2: { value: 50 },
        },
      },
    ];

    return composeTimelineSpecWithOverview({
      data,
      transforms,
      detailLayers: layers,
      overviewLayers,
      xField: 'time',
      xTitle: 'Time (seconds)',
      minXVal: minX,
      maxXVal: maxX,
      plotTitle: beatTitle,
      detailPlotHeight: chartHeight - 74,
    });
  }

  // =========================================================================
  // 2.5. TIME / TIME_UNIFORM + MARKER (Point Events / Transients)
  // Clean impulse / stem plot proportional to likelihood without crowding!
  // =========================================================================
  if ((extentType === 'time' || extentType === 'time_uniform') && payloadType === 'marker') {
    const onsetColor = isDark ? '#38bdf8' : '#0284c7';
    const mainPlotHeight = chartHeight - 74;
    const markerDesc = (annotation.payload as any)?.description || (data[0]?.description as string) || 'marker';

    const layers: Record<string, unknown>[] = [];

    if (activeGrouping) {
      layers.push({
        transform: [{ filter: 'datum._group_id >= 0' }],
        mark: { type: 'rule', strokeWidth: 5.5, strokeCap: 'round', opacity: 0.7 },
        encoding: {
          x: { field: 'time', type: 'quantitative' },
          y: { datum: 0 },
          y2: {
            field: hasConfidence ? 'confidence' : 'value',
            type: 'quantitative',
            scale: { domain: [0, 1], zero: true },
          },
          stroke: {
            field: '_group_label',
            type: 'nominal',
            title: activeGrouping.name,
            scale: groupColorScale,
          },
        },
      });
    }

    layers.push(
      // Stems from baseline 0 up to likelihood height
      {
        mark: { type: 'rule', strokeWidth: 2.5, strokeCap: 'round', stroke: onsetColor },
        ...(makeZoomParam().length ? { params: makeZoomParam() } : {}),
        encoding: {
          x: { field: 'time', type: 'quantitative', title: 'Time (seconds)', scale: { domain: [minX, maxX] } },
          y: { datum: 0 },
          y2: {
            field: hasConfidence ? 'confidence' : 'value',
            type: 'quantitative',
            scale: { domain: [0, 1], zero: true },
          },
          tooltip: [
            { field: 'time', type: 'quantitative', format: '.3f', title: 'Timestamp (s)' },
            { field: 'description', type: 'nominal', title: 'Event' },
            ...groupTooltipFields,
            ...(hasConfidence ? [{ field: 'confidence', type: 'quantitative', format: '.1%', title: 'Detection Likelihood' }] : []),
          ],
        },
      },
      // Accent cap circle at peak of each marker spike
      {
        mark: { type: 'circle', size: 48, color: onsetColor },
        encoding: {
          x: { field: 'time', type: 'quantitative' },
          y: {
            field: hasConfidence ? 'confidence' : 'value',
            type: 'quantitative',
            title: hasConfidence ? 'Likelihood' : 'Marker',
            scale: { domain: [0, 1], zero: true },
            axis: hasConfidence
              ? { format: '.0%', titleColor: textColor, labelColor: axisColor, tickCount: 5 }
              : { titleColor: textColor, labelColor: axisColor, tickCount: 5 },
          },
          tooltip: [
            { field: 'time', type: 'quantitative', format: '.3f', title: 'Timestamp (s)' },
            { field: 'description', type: 'nominal', title: 'Event' },
            ...groupTooltipFields,
            ...(hasConfidence ? [{ field: 'confidence', type: 'quantitative', format: '.1%', title: 'Detection Likelihood' }] : []),
          ],
        },
      }
    );

    const cursor = makeCursorLayer('time');
    if (cursor) layers.push(cursor);

    const onsetTitle = {
      text: `BOPP Event Markers (${markerDesc}): ${annotation.media_id}`,
      color: textColor,
    };
    const overviewLayers = [
      {
        mark: { type: 'rule', strokeWidth: 1.5, stroke: onsetColor, opacity: 0.8 },
        encoding: {
          x: { field: 'time', type: 'quantitative' },
          y: { value: 6 },
          y2: { value: 48 },
        },
      },
    ];

    return composeTimelineSpecWithOverview({
      data,
      transforms,
      detailLayers: layers,
      overviewLayers,
      xField: 'time',
      xTitle: 'Time (seconds)',
      minXVal: minX,
      maxXVal: maxX,
      plotTitle: onsetTitle,
      detailPlotHeight: mainPlotHeight,
    });
  }


  // =========================================================================
  // 4. TIME_INTERVAL + TAG / LYRICS (Interval Spans & Multi-Level Hierarchy)
  // =========================================================================
  if (extentType === 'time_interval' && (payloadType === 'tag' || payloadType === 'lyrics')) {
    const isGroupDisjoint = Boolean(activeGrouping && activeGrouping.disjoint);
    const isGroupedNonDisjointTags = Boolean(activeGrouping && !activeGrouping.disjoint && payloadType === 'tag');
    const useSingleRow = Boolean(!isGroupDisjoint && !isGroupedNonDisjointTags && extentTopology.disjoint);

    const colorField = 'value';
    const uniqueLabels = Array.from(new Set(data.map(d => String(d.value ?? '')))).filter(Boolean);
    const colorScale = resolveColorScale(colorScheme, payloadType, uniqueLabels);

    transforms.push({
      calculate: 'datum.time + (datum.duration != null ? datum.duration : 0)',
      as: '_calc_end',
    });

    if (isGroupedNonDisjointTags && activeGrouping) {
      // Ordered vertical subplots (vconcat) per group ID!
      const subplotSpecs = activeGrouping.orderedGroupLabels.map((grpLabel, gIdx) => {
        const groupRows = data.filter(d => d._group_label === grpLabel);
        const groupUniqueLabels = Array.from(new Set(groupRows.map(d => String(d.value ?? '')))).filter(Boolean);
        const subHeight = Math.max(54, groupUniqueLabels.length * 28 + 16);
        const isLast = gIdx === activeGrouping.orderedGroupLabels.length - 1;
        const subLayers: Record<string, unknown>[] = [
          {
            mark: {
              type: 'rect',
              stroke: isDark ? '#ffffff' : '#0f172a',
              strokeWidth: 1.5,
              cornerRadius: 4,
            },
            encoding: {
              x: {
                field: 'time',
                type: 'quantitative',
                title: isLast ? 'Time (seconds)' : null,
                scale: enableOverviewBrush ? { domain: { param: 'brush' } } : { domain: [minX, maxX] },
                axis: isLast ? {} : { labels: false, ticks: false },
              },
              x2: { field: '_calc_end' },
              y: {
                field: 'value',
                type: 'nominal',
                title: grpLabel,
                scale: { domain: groupUniqueLabels },
                axis: { labelFontWeight: 'bold', labelPadding: 8, titlePadding: 14, minExtent: 75 },
              },
              color: { field: 'value', type: 'nominal', title: 'Tag / Segment', scale: colorScale },
              opacity: hasConfidence && confidenceChannel === 'opacity'
                ? { field: 'confidence', type: 'quantitative', scale: { domain: [0, 1], range: [0.35, 1.0] } }
                : { value: 1.0 },
              tooltip: [
                { field: 'value', type: 'nominal', title: 'Tag' },
                ...groupTooltipFields,
                { field: 'time', type: 'quantitative', format: '.2f', title: 'Start (s)' },
                { field: 'duration', type: 'quantitative', format: '.2f', title: 'Duration (s)' },
                ...(hasConfidence ? [{ field: 'confidence', type: 'quantitative', format: '.1%', title: 'Confidence' }] : []),
              ],
            },
          },
        ];

        const cursor = makeCursorLayer('time');
        if (cursor) subLayers.push(cursor);

        return {
          width: chartWidth,
          height: subHeight,
          transform: [{ filter: `datum._group_label === ${JSON.stringify(grpLabel)}` }],
          layer: subLayers,
        };
      });

      if (enableOverviewBrush && data.length > 0) {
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

        const groupOverviewUnit = {
          width: typeof chartWidth === 'number' && chartWidth > 0 ? chartWidth : undefined,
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
              mark: { type: 'bar', opacity: 0.85, cornerRadius: 2 },
              encoding: {
                x: {
                  field: 'time',
                  type: 'quantitative',
                  title: 'Time (seconds)',
                  scale: { domain: [minX, maxX], nice: false },
                },
                x2: { field: '_calc_end' },
                y: {
                  field: '_group_label',
                  type: 'nominal',
                  sort: activeGrouping.orderedGroupLabels,
                  scale: { domain: activeGrouping.orderedGroupLabels },
                  axis: null,
                },
                color: {
                  field: '_group_label',
                  type: 'nominal',
                  scale: groupColorScale,
                  legend: null,
                },
              },
            },
          ],
        };

        return {
          $schema: VEGA_LITE_SCHEMA,
          title: {
            text: `BOPP Grouped Interval Tags (${activeGrouping.name}): ${annotation.media_id}`,
            color: textColor,
          },
          data: { values: data },
          transform: transforms,
          config: baseConfig,
          vconcat: [...subplotSpecs, groupOverviewUnit],
          resolve: { scale: { x: 'independent', y: 'independent', color: 'independent' } },
        };
      }

      return {
        $schema: VEGA_LITE_SCHEMA,
        title: {
          text: `BOPP Grouped Interval Tags (${activeGrouping.name}): ${annotation.media_id}`,
          color: textColor,
        },
        data: { values: data },
        transform: transforms,
        config: baseConfig,
        vconcat: subplotSpecs,
        resolve: { scale: { y: 'independent', x: 'shared', color: 'shared' } },
      };
    }

    const singleRowLabel = payloadType === 'lyrics' ? 'Lyrics' : 'Segments';
    if (useSingleRow) {
      transforms.push({
        calculate: `'${singleRowLabel}'`,
        as: '_single_row',
      });
    }

    const yField = isGroupDisjoint ? '_group_label' : useSingleRow ? '_single_row' : 'value';
    const yType = 'nominal';
    const yTitle = isGroupDisjoint
      ? activeGrouping!.name
      : useSingleRow
      ? singleRowLabel
      : payloadType === 'lyrics'
      ? 'Lyrics'
      : 'Tags / Labels';
    const rowDomain = isGroupDisjoint ? activeGrouping!.orderedGroupLabels : uniqueLabels;

    const layers: Record<string, unknown>[] = [
      {
        mark: {
          type: 'rect',
          stroke: isDark ? '#ffffff' : '#0f172a',
          strokeWidth: 1.5,
          cornerRadius: 4,
        },
        ...(makeZoomParam().length ? { params: makeZoomParam() } : {}),
        encoding: {
          x: { field: 'time', type: 'quantitative', title: 'Time (seconds)', scale: { domain: [minX, maxX] } },
          x2: { field: '_calc_end' },
          y: {
            field: yField,
            type: yType,
            title: yTitle,
            ...(isGroupDisjoint ? { sort: rowDomain } : {}),
            scale: !useSingleRow ? { domain: rowDomain } : undefined,
            axis: {
              ...(useSingleRow ? { labels: false, ticks: false } : { labelFontWeight: 'bold', labelPadding: 8 }),
              titlePadding: 14,
              minExtent: 75,
            },
          },
          color: { field: colorField, type: 'nominal', title: payloadType === 'lyrics' ? 'Lyric' : 'Segment / Tag', scale: colorScale },
          opacity: hasConfidence && confidenceChannel === 'opacity'
            ? { field: 'confidence', type: 'quantitative', scale: { domain: [0, 1], range: [0.35, 1.0] } }
            : { value: 1.0 },
          tooltip: [
            { field: colorField, type: 'nominal', title: payloadType === 'lyrics' ? 'Lyric' : 'Section / Tag' },
            ...groupTooltipFields,
            { field: 'time', type: 'quantitative', format: '.2f', title: 'Start (s)' },
            { field: 'duration', type: 'quantitative', format: '.2f', title: 'Duration (s)' },
            ...(hasConfidence ? [
              { field: 'confidence', type: 'quantitative', format: '.1%', title: confidenceType === 'agreement' ? 'Agreement' : 'Confidence' },
              ...(confidenceType === 'agreement' ? [{ field: 'agreement_text', type: 'nominal', title: 'Consensus' }] : []),
            ] : []),
          ],
        },
      },
    ];

    // Centered single crisp text label inside patch (NO redundant text layers)
    if (showLabels) {
      transforms.push({
        calculate: 'datum.time + (datum.duration != null ? datum.duration / 2 : 0)',
        as: '_label_midpoint',
      });
      layers.push({
        mark: {
          type: 'text',
          align: 'center',
          baseline: 'middle',
          fill: '#ffffff',
          fontWeight: 'bold',
          fontSize: 11,
          clip: true,
          limit: { expr: "max(0.001, (scale('concat_0_x', datum._calc_end) != null ? scale('concat_0_x', datum._calc_end) : scale('x', datum._calc_end)) - (scale('concat_0_x', datum.time) != null ? scale('concat_0_x', datum.time) : scale('x', datum.time)) - 4)" },
        },
        encoding: {
          x: { field: '_label_midpoint', type: 'quantitative' },
          y: { field: yField, type: yType, ...(isGroupDisjoint ? { sort: rowDomain } : {}), scale: !useSingleRow ? { domain: rowDomain } : undefined },
          text: {
            condition: {
              test: "((scale('concat_0_x', datum._calc_end) != null ? scale('concat_0_x', datum._calc_end) : scale('x', datum._calc_end)) - (scale('concat_0_x', datum.time) != null ? scale('concat_0_x', datum.time) : scale('x', datum.time))) <= 12",
              value: '',
            },
            field: colorField,
            type: 'nominal',
          },
        },
      });
    }

    // Confidence meter: pinned strictly along the top edge of each segment patch
    if (useSingleRow && hasConfidence && confidenceChannel !== 'none') {
      layers.push(...buildIntervalConfidenceLayers({
        xField: 'time',
        endField: '_calc_end',
        durField: 'duration',
        chartHeight,
        isDark,
        confidenceType: confidenceType as any,
        channelMode: confidenceChannel,
        yTop: 4,
        yBottom: chartHeight - 74,
        meterHeight: 4,
        showTextLabels: false,
      }));
    } else if (!useSingleRow && hasConfidence && confidenceChannel === 'meter') {
      layers.push(
        // Backing track (unified MIDI note style)
        {
          transform: [{ filter: 'datum.confidence != null' }],
          mark: {
            type: 'rect',
            height: 3,
            fill: isDark ? 'rgba(0, 0, 0, 0.65)' : 'rgba(0, 0, 0, 0.25)',
            stroke: isDark ? 'rgba(255, 255, 255, 0.3)' : 'rgba(0, 0, 0, 0.15)',
            strokeWidth: 0.5,
            cornerRadius: 1,
          },
          encoding: {
            x: { field: 'time', type: 'quantitative' },
            x2: { field: '_calc_end' },
            y: { field: yField, type: yType, ...(isGroupDisjoint ? { sort: rowDomain } : {}), scale: { domain: rowDomain } },
            yOffset: { value: 2.5 },
          },
        },
        // Active confidence fill (unified MIDI note style)
        {
          transform: [
            { filter: 'datum.confidence != null && datum.confidence > 0' },
            { calculate: 'datum.time + (datum.duration != null ? datum.duration * datum.confidence : 0)', as: '_seg_conf_end' },
          ],
          mark: {
            type: 'rect',
            height: 3,
            cornerRadius: 1,
            stroke: isDark ? '#ffffff' : '#09090b',
            strokeWidth: 0.5,
          },
          encoding: {
            x: { field: 'time', type: 'quantitative' },
            x2: { field: '_seg_conf_end' },
            y: { field: yField, type: yType, ...(isGroupDisjoint ? { sort: rowDomain } : {}), scale: { domain: rowDomain } },
            yOffset: { value: 2.5 },
            color: {
              field: 'confidence',
              type: 'quantitative',
              scale: {
                domain: [0, 0.65, 0.85, 1.0],
                range: isDark
                  ? ['#64748b', '#94a3b8', '#e2e8f0', '#ffffff']
                  : ['#94a3b8', '#64748b', '#334155', '#0f172a'],
              },
              legend: null,
            },
          },
        }
      );
    }

    const cursor = makeCursorLayer('time');
    if (cursor) layers.push(cursor);

    const segTitle = {
      text: isGroupDisjoint
        ? `BOPP Hierarchical Segmentation (${activeGrouping!.name}): ${annotation.media_id}`
        : `BOPP Structural Analysis: ${annotation.media_id}`,
      color: textColor,
    };
    const segOverviewLayers = [
      {
        mark: { type: useSingleRow ? 'rect' : 'bar', opacity: 0.85, cornerRadius: 2 },
        encoding: {
          x: { field: 'time', type: 'quantitative' },
          x2: { field: '_calc_end' },
          y: useSingleRow
            ? { value: 2 }
            : { field: yField, type: 'nominal', ...(isGroupDisjoint ? { sort: rowDomain } : {}), scale: { domain: rowDomain }, axis: null },
          ...(useSingleRow ? { y2: { value: 50 } } : {}),
          color: activeGrouping
            ? { field: '_group_label', type: 'nominal', scale: groupColorScale, legend: null }
            : { field: colorField, type: 'nominal', scale: colorScale, legend: null },
        },
      },
    ];

    return composeTimelineSpecWithOverview({
      data,
      transforms,
      detailLayers: layers,
      overviewLayers: segOverviewLayers,
      xField: 'time',
      xTitle: 'Time (seconds)',
      minXVal: minX,
      maxXVal: maxX,
      plotTitle: segTitle,
      detailPlotHeight: chartHeight - 74,
    });
  }


  // =========================================================================
  // 8. MOOD_THAYER (Circumplex Valence-Arousal Trajectory or Static Affect)
  // =========================================================================
  if (payloadType === 'mood_thayer') {
    const hasTimeExtent = Boolean(extentType && data.some(d => typeof d.time === 'number'));
    const canConnectLine = extentTopology.disjoint || Boolean(activeGrouping && activeGrouping.disjoint);

    // Case A: Static mood without time dynamics (e.g., overall track emotional appraisal)
    if (!hasTimeExtent) {
      // 1:1 square isometric dimensions to match the 2D Circumplex subplot
      const circumplexSize = typeof chartWidth === 'number'
        ? Math.min(460, Math.max(340, chartWidth - 80))
        : 380;

      const hasVariance = data.some(
        d => (typeof d.confidence_variance === 'number' && d.confidence_variance > 0) ||
             (typeof d.confidence_std === 'number' && d.confidence_std > 0)
      ) || annotation.confidence?.confidence_type === 'variance';

      // Circumplex Quadrant Background Lines & Quadrant Labels (Matching right-hand circumplex subplot)
      const quadrantAxes = buildCircumplexQuadrantLayers(gridColor, axisColor);

      if (hasVariance) {
        // Collect points and variances
        const points = data.map((d, idx) => {
          const muV = typeof d.valence === 'number' ? d.valence : 0;
          const muA = typeof d.arousal === 'number' ? d.arousal : 0;
          const variance = typeof d.confidence_variance === 'number' && d.confidence_variance > 0
            ? d.confidence_variance
            : (annotation.confidence?.confidence?.[idx] ?? 0.035);
          const sigma = Math.sqrt(variance);
          return { muV, muA, variance, sigma };
        });

        // 2D Gaussian Density Grid over [-1.1, 1.1] with explicit bounding cells
        const step = 0.05;
        let maxDensity = 0;
        const rawGrid: Array<{ x1: number; x2: number; y1: number; y2: number; d: number }> = [];

        for (let v = -1.1; v <= 1.1; v += step) {
          for (let a = -1.1; a <= 1.1; a += step) {
            let sumD = 0;
            for (const pt of points) {
              const dv = v - pt.muV;
              const da = a - pt.muA;
              const g = Math.exp(-(dv * dv + da * da) / (2 * pt.variance));
              sumD += g;
            }
            if (sumD > maxDensity) maxDensity = sumD;
            rawGrid.push({
              x1: Math.round((v - step / 2) * 1000) / 1000,
              x2: Math.round((v + step / 2) * 1000) / 1000,
              y1: Math.round((a - step / 2) * 1000) / 1000,
              y2: Math.round((a + step / 2) * 1000) / 1000,
              d: sumD,
            });
          }
        }

        const densityGrid = maxDensity > 0
          ? rawGrid
              .map(cell => ({ x1: cell.x1, x2: cell.x2, y1: cell.y1, y2: cell.y2, density: cell.d / maxDensity }))
              .filter(cell => cell.density >= 0.02)
          : [];

        // Generate 1σ and 2σ contour lines around each center
        const contourPoints: Array<{ x: number; y: number; contour: string; order: number }> = [];
        points.forEach((pt, pIdx) => {
          const nSteps = 48;
          // First circle: 1σ contour
          for (let s = 0; s <= nSteps; s++) {
            const angle = (s / nSteps) * 2 * Math.PI;
            contourPoints.push({
              x: pt.muV + pt.sigma * Math.cos(angle),
              y: pt.muA + pt.sigma * Math.sin(angle),
              contour: '1σ (68% Conf)',
              order: pIdx * 200 + s,
            });
          }
          // Second circle: 2σ contour
          for (let s = 0; s <= nSteps; s++) {
            const angle = (s / nSteps) * 2 * Math.PI;
            contourPoints.push({
              x: pt.muV + 1.96 * pt.sigma * Math.cos(angle),
              y: pt.muA + 1.96 * pt.sigma * Math.sin(angle),
              contour: '2σ (95% Conf)',
              order: pIdx * 200 + 100 + s,
            });
          }
        });

        return {
          $schema: VEGA_LITE_SCHEMA,
          width: circumplexSize,
          height: circumplexSize,
          title: {
            text: `Global Mood Density (Russell Circumplex): ${annotation.media_id}`,
            subtitle: 'Bivariate Gaussian affect distribution from variance confidence ratings',
            color: textColor,
            subtitleColor: axisColor,
          },
          config: baseConfig,
          layer: [
            ...quadrantAxes,
            // 2D Gaussian Density Heatmap Cells with bounded tile coordinates
            {
              data: { values: densityGrid },
              mark: { type: 'rect', opacity: 0.85 },
              encoding: {
                x: {
                  field: 'x1',
                  type: 'quantitative',
                  title: 'Valence (Pleasure)',
                  scale: { domain: [-1.1, 1.1] },
                  axis: { titleColor: textColor, labelColor: axisColor, grid: true, tickCount: 5 },
                },
                x2: { field: 'x2' },
                y: {
                  field: 'y1',
                  type: 'quantitative',
                  title: 'Arousal (Energy)',
                  scale: { domain: [-1.1, 1.1] },
                  axis: { titleColor: textColor, labelColor: axisColor, grid: true, tickCount: 5 },
                },
                y2: { field: 'y2' },
                color: {
                  field: 'density',
                  type: 'quantitative',
                  scale: { scheme: 'viridis' },
                  title: 'Density',
                },
                tooltip: [
                  { field: 'density', type: 'quantitative', format: '.2%', title: 'Gaussian Density' },
                ],
              },
            },
            // Uncertainty Boundary Contours (1σ and 2σ)
            {
              data: { values: contourPoints },
              mark: { type: 'line', strokeDash: [4, 3], strokeWidth: 1.75 },
              encoding: {
                x: { field: 'x', type: 'quantitative' },
                y: { field: 'y', type: 'quantitative' },
                detail: { field: 'contour', type: 'nominal' },
                order: { field: 'order', type: 'quantitative' },
                color: {
                  field: 'contour',
                  type: 'nominal',
                  scale: { domain: ['1σ (68% Conf)', '2σ (95% Conf)'], range: ['#38bdf8', '#818cf8'] },
                  title: 'Uncertainty Bounds',
                },
              },
            },
            // Center Mean Marker Points
            {
              data: { values: data },
              mark: {
                type: 'circle',
                size: 160,
                fill: '#ef4444',
                stroke: '#ffffff',
                strokeWidth: 2,
              },
              encoding: {
                x: { field: 'valence', type: 'quantitative' },
                y: { field: 'arousal', type: 'quantitative' },
                tooltip: [
                  { field: 'valence', type: 'quantitative', format: '.3f', title: 'Mean Valence' },
                  { field: 'arousal', type: 'quantitative', format: '.3f', title: 'Mean Arousal' },
                  ...groupTooltipFields,
                  { field: 'confidence_variance', type: 'quantitative', format: '.4f', title: 'Variance (σ²)' },
                  { field: 'confidence_std', type: 'quantitative', format: '.3f', title: 'Std Dev (σ)' },
                ],
              },
            },
            // Text Annotation for Mean Point
            {
              data: { values: data },
              transform: [
                {
                  calculate: "'Mean (' + format(datum.valence, '.2f') + ', ' + format(datum.arousal, '.2f') + ')'",
                  as: 'mean_label',
                },
              ],
              mark: {
                type: 'text',
                align: 'left',
                baseline: 'bottom',
                dx: 10,
                dy: -8,
                fontSize: 11,
                fontWeight: 'bold',
                fill: textColor,
              },
              encoding: {
                x: { field: 'valence', type: 'quantitative' },
                y: { field: 'arousal', type: 'quantitative' },
                text: { field: 'mean_label', type: 'nominal' },
              },
            },
          ],
        };
      }

      // Discrete Scatter Plot without Connecting Line (Matching trajectory right-hand subplot without connecting line)
      return {
        $schema: VEGA_LITE_SCHEMA,
        width: circumplexSize,
        height: circumplexSize,
        title: {
          text: `Static Global Mood (Russell Circumplex): ${annotation.media_id}`,
          subtitle: 'Static Valence-Arousal coordinates without connecting time lines',
          color: textColor,
          subtitleColor: axisColor,
        },
        data: { values: data },
        transform: transforms,
        config: baseConfig,
        layer: [
          ...quadrantAxes,
          // Prominent Scatter Points (No connecting line!)
          {
            mark: {
              type: 'circle',
              size: 140,
              strokeWidth: activeGrouping ? 2.5 : 1.5,
              opacity: 0.9,
            },
            encoding: {
              x: {
                field: 'valence',
                type: 'quantitative',
                title: 'Valence (Pleasure)',
                scale: { domain: [-1.1, 1.1] },
                axis: { titleColor: textColor, labelColor: axisColor, grid: true, tickCount: 5 },
              },
              y: {
                field: 'arousal',
                type: 'quantitative',
                title: 'Arousal (Energy)',
                scale: { domain: [-1.1, 1.1] },
                axis: { titleColor: textColor, labelColor: axisColor, grid: true, tickCount: 5 },
              },
              color: hasConfidence
                ? { field: 'confidence', type: 'quantitative', scale: { scheme: 'viridis' }, title: 'Confidence' }
                : { value: '#6366f1' },
              stroke: activeGrouping
                ? {
                    condition: { test: 'datum._group_id >= 0', field: '_group_label', type: 'nominal', title: activeGrouping.name, scale: groupColorScale },
                    value: '#ffffff',
                  }
                : { value: '#ffffff' },
              tooltip: [
                { field: 'valence', type: 'quantitative', format: '.3f', title: 'Valence' },
                { field: 'arousal', type: 'quantitative', format: '.3f', title: 'Arousal' },
                ...groupTooltipFields,
                ...(hasConfidence ? [{ field: 'confidence', type: 'quantitative', format: '.2%', title: 'Confidence' }] : []),
              ],
            },
          },
        ],
      };
    }

    // Case B: Dynamic mood with time progression
    const xTimeField = 'time';
    return {
      $schema: VEGA_LITE_SCHEMA,
      title: { text: `BOPP Mood Thayer (Circumplex Model): ${annotation.media_id}`, color: textColor },
      data: { values: data },
      transform: transforms,
      config: baseConfig,
      hconcat: [
        // Time series track: Valence and Arousal lines over time with optional variance confidence ribbons
        {
          width: 440,
          height: chartHeight,
          title: { text: 'Valence & Arousal Timeline', color: textColor },
          layer: [
            // If variance confidence is present, add shaded 95% Confidence Interval error bands (±1.96σ)
            ...(hasConfidence && confidenceType === 'variance' && confidenceChannel !== 'none'
              ? [
                  // Valence error band (ribbon)
                  {
                    transform: [{ filter: 'datum.valence_ci_lower != null && datum.valence_ci_upper != null' }],
                    mark: { type: 'area', opacity: 0.22, color: '#06b6d4' },
                    encoding: {
                      x: { field: xTimeField, type: 'quantitative', scale: { domain: [minX, maxX] } },
                      y: { field: 'valence_ci_lower', type: 'quantitative' },
                      y2: { field: 'valence_ci_upper' },
                    },
                  },
                  // Arousal error band (ribbon)
                  {
                    transform: [{ filter: 'datum.arousal_ci_lower != null && datum.arousal_ci_upper != null' }],
                    mark: { type: 'area', opacity: 0.22, color: '#f59e0b' },
                    encoding: {
                      x: { field: xTimeField, type: 'quantitative', scale: { domain: [minX, maxX] } },
                      y: { field: 'arousal_ci_lower', type: 'quantitative' },
                      y2: { field: 'arousal_ci_upper' },
                    },
                  },
                ]
              : []),
            ...(canConnectLine && activeGrouping
              ? [
                  {
                    transform: [
                      { filter: 'datum._group_id >= 0' },
                      { fold: ['valence', 'arousal'], as: ['dimension', 'score'] },
                    ],
                    mark: { type: 'line', strokeWidth: 5.5, opacity: 0.65, interpolate: data.length > DENSE_MARK_THRESHOLD ? 'linear' : 'monotone' },
                    encoding: {
                      x: { field: xTimeField, type: 'quantitative', scale: { domain: [minX, maxX] } },
                      y: { field: 'score', type: 'quantitative', scale: { domain: [-1, 1] } },
                      detail: { field: '_group_id', type: 'nominal' },
                      stroke: {
                        field: '_group_label',
                        type: 'nominal',
                        title: activeGrouping.name,
                        scale: groupColorScale,
                      },
                    },
                  },
                ]
              : []),
            {
              transform: [
                {
                  fold: ['valence', 'arousal'],
                  as: ['dimension', 'score'],
                },
              ],
              mark: canConnectLine
                ? { type: 'line', point: data.length <= DENSE_MARK_THRESHOLD, strokeWidth: 2.5, interpolate: data.length > DENSE_MARK_THRESHOLD ? 'linear' : 'monotone' }
                : { type: 'point', filled: true, size: 75 },
              encoding: {
                x: { field: xTimeField, type: 'quantitative', title: 'Time (seconds)', scale: { domain: [minX, maxX] } },
                y: { field: 'score', type: 'quantitative', title: 'Dimension Value', scale: { domain: [-1, 1] } },
                color: {
                  field: 'dimension',
                  type: 'nominal',
                  scale: { domain: ['valence', 'arousal'], range: ['#06b6d4', '#f59e0b'] },
                  title: 'Dimension',
                },
                ...(canConnectLine && activeGrouping ? { detail: { field: '_group_id', type: 'nominal' } } : {}),
                tooltip: [
                  { field: 'time', type: 'quantitative', format: '.2f', title: 'Time (s)' },
                  { field: 'dimension', type: 'nominal', title: 'Dimension' },
                  { field: 'score', type: 'quantitative', format: '.3f', title: 'Score' },
                  ...groupTooltipFields,
                  ...(hasConfidence ? [
                    { field: 'confidence_variance', type: 'quantitative', format: '.4f', title: 'Variance (σ²)' },
                    { field: 'confidence_std', type: 'quantitative', format: '.3f', title: 'Std Dev (σ)' },
                  ] : []),
                ],
              },
            },
            ...(currentTime !== null && currentTime !== undefined
              ? [
                  {
                    data: { values: [{ time: currentTime }] },
                    mark: { type: 'rule', color: cursorColor, size: 2, strokeDash: [4, 2] },
                    encoding: { x: { field: 'time', type: 'quantitative' } },
                  },
                ]
              : []),
          ],
        },
        // 2D Circumplex Scatter Plot with crosshair error bars
        {
          width: 320,
          height: chartHeight,
          title: { text: 'Russell Circumplex 2D Space', color: textColor },
          layer: [
            ...buildCircumplexQuadrantLayers(gridColor, axisColor),
            // Path trajectory (only when disjoint / per-group disjoint)
            ...(canConnectLine
              ? [
                  {
                    mark: { type: 'line', color: '#6366f1', opacity: 0.5, strokeWidth: 1.75 },
                    encoding: {
                      x: { field: 'valence', type: 'quantitative' },
                      y: { field: 'arousal', type: 'quantitative' },
                      order: { field: '__index' },
                      ...(activeGrouping ? { detail: { field: '_group_id', type: 'nominal' } } : {}),
                    },
                  },
                ]
              : []),
            // Crosshair error bars when variance confidence is present
            ...(hasConfidence && confidenceType === 'variance' && confidenceChannel !== 'none'
              ? [
                  // Horizontal Valence error bar: [valence_ci_lower, valence_ci_upper] at y = arousal
                  {
                    transform: [{ filter: 'datum.valence_ci_lower != null && datum.valence_ci_upper != null' }],
                    mark: { type: 'rule', stroke: '#06b6d4', strokeWidth: 1.5, opacity: 0.65 },
                    encoding: {
                      x: { field: 'valence_ci_lower', type: 'quantitative', scale: { domain: [-1.1, 1.1] } },
                      x2: { field: 'valence_ci_upper' },
                      y: { field: 'arousal', type: 'quantitative', scale: { domain: [-1.1, 1.1] } },
                    },
                  },
                  // Vertical Arousal error bar: [arousal_ci_lower, arousal_ci_upper] at x = valence
                  {
                    transform: [{ filter: 'datum.arousal_ci_lower != null && datum.arousal_ci_upper != null' }],
                    mark: { type: 'rule', stroke: '#f59e0b', strokeWidth: 1.5, opacity: 0.65 },
                    encoding: {
                      x: { field: 'valence', type: 'quantitative', scale: { domain: [-1.1, 1.1] } },
                      y: { field: 'arousal_ci_lower', type: 'quantitative', scale: { domain: [-1.1, 1.1] } },
                      y2: { field: 'arousal_ci_upper' },
                    },
                  },
                ]
              : []),
            // Points colored by time progression
            {
              mark: { type: 'circle', size: 90, strokeWidth: activeGrouping ? 2.2 : 1 },
              encoding: {
                x: { field: 'valence', type: 'quantitative', title: 'Valence (Pleasure)', scale: { domain: [-1.1, 1.1] } },
                y: { field: 'arousal', type: 'quantitative', title: 'Arousal (Energy)', scale: { domain: [-1.1, 1.1] } },
                color: {
                  field: 'time',
                  type: 'quantitative',
                  title: 'Time (s)',
                  scale: { scheme: 'viridis' },
                },
                stroke: activeGrouping
                  ? {
                      condition: { test: 'datum._group_id >= 0', field: '_group_label', type: 'nominal', title: activeGrouping.name, scale: groupColorScale },
                      value: isDark ? '#ffffff' : '#0f172a',
                    }
                  : { value: isDark ? '#ffffff' : '#0f172a' },
                tooltip: [
                  { field: 'time', type: 'quantitative', format: '.2f', title: 'Time (s)' },
                  { field: 'valence', type: 'quantitative', format: '.3f', title: 'Valence' },
                  { field: 'arousal', type: 'quantitative', format: '.3f', title: 'Arousal' },
                  ...groupTooltipFields,
                  ...(hasConfidence ? [
                    { field: 'confidence_variance', type: 'quantitative', format: '.4f', title: 'Variance (σ²)' },
                    { field: 'confidence_std', type: 'quantitative', format: '.3f', title: 'Std Dev (σ)' },
                  ] : []),
                ],
              },
            },
          ],
        },
      ],
    };
  }

  // =========================================================================
  // 9. SCORE_INTERVAL / SCORE_QUARTER (Fractional notation)
  // =========================================================================
  if (
    extentType === 'score_interval' ||
    extentType === 'score_quarter' ||
    extentType === 'score_interval_float' ||
    extentType === 'score_quarter_float'
  ) {
    const isInterval = extentType === 'score_interval' || extentType === 'score_interval_float';
    const isGroupDisjoint = isInterval && Boolean(activeGrouping && activeGrouping.disjoint);
    const useSingleRow = Boolean(isInterval && !isGroupDisjoint && extentTopology.disjoint);
    const singleRowLabel = payloadType === 'lyrics' ? 'Lyrics' : 'Segments';

    const markType = isInterval ? 'rect' : 'tick';
    const colorScale = resolveColorScale(colorScheme, payloadType);

    if (isInterval) {
      transforms.push({
        calculate: 'datum.quarter + (datum.duration != null ? datum.duration : 0)',
        as: '_calc_end',
      });
      if (useSingleRow) {
        transforms.push({
          calculate: `'${singleRowLabel}'`,
          as: '_single_row',
        });
      }
    }

    const yEncoding = isGroupDisjoint
      ? {
          field: '_group_label',
          type: 'nominal',
          title: activeGrouping!.name,
          sort: activeGrouping!.orderedGroupLabels,
          scale: { domain: activeGrouping!.orderedGroupLabels },
          axis: {
            titlePadding: 14,
            labelPadding: 8,
            labelFontWeight: 'bold',
            minExtent: 70,
          },
        }
      : useSingleRow
      ? {
          field: '_single_row',
          type: 'nominal',
          title: singleRowLabel,
          axis: {
            titlePadding: 14,
            labelPadding: 8,
            labelFontWeight: 'bold',
            minExtent: 70,
          },
        }
      : {
          field: 'value',
          type: 'nominal',
          title: 'Payload',
          axis: {
            titlePadding: 14,
            labelPadding: 8,
            labelFontWeight: 'bold',
            minExtent: 70,
          },
        };

    const layers: Record<string, unknown>[] = [
      {
        mark: {
          type: markType,
          cornerRadius: 2,
          stroke: isDark ? '#1e293b' : '#334155',
          strokeWidth: 1,
        },
        ...(makeZoomParam().length ? { params: makeZoomParam() } : {}),
        encoding: {
          x: {
            field: 'quarter',
            type: 'quantitative',
            title: 'Musical Time (Fractional Quarter Notes)',
            scale: { domain: [minX, maxX] },
          },
          ...(isInterval ? { x2: { field: '_calc_end' } } : {}),
          y: yEncoding,
          color: { field: 'value', type: 'nominal', scale: colorScale },
          tooltip: [
            { field: 'value', type: 'nominal', title: 'Value' },
            ...groupTooltipFields,
            { field: 'quarter_str', type: 'nominal', title: 'Quarter Fraction' },
            ...(isInterval ? [{ field: 'duration', type: 'quantitative', title: 'Duration' }] : []),
            ...(hasConfidence ? [{ field: 'confidence', type: 'quantitative', title: 'Confidence' }] : []),
          ],
        },
      },
    ];

    if (isInterval && (useSingleRow || isGroupDisjoint) && showLabels) {
      transforms.push({
        calculate: '(datum.quarter + (datum.quarter + (datum.duration != null ? datum.duration : 0))) / 2',
        as: '_label_midpoint',
      });
      layers.push({
        mark: {
          type: 'text',
          align: 'center',
          baseline: 'middle',
          fill: textFill,
          fontWeight: 'bold',
          fontSize: 10,
          limit: 120,
        },
        encoding: {
          x: { field: '_label_midpoint', type: 'quantitative' },
          y: yEncoding,
          text: { field: 'value', type: 'nominal' },
        },
      });
    }

    const scoreTitle = { text: `BOPP Score Notation Time: ${annotation.media_id}`, color: textColor };
    const scoreOverviewLayers = [
      {
        mark: { type: isInterval ? 'rect' : 'tick', opacity: 0.7, cornerRadius: 2 },
        encoding: {
          x: { field: 'quarter', type: 'quantitative' },
          ...(isInterval ? { x2: { field: '_calc_end' } } : {}),
          y: { value: 2 },
          y2: { value: 50 },
          color: { field: 'value', type: 'nominal', legend: null },
        },
      },
    ];

    return composeTimelineSpecWithOverview({
      data,
      transforms,
      detailLayers: layers,
      overviewLayers: scoreOverviewLayers,
      xField: 'quarter',
      xTitle: 'Musical Time (Fractional Quarter Notes)',
      minXVal: minX,
      maxXVal: maxX,
      plotTitle: scoreTitle,
      detailPlotHeight: chartHeight - 74,
    });
  }

  // =========================================================================
  // 10. TEMPO (BPM over time)
  // =========================================================================
  if (payloadType === 'tempo') {
    const xTime = extentType?.includes('time') ? 'time' : '__index';
    const isInterval = extentType?.includes('interval');
    const canConnectLine = !isInterval && (extentTopology.disjoint || Boolean(activeGrouping && activeGrouping.disjoint));
    const layers: Record<string, unknown>[] = [];

    if (isInterval) {
      transforms.push(
        {
          calculate: `datum.${xTime} + (datum.duration != null ? datum.duration : 0)`,
          as: '_calc_end',
        },
        {
          calculate: `datum.${xTime} + (datum.duration != null ? datum.duration / 2 : 0)`,
          as: '_mid_time',
        }
      );

      if (activeGrouping) {
        layers.push({
          transform: [{ filter: 'datum._group_id >= 0' }],
          mark: {
            type: 'rule',
            strokeWidth: 8,
            strokeCap: 'round',
            opacity: 0.72,
          },
          encoding: {
            x: { field: xTime, type: 'quantitative' },
            x2: { field: '_calc_end' },
            y: { field: 'value', type: 'quantitative', scale: { zero: false } },
            stroke: {
              field: '_group_label',
              type: 'nominal',
              title: activeGrouping.name,
              scale: groupColorScale,
            },
          },
        });
      }

      // Horizontal Rubato Tempo Shelves (clean shelf line for each section)
      layers.push({
        mark: {
          type: 'rule',
          strokeWidth: 4,
          stroke: '#f59e0b',
          strokeCap: 'round',
        },
        ...(makeZoomParam().length ? { params: makeZoomParam() } : {}),
        encoding: {
          x: { field: xTime, type: 'quantitative', title: 'Time (seconds)', scale: { domain: [minX, maxX] } },
          x2: { field: '_calc_end' },
          y: { field: 'value', type: 'quantitative', title: 'Tempo (BPM)', scale: { zero: false } },
          tooltip: [
            { field: 'value', type: 'quantitative', format: '.1f', title: 'Rubato Tempo (BPM)' },
            ...groupTooltipFields,
            { field: xTime, type: 'quantitative', format: '.2f', title: 'Start (s)' },
            { field: 'duration', type: 'quantitative', format: '.2f', title: 'Duration (s)' },
            ...(hasConfidence ? [
              { field: 'confidence', type: 'quantitative', format: '.1%', title: 'Confidence' },
              { field: 'confidence_variance', type: 'quantitative', format: '.4f', title: 'Variance (σ²)' },
            ] : []),
          ],
        },
      });

      // Step transition guide connecting tempo changes (only when disjoint / per-group disjoint)
      if (extentTopology.disjoint || Boolean(activeGrouping && activeGrouping.disjoint)) {
        layers.push({
          mark: {
            type: 'line',
            interpolate: 'step-after',
            strokeWidth: 1.5,
            strokeDash: [4, 4],
            stroke: isDark ? '#94a3b8' : '#64748b',
          },
          encoding: {
            x: { field: xTime, type: 'quantitative', scale: { domain: [minX, maxX] } },
            y: { field: 'value', type: 'quantitative', scale: { zero: false } },
            ...(activeGrouping ? { detail: { field: '_group_id', type: 'nominal' } } : {}),
          },
        });
      }

      // Section start circle and BPM label
      layers.push(
        {
          mark: { type: 'circle', size: 65, color: '#f59e0b' },
          encoding: {
            x: { field: xTime, type: 'quantitative' },
            y: { field: 'value', type: 'quantitative', scale: { zero: false } },
          },
        },
        {
          transform: [
            { calculate: "datum.value + ' BPM'", as: '_bpm_label' },
          ],
          mark: {
            type: 'text',
            align: 'left',
            dx: 6,
            dy: -10,
            fontSize: 10.5,
            fontWeight: 'bold',
            fill: textFill,
            font: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          },
          encoding: {
            x: { field: xTime, type: 'quantitative' },
            y: { field: 'value', type: 'quantitative', scale: { zero: false } },
            text: { field: '_bpm_label', type: 'nominal' },
          },
        }
      );

      // Variance error ribbons and whiskers or top-edge confidence meter for each rubato interval
      if (hasConfidence && confidenceChannel !== 'none') {
        if (confidenceType === 'variance') {
          layers.push({
            transform: [{ filter: 'datum.value_ci_lower != null && datum.value_ci_upper != null' }],
            mark: { type: 'rect', opacity: 0.22, color: '#f59e0b' },
            encoding: {
              x: { field: xTime, type: 'quantitative', scale: { domain: [minX, maxX] } },
              x2: { field: '_calc_end' },
              y: { field: 'value_ci_lower', type: 'quantitative', scale: { zero: false } },
              y2: { field: 'value_ci_upper' },
            },
          });
          if (data.length <= DENSE_MARK_THRESHOLD) {
            layers.push(...buildVarianceErrorBarLayers({
              xField: '_mid_time',
              yField: 'value',
              lowerField: 'value_ci_lower',
              upperField: 'value_ci_upper',
              isDark,
              whiskerColor: isDark ? '#fbbf24' : '#b45309',
            }));
          }
        } else {
          layers.push(...buildIntervalConfidenceLayers({
            xField: xTime,
            endField: '_calc_end',
            durField: 'duration',
            chartHeight,
            isDark,
            confidenceType: confidenceType as any,
            channelMode: confidenceChannel,
            yTop: 10,
            yBottom: chartHeight - 60,
            meterHeight: 12,
          }));
        }
      }
    } else {
      // Step line tempo trajectory
      // If variance is present, add shaded 95% CI error band
      if (hasConfidence && confidenceType === 'variance' && confidenceChannel !== 'none') {
        layers.push({
          transform: [{ filter: 'datum.value_ci_lower != null && datum.value_ci_upper != null' }],
          mark: { type: 'area', opacity: 0.25, color: '#f59e0b' },
          encoding: {
            x: { field: xTime, type: 'quantitative', scale: { domain: [minX, maxX] } },
            y: { field: 'value_ci_lower', type: 'quantitative', scale: { zero: false } },
            y2: { field: 'value_ci_upper' },
          },
        });
        if (data.length <= DENSE_MARK_THRESHOLD) {
          layers.push(...buildVarianceErrorBarLayers({ xField: xTime, yField: 'value', isDark }));
        }
      }

      if (canConnectLine) {
        if (activeGrouping) {
          layers.push({
            transform: [{ filter: 'datum._group_id >= 0' }],
            mark: { type: 'line', interpolate: 'step-after', strokeWidth: 6.5, opacity: 0.72 },
            encoding: {
              x: { field: xTime, type: 'quantitative', scale: { domain: [minX, maxX] } },
              y: { field: 'value', type: 'quantitative', scale: { zero: false } },
              detail: { field: '_group_id', type: 'nominal' },
              stroke: {
                field: '_group_label',
                type: 'nominal',
                title: activeGrouping.name,
                scale: groupColorScale,
              },
            },
          });
        }

        layers.push({
          mark: { type: 'line', interpolate: 'step-after', strokeWidth: 2.5, color: '#f59e0b' },
          ...(makeZoomParam().length ? { params: makeZoomParam() } : {}),
          encoding: {
            x: { field: xTime, type: 'quantitative', title: 'Time (seconds)', scale: { domain: [minX, maxX] } },
            y: { field: 'value', type: 'quantitative', title: 'Tempo (BPM)', scale: { zero: false } },
            ...(activeGrouping ? { detail: { field: '_group_id', type: 'nominal' } } : {}),
            tooltip: [
              { field: xTime, type: 'quantitative', format: '.2f', title: 'Time (s)' },
              { field: 'value', type: 'quantitative', format: '.1f', title: 'Tempo (BPM)' },
              ...groupTooltipFields,
              ...(hasConfidence ? [
                { field: 'confidence', type: 'quantitative', format: '.1%', title: 'Confidence' },
                { field: 'confidence_variance', type: 'quantitative', format: '.4f', title: 'Variance (σ²)' },
              ] : []),
            ],
          },
        });
      }

      layers.push({
        mark: { type: 'circle', size: 65, color: '#f59e0b' },
        ...(canConnectLine ? {} : makeZoomParam().length ? { params: makeZoomParam() } : {}),
        encoding: {
          x: { field: xTime, type: 'quantitative', title: 'Time (seconds)', scale: { domain: [minX, maxX] } },
          y: { field: 'value', type: 'quantitative', title: 'Tempo (BPM)', scale: { zero: false } },
          ...(activeGrouping
            ? {
                stroke: {
                  condition: { test: 'datum._group_id >= 0', field: '_group_label', type: 'nominal', title: activeGrouping.name, scale: groupColorScale },
                  value: 'transparent',
                },
                strokeWidth: {
                  condition: { test: 'datum._group_id >= 0', value: 2.2 },
                  value: 0,
                },
              }
            : {}),
          tooltip: [
            { field: xTime, type: 'quantitative', format: '.2f', title: 'Time (s)' },
            { field: 'value', type: 'quantitative', format: '.1f', title: 'Tempo (BPM)' },
            ...groupTooltipFields,
            ...(hasConfidence ? [
              { field: 'confidence', type: 'quantitative', format: '.1%', title: 'Confidence' },
              { field: 'confidence_variance', type: 'quantitative', format: '.4f', title: 'Variance (σ²)' },
            ] : []),
          ],
        },
      });
    }

    const tempoTitle = { text: `BOPP Tempo (BPM): ${annotation.media_id}`, color: textColor };
    const tempoOverviewLayers = [
      {
        mark: { type: isInterval || canConnectLine ? 'line' : 'point', interpolate: 'step-after', stroke: '#f59e0b', strokeWidth: 1.8, opacity: 0.8 },
        encoding: {
          x: { field: xTime, type: 'quantitative' },
          y: { field: 'value', type: 'quantitative', scale: { zero: false }, axis: null },
        },
      },
    ];

    return composeTimelineSpecWithOverview({
      data,
      transforms,
      detailLayers: layers,
      overviewLayers: tempoOverviewLayers,
      xField: xTime,
      xTitle: 'Time (seconds)',
      minXVal: minX,
      maxXVal: maxX,
      plotTitle: tempoTitle,
      detailPlotHeight: chartHeight - 74,
    });
  }

  // =========================================================================
  // 11. GENERAL FALLBACK COMPOSITION (Supports any extent + payload)
  // =========================================================================
  const { isMidi, isScore, isTime, isInterval, xField } = resolveExtentAxis(extentType, data);
  const isGroupDisjoint = isInterval && Boolean(activeGrouping && activeGrouping.disjoint);
  const useSingleRow = Boolean(isInterval && !isGroupDisjoint && extentTopology.disjoint);
  const singleRowLabel = payloadType === 'lyrics' ? 'Lyrics' : 'Segments';

  if (isInterval) {
    transforms.push({
      calculate: `datum.${xField} + (datum.duration != null ? datum.duration : 0)`,
      as: '_calc_end',
    });
    if (useSingleRow) {
      transforms.push({
        calculate: `'${singleRowLabel}'`,
        as: '_single_row',
      });
    }
  }
  const colorScale = resolveColorScale(colorScheme, payloadType);

  // If payloadType === 'tag' and activeGrouping is present with !isGroupDisjoint, render ordered vertical subplots (vconcat)!
  if (payloadType === 'tag' && activeGrouping && !isGroupDisjoint) {
    const subplotSpecs = activeGrouping.orderedGroupLabels.map((grpLabel, gIdx) => {
      const groupRows = data.filter(d => d._group_label === grpLabel);
      const groupUniqueLabels = Array.from(new Set(groupRows.map(d => String(d.value ?? '')))).filter(Boolean);
      const subHeight = Math.max(54, groupUniqueLabels.length * 28 + 16);
      const isLast = gIdx === activeGrouping.orderedGroupLabels.length - 1;
      const subLayers: Record<string, unknown>[] = [
        {
          mark: isInterval ? { type: 'bar', cornerRadius: 2 } : { type: 'tick', thickness: 3 },
          encoding: {
            x: {
              field: xField,
              type: 'quantitative',
              title: isLast ? xField : null,
              scale: enableOverviewBrush ? { domain: { param: 'brush' } } : { domain: [minX, maxX] },
              axis: isLast ? {} : { labels: false, ticks: false },
            },
            ...(isInterval ? { x2: { field: '_calc_end' } } : {}),
            y: {
              field: 'value',
              type: 'nominal',
              title: grpLabel,
              scale: { domain: groupUniqueLabels },
              axis: { titlePadding: 14, labelPadding: 8, labelFontWeight: 'bold', minExtent: 70 },
            },
            color: { field: 'value', type: 'nominal', scale: colorScale, title: payloadType },
            tooltip: [
              { field: 'value', type: 'nominal', title: 'Value' },
              ...groupTooltipFields,
              { field: xField, type: 'quantitative', format: '.3f', title: 'Position' },
              ...(isInterval ? [{ field: 'duration', type: 'quantitative', format: '.3f', title: 'Duration' }] : []),
              ...(hasConfidence ? [{ field: 'confidence', type: 'quantitative', title: 'Confidence' }] : []),
            ],
          },
        },
      ];
      return {
        width: chartWidth,
        height: subHeight,
        transform: [{ filter: `datum._group_label === ${JSON.stringify(grpLabel)}` }],
        layer: subLayers,
      };
    });

    if (enableOverviewBrush && data.length > 0) {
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
        value: { [xField]: [minX, maxX] },
      };

      const groupOverviewUnit = {
        width: typeof chartWidth === 'number' && chartWidth > 0 ? chartWidth : undefined,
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
            mark: isInterval ? { type: 'bar', cornerRadius: 2 } : { type: 'tick', thickness: 3 },
            encoding: {
              x: {
                field: xField,
                type: 'quantitative',
                title: xField,
                scale: { domain: [minX, maxX], nice: false },
              },
              ...(isInterval ? { x2: { field: '_calc_end' } } : {}),
              y: {
                field: '_group_label',
                type: 'nominal',
                sort: activeGrouping.orderedGroupLabels,
                scale: { domain: activeGrouping.orderedGroupLabels },
                axis: null,
              },
              color: {
                field: '_group_label',
                type: 'nominal',
                scale: groupColorScale,
                legend: null,
              },
            },
          },
        ],
      };

      return {
        $schema: VEGA_LITE_SCHEMA,
        title: {
          text: `BOPP Grouped Tags (${activeGrouping.name}): ${annotation.media_id}`,
          color: textColor,
        },
        data: { values: data },
        transform: transforms,
        config: baseConfig,
        vconcat: [...subplotSpecs, groupOverviewUnit],
        resolve: { scale: { x: 'independent', y: 'independent', color: 'independent' } },
      };
    }

    return {
      $schema: VEGA_LITE_SCHEMA,
      title: {
        text: `BOPP Grouped Tags (${activeGrouping.name}): ${annotation.media_id}`,
        color: textColor,
      },
      data: { values: data },
      transform: transforms,
      config: baseConfig,
      vconcat: subplotSpecs,
      resolve: { scale: { y: 'independent', x: 'shared', color: 'shared' } },
    };
  }

  const yEncoding = isGroupDisjoint
    ? {
        field: '_group_label',
        type: 'nominal',
        title: activeGrouping!.name,
        sort: activeGrouping!.orderedGroupLabels,
        scale: { domain: activeGrouping!.orderedGroupLabels },
        axis: {
          titlePadding: 14,
          labelPadding: 8,
          labelFontWeight: 'bold',
          minExtent: 70,
        },
      }
    : useSingleRow
    ? {
        field: '_single_row',
        type: 'nominal',
        title: singleRowLabel,
        axis: {
          titlePadding: 14,
          labelPadding: 8,
          labelFontWeight: 'bold',
          minExtent: 70,
        },
      }
    : {
        field: 'value',
        type: 'nominal',
        title: payloadType,
        axis: {
          titlePadding: 14,
          labelPadding: 8,
          labelFontWeight: 'bold',
          minExtent: 70,
        },
      };

  const layers: Record<string, unknown>[] = [
    {
      mark: isInterval ? { type: 'bar', cornerRadius: 2 } : { type: 'tick', thickness: 3 },
      ...(makeZoomParam().length ? { params: makeZoomParam() } : {}),
      encoding: {
        x: { field: xField, type: 'quantitative', title: xField, scale: { domain: [minX, maxX] } },
        ...(isInterval ? { x2: { field: '_calc_end' } } : {}),
        y: yEncoding,
        color: { field: 'value', type: 'nominal', scale: colorScale, title: payloadType },
        opacity: hasConfidence && confidenceChannel === 'opacity'
          ? { field: 'confidence', type: 'quantitative', scale: { domain: [0, 1], range: [0.75, 1.0] } }
          : { value: 1.0 },
        tooltip: [
          { field: 'value', type: 'nominal', title: 'Value' },
          ...groupTooltipFields,
          { field: xField, type: 'quantitative', format: '.3f', title: 'Position' },
          ...(isInterval ? [{ field: 'duration', type: 'quantitative', format: '.3f', title: 'Duration' }] : []),
          ...(hasConfidence ? [{ field: 'confidence', type: 'quantitative', title: 'Confidence' }] : []),
        ],
      },
    },
  ];

  if (isInterval && (useSingleRow || isGroupDisjoint) && showLabels) {
    transforms.push({
      calculate: `(datum.${xField} + (datum.${xField} + (datum.duration != null ? datum.duration : 0))) / 2`,
      as: '_label_midpoint',
    });
    layers.push({
      mark: {
        type: 'text',
        align: 'center',
        baseline: 'middle',
        fill: textFill,
        fontWeight: 'bold',
        fontSize: 10,
        limit: 120,
      },
      encoding: {
        x: { field: '_label_midpoint', type: 'quantitative' },
        y: yEncoding,
        text: { field: 'value', type: 'nominal' },
      },
    });
  }

  // Active playhead indicator if playing
  if (typeof currentTime === 'number' && currentTime >= 0) {
    layers.push({
      mark: { type: 'rule', stroke: cursorColor, strokeWidth: 2 },
      encoding: { x: { datum: currentTime } },
    });
  }

  const fallbackTitle = { text: `BOPP Visualization: ${annotation.media_id} (${payloadType})`, color: textColor };
  const fallbackOverviewLayers = [
    isInterval
      ? {
          mark: useSingleRow ? { type: 'rect', opacity: 0.75, cornerRadius: 2 } : { type: 'bar', opacity: 0.75, cornerRadius: 2 },
          encoding: {
            x: { field: xField, type: 'quantitative' },
            x2: { field: '_calc_end' },
            ...(useSingleRow
              ? { y: { value: 2 }, y2: { value: 50 } }
              : isGroupDisjoint
              ? { y: { field: '_group_label', type: 'nominal', sort: activeGrouping!.orderedGroupLabels, axis: null } }
              : { y: { field: 'value', type: 'nominal', axis: null } }),
            color: { field: 'value', type: 'nominal', scale: colorScale, legend: null },
          },
        }
      : {
          mark: { type: 'rule', size: 1.5, stroke: '#38bdf8', opacity: 0.75 },
          encoding: {
            x: { field: xField, type: 'quantitative' },
            y: { value: 4 },
            y2: { value: 50 },
          },
        },
  ];

  if (isTime || isMidi || isScore) {
    return composeTimelineSpecWithOverview({
      data,
      transforms,
      detailLayers: layers,
      overviewLayers: fallbackOverviewLayers,
      xField,
      xTitle: isTime ? 'Time (seconds)' : isMidi ? 'MIDI Tick' : 'Musical Time (Quarter Notes)',
      minXVal: minX,
      maxXVal: maxX,
      plotTitle: fallbackTitle,
      detailPlotHeight: chartHeight - 74,
    });
  }

  return {
    $schema: VEGA_LITE_SCHEMA,
    width: chartWidth,
    height: chartHeight,
    title: fallbackTitle,
    data: { values: data },
    transform: transforms,
    config: baseConfig,
    layer: layers,
  };
}
