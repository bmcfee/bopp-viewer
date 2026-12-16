/**
 * @license
 * SPDX-License-Identifier: ISC
 *
 * Vega-Lite Spec Builders for Harmonic (Chord, Key/Mode) and Pitch (Note, MIDI, Frequency Hz) Payloads
 */

import { noteNameToMidi, hzToMidi, midiToHz, midiToNoteName } from '../boppParser';
import {
  chordToMirEvalColor,
  getSplitKeyColors,
  parseKeyMode,
  extractChordRoot,
  toUnicodeAccidentals,
  ALL_24_KEYS_TOP_TO_BOTTOM,
  FIFTHS_ORDER_12_ROOTS,
  CHROMATIC_ROOT_MAP,
  MIR_EVAL_COLORMAPS,
} from '../mirEvalColors';
import {
  buildIntervalConfidenceLayers,
  buildEmbeddedConfidenceMeterLayers,
  buildInstantaneousConfidenceLayers,
  buildVarianceErrorBarLayers,
} from '../confidenceGrammar';
import { resolveExtentAxis, resolveColorScale } from './viewHelpers';
import { arrayMax, arrayMin, DENSE_MARK_THRESHOLD } from './lod';
import {
  getBaseChordLabel,
  buildIntervalCenteredLabelLayers,
  buildModalSplitIntervalLayers,
} from './layerHelpers';
import type { VegaBuilderContext } from './context';

