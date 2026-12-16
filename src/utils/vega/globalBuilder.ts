/**
 * @license
 * SPDX-License-Identifier: ISC
 *
 * Vega-Lite Spec Builders for Global (No-Extent) BOPP Annotations
 */

import type { TabularRecord } from '../../types/bopp';
import {
  keyToMirEvalColor,
  getSplitKeyColors,
  parseKeyMode,
} from '../mirEvalColors';
import {
  VEGA_LITE_SCHEMA,
  resolveColorScale,
} from './viewHelpers';
import {
  buildKeyDonutRingData,
  buildKeyDonutRingLayers,
} from './layerHelpers';
import type { VegaBuilderContext } from './context';

export function buildGlobalSpec(ctx: VegaBuilderContext): Record<string, unknown> | null {
  const {
    annotation,
    data,
    colorScheme,
    confidenceChannel,
    chartWidth,
    chartHeight,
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
    axisColor,
    baseConfig,
    transforms,
  } = ctx;

  // =========================================================================
  // 0. NO EXTENT (Global Media Object Annotation)
  // When extent is omitted, the payload applies globally across the entire media object!
  // =========================================================================
  if (!extentType || (extentType as string) === 'none') {
    // 0A. GLOBAL TEMPO DISPLAY (Calibrated Gauge / KPI Card bounded strictly to view)
    if (payloadType === 'tempo') {
      const tempoVal = typeof data[0]?.value === 'number' ? data[0].value : 120;
      const bpmWidth = typeof chartWidth === 'number' ? Math.min(680, Math.max(340, chartWidth - 80)) : 560;

      return {
        $schema: VEGA_LITE_SCHEMA,
        width: bpmWidth,
        height: 190,
        title: {
          text: `Global Tempo: ${tempoVal.toFixed(1)} BPM`,
          subtitle: `Media ID: ${annotation.media_id} (Constant track tempo across media object)`,
          color: textColor,
          subtitleColor: axisColor,
        },
        data: { values: data },
        config: baseConfig,
        layer: [
          // Background reference track (40 to 220 BPM)
          {
            data: { values: [{ min: 40, max: 220, category: 'Tempo' }] },
            mark: {
              type: 'bar',
              height: 22,
              cornerRadius: 11,
              fill: isDark ? '#1e293b' : '#e2e8f0',
              stroke: isDark ? '#334155' : '#cbd5e1',
              strokeWidth: 1,
            },
            encoding: {
              x: { field: 'min', type: 'quantitative', scale: { domain: [40, 220], clamp: true }, axis: null },
              x2: { field: 'max' },
              y: { field: 'category', type: 'nominal', title: null, axis: null },
            },
          },
          // Active tempo bar
          {
            transform: [
              { calculate: '40', as: 'bar_start' },
              { calculate: 'datum.value', as: 'bar_end' },
              { calculate: "'Tempo'", as: 'category' },
            ],
            mark: {
              type: 'bar',
              height: 22,
              cornerRadius: 11,
              fill: '#f59e0b',
            },
            encoding: {
              x: {
                field: 'bar_start',
                type: 'quantitative',
                scale: { domain: [40, 220], clamp: true },
                title: 'Beats Per Minute (BPM)',
                axis: {
                  values: [40, 60, 80, 100, 120, 140, 160, 180, 200, 220],
                  labelExpr: "datum.value + (datum.value === 60 ? ' (Largo)' : datum.value === 80 ? ' (Andante)' : datum.value === 108 ? ' (Mod)' : datum.value === 120 ? ' (Allegro)' : datum.value === 168 ? ' (Presto)' : '')",
                  titleColor: textColor,
                  labelColor: axisColor,
                },
              },
              x2: { field: 'bar_end' },
              y: { field: 'category', type: 'nominal', title: null, axis: null },
            },
          },
          // Needle indicator tick
          {
            transform: [{ calculate: "'Tempo'", as: 'category' }],
            mark: {
              type: 'tick',
              thickness: 5,
              height: 38,
              color: '#ffffff',
              stroke: '#0f172a',
              strokeWidth: 1.5,
              cornerRadius: 2,
            },
            encoding: {
              x: { field: 'value', type: 'quantitative', scale: { domain: [40, 220], clamp: true } },
              y: { field: 'category', type: 'nominal', title: null, axis: null },
            },
          },
          // Prominent BPM KPI Callout Text inside chart bounds
          {
            transform: [{ calculate: "'Tempo'", as: 'category' }],
            mark: {
              type: 'text',
              align: 'center',
              baseline: 'bottom',
              dy: -20,
              fontSize: 22,
              fontWeight: 'bold',
              fill: '#f59e0b',
              font: 'ui-monospace, monospace',
            },
            encoding: {
              x: { field: 'value', type: 'quantitative', scale: { domain: [40, 220], clamp: true } },
              y: { field: 'category', type: 'nominal', title: null, axis: null },
              text: { field: 'value', type: 'nominal', format: '.1f' },
            },
          },
        ],
      };
    }

    // 0B. GLOBAL KEY MODE DISPLAY: Radial Circle of Fifths Plot with C at the top
    // Supports single or multiple global key annotations (e.g. 75% C:maj and 25% A:min)
    if (payloadType === 'key_mode') {
      const isPitchScheme = colorScheme === 'mir_eval_pitch' || colorScheme === 'pitch';
      const mode = isPitchScheme ? 'pitch' : 'fifths';

      // Parse all global key annotations from data records
      const parsedCandidates = data
        .map((d, idx) => {
          const rawKey = String(d.value ?? '');
          const p = parseKeyMode(rawKey);
          const conf = typeof d.confidence === 'number' ? d.confidence : null;
          const split = getSplitKeyColors(rawKey, mode);
          const isMode = p?.isMode ?? false;
          const displayLabel = p?.isMode ? `${p.root} ${p.mode.charAt(0).toUpperCase() + p.mode.slice(1)}` : (p ? `${p.root} ${p.isMinor ? 'Minor' : 'Major'}` : rawKey);
          return {
            index: idx,
            rawKey,
            parsed: p,
            root: p?.root ?? 'C',
            semitone: p?.semitone ?? 0,
            isMinor: p?.isMinor ?? false,
            isMode,
            confidence: conf,
            label: displayLabel,
            fullKey: p?.canonicalKey ?? rawKey,
            color: split.tonicColor,
            tonicColor: split.tonicColor,
            relMajColor: split.relativeMajorColor,
            isSplit: split.isSplit,
          };
        })
        .filter(c => Boolean(c.rawKey && c.parsed));

      const candidates = parsedCandidates.length > 0
        ? parsedCandidates
        : [
            {
              index: 0,
              rawKey: 'C:maj',
              parsed: parseKeyMode('C:maj'),
              root: 'C',
              semitone: 0,
              isMinor: false,
              isMode: false,
              confidence: null as number | null,
              label: 'C Major',
              fullKey: 'C:maj',
              color: keyToMirEvalColor('C:maj', mode),
              tonicColor: keyToMirEvalColor('C:maj', mode),
              relMajColor: keyToMirEvalColor('C:maj', mode),
              isSplit: false,
            },
          ];

      // Sort candidates by confidence descending
      const sortedCandidates = [...candidates].sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0));
      const primaryCandidate = sortedCandidates[0];
      const hasMultipleCandidates = candidates.length > 1;

      // Concentric Donut Plots: Outer Donut = 12 Major Keys, Inner Donut = 12 Minor Keys
      // Both arranged clockwise in Circle of Fifths order starting from C at 12 o'clock
      // Modes use two adjacent patches on the sector:
      // - Outer adjacent patch (outer half of sector) colored to tonic
      // - Inner adjacent patch (inner half of sector) colored to relative major tonic

      // 1. Outer Ring: Major Keys & Major Modes (Ionian, Lydian, Mixolydian)
      const outerRingValues = buildKeyDonutRingData({
        isMinorRing: false,
        sortedCandidates,
        mode,
        isDark,
        confidenceChannel,
      });

      // 2. Inner Ring: Minor Keys & Minor Modes (Aeolian, Dorian, Phrygian, Locrian)
      const innerRingValues = buildKeyDonutRingData({
        isMinorRing: true,
        sortedCandidates,
        mode,
        isDark,
        confidenceChannel,
      });

      const wheelSize = typeof chartWidth === 'number' ? Math.min(480, Math.max(360, chartWidth - 60)) : 400;

      const sameTonicCandidates = sortedCandidates.filter(c => c.root === primaryCandidate.root);
      const isMultiModeOnSameTonic = sameTonicCandidates.length > 1;

      const otherCount = sortedCandidates.length - 1;
      const centerSubtitle = isMultiModeOnSameTonic
        ? sameTonicCandidates.map(c => `${c.parsed?.mode ?? (c.isMinor ? 'min' : 'maj')} ${c.confidence !== null ? Math.round(c.confidence * 100) + '%' : ''}`).join(' · ')
        : primaryCandidate.isMode
        ? `${primaryCandidate.confidence !== null ? `${Math.round(primaryCandidate.confidence * 100)}% · ` : ''}Rel Maj: ${primaryCandidate.parsed?.relativeMajorRoot} Maj`
        : hasMultipleCandidates
        ? `${primaryCandidate.confidence !== null ? `${Math.round(primaryCandidate.confidence * 100)}%` : ''} (Primary)`
        : (primaryCandidate.confidence !== null ? `${Math.round(primaryCandidate.confidence * 1000) / 10}% confidence` : 'Harmonic tonal center');

      const centerDetail = isMultiModeOnSameTonic
        ? `Tonic: ${primaryCandidate.root} (${sameTonicCandidates.length} modes estimated)`
        : hasMultipleCandidates
        ? `${otherCount} other candidate${otherCount > 1 ? 's' : ''}`
        : '';

      const centerData = [
        {
          title: isMultiModeOnSameTonic ? `${primaryCandidate.root} Multi-Mode` : primaryCandidate.label,
          subtitle: centerSubtitle,
          detail: centerDetail,
          color: primaryCandidate.color,
        },
      ];

      const radialChartSpec: Record<string, unknown> = {
        width: wheelSize,
        height: wheelSize,
        title: {
          text: hasMultipleCandidates
            ? `Global Key Candidates`
            : `Global Key: ${primaryCandidate.label}`,
          subtitle: `Outer Donut: Major · Inner Donut: Minor · Outer Rim Arcs: Confidence Meters · ${annotation.media_id}`,
          color: textColor,
          subtitleColor: axisColor,
        },
        config: baseConfig,
        layer: [
          ...buildKeyDonutRingLayers({
            ringValues: outerRingValues,
            innerRadius: 104,
            splitRadius: 114,
            outerRadius: 148,
            meterInnerRadius: 150,
            meterOuterRadius: 156,
            meterCornerRadius: 2,
            badgeRadius: 139,
            badgeFontSize: 9.5,
            isDark,
            trackAlphaDark: 0.18,
            trackStrokeAlphaDark: 0.25,
          }),
          ...buildKeyDonutRingLayers({
            ringValues: innerRingValues,
            innerRadius: 58,
            splitRadius: 68,
            outerRadius: 98,
            meterInnerRadius: 99.5,
            meterOuterRadius: 103.5,
            meterCornerRadius: 1.5,
            badgeRadius: 68,
            badgeFontSize: 9,
            isDark,
            trackAlphaDark: 0.2,
            trackStrokeAlphaDark: 0.3,
          }),

          // 9. Perimeter Reference Labels Outside Outer Ring
          {
            data: { values: outerRingValues },
            encoding: {
              theta: {
                field: 'count',
                type: 'quantitative',
                stack: true,
                scale: { range: [-Math.PI / 12, 2 * Math.PI - Math.PI / 12] },
              },
              order: { field: 'fifths', type: 'quantitative' },
              text: { field: 'key', type: 'nominal' },
              color: { field: 'textColor', type: 'nominal', scale: null },
            },
            mark: {
              type: 'text',
              radius: 170,
              fontSize: 12,
              fontWeight: 'bold',
              font: 'system-ui, -apple-system, sans-serif',
            },
          },

          // 10. Center Backing Disc (ensures complete legibility inside the inner ring)
          {
            data: { values: [{}] },
            mark: {
              type: 'arc',
              innerRadius: 0,
              outerRadius: 56,
              fill: isDark ? '#090d16' : '#ffffff',
              stroke: isDark ? '#1e293b' : '#e2e8f0',
              strokeWidth: 1.5,
            },
            encoding: {},
          },
          // 11. Center Key Primary Title
          {
            data: { values: centerData },
            mark: {
              type: 'text',
              align: 'center',
              baseline: 'middle',
              dy: -14,
              fontSize: 13,
              fontWeight: 'bold',
              font: 'system-ui, -apple-system, sans-serif',
            },
            encoding: {
              text: { field: 'title', type: 'nominal' },
              color: { field: 'color', type: 'nominal', scale: null },
            },
          },
          // 12. Center Subtitle
          {
            data: { values: centerData },
            mark: {
              type: 'text',
              align: 'center',
              baseline: 'middle',
              dy: 3,
              fontSize: 9.5,
              fontWeight: '600',
              fill: axisColor,
            },
            encoding: {
              text: { field: 'subtitle', type: 'nominal' },
            },
          },
          // 13. Center Legend / Detail
          {
            data: { values: centerData },
            mark: {
              type: 'text',
              align: 'center',
              baseline: 'middle',
              dy: 18,
              fontSize: 8.5,
              fill: axisColor,
            },
            encoding: {
              text: { field: 'detail', type: 'nominal' },
            },
          },
        ],
      };

      return {
        $schema: VEGA_LITE_SCHEMA,
        config: baseConfig,
        ...radialChartSpec,
      };
    }

    // 0C. GLOBAL GENRES & TAGS DISPLAY
    // Note: mood_thayer static affect is processed in section 8 below (Russell Circumplex)
    if (payloadType !== 'mood_thayer') {
      const colorScale = resolveColorScale(colorScheme, payloadType);
      const hasConfidenceData = hasConfidence && data.some(d => typeof d.confidence === 'number');

      const buildGlobalTagPanel = (panelData: TabularRecord[], panelTitle?: string, isSubpanel = false): Record<string, unknown> => {
        if (!hasConfidenceData) {
          // Strictly alphabetize tags/genres
          const alphabetizedData = [...panelData].sort((a, b) =>
            String(a.value ?? '').localeCompare(String(b.value ?? ''), undefined, {
              sensitivity: 'base',
              numeric: true,
            })
          );

          const count = alphabetizedData.length;
          const availableW = typeof chartWidth === 'number' && chartWidth > 0 ? Math.max(300, chartWidth - 80) : 680;
          const badgeHeight = 38;
          const gapX = 14;
          const gapY = 12;
          const minBadgeWidth = 180;
          const numCols = Math.max(1, Math.min(count, Math.floor(availableW / (minBadgeWidth + gapX))));
          const numRows = Math.max(1, Math.ceil(count / numCols));
          const actualColCount = Math.max(1, Math.min(numCols, count));
          const actualBadgeWidth = Math.floor((availableW - (actualColCount - 1) * gapX) / actualColCount);
          const totalW = actualColCount * actualBadgeWidth + (actualColCount - 1) * gapX;
          const totalH = numRows * badgeHeight + (numRows - 1) * gapY;

          const badgeValues = alphabetizedData.map((d, i) => {
            const col = i % numCols;
            const row = Math.floor(i / numCols);
            const x1 = col * (actualBadgeWidth + gapX);
            const x2 = x1 + actualBadgeWidth;
            const y1 = row * (badgeHeight + gapY);
            const y2 = y1 + badgeHeight;
            const valStr = String(d.value ?? '');
            return {
              ...d,
              value: valStr,
              x1,
              x2,
              y1,
              y2,
              dotX: x1 + 16,
              textX: x1 + 30,
              cy: y1 + badgeHeight / 2,
              rank: `#${i + 1} of ${count}`,
              scope: panelTitle ? `Group: ${panelTitle}` : 'Global (Entire Media Object)',
            };
          });

          return {
            width: totalW,
            height: totalH,
            title: {
              text: panelTitle || `Global ${payloadType === 'tag' ? 'Genres & Tags' : payloadType.toUpperCase()}: ${annotation.media_id}`,
              subtitle: isSubpanel
                ? `${count} ${count === 1 ? 'tag' : 'tags'}`
                : `Alphabetized collection · Scope: Entire Media Object · ${count} ${count === 1 ? 'badge' : 'badges'} (No confidence rating)`,
              anchor: 'start',
              fontSize: isSubpanel ? 12.5 : 14,
              fontWeight: 'bold',
              subtitleFontSize: 11,
              color: textColor,
              subtitleColor: axisColor,
              offset: isSubpanel ? 10 : 20,
            },
            data: { values: badgeValues },
            layer: [
              {
                mark: {
                  type: 'rect',
                  cornerRadius: 19,
                  strokeWidth: 1.5,
                  cursor: 'pointer',
                  fillOpacity: isDark ? 0.22 : 0.12,
                },
                encoding: {
                  x: { field: 'x1', type: 'quantitative', scale: { domain: [0, totalW] }, axis: null },
                  x2: { field: 'x2' },
                  y: { field: 'y1', type: 'quantitative', scale: { domain: [0, totalH], reverse: true }, axis: null },
                  y2: { field: 'y2' },
                  color: { field: 'value', type: 'nominal', scale: colorScale, legend: null },
                  stroke: { field: 'value', type: 'nominal', scale: colorScale, legend: null },
                  tooltip: [
                    { field: 'value', type: 'nominal', title: 'Tag / Genre' },
                    ...groupTooltipFields,
                    { field: 'rank', type: 'nominal', title: 'Alphabetical Order' },
                    { field: 'scope', type: 'nominal', title: 'Scope' },
                  ],
                },
              },
              {
                mark: {
                  type: 'circle',
                  size: 55,
                  cursor: 'pointer',
                },
                encoding: {
                  x: { field: 'dotX', type: 'quantitative', scale: { domain: [0, totalW] }, axis: null },
                  y: { field: 'cy', type: 'quantitative', scale: { domain: [0, totalH], reverse: true }, axis: null },
                  color: { field: 'value', type: 'nominal', scale: colorScale, legend: null },
                },
              },
              {
                mark: {
                  type: 'text',
                  align: 'left',
                  baseline: 'middle',
                  fontSize: 12.5,
                  fontWeight: 'bold',
                  fill: textColor,
                  font: 'system-ui, -apple-system, sans-serif',
                  limit: actualBadgeWidth - 42,
                  cursor: 'pointer',
                },
                encoding: {
                  x: { field: 'textX', type: 'quantitative', scale: { domain: [0, totalW] }, axis: null },
                  y: { field: 'cy', type: 'quantitative', scale: { domain: [0, totalH], reverse: true }, axis: null },
                  text: { field: 'value', type: 'nominal' },
                },
              },
            ],
          };
        }

        const tagHeight = Math.max(isSubpanel ? 110 : 180, Math.min(420, panelData.length * 44 + (isSubpanel ? 40 : 80)));
        const sortedData = [...panelData].sort(
          (a, b) => (typeof b.confidence === 'number' ? b.confidence : 1) - (typeof a.confidence === 'number' ? a.confidence : 1)
        );
        const barWidth = typeof chartWidth === 'number' ? Math.max(260, chartWidth - 140) : chartWidth;

        return {
          width: barWidth,
          height: tagHeight,
          title: {
            text: panelTitle || `Global ${payloadType === 'tag' ? 'Genres & Tags' : payloadType.toUpperCase()}: ${annotation.media_id}`,
            subtitle: isSubpanel ? undefined : 'Scope: Entire Media Object (Global classification and metadata tags)',
            color: textColor,
            subtitleColor: axisColor,
          },
          data: { values: sortedData },
          encoding: {
            y: {
              field: 'value',
              type: 'nominal',
              title: isSubpanel ? panelTitle || 'Tag' : 'Tag / Genre / Mood',
              sort: null,
              axis: {
                labelFontSize: 12,
                labelFontWeight: 'bold',
                labelColor: textColor,
                titleColor: textColor,
                titleFontSize: 12,
                titleFontWeight: 'bold',
                titlePadding: 16,
                labelPadding: 12,
                minExtent: 160,
                labelLimit: 300,
                domain: true,
                domainColor: axisColor,
                ticks: true,
                tickColor: axisColor,
              },
            },
          },
          layer: [
            {
              transform: [{ calculate: '1.0', as: 'full_scale' }],
              mark: {
                type: 'bar',
                height: 24,
                cornerRadius: 4,
                fill: isDark ? '#1e293b' : '#f1f5f9',
              },
              encoding: {
                x: { field: 'full_scale', type: 'quantitative', scale: { domain: [0, 1] }, axis: null },
              },
            },
            {
              transform: [{ calculate: 'datum.confidence != null ? datum.confidence : 1.0', as: 'conf_val' }],
              mark: { type: 'bar', height: 24, cornerRadius: 4 },
              encoding: {
                x: {
                  field: 'conf_val',
                  type: 'quantitative',
                  title: 'Confidence / Relevance (0–100%)',
                  scale: { domain: [0, 1] },
                  axis: {
                    format: '%',
                    grid: true,
                    tickCount: 5,
                    titleColor: textColor,
                    titleFontSize: 11,
                    titleFontWeight: 'bold',
                    labelColor: axisColor,
                    labelFontSize: 11,
                  },
                },
                color: { field: 'value', type: 'nominal', scale: colorScale, legend: null },
                tooltip: [
                  { field: 'value', type: 'nominal', title: 'Tag / Genre' },
                  ...groupTooltipFields,
                  { field: 'confidence', type: 'quantitative', format: '.2%', title: 'Confidence' },
                ],
              },
            },
            {
              mark: {
                type: 'text',
                align: 'left',
                baseline: 'middle',
                dx: 8,
                fontSize: 11,
                fontWeight: 'bold',
                fill: '#ffffff',
              },
              encoding: {
                x: { value: 0 },
                text: { field: 'value', type: 'nominal' },
              },
            },
            {
              transform: [
                { calculate: 'datum.confidence != null ? datum.confidence : 1.0', as: 'conf_val' },
                { calculate: "datum.confidence != null ? round(datum.confidence * 1000) / 10 + '%' : ''", as: 'display_txt' },
              ],
              mark: {
                type: 'text',
                align: 'left',
                baseline: 'middle',
                dx: 8,
                fontSize: 11,
                fontWeight: 'bold',
                fill: textColor,
              },
              encoding: {
                x: { field: 'conf_val', type: 'quantitative' },
                text: { field: 'display_txt', type: 'nominal' },
              },
            },
          ],
        };
      };

      // When an active grouping is present, arrange Global Tags into ordered vertical subplots by group ID!
      if (activeGrouping && activeGrouping.orderedGroupLabels.length > 0) {
        const subplots = activeGrouping.orderedGroupLabels
          .map(grpLabel => {
            const grpRows = data.filter(d => d._group_label === grpLabel);
            if (grpRows.length === 0) return null;
            return buildGlobalTagPanel(grpRows, `${activeGrouping.name}: ${grpLabel}`, true);
          })
          .filter(Boolean);

        return {
          $schema: VEGA_LITE_SCHEMA,
          title: {
            text: `Global ${payloadType === 'tag' ? 'Genres & Tags' : payloadType.toUpperCase()} (Grouped by ${activeGrouping.name}): ${annotation.media_id}`,
            subtitle: `Ordered subplots by group (${activeGrouping.orderedGroupLabels.join(' → ')})`,
            color: textColor,
            subtitleColor: axisColor,
          },
          config: hasConfidenceData ? baseConfig : { ...baseConfig, view: { stroke: 'transparent' } },
          vconcat: subplots,
          resolve: {
            scale: { y: 'independent' },
          },
        };
      }

      const singlePanel = buildGlobalTagPanel(data);
      return {
        $schema: VEGA_LITE_SCHEMA,
        config: hasConfidenceData ? baseConfig : { ...baseConfig, view: { stroke: 'transparent' } },
        ...singlePanel,
      };
    }
  }


  return null;
}
