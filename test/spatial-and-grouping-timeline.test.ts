import test from 'node:test';
import assert from 'node:assert';
import * as vl from 'vega-lite';
import { parse as parseVega } from 'vega-parser';
import { View } from 'vega';
import { SAMPLE_DATASETS } from '../src/data/sampleDatasets';
import { annotationToTabular } from '../src/utils/boppParser';
import {
  buildBoppVegaLiteSpec,
  resolveVegaTimelineScaleInfo,
} from '../src/utils/vegaLiteBuilder';
import type { BoppAnnotation } from '../src/types/bopp';

test('Spatial Visualizations & Grouping Timeline Navigator Suite', async (t) => {
  await t.test('1. Spherical plots: fixed aspect ratio of 1 on polar axes', () => {
    const sphericalDs = SAMPLE_DATASETS.find(d => d.id === 'spatial_spherical_time_trajectory')!;
    assert.ok(sphericalDs, 'spatial_spherical_time_trajectory dataset must exist');

    const tabular = annotationToTabular(sphericalDs.data);
    const spec: any = buildBoppVegaLiteSpec(sphericalDs.data, tabular, {
      chartWidth: 800,
      chartHeight: 360,
      isDark: true,
      enableOverviewBrush: true,
    });

    assert.ok(spec, 'Spec must be generated');
    const compiled = vl.compile(spec);
    assert.ok(compiled.spec, 'Vega-Lite must compile spherical spec');
    assert.doesNotThrow(() => parseVega(compiled.spec), 'Vega must parse compiled spherical spec');

    // Detail view is the first element of vconcat
    const detailView = spec.vconcat ? spec.vconcat[0] : spec;
    assert.ok(detailView.hconcat, 'Spherical detail view must contain hconcat of two subplots');
    assert.strictEqual(detailView.hconcat.length, 2, 'Must have exactly 2 subplots');

    const [azPanel, elPanel] = detailView.hconcat;

    // Fixed aspect ratio of 1: width equals height on both subplots
    assert.strictEqual(typeof azPanel.width, 'number');
    assert.strictEqual(typeof azPanel.height, 'number');
    assert.strictEqual(azPanel.width, azPanel.height, 'Azimuth polar subplot must have equal width and height (aspect ratio 1)');
    assert.strictEqual(elPanel.width, elPanel.height, 'Elevation polar subplot must have equal width and height (aspect ratio 1)');

    // Polar axes scale domain must be symmetric and identical on X and Y
    const azRingLayer = azPanel.layer[0];
    const azScaleX = azRingLayer.encoding.x.scale.domain;
    const azScaleY = azRingLayer.encoding.y.scale.domain;
    assert.deepStrictEqual(azScaleX, azScaleY, 'Azimuth subplot X and Y scale domains must be identical');
    assert.strictEqual(azScaleX[0], -azScaleX[1], 'Azimuth subplot X domain must be symmetric around zero');

    const elRingLayer = elPanel.layer[0];
    const elScaleX = elRingLayer.encoding.x.scale.domain;
    const elScaleY = elRingLayer.encoding.y.scale.domain;
    assert.deepStrictEqual(elScaleX, elScaleY, 'Elevation subplot X and Y scale domains must be identical');
    assert.strictEqual(elScaleX[0], -elScaleX[1], 'Elevation subplot X domain must be symmetric around zero');
  });

  await t.test('2. Spherical plots: two polar plots (azimuth/distance and elevation/distance) with time mapped to color', () => {
    const sphericalDs = SAMPLE_DATASETS.find(d => d.id === 'spatial_spherical_time_trajectory')!;
    const tabular = annotationToTabular(sphericalDs.data);
    const spec: any = buildBoppVegaLiteSpec(sphericalDs.data, tabular, {
      chartWidth: 800,
      chartHeight: 360,
      isDark: true,
      enableOverviewBrush: true,
    });

    const [azPanel, elPanel] = spec.vconcat[0].hconcat;

    // Subplot titles
    assert.strictEqual(azPanel.title.text, 'Azimuth θ vs Distance (Plan View)');
    assert.strictEqual(elPanel.title.text, 'Elevation φ vs Distance (Elevation View)');

    // Verify mark encodings
    const azPointLayer = azPanel.layer.find((l: any) => l.mark?.type === 'circle');
    const elPointLayer = elPanel.layer.find((l: any) => l.mark?.type === 'circle');
    assert.ok(azPointLayer, 'Azimuth subplot must contain circle observations');
    assert.ok(elPointLayer, 'Elevation subplot must contain circle observations');

    // Coordinates: Azimuth uses _x_polar_az / _y_polar_az; Elevation uses _x_polar_el / _y_polar_el
    assert.strictEqual(azPointLayer.encoding.x.field, '_x_polar_az');
    assert.strictEqual(azPointLayer.encoding.y.field, '_y_polar_az');
    assert.strictEqual(elPointLayer.encoding.x.field, '_x_polar_el');
    assert.strictEqual(elPointLayer.encoding.y.field, '_y_polar_el');

    // Time mapped to color consistently across both subplots
    assert.strictEqual(azPointLayer.encoding.color.field, 'time');
    assert.strictEqual(azPointLayer.encoding.color.type, 'quantitative');
    assert.strictEqual(azPointLayer.encoding.color.scale.scheme, 'viridis');

    assert.strictEqual(elPointLayer.encoding.color.field, 'time');
    assert.strictEqual(elPointLayer.encoding.color.type, 'quantitative');
    assert.strictEqual(elPointLayer.encoding.color.scale.scheme, 'viridis');
    assert.deepStrictEqual(
      azPointLayer.encoding.color.scale.domain,
      elPointLayer.encoding.color.scale.domain,
      'Time color domain must be identical across both polar subplots'
    );

    // Timeline navigator unit present at bottom
    assert.strictEqual(spec.vconcat.length, 2, 'Spherical time must have detail hconcat + overviewUnit');
    const overview = spec.vconcat[1];
    assert.ok(overview.title.text.includes('TIMELINE NAVIGATOR'));
    assert.ok(overview.params.some((p: any) => p.name === 'brush'));
  });

  await t.test('3. Non-temporal spherical plot: same visual language without time color', () => {
    const nonTemporalSpherical: BoppAnnotation = {
      media_id: 'sensor:static_soundfield',
      bopp_version: '1.0',
      metadata: { metadata_type: 'sensor' },
      extent: {
        extent_type: 'spherical',
        disjoint: true,
        exhaustive: true,
        azimuth: [-90, -45, 0, 45, 90],
        elevation: [0, 15, 30, 45, 60],
        radius: [1.0, 1.5, 2.0, 1.5, 1.0],
      },
      payload: {
        payload_type: 'tag',
        value: ['S1', 'S2', 'S3', 'S4', 'S5'],
      },
    };

    const tabular = annotationToTabular(nonTemporalSpherical);
    const spec: any = buildBoppVegaLiteSpec(nonTemporalSpherical, tabular, {
      chartWidth: 800,
      chartHeight: 360,
      isDark: true,
    });

    assert.ok(spec.hconcat, 'Non-temporal spherical must render two subplots via hconcat without vconcat');
    assert.strictEqual(spec.hconcat.length, 2);

    const [azPanel, elPanel] = spec.hconcat;
    assert.strictEqual(azPanel.title.text, 'Azimuth θ vs Distance (Plan View)');
    assert.strictEqual(elPanel.title.text, 'Elevation φ vs Distance (Elevation View)');

    // Polar axes must have aspect ratio 1
    assert.strictEqual(azPanel.width, azPanel.height);
    assert.strictEqual(elPanel.width, elPanel.height);

    // Color encoding must NOT map to time
    const azPointLayer = azPanel.layer.find((l: any) => l.mark?.type === 'circle');
    const elPointLayer = elPanel.layer.find((l: any) => l.mark?.type === 'circle');
    assert.ok(azPointLayer.encoding.color.value, 'Non-temporal spherical must use solid accent color');
    assert.ok(elPointLayer.encoding.color.value, 'Non-temporal spherical must use solid accent color');
    assert.strictEqual(azPointLayer.encoding.color.field, undefined);
    assert.strictEqual(elPointLayer.encoding.color.field, undefined);

    const compiled = vl.compile(spec);
    assert.ok(compiled.spec, 'Non-temporal spherical spec must compile');
  });

  await t.test('4. Cartesian plots: two subplots (x/y and x/z) with time mapped to color consistently', () => {
    const cartesianDs = SAMPLE_DATASETS.find(d => d.id === 'spatial_cartesian_time_trajectory')!;
    assert.ok(cartesianDs, 'spatial_cartesian_time_trajectory dataset must exist');

    const tabular = annotationToTabular(cartesianDs.data);
    const spec: any = buildBoppVegaLiteSpec(cartesianDs.data, tabular, {
      chartWidth: 800,
      chartHeight: 360,
      isDark: true,
      enableOverviewBrush: true,
    });

    assert.ok(spec, 'Cartesian spec must be generated');
    const compiled = vl.compile(spec);
    assert.ok(compiled.spec, 'Vega-Lite must compile Cartesian spec');
    assert.doesNotThrow(() => parseVega(compiled.spec), 'Vega must parse compiled Cartesian spec');

    // Detail view is the first element of vconcat
    const [xyPanel, xzPanel] = spec.vconcat[0].hconcat;
    assert.strictEqual(xyPanel.title.text, 'Spatial Trajectory (XY Plane)');
    assert.strictEqual(xzPanel.title.text, 'Vertical Profile (XZ Plane)');

    const xyPointLayer = xyPanel.layer.find((l: any) => l.mark?.type === 'circle');
    const xzPointLayer = xzPanel.layer.find((l: any) => l.mark?.type === 'circle');
    assert.ok(xyPointLayer, 'XY subplot must contain circle observations');
    assert.ok(xzPointLayer, 'XZ subplot must contain circle observations');

    // Axis mappings: Subplot 1 is x vs y, Subplot 2 is x vs z
    assert.strictEqual(xyPointLayer.encoding.x.field, 'x');
    assert.strictEqual(xyPointLayer.encoding.y.field, 'y');
    assert.strictEqual(xzPointLayer.encoding.x.field, 'x');
    assert.strictEqual(xzPointLayer.encoding.y.field, 'z');

    // Time mapped to color consistently across both subplots
    assert.strictEqual(xyPointLayer.encoding.color.field, 'time');
    assert.strictEqual(xyPointLayer.encoding.color.type, 'quantitative');
    assert.strictEqual(xyPointLayer.encoding.color.scale.scheme, 'viridis');

    assert.strictEqual(xzPointLayer.encoding.color.field, 'time');
    assert.strictEqual(xzPointLayer.encoding.color.type, 'quantitative');
    assert.strictEqual(xzPointLayer.encoding.color.scale.scheme, 'viridis');
    assert.deepStrictEqual(
      xyPointLayer.encoding.color.scale.domain,
      xzPointLayer.encoding.color.scale.domain,
      'Time color domain must be identical across both Cartesian subplots'
    );

    // Overview timeline navigator present
    assert.strictEqual(spec.vconcat.length, 2);
    const overview = spec.vconcat[1];
    assert.ok(overview.title.text.includes('TIMELINE NAVIGATOR'));
    assert.ok(overview.params.some((p: any) => p.name === 'brush'));
  });

  await t.test('5. Non-temporal cartesian plot: two subplots (x/y and x/z) without time color', () => {
    const nonTemporalCartesian: BoppAnnotation = {
      media_id: 'room:array_geometry',
      bopp_version: '1.0',
      metadata: { metadata_type: 'human' },
      extent: {
        extent_type: 'cartesian',
        disjoint: true,
        exhaustive: true,
        x: [-1.0, -0.5, 0.0, 0.5, 1.0],
        y: [0.5, 1.0, 1.5, 1.0, 0.5],
        z: [0.2, 0.5, 0.8, 0.5, 0.2],
      },
      payload: {
        payload_type: 'tag',
        value: ['M1', 'M2', 'M3', 'M4', 'M5'],
      },
    };

    const tabular = annotationToTabular(nonTemporalCartesian);
    const spec: any = buildBoppVegaLiteSpec(nonTemporalCartesian, tabular, {
      chartWidth: 800,
      chartHeight: 360,
      isDark: true,
    });

    assert.ok(spec.hconcat, 'Non-temporal Cartesian must render two subplots via hconcat without vconcat');
    assert.strictEqual(spec.hconcat.length, 2);

    const [xyPanel, xzPanel] = spec.hconcat;
    assert.strictEqual(xyPanel.title.text, 'Spatial Trajectory (XY Plane)');
    assert.strictEqual(xzPanel.title.text, 'Vertical Profile (XZ Plane)');

    const xyPointLayer = xyPanel.layer.find((l: any) => l.mark?.type === 'circle');
    const xzPointLayer = xzPanel.layer.find((l: any) => l.mark?.type === 'circle');
    assert.ok(xyPointLayer.encoding.color.value, 'Non-temporal Cartesian must use solid accent color');
    assert.ok(xzPointLayer.encoding.color.value, 'Non-temporal Cartesian must use solid accent color');
    assert.strictEqual(xyPointLayer.encoding.color.field, undefined);
    assert.strictEqual(xzPointLayer.encoding.color.field, undefined);

    const compiled = vl.compile(spec);
    assert.ok(compiled.spec, 'Non-temporal Cartesian spec must compile');
  });

  await t.test('6. Timeline navigator is ALWAYS present when grouping selections are enabled/disabled', () => {
    const hierDs = SAMPLE_DATASETS.find(d => d.id === 'hierarchical_segmentation_salami')!;
    assert.ok(hierDs, 'hierarchical_segmentation_salami dataset must exist');

    // Case A: Grouping 0 (Hierarchy Level - disjoint: true)
    const tab0 = annotationToTabular(hierDs.data, 0);
    const specG0: any = buildBoppVegaLiteSpec(hierDs.data, tab0, {
      activeGroupingIndex: 0,
      enableOverviewBrush: true,
    });
    assert.ok(specG0.vconcat, 'G0 must have vconcat');
    assert.strictEqual(specG0.vconcat.length, 2, 'G0 must contain detail plot + overviewUnit');
    const overviewG0 = specG0.vconcat[1];
    assert.ok(overviewG0.title.text.includes('TIMELINE NAVIGATOR'), 'G0 must have timeline navigator');
    assert.ok(overviewG0.params.some((p: any) => p.name === 'brush'), 'G0 overview must have brush param');
    // Overview tracks must reflect active grouping
    assert.strictEqual(overviewG0.layer[0].encoding.y.field, '_group_label', 'G0 overview must show group rows');
    assert.strictEqual(overviewG0.layer[0].encoding.color.field, '_group_label', 'G0 overview must use group color');

    // Case B: Grouping 1 (Thematic Family - disjoint: false -> ordered vertical subplots)
    const tab1 = annotationToTabular(hierDs.data, 1);
    const specG1: any = buildBoppVegaLiteSpec(hierDs.data, tab1, {
      activeGroupingIndex: 1,
      enableOverviewBrush: true,
    });
    assert.ok(specG1.vconcat, 'G1 must have vconcat');
    // Must have subplots + overviewUnit
    assert.ok(specG1.vconcat.length >= 4, 'G1 must contain subplots + timeline navigator');
    const overviewG1 = specG1.vconcat[specG1.vconcat.length - 1];
    assert.ok(overviewG1.title.text.includes('TIMELINE NAVIGATOR'), 'G1 must have timeline navigator');
    assert.ok(overviewG1.params.some((p: any) => p.name === 'brush'), 'G1 overview must have brush param');
    assert.strictEqual(overviewG1.layer[0].encoding.y.field, '_group_label', 'G1 overview must show group rows');
    assert.strictEqual(overviewG1.layer[0].encoding.color.field, '_group_label', 'G1 overview must use group color');

    // Subplots in G1 must have x scale bound to brush
    for (let i = 0; i < specG1.vconcat.length - 1; i++) {
      const subplot = specG1.vconcat[i];
      const rectLayer = subplot.layer[0];
      assert.deepStrictEqual(
        rectLayer.encoding.x.scale,
        { domain: { param: 'brush' } },
        `Subplot ${i} in G1 must bind x scale to param: brush`
      );
    }

    // Case C: Ungrouped (activeGroupingIndex: null / None)
    const tabNone = annotationToTabular(hierDs.data, null);
    const specNone: any = buildBoppVegaLiteSpec(hierDs.data, tabNone, {
      activeGroupingIndex: null,
      enableOverviewBrush: true,
    });
    assert.ok(specNone.vconcat, 'Ungrouped must have vconcat');
    assert.strictEqual(specNone.vconcat.length, 2, 'Ungrouped must contain detail + overviewUnit');
    const overviewNone = specNone.vconcat[1];
    assert.ok(overviewNone.title.text.includes('TIMELINE NAVIGATOR'), 'Ungrouped must have timeline navigator');
    assert.ok(overviewNone.params.some((p: any) => p.name === 'brush'), 'Ungrouped overview must have brush param');

    // All three specs must compile to valid Vega and resolve scales properly
    for (const [name, s] of [['G0', specG0], ['G1', specG1], ['None', specNone]]) {
      const compiled = vl.compile(s as any);
      assert.ok(compiled.spec, `${name} must compile to Vega`);
      const runtime = parseVega(compiled.spec);
      const view = new View(runtime, { renderer: 'none' });
      const scaleInfo = resolveVegaTimelineScaleInfo(view);
      assert.ok(scaleInfo.overviewScaleName, `${name} must resolve overviewScaleName`);
      assert.ok(scaleInfo.isVConcat, `${name} must be identified as isVConcat`);
    }
  });
});