export function buildHarmonicOrPitchSpec(ctx: VegaBuilderContext): Record<string, unknown> | null {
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
  // 1. CHORD (e.g., drive.bopp, chopin_score_quarters.bopp)
  // Supports all extent types: time_interval, score_interval, midi_interval, etc.
  // =========================================================================
  if (payloadType === 'chord') {
    const { isMidi, isScore, xField: rawXField, xTitle } = resolveExtentAxis(extentType, data, {
      scoreTitle: 'Musical Time (Quarter Notes)',
    });
    const xField = rawXField === '__index' ? 'time' : rawXField;
    const durField = 'duration';

    // Calculate interval end internally in Vega-Lite transform only
    transforms.push({
      calculate: `datum.${xField} + (datum.duration != null ? datum.duration : 0)`,
      as: '_calc_end',
    });

    // Enrich chords with proper unicode accidentals (♭, ♯)
    const enrichedChordData = data.map(d => ({
      ...d,
      _display_value: toUnicodeAccidentals(String(d.value ?? '')),
    }));

    const layers: Record<string, unknown>[] = [];
    const uniqueChords = Array.from(new Set(enrichedChordData.map(d => d._display_value))).filter(Boolean);
    const chordColorScale = resolveColorScale(colorScheme, 'chord', uniqueChords);

    const colorLegendTitle = 'Chord';

    const isPointExtent = extentType === 'score_quarter' || extentType === 'midi_tick' || extentType === 'time';
    const isInstantaneous = isPointExtent && data.every(d => d.duration === undefined || d.duration === null || d.duration === 0);

    const isGroupDisjoint = !isInstantaneous && Boolean(activeGrouping && activeGrouping.disjoint);
    const shouldMultiRow = Boolean(!isInstantaneous && (isGroupDisjoint || !extentTopology.disjoint));

    // Assign rows per group (when grouping.disjoint is true) or per base chord label (when overlapping)
    const chordDataWithLanes = enrichedChordData.map(d => {
      const rawVal = String(d.value ?? '');
      const baseLabel = toUnicodeAccidentals(getBaseChordLabel(rawVal));
      if (!shouldMultiRow) {
        return { ...d, _chord_row: 'Chords', _base_chord: baseLabel };
      }
      if (isGroupDisjoint) {
        return {
          ...d,
          _chord_row: String(d._group_label ?? 'Ungrouped'),
          _base_chord: baseLabel || 'N',
        };
      }
      return {
        ...d,
        _chord_row: baseLabel || 'N',
        _base_chord: baseLabel || 'N',
      };
    });

    const getChordSemitone = (chordStr: string): number => {
      const root = extractChordRoot(chordStr);
      if (!root) return -1;
      return CHROMATIC_ROOT_MAP[root] ?? -1;
    };

    const uniqueChordRows = isGroupDisjoint
      ? activeGrouping!.orderedGroupLabels
      : Array.from(new Set(chordDataWithLanes.map(d => d._chord_row))).filter(Boolean);
    if (!isGroupDisjoint) {
      uniqueChordRows.sort((a, b) => {
        const semA = getChordSemitone(a);
        const semB = getChordSemitone(b);
        // 'N' or unparsed non-harmonic tags go to the bottom
        if (semA === -1 && semB === -1) return a.localeCompare(b);
        if (semA === -1) return 1;
        if (semB === -1) return -1;
        if (semA !== semB) {
          // Chromatic pitch height: higher pitch at top (domain[0]), C at bottom
          return semB - semA;
        }
        return a.localeCompare(b);
      });
    }

    const mainPlotHeight = enableOverviewBrush ? chartHeight - 80 : chartHeight - 40;
    const patchStroke = isDark ? 'rgba(255,255,255,0.75)' : 'rgba(15,23,42,0.65)';

    const rectEncoding: Record<string, unknown> = {
      x: {
        field: xField,
        type: 'quantitative',
        title: xTitle,
        scale: { domain: [minX, maxX] },
      },
      x2: { field: '_calc_end' },
      y: shouldMultiRow
        ? {
            field: '_chord_row',
            type: 'nominal',
            title: isGroupDisjoint ? activeGrouping!.name : 'Chord',
            sort: uniqueChordRows,
            scale: { domain: uniqueChordRows },
            axis: {
              labelFontWeight: 'bold',
              labelPadding: 8,
              minExtent: 70,
            },
          }
        : { value: 0 },
      ...(shouldMultiRow ? {} : { y2: { value: mainPlotHeight } }),
      color: {
        field: '_display_value',
        type: 'nominal',
        title: colorLegendTitle,
        scale: chordColorScale,
      },
      tooltip: [
        { field: '_display_value', type: 'nominal', title: 'Chord' },
        ...(shouldMultiRow ? [{ field: '_chord_row', type: 'nominal', title: isGroupDisjoint ? activeGrouping!.name : 'Row' }] : []),
        { field: xField, type: 'quantitative', format: isScore ? '.1f' : isMidi ? 'd' : '.3f', title: 'Start' },
        { field: durField, type: 'quantitative', format: isScore ? '.1f' : isMidi ? 'd' : '.3f', title: 'Duration' },
        ...groupTooltipFields,
        ...(hasConfidence ? [{ field: 'confidence', type: 'quantitative', format: '.1%', title: confidenceType === 'agreement' ? 'Agreement' : 'Confidence' }] : []),
        ...(confidenceType === 'agreement' ? [{ field: 'agreement_text', type: 'nominal', title: 'Consensus' }] : []),
      ],
    };

    if (hasConfidence && confidenceChannel === 'opacity') {
      rectEncoding.opacity = {
        field: 'confidence',
        type: 'quantitative',
        scale: { domain: [0, 1], range: [0.35, 1.0] },
        title: confidenceType === 'agreement' ? 'Agreement' : 'Confidence',
      };
    } else {
      rectEncoding.opacity = { value: 1.0 };
    }

    if (isInstantaneous) {
      // Instantaneous point chords (e.g. drive_time_points, score_quarter points): vertical rules + circle + labels
      layers.push({
        mark: {
          type: 'rule',
          strokeWidth: 2.5,
        },
        ...(makeZoomParam().length ? { params: makeZoomParam() } : {}),
        encoding: {
          x: { field: xField, type: 'quantitative', title: xTitle, scale: { domain: [minX, maxX] } },
          y: { value: 36 },
          y2: { value: mainPlotHeight },
          color: { field: '_display_value', type: 'nominal', title: colorLegendTitle, scale: chordColorScale },
          tooltip: [
            { field: '_display_value', type: 'nominal', title: 'Chord' },
            { field: xField, type: 'quantitative', format: isScore ? '.1f' : isMidi ? 'd' : '.3f', title: 'Position' },
            ...groupTooltipFields,
            ...(hasConfidence ? [{ field: 'confidence', type: 'quantitative', format: '.1%', title: 'Confidence' }] : []),
            ...(confidenceType === 'agreement' ? [{ field: 'agreement_text', type: 'nominal', title: 'Consensus' }] : []),
          ],
        },
      });

      // Accent circle marker along top
      layers.push({
        mark: { type: 'circle', size: 120 },
        encoding: {
          x: { field: xField, type: 'quantitative' },
          y: { value: 36 },
          color: { field: '_display_value', type: 'nominal', scale: chordColorScale },
        },
      });

      if (hasConfidence && confidenceChannel !== 'none') {
        layers.push(...buildInstantaneousConfidenceLayers({
          xField,
          chartHeight,
          isDark,
          confidenceType: confidenceType as any,
          channelMode: confidenceChannel,
          yBaseline: mainPlotHeight,
        }));
      }

      if (showLabels) {
        layers.push({
          mark: {
            type: 'text',
            align: 'center',
            baseline: 'middle',
            fill: '#ffffff',
            fontWeight: 'bold',
            fontSize: 10.5,
            font: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          },
          encoding: {
            x: { field: xField, type: 'quantitative' },
            y: { value: 36 },
            text: { field: '_display_value', type: 'nominal' },
          },
        });
      }
    } else {
      // Interval chords: rect blocks with clear outlines so patch transitions are razor sharp
      layers.push({
        mark: shouldMultiRow
          ? {
              type: 'bar',
              stroke: patchStroke,
              strokeWidth: 1.5,
              cornerRadius: 3,
            }
          : {
              type: 'rect',
              stroke: patchStroke,
              strokeWidth: 1.5,
              cornerRadius: 2,
            },
        ...(makeZoomParam().length ? { params: makeZoomParam() } : {}),
        encoding: rectEncoding,
      });

      if (activeGrouping && !isGroupDisjoint) {
        layers.push({
          transform: [{ filter: 'datum._group_id >= 0' }],
          mark: {
            type: shouldMultiRow ? 'bar' : 'rect',
            fillOpacity: 0,
            strokeWidth: 2.5,
            cornerRadius: 3,
          },
          encoding: {
            x: { field: xField, type: 'quantitative' },
            x2: { field: '_calc_end' },
            y: shouldMultiRow
              ? { field: '_chord_row', type: 'nominal', sort: uniqueChordRows, scale: { domain: uniqueChordRows } }
              : { value: 0 },
            ...(shouldMultiRow ? {} : { y2: { value: mainPlotHeight } }),
            stroke: {
              field: '_group_label',
              type: 'nominal',
              title: activeGrouping.name,
              scale: groupColorScale,
            },
          },
        });
      }

      // Overlay confidence meter along top edge for single row
      if (!shouldMultiRow && hasConfidence && confidenceChannel !== 'none') {
        layers.push(...buildIntervalConfidenceLayers({
          xField,
          endField: '_calc_end',
          durField,
          chartHeight,
          isDark,
          confidenceType: confidenceType as any,
          channelMode: confidenceChannel,
          yTop: 4,
          yBottom: mainPlotHeight,
          meterHeight: 4,
        }));
      } else if (shouldMultiRow && hasConfidence && confidenceChannel !== 'none') {
        // Multi-row confidence meter strip along top of each chord bar (unified MIDI note style)
        layers.push(
          ...buildEmbeddedConfidenceMeterLayers({
            xField,
            endField: '_calc_end',
            confX2Field: '_chord_conf_end',
            isDark,
            trackBackingFill: isDark ? 'rgba(0,0,0,0.65)' : 'rgba(0,0,0,0.25)',
            cornerRadius: 1,
            yEncoding: {
              field: '_chord_row',
              type: 'nominal',
              sort: uniqueChordRows,
              scale: { domain: uniqueChordRows },
            },
            markProps: {
              height: 3,
              yOffset: 2.5,
              stroke: isDark ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.15)',
              strokeWidth: 0.5,
            },
            activeMarkProps: {
              stroke: isDark ? '#ffffff' : '#09090b',
              strokeWidth: 0.5,
            },
          })
        );
      }

      // Chord text label layer with high-contrast halo and strict patch-boundary clipping
      if (showLabels) {
        const yTextEncoding = shouldMultiRow
          ? { field: '_chord_row', type: 'nominal', sort: uniqueChordRows, scale: { domain: uniqueChordRows } }
          : { value: mainPlotHeight / 2 + 10 };

        layers.push(
          ...buildIntervalCenteredLabelLayers({
            xField,
            endField: '_calc_end',
            fallbackHalfDur: 0,
            minDuration: 0.2,
            minPixelWidth: 10,
            paddingPx: 4,
            yEncoding: yTextEncoding,
            textField: '_display_value',
            font: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: 11,
            withHalo: true,
          })
        );
      }
    }

    // Cursor
    const cursor = makeCursorLayer(xField);
    if (cursor) layers.push(cursor);

    const chordTitle = { text: `BOPP Chords: ${annotation.media_id}`, color: textColor };
    const overviewLayers = isInstantaneous
      ? [
          {
            mark: { type: 'rule', strokeWidth: 2.5 },
            encoding: {
              x: { field: xField, type: 'quantitative' },
              y: { value: 6 },
              y2: { value: 50 },
              color: { field: '_display_value', type: 'nominal', scale: chordColorScale, legend: null },
            },
          },
        ]
      : [
          {
            mark: shouldMultiRow
              ? { type: 'bar', opacity: 0.7, cornerRadius: 2, stroke: patchStroke, strokeWidth: 1 }
              : { type: 'rect', opacity: 0.7, cornerRadius: 2, stroke: patchStroke, strokeWidth: 1 },
            encoding: {
              x: { field: xField, type: 'quantitative' },
              x2: { field: '_calc_end' },
              y: shouldMultiRow ? { field: '_chord_row', type: 'nominal', sort: uniqueChordRows, scale: { domain: uniqueChordRows }, axis: null } : { value: 2 },
              ...(shouldMultiRow ? {} : { y2: { value: 52 } }),
              color: { field: '_display_value', type: 'nominal', legend: null, scale: chordColorScale },
            },
          },
        ];

    return composeTimelineSpecWithOverview({
      data: chordDataWithLanes,
      transforms,
      detailLayers: layers,
      overviewLayers,
      xField,
      xTitle,
      minXVal: minX,
      maxXVal: maxX,
      plotTitle: chordTitle,
      detailPlotHeight: mainPlotHeight,
    });
  }

  // =========================================================================
  // 1.5. KEY_MODE (Key & Mode Modulations)
  // Supports standard keys (C:maj, A:min) and modal tonalities (dorian, phrygian, etc.)
  // When disjoint in time: renders as a single row on the vertical axis!
  // When grouping.disjoint is true: renders 1 row per group ID!
  // When overlapping: renders across multiple rows on the vertical axis.
  // Modes use split coloring: top/outer colored to tonic, bottom/inner colored to relative major tonic.
  // =========================================================================
  if (payloadType === 'key_mode') {
    const { isMidi, isInterval, xField: rawXField, xTitle } = resolveExtentAxis(extentType, data, {
      scoreTitle: 'Musical Time (Quarter Notes)',
    });
    const xField = rawXField === '__index' ? 'time' : rawXField;
    const durField = 'duration';

    if (isInterval) {
      transforms.push({
        calculate: `datum.${xField} + (datum.duration != null && datum.duration > 0 ? datum.duration : 1)`,
        as: '_calc_end',
      });
    }

    const isGroupDisjoint = isInterval && Boolean(activeGrouping && activeGrouping.disjoint);
    const useSingleRow = Boolean(isInterval && !isGroupDisjoint && extentTopology.disjoint);

    const isPitchScheme = colorScheme === 'mir_eval_pitch' || colorScheme === 'pitch';
    const mode = isPitchScheme ? 'pitch' : 'fifths';

    // Enrich records with tonic and relative-major split colors and proper unicode accidentals
    const enrichedData = data.map((d, idx) => {
      const rawVal = String(d.value ?? '');
      const parsed = parseKeyMode(rawVal);
      const split = getSplitKeyColors(rawVal, mode);
      const rowKey = parsed ? `${parsed.root}:${parsed.isMinor ? 'min' : 'maj'}` : toUnicodeAccidentals(rawVal);
      const displayVal = toUnicodeAccidentals(rawVal);
      return {
        ...d,
        __key_idx: idx,
        _parsed_root: parsed?.root ?? 'C',
        _row_key: rowKey,
        _display_value: displayVal,
        _is_mode: parsed?.isMode ?? false,
        _mode_name: parsed?.mode ?? 'maj',
        _rel_maj_key: parsed?.relativeMajorKey ?? 'C:maj',
        _color_tonic: split.tonicColor,
        _color_rel: split.relativeMajorColor,
        _is_split: split.isSplit,
      };
    });

    const uniqueKeysInPiece = Array.from(new Set(enrichedData.map(d => String(d.value ?? '')))).filter(Boolean);
    const orderedKeysInPiece = [...uniqueKeysInPiece].sort((a, b) => {
      const pa = parseKeyMode(a);
      const pb = parseKeyMode(b);
      const semA = pa ? pa.semitone : -1;
      const semB = pb ? pb.semitone : -1;
      if (semA === -1 && semB === -1) return a.localeCompare(b);
      if (semA === -1) return 1;
      if (semB === -1) return -1;
      if (semA !== semB) {
        // Chromatic pitch height: higher semitone at top (domain[0]), C at bottom
        return semB - semA;
      }
      const minA = pa?.isMinor ? 1 : 0;
      const minB = pb?.isMinor ? 1 : 0;
      if (minA !== minB) return minA - minB;
      return a.localeCompare(b);
    });
    // In multi-row mode, scale domain ONLY to keys in the piece (or group labels if grouping.disjoint)
    const keyDomain = isGroupDisjoint
      ? activeGrouping!.orderedGroupLabels
      : orderedKeysInPiece.length > 0
      ? orderedKeysInPiece
      : ALL_24_KEYS_TOP_TO_BOTTOM;

    const singleRowAxisTitle = 'Harmonic Key / Mode';
    if (useSingleRow) {
      transforms.push({
        calculate: `'${singleRowAxisTitle}'`,
        as: '_single_row',
      });
    }

    const yField = isGroupDisjoint ? '_group_label' : useSingleRow ? '_single_row' : 'value';
    const yType = 'nominal';
    const yTitle = isGroupDisjoint ? activeGrouping!.name : useSingleRow ? singleRowAxisTitle : 'Tonic Pitch';

    const layers: Record<string, unknown>[] = [];

    if (!isInterval) {
      // Instantaneous ticks
      layers.push({
        mark: {
          type: 'tick',
          stroke: isDark ? '#ffffff' : '#0f172a',
          strokeWidth: 2,
          size: 24,
        },
        ...(makeZoomParam().length ? { params: makeZoomParam() } : {}),
        encoding: {
          x: {
            field: xField,
            type: 'quantitative',
            title: xTitle,
            scale: { domain: [minX, maxX] },
          },
          y: {
            field: yField,
            type: yType,
            title: yTitle,
            sort: keyDomain,
            scale: { domain: keyDomain },
            axis: {
              labelFontWeight: 'bold',
              labelFontSize: 11,
              titlePadding: 14,
              labelPadding: 8,
              minExtent: 70,
            },
          },
          color: {
            field: '_color_tonic',
            type: 'nominal',
            scale: null,
          },
          opacity: hasConfidence && confidenceChannel === 'opacity'
            ? { field: 'confidence', type: 'quantitative', scale: { domain: [0, 1], range: [0.35, 1.0] } }
            : { value: 1.0 },
          tooltip: [
            { field: '_display_value', type: 'nominal', title: 'Key/Mode' },
            { field: '_rel_maj_key', type: 'nominal', title: 'Relative Major' },
            { field: xField, type: 'quantitative', format: isMidi ? 'd' : '.3f', title: 'Start' },
            ...groupTooltipFields,
            ...(hasConfidence ? [{ field: 'confidence', type: 'quantitative', format: '.1%', title: 'Confidence' }] : []),
          ],
        },
      });
    } else {
      // Composable 80% Tonic / 20% Relative Major modal split interval patches (for single-row disjoint or multi-row overlapping)
      const containerYEncoding = useSingleRow
        ? {
            field: yField,
            type: yType,
            title: yTitle,
            axis: {
              labels: false,
              ticks: false,
              titlePadding: 14,
              minExtent: 80,
            },
          }
        : {
            field: yField,
            type: 'nominal',
            title: yTitle,
            sort: keyDomain,
            scale: { domain: keyDomain },
            axis: {
              labelFontWeight: 'bold',
              labelFontSize: 11,
              titlePadding: 14,
              labelPadding: 8,
              minExtent: 70,
            },
          };

      const patchYEncoding = useSingleRow
        ? { field: yField, type: yType }
        : { field: yField, type: 'nominal', sort: keyDomain, scale: { domain: keyDomain } };

      layers.push(
        ...buildModalSplitIntervalLayers({
          trackHeight: useSingleRow ? 44 : 26,
          cornerRadius: useSingleRow ? 4 : 3,
          xField,
          xTitle,
          minX,
          maxX,
          durField,
          isMidi: Boolean(isMidi),
          isDark,
          hasConfidence,
          confidenceChannel,
          zoomParams: makeZoomParam(),
          containerYEncoding,
          patchYEncoding,
          includeRowKeyTooltip: !useSingleRow,
          includeSingleRowPctBadge: useSingleRow,
        })
      );
    }

    // Text labels inside patches with high-contrast halo and strict patch-boundary clipping
    if (showLabels && isInterval) {
      layers.push(
        ...buildIntervalCenteredLabelLayers({
          xField,
          endField: '_calc_end',
          fallbackHalfDur: 0.5,
          minPixelWidth: 10,
          paddingPx: 4,
          yEncoding: useSingleRow
            ? { field: yField, type: yType }
            : { field: yField, type: 'nominal', scale: { domain: keyDomain } },
          fgYEncoding: useSingleRow
            ? { field: yField, type: yType }
            : { field: yField, type: 'nominal', sort: keyDomain, scale: { domain: keyDomain } },
          textField: '_display_value',
          font: 'system-ui, -apple-system, sans-serif',
          fontSize: 11,
          withHalo: true,
        })
      );
    }

    const cursor = makeCursorLayer(xField);
    if (cursor) layers.push(cursor);

    const computedHeight = useSingleRow ? Math.max(160, Math.min(220, chartHeight ?? 180)) : Math.max(320, chartHeight ?? 420);

    const keyTitle = {
      text: `BOPP Key & Mode: ${annotation.media_id}`,
      subtitle: useSingleRow
        ? 'Disjoint Interval Track (1 Row) · Modal Split Colors: Top = Tonic, Bottom = Relative Major Tonic'
        : isGroupDisjoint
        ? `Grouped Key Tracks (${activeGrouping!.name}) · Modal Split Patches`
        : 'Overlapping Multi-Row Key Tracks · Modal Split Patches',
      color: textColor,
      subtitleColor: axisColor,
    };

    const overviewLayers = [
      {
        mark: { type: 'rect', opacity: 0.75, cornerRadius: 2 },
        encoding: {
          x: { field: xField, type: 'quantitative' },
          x2: { field: '_calc_end' },
          y: { value: 2 },
          y2: { value: 50 },
          color: { field: '_color_tonic', type: 'nominal', scale: null },
        },
      },
    ];

    return composeTimelineSpecWithOverview({
      data: enrichedData,
      transforms,
      detailLayers: layers,
      overviewLayers,
      xField,
      xTitle,
      minXVal: minX,
      maxXVal: maxX,
      plotTitle: keyTitle,
      detailPlotHeight: computedHeight,
    });
  }


  // =========================================================================
  // 3. NOTE & NOTE_MIDI (Piano Roll)
  // Unit height note bars centered on the MIDI pitch number with opaque boxes!
  // Axis is strictly NUMERICAL (quantitative), never categorical, reflecting true
  // semitone spacing from note names to MIDI numbers (and thus to log frequency).
  // Colors matched to mir_eval palette by pitch class (C=0 .. B=11).
  // Supports dimming unvoiced frequencies using the voiced flag vector.
  // =========================================================================
  if (payloadType === 'note_midi' || payloadType === 'note') {
    const { isMidi, isScore, xField: rawXField, xTitle } = resolveExtentAxis(extentType, data, {
      scoreTitle: 'Musical Quarter Notes',
    });
    const xField = rawXField === '__index' ? 'time' : rawXField;
    
    const isPitchScheme = colorScheme === 'mir_eval_pitch' || colorScheme === 'pitch';
    // mir_eval exact pitch class colors: 12 elements for semitones 0 (C) through 11 (B)
    const pitchClassColors = isPitchScheme ? MIR_EVAL_COLORMAPS.pitch : MIR_EVAL_COLORMAPS.fifths;

    // Normalize each record so that datum.value is strictly a numerical MIDI note number
    // Even if the input provided string note names ("C3", "D3", "E3") or frequencies in Hz
    const enrichedNoteData = data.map(d => {
      let numericMidi = typeof d.value === 'number' ? d.value : null;
      let hzVal = typeof d.hz === 'number' ? d.hz : null;
      let noteName = d.note_name ? String(d.note_name) : null;

      // If string note name provided (e.g. "C3", "D3", "E3", "C♯4", "E♭3")
      if (numericMidi === null && typeof d.value === 'string') {
        numericMidi = noteNameToMidi(d.value);
        if (numericMidi !== null && !noteName) {
          noteName = d.value.trim();
        }
      }
      // If frequency in Hz provided
      if (numericMidi === null && hzVal !== null && hzVal > 0) {
        numericMidi = hzToMidi(hzVal);
      }
      if (numericMidi !== null && !noteName) {
        noteName = midiToNoteName(numericMidi);
      }
      if (numericMidi !== null && hzVal === null) {
        hzVal = midiToHz(numericMidi);
      }

      const finalMidi = numericMidi ?? (typeof d.value === 'number' ? d.value : 60);
      const roundedPc = ((Math.round(finalMidi) % 12) + 12) % 12;

      return {
        ...d,
        value: finalMidi,
        midi_pitch: Math.round(finalMidi * 100) / 100,
        hz: hzVal ? Math.round(hzVal * 10) / 10 : null,
        note_name: noteName ?? midiToNoteName(finalMidi),
        pitch_class: roundedPc,
        pitch_class_name: ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][roundedPc],
      };
    });

    const hasVoiced = enrichedNoteData.some(d => d.voiced !== undefined);

    // Internal transforms for unit-height centered notes:
    // Centered on datum.value: spans [datum.value - 0.5, datum.value + 0.5], unit height = 1.0 semitone!
    transforms.push(
      { calculate: 'datum.value - 0.5', as: 'y_min' },
      { calculate: 'datum.value + 0.5', as: 'y_max' },
      { calculate: `datum.${xField} + (datum.duration != null && datum.duration > 0 ? datum.duration : 0.25)`, as: '_calc_end' },
      { calculate: '((floor(datum.value) % 12) + 12) % 12', as: 'pitch_class' },
      { calculate: "['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][((floor(datum.value) % 12) + 12) % 12]", as: 'pitch_class_name' }
    );

    const pitchValues = enrichedNoteData.map(d => Number(d.value)).filter(v => !isNaN(v));
    const minPitch = arrayMin(pitchValues, 48);
    const maxPitch = arrayMax(pitchValues, 84);
    const minInt = Math.floor(minPitch);
    const maxInt = Math.ceil(maxPitch);
    const span = maxInt - minInt;
    const uniquePitches = Array.from(new Set(pitchValues.map(p => Math.round(p)))).sort((a, b) => a - b);

    // Build numerical axis tick positions reflecting true musical semitone distances:
    // C3 (48), D3 (50), E3 (52) are NOT equidistant: distance(C3, D3) = 2, distance(D3, E3) = 2, distance(E3, F3) = 1!
    const tickSet = new Set<number>();
    if (span <= 28) {
      // Small range: show every semitone integer
      for (let m = minInt; m <= maxInt; m++) {
        tickSet.add(m);
      }
    } else if (span <= 52) {
      // Medium range: show all natural notes (white keys) plus active notes in piece
      for (let m = minInt; m <= maxInt; m++) {
        const pc = ((m % 12) + 12) % 12;
        if ([0, 2, 4, 5, 7, 9, 11].includes(pc)) {
          tickSet.add(m);
        }
      }
    } else {
      // Wide range: show all octave C notes plus active notes in piece
      for (let m = minInt; m <= maxInt; m++) {
        const pc = ((m % 12) + 12) % 12;
        if (pc === 0 || pc === 7) {
          tickSet.add(m);
        }
      }
    }
    // Always include any note pitches present in the piece so their categorical tick labels align exactly
    for (const p of uniquePitches) {
      tickSet.add(p);
    }
    const tickValues = Array.from(tickSet).sort((a, b) => a - b);

    const layers: Record<string, unknown>[] = [
      {
        mark: {
          type: 'rect',
          cornerRadius: 2,
          opacity: 1,
          fillOpacity: 1,
          stroke: isDark ? '#ffffff' : '#0f172a',
          strokeWidth: 0.8,
        },
        ...(makeZoomParam().length ? { params: makeZoomParam() } : {}),
        encoding: {
          x: { field: xField, type: 'quantitative', title: xTitle, scale: { domain: [minX, maxX] } },
          x2: { field: '_calc_end' },
          y: {
            field: 'y_min',
            type: 'quantitative',
            title: 'Pitch / Note',
            scale: {
              domain: [minPitch - 1.5, maxPitch + 1.5],
              zero: false,
              padding: 4,
            },
            axis: {
              tickMinStep: 1,
              values: tickValues,
              labelExpr: "['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][((round(datum.value) % 12) + 12) % 12] + (floor(round(datum.value) / 12) - 1)",
              labelFontWeight: 'bold',
              labelFontSize: 10,
              titlePadding: 14,
              labelPadding: 8,
              minExtent: 65,
            },
          },
          y2: { field: 'y_max' },
          color: {
            field: 'pitch_class',
            type: 'nominal',
            scale: {
              domain: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
              range: pitchClassColors,
            },
            legend: {
              title: 'Pitch Class',
              labelExpr: "['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][datum.value]",
              orient: 'right',
            },
          },
          opacity: hasVoiced
            ? {
                condition: {
                  test: 'datum.voiced === false',
                  value: 0.25,
                },
                value: 0.95,
              }
            : hasConfidence && confidenceChannel === 'opacity'
            ? { field: 'confidence', type: 'quantitative', scale: { domain: [0, 1], range: [0.35, 1.0] } }
            : { value: 1.0 },
          tooltip: [
            { field: 'note_name', type: 'nominal', title: 'Note' },
            { field: 'pitch_class_name', type: 'nominal', title: 'Pitch Class' },
            { field: 'value', type: 'quantitative', format: '.1f', title: 'MIDI Pitch' },
            ...(enrichedNoteData.some(d => d.hz != null)
              ? [{ field: 'hz', type: 'quantitative', format: '.1f', title: 'Frequency (Hz)' }]
              : []),
            ...(hasVoiced ? [{ field: 'voiced', type: 'nominal', title: 'Voiced' }] : []),
            { field: xField, type: 'quantitative', format: isScore ? '.2f' : isMidi ? 'd' : '.2f', title: 'Start' },
            { field: 'duration', type: 'quantitative', format: isScore ? '.2f' : isMidi ? 'd' : '.2f', title: 'Duration' },
            ...groupTooltipFields,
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
          cornerRadius: 2,
          fillOpacity: 0,
          strokeWidth: 2.5,
        },
        encoding: {
          x: { field: xField, type: 'quantitative' },
          x2: { field: '_calc_end' },
          y: { field: 'y_min', type: 'quantitative' },
          y2: { field: 'y_max' },
          stroke: {
            field: '_group_label',
            type: 'nominal',
            title: activeGrouping.name,
            scale: groupColorScale,
          },
        },
      });
    }

    // Overlay confidence meter along the top edge of each piano note
    if (hasConfidence && confidenceChannel === 'meter') {
      layers.push(
        ...buildEmbeddedConfidenceMeterLayers({
          xField,
          endField: '_calc_end',
          confX2Field: '_note_conf_end',
          isDark,
          trackBackingFill: isDark ? 'rgba(0,0,0,0.65)' : 'rgba(0,0,0,0.25)',
          cornerRadius: 1,
          extraTransforms: [{ calculate: 'datum.value + 0.3', as: '_note_meter_y1' }],
          yEncoding: { field: '_note_meter_y1', type: 'quantitative' },
          y2Encoding: { field: 'y_max' },
        })
      );
    }

    if (showLabels) {
      layers.push(
        ...buildIntervalCenteredLabelLayers({
          xField,
          endField: '_calc_end',
          fallbackHalfDur: 0.125,
          minDuration: 0.15,
          minPixelWidth: 8,
          paddingPx: 2,
          yEncoding: { field: 'value', type: 'quantitative' },
          textField: 'note_name',
          fontSize: 9,
          textColor: '#000000',
          withHalo: false,
        })
      );
    }

    const cursor = makeCursorLayer(xField);
    if (cursor) layers.push(cursor);
    const pianoTitle = {
      text: payloadType === 'note'
        ? `BOPP Scientific Pitch Notation Piano Roll: ${annotation.media_id}`
        : `BOPP MIDI Piano Roll: ${annotation.media_id}`,
      subtitle: 'Numerical Pitch Axis (Semitone Spacing / Log Frequency)',
      color: textColor,
      subtitleColor: axisColor,
    };

    const overviewLayers = [
      {
        mark: { type: 'rect', opacity: 0.75, cornerRadius: 1 },
        encoding: {
          x: { field: xField, type: 'quantitative' },
          x2: { field: '_calc_end' },
          y: {
            field: 'y_min',
            type: 'quantitative',
            scale: { domain: [minPitch - 1.5, maxPitch + 1.5], zero: false },
            axis: null,
          },
          y2: { field: 'y_max' },
          color: {
            field: 'pitch_class',
            type: 'nominal',
            scale: { domain: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], range: pitchClassColors },
            legend: null,
          },
        },
      },
    ];

    return composeTimelineSpecWithOverview({
      data: enrichedNoteData,
      transforms,
      detailLayers: layers,
      overviewLayers,
      xField,
      xTitle,
      minXVal: minX,
      maxXVal: maxX,
      plotTitle: pianoTitle,
      detailPlotHeight: chartHeight + 20,
    });
  }


  // =========================================================================
  // 7. TIME / TIME_UNIFORM / TIME_INTERVAL + FREQUENCY_HZ (Frequency in Hz)
  // =========================================================================
  if (
    (extentType === 'time' || extentType === 'time_uniform' || extentType === 'time_interval') &&
    payloadType === 'frequency_hz'
  ) {
    const isInterval = extentType === 'time_interval';
    const canConnectLine = !isInterval && (extentTopology.disjoint || Boolean(activeGrouping && activeGrouping.disjoint));
    const layers: Record<string, unknown>[] = [];
    const freqValues = data.map(d => Number(d.hz ?? d.frequency ?? d.value)).filter(f => !isNaN(f) && f > 0);
    const minFreq = arrayMin(freqValues, 100);
    const maxFreq = arrayMax(freqValues, 1000);
    const freqPad = Math.max(15, (maxFreq - minFreq) * 0.1);
    const isDenseF0 = data.length > DENSE_MARK_THRESHOLD;

    transforms.push(
      {
        calculate: 'datum.hz != null ? datum.hz : (datum.frequency != null ? datum.frequency : datum.value)',
        as: 'hz',
      },
      {
        calculate: "datum.voiced === false || datum.voicing === 0 ? false : true",
        as: 'voiced',
      }
    );

    if (isInterval) {
      transforms.push({
        calculate: 'datum.time + (datum.duration != null ? datum.duration : 0)',
        as: '_calc_end',
      });

      if (activeGrouping) {
        // Outer colored casing for grouped frequency interval bars
        layers.push({
          transform: [{ filter: 'datum._group_id >= 0' }],
          mark: {
            type: 'rule',
            strokeWidth: 8.5,
            strokeCap: 'round',
            opacity: 0.75,
          },
          encoding: {
            x: { field: 'time', type: 'quantitative' },
            x2: { field: '_calc_end' },
            y: { field: 'hz', type: 'quantitative' },
            stroke: {
              field: '_group_label',
              type: 'nominal',
              title: activeGrouping.name,
              scale: groupColorScale,
            },
          },
        });
      }

      // Horizontal frequency tone intervals at y = hz
      layers.push(
        {
          mark: {
            type: 'rule',
            strokeWidth: 4.5,
            strokeCap: 'round',
            color: isDark ? '#38bdf8' : '#0284c7',
          },
          ...(makeZoomParam().length ? { params: makeZoomParam() } : {}),
          encoding: {
            x: { field: 'time', type: 'quantitative', title: 'Time (seconds)', scale: { domain: [minX, maxX] } },
            x2: { field: '_calc_end' },
            y: {
              field: 'hz',
              type: 'quantitative',
              title: 'Frequency (Hz)',
              scale: { domain: [Math.max(20, minFreq - freqPad), maxFreq + freqPad], zero: false },
            },
            tooltip: [
              { field: 'hz', type: 'quantitative', format: '.2f', title: 'Frequency (Hz)' },
              ...groupTooltipFields,
              { field: 'time', type: 'quantitative', format: '.2f', title: 'Start (s)' },
              { field: 'duration', type: 'quantitative', format: '.2f', title: 'Duration (s)' },
              { field: 'voiced', type: 'nominal', title: 'Voiced' },
              ...(hasConfidence ? [{ field: 'confidence', type: 'quantitative', format: '.1%', title: 'Confidence' }] : []),
            ],
          },
        },
        // Frequency start indicator
        {
          mark: { type: 'circle', size: 65, color: isDark ? '#38bdf8' : '#0284c7' },
          encoding: {
            x: { field: 'time', type: 'quantitative' },
            y: { field: 'hz', type: 'quantitative' },
          },
        },
        // Frequency in Hz text badge
        {
          transform: [
            { calculate: "datum.hz + ' Hz'", as: '_hz_label' },
          ],
          mark: {
            type: 'text',
            align: 'left',
            dx: 8,
            dy: -8,
            fontSize: 10.5,
            fontWeight: 'bold',
            fill: textFill,
            font: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          },
          encoding: {
            x: { field: 'time', type: 'quantitative' },
            y: { field: 'hz', type: 'quantitative' },
            text: { field: '_hz_label', type: 'nominal' },
          },
        }
      );
    } else {
      // Continuous / dynamic grid frequency sweep or point track
      // If likelihood confidence is present, add shaded activation likelihood baseline ribbon
      if (hasConfidence && confidenceType === 'likelihood' && confidenceChannel !== 'none') {
        layers.push({
          transform: [
            { filter: 'datum.confidence != null' },
            { calculate: `${minFreq - freqPad}`, as: '_base_freq' },
            { calculate: `${minFreq - freqPad} + (${maxFreq - minFreq + 2 * freqPad}) * 0.18 * datum.confidence`, as: '_conf_freq_top' },
          ],
          mark: {
            type: 'area',
            opacity: isDark ? 0.32 : 0.22,
            color: isDark ? '#38bdf8' : '#0284c7',
          },
          encoding: {
            x: { field: 'time', type: 'quantitative', title: 'Time (seconds)', scale: { domain: [minX, maxX] } },
            y: { field: '_base_freq', type: 'quantitative', scale: { domain: [Math.max(20, minFreq - freqPad), maxFreq + freqPad], zero: false } },
            y2: { field: '_conf_freq_top', type: 'quantitative' },
          },
        });
      }

      // If variance confidence is present, add shaded 95% Confidence Interval error ribbon (±1.96σ)
      if (hasConfidence && confidenceType === 'variance' && confidenceChannel !== 'none') {
        layers.push({
          transform: [
            { filter: 'datum.value_ci_lower != null && datum.value_ci_upper != null' },
          ],
          mark: {
            type: 'area',
            opacity: isDark ? 0.25 : 0.18,
            color: isDark ? '#38bdf8' : '#0284c7',
          },
          encoding: {
            x: { field: 'time', type: 'quantitative', title: 'Time (seconds)', scale: { domain: [minX, maxX] } },
            y: { field: 'value_ci_lower', type: 'quantitative', title: 'Frequency (Hz)', scale: { zero: false } },
            y2: { field: 'value_ci_upper' },
          },
        });

        if (!isDenseF0) {
          layers.push(...buildVarianceErrorBarLayers({
            xField: 'time',
            yField: 'hz',
            lowerField: 'value_ci_lower',
            upperField: 'value_ci_upper',
            isDark,
            capWidth: 8,
            whiskerColor: isDark ? '#7dd3fc' : '#0284c7',
          }));
        }
      }

      const f0Tooltip = [
        { field: 'time', type: 'quantitative', format: '.3f', title: 'Time (s)' },
        { field: 'hz', type: 'quantitative', format: '.2f', title: 'Frequency (Hz)' },
        { field: 'voiced', type: 'nominal', title: 'Voiced' },
        ...groupTooltipFields,
        ...(hasConfidence && confidenceType === 'likelihood' ? [
          { field: 'confidence', type: 'quantitative', format: '.1%', title: 'Model Likelihood' },
        ] : []),
        ...(hasConfidence && confidenceType === 'variance' ? [
          { field: 'confidence_variance', type: 'quantitative', format: '.2f', title: 'Variance (σ²)' },
          { field: 'confidence_std', type: 'quantitative', format: '.2f', title: 'Std Dev (σ Hz)' },
        ] : []),
      ];

      if (canConnectLine) {
        if (activeGrouping) {
          // Colored outer line casing per group ID underneath the inner trajectory line!
          layers.push({
            transform: [{ filter: "datum._group_id >= 0 && datum.voiced !== false && datum.voiced !== 'false'" }],
            mark: {
              type: 'line',
              strokeWidth: 6.5,
              strokeCap: 'round',
              strokeJoin: 'round',
              opacity: 0.72,
              interpolate: isDenseF0 ? 'linear' : 'monotone',
            },
            encoding: {
              x: { field: 'time', type: 'quantitative', scale: { domain: [minX, maxX] } },
              y: { field: 'hz', type: 'quantitative', scale: { domain: [Math.max(20, minFreq - freqPad), maxFreq + freqPad], zero: false } },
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

        // Trajectory guide line in Hz
        layers.push({
          mark: {
            type: 'line',
            strokeWidth: isDenseF0 ? 1.8 : 2.2,
            stroke: isDark ? '#38bdf8' : '#0284c7',
            interpolate: isDenseF0 ? 'linear' : 'monotone',
          },
          ...(isDenseF0 && makeZoomParam().length ? { params: makeZoomParam() } : {}),
          encoding: {
            x: { field: 'time', type: 'quantitative', title: 'Time (seconds)', scale: { domain: [minX, maxX] } },
            y: { field: 'hz', type: 'quantitative', title: 'Frequency (Hz)', scale: { domain: [Math.max(20, minFreq - freqPad), maxFreq + freqPad], zero: false } },
            ...(activeGrouping ? { detail: { field: '_group_id', type: 'nominal' } } : {}),
            ...(isDenseF0 ? { tooltip: f0Tooltip } : {}),
          },
        });
      }

      // Sample points colored by voiced state (skipped for dense connected trajectories to keep canvas responsive)
      if (!isDenseF0 || !canConnectLine) {
        layers.push({
          mark: { type: 'point', filled: true },
          ...(makeZoomParam().length ? { params: makeZoomParam() } : {}),
          encoding: {
            x: { field: 'time', type: 'quantitative', title: 'Time (seconds)', scale: { domain: [minX, maxX] } },
            y: {
              field: 'hz',
              type: 'quantitative',
              title: 'Frequency (Hz)',
              scale: { domain: [Math.max(20, minFreq - freqPad), maxFreq + freqPad], zero: false },
            },
            color: {
              field: 'voiced',
              type: 'nominal',
              scale: { domain: [true, false], range: [isDark ? '#38bdf8' : '#0284c7', isDark ? '#64748b' : '#94a3b8'] },
              legend: {
                title: 'Voicing',
                labelExpr: "datum.value === true || datum.value === 'true' ? 'Voiced' : 'Unvoiced'",
              },
            },
            ...(activeGrouping
              ? {
                  stroke: {
                    condition: {
                      test: 'datum._group_id >= 0',
                      field: '_group_label',
                      type: 'nominal',
                      title: activeGrouping.name,
                      scale: groupColorScale,
                    },
                    value: 'transparent',
                  },
                  strokeWidth: {
                    condition: { test: 'datum._group_id >= 0', value: 2.2 },
                    value: 0,
                  },
                }
              : {}),
            opacity: {
              condition: { test: "datum.voiced === false || datum.voiced === 'false'", value: 0.35 },
              ...(hasConfidence && confidenceType === 'likelihood'
                ? { field: 'confidence', type: 'quantitative', scale: { domain: [0, 1], range: [0.35, 1.0] }, title: 'Likelihood' }
                : { value: 1.0 }),
            },
            size: hasConfidence && confidenceType === 'likelihood'
              ? { field: 'confidence', type: 'quantitative', scale: { domain: [0, 1], range: [35, 90] }, legend: null }
              : { value: 65 },
            tooltip: f0Tooltip,
          },
        });
      }
    }

    const cursor = makeCursorLayer('time');
    if (cursor) layers.push(cursor);

    const contourTitle = {
      text: isInterval
        ? `BOPP Frequency Tone Segments (Hz): ${annotation.media_id}`
        : canConnectLine
        ? `BOPP Frequency Trajectory (Hz): ${annotation.media_id}`
        : `BOPP Multipitch Scatter (Hz): ${annotation.media_id}`,
      color: textColor,
    };

    const overviewLayers = [
      {
        mark: {
          type: isInterval ? 'rect' : canConnectLine ? 'line' : 'point',
          strokeWidth: 2,
          stroke: isDark ? '#38bdf8' : '#0284c7',
          fill: isInterval || !canConnectLine ? (isDark ? '#38bdf8' : '#0284c7') : null,
          opacity: isInterval ? 0.7 : 1,
        },
        encoding: {
          x: { field: 'time', type: 'quantitative' },
          ...(isInterval ? { x2: { field: '_calc_end' } } : {}),
          ...(canConnectLine && activeGrouping ? { detail: { field: '_group_id', type: 'nominal' } } : {}),
          y: {
            field: 'hz',
            type: 'quantitative',
            scale: { domain: [Math.max(20, minFreq - freqPad), maxFreq + freqPad], zero: false },
            axis: null,
          },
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
      plotTitle: contourTitle,
      detailPlotHeight: chartHeight - 74,
    });
  }


  return null;
}
