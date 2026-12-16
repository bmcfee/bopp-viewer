# BOPP Visualizer (`jupyterlab-bopp`)

Interactive **Vega-Lite v6** visualizer, **JupyterLab 4** extension, and standalone **`boppview`** CLI for [BOPP](https://github.com/bmcfee/bopp) (Bounded Observation Payload Protocol) `.bopp`, `.bopp.json`, `.bopp.msgpack`, and `.msgpack` annotation files—no active Python kernel required.

---

## Installation

### Python Package (JupyterLab 4 Extension + `boppview` CLI)

Requires Python ≥ 3.13 (and JupyterLab ≥ 4.0 if using the notebook extension). No Node.js installation is required for prebuilt wheels.

```bash
pip install jupyterlab-bopp
```

*(Optional)* Install `msgpack` (`pip install msgpack`) for server-side MessagePack parsing in `boppview` (binary `.msgpack` files are decoded in the browser either way).

### From Source (Development)

Requires Python ≥ 3.13, Node.js ≥ 20, npm ≥ 9, and `jupyterlab>=4.0.0`.

```bash
git clone https://github.com/bmcfee/bopp-viewer.git
cd bopp-viewer
npm install && npm run build
pip install -e .
```

Verify the JupyterLab extension is enabled:

```bash
jupyter labextension list
# jupyterlab-bopp v0.1.0 enabled OK (python, jupyterlab_bopp)
```

---

## Usage

### 1. JupyterLab 4

Launch `jupyter lab` and double-click any `.bopp`, `.bopp.json`, `.bopp.msgpack`, or `.msgpack` file in the file browser.

Python objects can also render inline in notebook cells by implementing `_repr_mimebundle_()` returning `"application/vnd.bopp+json"` or `"application/vnd.bopp+msgpack"`.

### 2. Standalone CLI (`boppview`)

View any local BOPP file in your browser without launching JupyterLab:

```bash
boppview annotations.bopp
boppview beats.bopp.json --port 8080 --theme dark
boppview melody.msgpack --host 0.0.0.0 --port 9000 --no-browser
```

You can also invoke it via `python -m jupyterlab_bopp <file>`. Options:

- `-p, --port PORT`: Port to listen on (default: `8000`, or first free port).
- `-b, --host, --bind HOST`: Bind address (default: `127.0.0.1`).
- `--theme {light,dark,system}`: Initial theme (default: `system`).
- `--no-browser`: Start the server without opening a browser tab.
- `-v, --version`: Print package version and exit.

### 3. Interactive Web Demo App

The standalone web app includes 55 built-in sample datasets, a live Vega-Lite spec editor, schema validation, audio sonification/spectrogram overlays, and optical score image overlays:

```bash
npm install
npm run dev      # http://localhost:3000
```

To build and preview the static SPA bundle (`dist/`):

```bash
npm run build:demo
npm run preview
```

---

## Development & Testing

```bash
npm run generate:types  # Regenerate TypeScript types & bundled schemas from schemas/v1/
npm run lint            # TypeScript typecheck (tsc --noEmit)
npm run build           # Build demo SPA, JupyterLab extension, and standalone CLI bundle
npm test                # Run full automated test suite
npm run clean           # Remove build artifacts and caches
```

To build a self-contained Python sdist and wheel locally:

```bash
python -m build --outdir release-dist .
```

---

## Supported BOPP Encodings

### Extent–Payload Matrix

| Extent Family | Extent Types | `marker` / `beat` | `chord` | `key_mode` | `tempo` | `note` / `note_midi` | `frequency_hz` | `tag` | `lyrics` | `mood_thayer` | `object` / `relation` |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Temporal Points** | `time`, `time_uniform` | Transient pulse & rules | Circle of Fifths ticks | 24-tonic mode ticks | Continuous step line | Ticks & SPN pitch marks | Continuous F0 trajectory | Event tag pins | Token timestamps | 2D circumplex trajectory | Event object markers |
| **Temporal Intervals** | `time_interval` | — | Overlapping Circle of 5ths bands | Split-color tonic/mode shelf | Horizontal tempo shelves | Polyphonic piano roll | Log-Hz piano roll | Disjoint / stacked intervals | Word span ribbon | Interval affect blocks | Interval entity spans |
| **Musical Metric Points** | `score_quarter`, `score_quarter_float`, `midi_tick` | Metric downbeat / beat bars | Beat chord events | Key change markers | Metric tempo markers | Metric score note marks | Metric pitch ticks | Metric tag ticks | Syllable metric offsets | Metric affect ticks | Metric score symbols |
| **Musical Metric Intervals** | `score_interval`, `score_interval_float`, `midi_interval` | — | Measure/beat chord blocks | Structural key regions | Metric tempo rubato shelves | Score / MIDI piano roll | MIDI pitch bands | Measure structural spans | Lyric score note spans | Section affect intervals | Measure grouping spans |
| **2D Spatial Coordinates** | `pixel`, `pixel_box` | Coordinate needles | Document chord stamps | Key signature boxes | — | Notehead centers / boxes | Stave pitch boxes | Document label boxes | Transcript word boxes | Affective image regions | Spatial object detections |
| **3D Cartesian** | `cartesian`, `cartesian_time`, `cartesian_time_interval` | 3D transducer markers | Spatial acoustic chords | Harmonic acoustic modes | Velocity / tempo vectors | 3D pitch points | 3D acoustic pitch trajectories | Orthogonal XY / XZ projections | Spatial subtitle positions | Spatial emotion coordinates | 3D spatial entity clusters |
| **3D Spherical** | `spherical`, `spherical_time`, `spherical_time_interval` | Polar pulse markers | Ambisonic spatial chords | Polar modal zones | Polar speed trajectories | Ambisonic pitch points | Ambisonic pitch trajectories | Azimuth & elevation polar plots | Directional speaker lyrics | Polar affect spheres | Spatial directional objects |
| **Time-Frequency** | `time_frequency_box` | — | Harmonic spectral bins | Key salience regions | Spectral periodicity | Polyphonic pitch boxes | Spectrogram frequency bounds | Bioacoustic boxes | Formant word regions | Affective soundscape boxes | Spectrogram object masks |
| **Textual Offsets** | `text`, `text_interval` | Token start carets | Syllable chord tags | Modal section headings | Text tempo directives | SPN lyrics pitch labels | Pitch-accent text tags | Character boundary markers | Sequential spans & BCP 47 reader | Textual affect spans | Named entity text spans |
| **Global / File-Level** | `none` (omitted) | Downbeat summary | Global harmonic profile | Concentric tonic / relative donut | KPI gauge with audio pulse | Pitch histogram / ambitus | Pitch range summary | Badge cloud & confidence bars | Document language card | 2D Gaussian circumplex heatmap | Media metadata card |

### Payload–Confidence Matrix

| Payload Type | `likelihood` ($[0, 1]$) | `variance` ($\sigma^2$) | `agreement` ($N$) | `none` |
| :--- | :--- | :--- | :--- | :--- |
| **`marker`** | Bar height & opacity | — | Rater count badge | Event needle |
| **`beat`** | Beat bar height & opacity | — | Downbeat vote meter | Metric pulse |
| **`chord`** | Embedded meter / alpha | — | Consensus badge & meter | Solid chord band |
| **`key_mode`** | Embedded meter & ring opacity | — | Multi-annotator badge | Modal split band |
| **`tempo`** | Meter gauge & level bar | Shaded $\pm 1.96\sigma$ band & whiskers | Rater consensus | Step trajectory |
| **`note` / `note_midi`** | Embedded meter & opacity | Pitch uncertainty whiskers | Transcription consensus | Piano roll block |
| **`frequency_hz`** | Activation envelope & opacity | Shaded $\pm 1.96\sigma$ CI band | Rater F0 bounds | Voiced / unvoiced contour |
| **`tag`** | Embedded meter & bar length | — | Consensus meter $[n / N]$ | Categorical pill |
| **`lyrics`** | Word score meter & underline | — | Crowd agreement | Transcript span pill |
| **`mood_thayer`** | Scatter opacity & radius | 2D Gaussian ellipses ($1\sigma, 2\sigma$) | Valence/arousal agreement | Trajectory line |
| **`object`** | Box border opacity | Spatial covariance whiskers | Multi-annotator consensus | Vector box |
| **`relation`** | Edge weight & opacity | — | Graph consensus | Directed relational arc |

> [!NOTE]
> **Groupings & Large Annotations**
> BOPP `groupings` modulate the pairings above (hierarchical form layers, multi-voice F0 tracks, grouped tag facets, spatial trajectories). Dense/long temporal annotations (> 4,000 observations, such as 10-minute F0 tracks) automatically use adaptive min-max LOD decimation in the overview and detail views, drilling down to 100% raw resolution as you brush or zoom in.

---

## License

ISC License. See [LICENSE](LICENSE) for details.
