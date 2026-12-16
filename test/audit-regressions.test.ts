/**
 * Regression test suite covering BOPP 0.1.0 schema alignment, Vega-Lite warning-free
 * compilation across all 55 sample datasets, extent precedence, color classification,
 * CSV export, media compatibility, and HTML escaping.
 */
import test from 'node:test';
import assert from 'node:assert';
import * as vl from 'vega-lite';
import { SAMPLE_DATASETS } from '../src/data/sampleDatasets';
import {
  buildBoppVegaLiteSpec,
  downsampleTimelineRecords,
  LOD_DETAIL_DATASET,
  LOD_OVERVIEW_DATASET,
  MAX_DETAIL_POINTS,
  MAX_OVERVIEW_POINTS,
} from '../src/utils/vegaLiteBuilder';
import { annotationToTabular, exportToBoppCsv } from '../src/utils/boppParser';
import { validateBoppAnnotation } from '../src/utils/schemaValidator';
import { classifyChordQuality, parseKeyMode } from '../src/utils/mirEvalColors';
import { checkMediaCompatibility, generateDemoAudioWav } from '../src/utils/mediaLinker';
import { isSonifiablePayload } from '../src/utils/audioSynthesizer';
import { escapeHtml } from '../src/extension/boppDocumentView';
import { BoppAnnotation } from '../src/types/bopp';

test('Audit Regression Suite', async (t) => {
  await t.test('1. All 55 sample datasets & groupings compile with zero Vega-Lite warnings', () => {
    const warnings: string[] = [];

    for (const ds of SAMPLE_DATASETS) {
      const groupingIndices: (number | null)[] = [null];
      if (Array.isArray(ds.data.groupings)) {
        ds.data.groupings.forEach((_, idx) => groupingIndices.push(idx));
      }

      for (const gIdx of groupingIndices) {
        const records = annotationToTabular(ds.data, gIdx);
        const spec = buildBoppVegaLiteSpec(ds.data, records, {
          theme: 'dark',
          activeGroupingIndex: gIdx,
        });

        const logger = {
          level: () => 2,
          warn: (...args: unknown[]) => warnings.push(`${ds.id} [group=${gIdx}]: ${args.join(' ')}`),
          error: (...args: unknown[]) => warnings.push(`ERROR ${ds.id} [group=${gIdx}]: ${args.join(' ')}`),
          info: () => {},
          debug: () => {},
        };

        vl.compile(spec as any, { logger: logger as any });
      }
    }

    assert.deepStrictEqual(warnings, [], `Unexpected Vega-Lite warnings:\n${warnings.join('\n')}`);
  });

  await t.test('2. Spatial/2D/text extent precedence overrides 1D-temporal payload handlers', () => {
    const pixelNote: BoppAnnotation = {
      id: '00000000-0000-5000-8000-000000000010',
      bopp_version: '1.0',
      media_id: 'sheet-page',
      extent: {
        extent_type: 'pixel_box',
        x: [100],
        y: [200],
        width: [40],
        height: [25],
        max_x: 1000,
        max_y: 1400,
        disjoint: false,
        exhaustive: false,
      },
      payload: { payload_type: 'note', value: ['C4'] },
    };
    const pixelSpec = buildBoppVegaLiteSpec(pixelNote, annotationToTabular(pixelNote), { theme: 'dark' });
    const pixelStr = JSON.stringify(pixelSpec);
    assert.ok(
      pixelStr.includes('"x2"') && pixelStr.includes('"y2"'),
      'pixel_box + note must render 2D pixel bounding boxes, not a 1D temporal piano roll'
    );

    const textChord: BoppAnnotation = {
      id: '00000000-0000-5000-8000-000000000011',
      bopp_version: '1.0',
      media_id: 'lyric-doc',
      extent: {
        extent_type: 'text_interval',
        offset: [0],
        length: [5],
        disjoint: false,
        exhaustive: false,
      },
      payload: { payload_type: 'chord', value: ['C:maj'] },
    };
    const textSpec = buildBoppVegaLiteSpec(textChord, annotationToTabular(textChord), { theme: 'dark' });
    assert.ok(
      JSON.stringify(textSpec).includes('Character Offset'),
      'text_interval + chord must route to textual extent renderer, not 1D temporal chord strip'
    );
  });

  await t.test('3. schemaValidator enforces BOPP 0.1.0 strict constraints', () => {
    // 3a. additionalProperties: false at root & metadata
    const withExtraProp: any = {
      id: '00000000-0000-5000-8000-000000000020',
      bopp_version: '1.0',
      media_id: 'track-1',
      bogus_root_key: 123,
      metadata: { metadata_type: 'human', annotator_id: 'alice', extra_meta: true },
      payload: { payload_type: 'tag', value: ['rock'] },
    };
    const extraRes = validateBoppAnnotation(withExtraProp);
    assert.strictEqual(extraRes.isValid, false);
    assert.ok(extraRes.issues.some((i) => i.path === 'bogus_root_key' && i.severity === 'error'));
    assert.ok(extraRes.issues.some((i) => i.path === 'metadata.extra_meta' && i.severity === 'error'));

    // 3b. key_mode rejects shorthand C:maj (must be C:major)
    const badKey: any = {
      id: '00000000-0000-5000-8000-000000000021',
      bopp_version: '1.0',
      media_id: 'track-1',
      payload: { payload_type: 'key_mode', value: ['C:maj'] },
    };
    assert.strictEqual(validateBoppAnnotation(badKey).isValid, false);

    // 3c. note_midi rejects string SPN values
    const badNoteMidi: any = {
      id: '00000000-0000-5000-8000-000000000022',
      bopp_version: '1.0',
      media_id: 'track-1',
      payload: { payload_type: 'note_midi', value: ['C4'] },
    };
    assert.strictEqual(validateBoppAnnotation(badNoteMidi).isValid, false);

    // 3d. beat allows 0 (pickup/anacrusis) and rejects -1
    const beatZero: any = {
      id: '00000000-0000-5000-8000-000000000023',
      bopp_version: '1.0',
      media_id: 'audio:track-1',
      metadata: { metadata_type: 'human', annotator_id: 'alice', tool: 'sonic-visualiser' },
      extent: { extent_type: 'time', time: [0.5], disjoint: true, exhaustive: false },
      payload: { payload_type: 'beat', value: [0] },
    };
    assert.strictEqual(validateBoppAnnotation(beatZero).isValid, true);

    const beatNeg: any = {
      ...beatZero,
      payload: { payload_type: 'beat', value: [-1] },
    };
    assert.strictEqual(validateBoppAnnotation(beatNeg).isValid, false);

    // 3e. groupings with disjoint:true on global (no extent) annotation is invalid
    const badGroup: any = {
      id: '00000000-0000-5000-8000-000000000024',
      bopp_version: '1.0',
      media_id: 'track-1',
      payload: { payload_type: 'tag', value: ['jazz'] },
      groupings: [{ name: 'G', group_ids: [0], labels: { '0': 'A' }, disjoint: true, exhaustive: false }],
    };
    assert.strictEqual(validateBoppAnnotation(badGroup).isValid, false);
  });

  await t.test('4. mirEvalColors classifies dim/hdim/maj/min chords and double accidentals accurately', () => {
    assert.strictEqual(classifyChordQuality('C:dim'), 'other');
    assert.strictEqual(classifyChordQuality('C:dim7'), 'other');
    assert.strictEqual(classifyChordQuality('C:hdim7'), 'other');
    assert.strictEqual(classifyChordQuality('C:maj'), 'maj');
    assert.strictEqual(classifyChordQuality('C:maj(9)'), 'maj');
    assert.strictEqual(classifyChordQuality('C'), 'maj');
    assert.strictEqual(classifyChordQuality('C:min'), 'min');
    assert.strictEqual(classifyChordQuality('C:min7'), 'min');
    assert.strictEqual(classifyChordQuality('C:min(9)'), 'min');
    assert.strictEqual(classifyChordQuality('N'), 'none');

    const fDoubleSharp = parseKeyMode('F##:major');
    assert.ok(fDoubleSharp);
    assert.strictEqual(fDoubleSharp.root, 'G');
    assert.strictEqual(fDoubleSharp.semitone, 7); // G
    assert.strictEqual(fDoubleSharp.mode, 'major');

    const bDoubleFlat = parseKeyMode('Bbb:minor');
    assert.ok(bDoubleFlat);
    assert.strictEqual(bDoubleFlat.root, 'A');
    assert.strictEqual(bDoubleFlat.semitone, 9); // A
    assert.strictEqual(bDoubleFlat.mode, 'minor');
  });

  await t.test('5. boppParser does not fabricate num_annotators and exports RFC 4180 CSV cleanly', () => {
    const ann: BoppAnnotation = {
      id: '00000000-0000-5000-8000-000000000030',
      bopp_version: '1.0',
      media_id: 'track-csv',
      extent: {
        extent_type: 'time_interval',
        time: [0.0],
        duration: [2.5],
        disjoint: false,
        exhaustive: false,
      },
      payload: { payload_type: 'lyrics', value: ['Hello, "world"\nLine 2'] },
      confidence: { confidence_type: 'agreement', confidence: [0.75] },
    };

    const records = annotationToTabular(ann);
    assert.strictEqual(records.length, 1);
    assert.strictEqual(records[0].num_annotators, undefined, 'Must not fabricate num_annotators=5');
    assert.strictEqual(records[0].confidence, 0.75);

    const csv = exportToBoppCsv(ann, records);
    assert.ok(csv.includes('# extent_type = "time_interval"'));
    assert.ok(csv.includes('# payload_type = "lyrics"'));
    assert.ok(csv.includes('"Hello, ""world""\nLine 2"'), 'CSV must RFC 4180 quote commas, quotes, and newlines');
    assert.ok(!csv.includes('_group_'), 'CSV must exclude internal underscore columns');
    assert.ok(!csv.includes('display_label'), 'CSV must exclude synthetic display_label column');
  });

  await t.test('6. Media compatibility, audio synthesis, and HTML escaping regressions', async () => {
    // pixel (not only pixel_box) is compatible with image media
    const pixelAnn: BoppAnnotation = {
      id: '00000000-0000-5000-8000-000000000040',
      bopp_version: '1.0',
      media_id: 'img-1',
      extent: {
        extent_type: 'pixel',
        x: [100],
        y: [120],
        max_x: 640,
        max_y: 480,
        disjoint: false,
        exhaustive: false,
      },
      payload: { payload_type: 'marker', description: 'point' },
    };
    const compat = checkMediaCompatibility('image/png', 'score.png', pixelAnn);
    assert.strictEqual(compat.compatible, true);

    // Non-temporal extents are not sonifiable
    assert.strictEqual(isSonifiablePayload('chord', 'text_interval'), false);
    assert.strictEqual(isSonifiablePayload('chord', 'none'), false);
    assert.strictEqual(isSonifiablePayload('chord', 'time_interval'), true);

    // generateDemoAudioWav honors durationSec (returns blob: URL to WAV bytes)
    const wav1Url = generateDemoAudioWav(1);
    const wav2Url = generateDemoAudioWav(2);
    try {
      assert.ok(wav1Url.startsWith('blob:'), 'Must return a blob: URL');
      const buf1 = await (await fetch(wav1Url)).arrayBuffer();
      const buf2 = await (await fetch(wav2Url)).arrayBuffer();
      assert.ok(buf2.byteLength > buf1.byteLength * 1.8, 'WAV byte length must scale with durationSec');
    } finally {
      URL.revokeObjectURL(wav1Url);
      URL.revokeObjectURL(wav2Url);
    }

    // escapeHtml neutralizes XSS vectors
    assert.strictEqual(
      escapeHtml(`<img src=x onerror="alert('xss')">&`),
      '&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt;&amp;'
    );
  });

  await t.test('7. High-density 10-minute F0 benchmark (100k frames) uses adaptive LOD and full-res viewport drill-down', () => {
    const N = 100_000;
    const values = new Array<number>(N);
    const variances = new Array<number>(N);
    for (let i = 0; i < N; i++) {
      values[i] = 220 + 120 * Math.sin(i * 0.005);
      variances[i] = 0.25;
    }
    const longF0: BoppAnnotation = {
      id: '00000000-0000-5000-8000-000000000099',
      bopp_version: '1.0',
      media_id: 'audio:ten_minute_f0_benchmark',
      metadata: { metadata_type: 'algorithm', algorithm_id: 'pyin', version: '1.0' },
      extent: {
        extent_type: 'time_uniform',
        start_time: 0,
        sampling_period: 0.006, // 600s = 10 minutes
        disjoint: true,
        exhaustive: true,
      },
      payload: { payload_type: 'frequency_hz', value: values },
      confidence: { confidence_type: 'variance', confidence: variances },
    };

    const records = annotationToTabular(longF0);
    assert.strictEqual(records.length, N);

    const t0 = performance.now();
    const spec: any = buildBoppVegaLiteSpec(longF0, records, { theme: 'dark', chartWidth: 800, chartHeight: 320 });
    const buildMs = performance.now() - t0;

    assert.ok(spec.datasets && Array.isArray(spec.datasets[LOD_DETAIL_DATASET]), 'Must emit named LOD detail dataset');
    assert.ok(spec.datasets && Array.isArray(spec.datasets[LOD_OVERVIEW_DATASET]), 'Must emit named LOD overview dataset');
    assert.ok(spec.datasets[LOD_DETAIL_DATASET].length <= MAX_DETAIL_POINTS, 'Detail dataset must stay within LOD budget');
    assert.ok(spec.datasets[LOD_OVERVIEW_DATASET].length <= MAX_OVERVIEW_POINTS, 'Overview dataset must stay within LOD budget');
    assert.ok(buildMs < 1500, `LOD spec build should be fast (took ${buildMs.toFixed(1)}ms)`);

    // Must compile with 0 Vega-Lite warnings
    const warnings: string[] = [];
    const logger = { level: () => 2, warn: (...a: unknown[]) => warnings.push(a.join(' ')), error: (...a: unknown[]) => warnings.push(a.join(' ')), info: () => {}, debug: () => {} };
    vl.compile(spec, { logger: logger as any });
    assert.deepStrictEqual(warnings, [], `Unexpected LOD Vega-Lite warnings: ${warnings.join('; ')}`);

    // Zooming into a 10-second window must return 100% raw un-decimated points (including boundary context)
    const zoomed = downsampleTimelineRecords(records, 'time', 'hz', MAX_DETAIL_POINTS, [120, 130]);
    const inWindow = zoomed.filter(r => typeof r.time === 'number' && r.time >= 120 && r.time <= 130);
    const expectedRaw = records.filter(r => typeof r.time === 'number' && r.time >= 120 && r.time <= 130);
    assert.strictEqual(inWindow.length, expectedRaw.length, 'Zoomed window fitting within budget must preserve 100% raw samples');
  });
});
