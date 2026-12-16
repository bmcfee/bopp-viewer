/**
 * @license
 * SPDX-License-Identifier: ISC
 * 
 * Circle-of-Fifths and Chromatic Pitch Colormaps from mir_eval
 * Source: https://github.com/mir-evaluation/mir_eval/blob/main/mir_eval/display.py
 */

import * as vega from 'vega';

// mir_eval exact colormaps
export const MIR_EVAL_COLORMAPS = {
  // Chromatic pitch maps (cycling C, C#, D, D#, E, F, F#, G, G#, A, A#, B)
  pitch: [
    "#f2695a", // 0: C
    "#f2aa5a", // 1: C#
    "#f2eb5a", // 2: D
    "#5af27f", // 3: D#
    "#5af2c0", // 4: E
    "#5ae2f2", // 5: F
    "#5aa1f2", // 6: F#
    "#5a60f2", // 7: G
    "#945af2", // 8: G#
    "#d55af2", // 9: A
    "#f25acd", // 10: A#
    "#f25a8c", // 11: B
  ],
  pitch_light: [
    "#ffbab3",
    "#ffdbb3",
    "#fffbb3",
    "#b3ffc5",
    "#b3ffe6",
    "#b3f7ff",
    "#b3d7ff",
    "#b3b6ff",
    "#d0b3ff",
    "#f1b3ff",
    "#ffb3ec",
    "#ffb3cc",
  ],
  pitch_dark: [
    "#ad2d1f",
    "#ad6a1f",
    "#ada71f",
    "#1fad41",
    "#1fad7e",
    "#1f9fad",
    "#1f62ad",
    "#1f25ad",
    "#561fad",
    "#931fad",
    "#ad1f8b",
    "#ad1f4e",
  ],

  // Circle of fifths maps (in mir_eval display.py, indexed by root semitone 0..11:
  // 0:C, 1:C#/Db, 2:D, 3:D#/Eb, 4:E, 5:F, 6:F#/Gb, 7:G, 8:G#/Ab, 9:A, 10:A#/Bb, 11:B)
  // When ordered by fifths (C, G, D, A, E, B, F#, Db, Ab, Eb, Bb, F), this produces a
  // continuous rainbow hue cycle (Red, Orange, Yellow, Light Green, Teal, Cyan, Light Blue, Blue, Purple, Magenta, Pink, Rose)
  fifths: [
    "#f2695a", // semitone 0: C  (Circle of 5ths: 0 - Red)
    "#5a60f2", // semitone 1: C#/Db (Circle of 5ths: 7 - Blue)
    "#f2eb5a", // semitone 2: D  (Circle of 5ths: 2 - Yellow)
    "#d55af2", // semitone 3: D#/Eb (Circle of 5ths: 9 - Magenta)
    "#5af2c0", // semitone 4: E  (Circle of 5ths: 4 - Teal)
    "#f25a8c", // semitone 5: F  (Circle of 5ths: 11 - Rose)
    "#5aa1f2", // semitone 6: F#/Gb (Circle of 5ths: 6 - Light Blue)
    "#f2aa5a", // semitone 7: G  (Circle of 5ths: 1 - Orange)
    "#945af2", // semitone 8: G#/Ab (Circle of 5ths: 8 - Purple)
    "#5af27f", // semitone 9: A  (Circle of 5ths: 3 - Light Green)
    "#f25acd", // semitone 10: A#/Bb (Circle of 5ths: 10 - Pink)
    "#5ae2f2", // semitone 11: B (Circle of 5ths: 5 - Cyan)
  ],
  fifths_light: [
    "#ffbab3", // semitone 0: C
    "#b3b6ff", // semitone 1: C#/Db
    "#fffbb3", // semitone 2: D
    "#f1b3ff", // semitone 3: D#/Eb
    "#b3ffe6", // semitone 4: E
    "#ffb3cc", // semitone 5: F
    "#b3d7ff", // semitone 6: F#/Gb
    "#ffdbb3", // semitone 7: G
    "#d0b3ff", // semitone 8: G#/Ab
    "#b3ffc5", // semitone 9: A
    "#ffb3ec", // semitone 10: A#/Bb
    "#b3f7ff", // semitone 11: B
  ],
  fifths_dark: [
    "#ad2d1f", // semitone 0: C
    "#1f25ad", // semitone 1: C#/Db
    "#ada71f", // semitone 2: D
    "#931fad", // semitone 3: D#/Eb
    "#1fad7e", // semitone 4: E
    "#ad1f4e", // semitone 5: F
    "#1f62ad", // semitone 6: F#/Gb
    "#ad6a1f", // semitone 7: G
    "#561fad", // semitone 8: G#/Ab
    "#1fad41", // semitone 9: A
    "#ad1f8b", // semitone 10: A#/Bb
    "#1f9fad", // semitone 11: B
  ],
  // Gray for out-of-gamut 'X' or no-chord 'N'
  neutral_gray: "#94a3b8",
};

// Clockwise rank on Circle of Fifths with C at 12 o'clock (0..11)
// C=0, G=1, D=2, A=3, E=4, B=5, F#=6, Db=7, Ab=8, Eb=9, Bb=10, F=11
export const CIRCLE_OF_FIFTHS_CLOCKWISE_INDEX: Record<string, number> = {
  C: 0,
  "B#": 0,
  "B♯": 0,
  G: 1,
  D: 2,
  A: 3,
  E: 4,
  B: 5,
  Cb: 5,
  "C♭": 5,
  "F#": 6,
  "F♯": 6,
  Gb: 6,
  "G♭": 6,
  "C#": 7,
  "C♯": 7,
  Db: 7,
  "D♭": 7,
  "G#": 8,
  "G♯": 8,
  Ab: 8,
  "A♭": 8,
  "D#": 9,
  "D♯": 9,
  Eb: 9,
  "E♭": 9,
  "A#": 10,
  "A♯": 10,
  Bb: 10,
  "B♭": 10,
  F: 11,
  "E#": 11,
  "E♯": 11,
};

// Backwards-compatible alias
export const FIFTHS_ROOT_MAP = CIRCLE_OF_FIFTHS_CLOCKWISE_INDEX;

// Chromatic pitch root map: index in semitone colormaps (0..11)
export const CHROMATIC_ROOT_MAP: Record<string, number> = {
  C: 0,
  "B#": 0,
  "B♯": 0,
  "C#": 1,
  "C♯": 1,
  Db: 1,
  "D♭": 1,
  D: 2,
  "D#": 3,
  "D♯": 3,
  Eb: 3,
  "E♭": 3,
  E: 4,
  "E#": 5,
  "E♯": 5,
  F: 5,
  "F#": 6,
  "F♯": 6,
  Gb: 6,
  "G♭": 6,
  G: 7,
  "G#": 8,
  "G♯": 8,
  Ab: 8,
  "A♭": 8,
  A: 9,
  "A#": 10,
  "A♯": 10,
  Bb: 10,
  "B♭": 10,
  B: 11,
  Cb: 11,
  "C♭": 11,
};

export type ChordQualityCategory = "maj" | "min" | "other" | "none";

/**
 * Converts ASCII accidentals (#, b) following note roots A-G and in chord degrees to proper unicode symbols (♯, ♭).
 * Preserves suffixes, qualities, colons, numbers, and slashes.
 */
export function toUnicodeAccidentals(str: string | null | undefined): string {
  if (!str) return '';
  return String(str)
    // Double accidentals
    .replace(/([A-Ga-g])##/g, '$1𝄪')
    .replace(/([A-Ga-g])bb/g, '$1𝄫')
    // Note root accidentals: C#, Bb, F#, Eb, etc.
    .replace(/([A-Ga-g])#/g, '$1♯')
    .replace(/([A-Ga-g])b(?=[^a-z]|$)/g, '$1♭')
    // Slashed bass note accidentals: /Bb, /C#, etc.
    .replace(/\/([A-Ga-g])b(?=[^a-z]|$)/g, '/$1♭')
    .replace(/\/([A-Ga-g])#/g, '/$1♯')
    // Degree accidentals: b5, #5, b9, #9, #11, b13 in chords
    .replace(/(?<=[(:/,\s]|^)b(?=\d)/g, '♭')
    .replace(/(?<=[(:/,\s]|^)#(?=\d)/g, '♯')
    .replace(/#(?=(?:5|9|11)(?:[^a-z]|$))/g, '♯')
    .replace(/b(?=(?:5|9|11|13)(?:[^a-z]|$))/g, '♭');
}

/**
 * Converts Unicode accidentals (♯, ♭, 𝄪, 𝄫) back to standard ASCII (#, b) for internal musicological lookup.
 */
export function toAsciiAccidentals(str: string | null | undefined): string {
  if (!str) return '';
  return String(str)
    .replace(/♯/g, '#')
    .replace(/♭/g, 'b')
    .replace(/𝄪/g, '##')
    .replace(/𝄫/g, 'bb');
}

/**
 * Returns exact hex color for a pitch class (0..11, C..B) from mir_eval palette
 */
export function getPitchClassColor(pitchClass: number, mode: 'fifths' | 'pitch' = 'pitch'): string {
  const pc = ((Math.round(pitchClass) % 12) + 12) % 12;
  if (mode === 'fifths') {
    return MIR_EVAL_COLORMAPS.fifths[pc];
  }
  return MIR_EVAL_COLORMAPS.pitch[pc];
}

export const PITCH_CLASS_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'] as const;

/**
 * Standard circle-of-fifths order for 12 tonics with C at top (12 o'clock) using proper unicode accidentals
 */
export const FIFTHS_ORDER_12_ROOTS = [
  'C',
  'G',
  'D',
  'A',
  'E',
  'B',
  'F♯',
  'D♭',
  'A♭',
  'E♭',
  'B♭',
  'F',
] as const;

/**
 * Standard 24 musical keys ordered from Top to Bottom for Vega-Lite ordinal y-scale.
 * In Vega-Lite, domain[0] appears at the top, and domain[last] appears at the bottom.
 * Therefore, listing from B down to C makes the pitch axis go UP from C at the bottom!
 * Each tonic groups Major and Minor together, styled with unicode accidentals ♭ and ♯.
 */
export const ALL_24_KEYS_TOP_TO_BOTTOM = [
  'B:min', 'B:maj',
  'B♭:min', 'B♭:maj',
  'A:min', 'A:maj',
  'A♭:min', 'A♭:maj',
  'G:min', 'G:maj',
  'F♯:min', 'F♯:maj',
  'F:min', 'F:maj',
  'E:min', 'E:maj',
  'E♭:min', 'E♭:maj',
  'D:min', 'D:maj',
  'D♭:min', 'D♭:maj',
  'C:min', 'C:maj',
] as const;



export type DiatonicMode = 'ionian' | 'dorian' | 'phrygian' | 'lydian' | 'mixolydian' | 'aeolian' | 'locrian' | 'maj' | 'min';

/**
 * Semitone shift to relative major root for each mode.
 * e.g., D dorian -> C major (+10 semitones mod 12); A aeolian -> C major (+3 semitones mod 12).
 */
export const MODE_TO_RELATIVE_MAJOR_SHIFT: Record<string, number> = {
  ionian: 0,
  major: 0,
  maj: 0,
  dorian: 10,
  phrygian: 8,
  lydian: 7,
  mixolydian: 5,
  aeolian: 3,
  minor: 3,
  min: 3,
  m: 3,
  locrian: 1,
};

export interface ParsedKeyMode {
  root: string;
  mode: string;
  isMinor: boolean;
  isMode: boolean; // True if one of the 7 ecclesiastical modes or non-simple major/minor
  semitone: number;
  relativeMajorRoot: string;
  relativeMajorKey: string;
  canonicalKey: string;
}

/**
 * Parses musical key or mode string into tonic root, mode name, semitone, and relative major key.
 * Supports standard keys (C:maj, A:min) and ecclesiastical modes (D:dorian, E:phrygian, F:lydian, G:mixolydian, A:aeolian, B:locrian, C:ionian).
 */
export function parseKeyMode(keyStr: string): ParsedKeyMode | null {
  if (!keyStr || keyStr === 'N' || keyStr === 'X') return null;

  // Convert unicode accidentals to ascii for parsing
  const asciiKey = toAsciiAccidentals(keyStr.trim()).replace(/♮/g, '');
  const match = asciiKey.match(/^([A-Ga-g])([b#]*)(?::?(mixolydian|phrygian|aeolian|locrian|ionian|dorian|lydian|major|minor|maj|min|m)?)?/i);
  if (!match) return null;

  const rawLetter = match[1];
  const rawAcc = match[2] || '';
  const modeStr = (match[3] || '').toLowerCase();
  const baseRoot = rawLetter.toUpperCase();

  let semitone = CHROMATIC_ROOT_MAP[baseRoot] ?? 0;
  for (const ch of rawAcc) {
    if (ch === '#') semitone += 1;
    else if (ch === 'b') semitone -= 1;
  }
  semitone = ((semitone % 12) + 12) % 12;

  const isMinor =
    modeStr === 'min' ||
    modeStr === 'minor' ||
    modeStr === 'm' ||
    modeStr === 'aeolian' ||
    modeStr === 'dorian' ||
    modeStr === 'phrygian' ||
    modeStr === 'locrian' ||
    (!modeStr && rawLetter === rawLetter.toLowerCase());

  const isEcclesiasticalMode =
    modeStr === 'ionian' ||
    modeStr === 'dorian' ||
    modeStr === 'phrygian' ||
    modeStr === 'lydian' ||
    modeStr === 'mixolydian' ||
    modeStr === 'aeolian' ||
    modeStr === 'locrian';

  const standardRoots = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  const shift = MODE_TO_RELATIVE_MAJOR_SHIFT[modeStr] ?? (isMinor ? 3 : 0);
  const relMajSemitone = (semitone + shift) % 12;
  const relativeMajorRoot = standardRoots[relMajSemitone] ?? 'C';
  const relativeMajorKey = `${relativeMajorRoot}:maj`;

  const canonicalRoot = standardRoots[semitone] ?? toUnicodeAccidentals(baseRoot + rawAcc);
  const normalizedMode = modeStr || (isMinor ? 'min' : 'maj');
  const canonicalKey = `${canonicalRoot}:${normalizedMode}`;

  return {
    root: canonicalRoot,
    mode: normalizedMode,
    isMinor,
    isMode: isEcclesiasticalMode,
    semitone,
    relativeMajorRoot,
    relativeMajorKey,
    canonicalKey,
  };
}

/**
 * Returns the relative major key for any key/mode (e.g., 'D:dorian' -> 'C:maj', 'A:min' -> 'C:maj')
 */
export function getRelativeMajorKey(keyStr: string): string {
  const parsed = parseKeyMode(keyStr);
  return parsed ? parsed.relativeMajorKey : 'C:maj';
}

/**
 * Checks if a key string represents a mode (ionian, dorian, phrygian, lydian, mixolydian, aeolian, locrian)
 */
export function isDiatonicMode(keyStr: string): boolean {
  const parsed = parseKeyMode(keyStr);
  return parsed ? parsed.isMode : false;
}

/**
 * Normalizes musical key string to canonical representation (e.g. 'C:maj', 'D:dorian')
 */
export function normalizeKeyName(keyStr: string): string {
  const parsed = parseKeyMode(keyStr);
  if (!parsed) return keyStr;
  return parsed.canonicalKey;
}

/**
 * Returns tonic pitch ordering rank (0..23) alternating Major then Minor for each tonic pitch class (C..B)
 * C:maj = 0, C:min = 1, C#:maj = 2, C#:min = 3, ... B:maj = 22, B:min = 23, N = 999
 */
export function getKeyTonicRank(keyStr: string): number {
  const parsed = parseKeyMode(keyStr);
  if (!parsed) return 999;
  return parsed.semitone * 2 + (parsed.isMinor ? 1 : 0);
}

/**
 * Maps a key_mode label to mir_eval circle-of-fifths or chromatic pitch palette.
 * Major keys use bright fifths/pitch, Minor keys use darker fifths_dark/pitch_dark.
 * In mir_eval display.py, both 'fifths' and 'pitch' colormaps are indexed by root semitone (0=C..11=B).
 */
export function keyToMirEvalColor(keyStr: string, mode: 'fifths' | 'pitch' = 'fifths'): string {
  const parsed = parseKeyMode(keyStr);
  if (!parsed) return MIR_EVAL_COLORMAPS.neutral_gray;

  const semitone = parsed.semitone;
  if (mode === 'pitch') {
    return parsed.isMinor
      ? MIR_EVAL_COLORMAPS.pitch_dark[semitone]
      : MIR_EVAL_COLORMAPS.pitch[semitone];
  }

  return parsed.isMinor
    ? MIR_EVAL_COLORMAPS.fifths_dark[semitone]
    : MIR_EVAL_COLORMAPS.fifths[semitone];
}

/**
 * Computes split colors for modal keys:
 * Top / outer half colored to the tonic.
 * Bottom / inner half colored to the tonic of the relative major.
 * For standard major/minor keys, both halves share the key's native color.
 */
export function getSplitKeyColors(
  keyStr: string,
  mode: 'fifths' | 'pitch' = 'fifths'
): { tonicColor: string; relativeMajorColor: string; isSplit: boolean } {
  const parsed = parseKeyMode(keyStr);
  if (!parsed) {
    return {
      tonicColor: MIR_EVAL_COLORMAPS.neutral_gray,
      relativeMajorColor: MIR_EVAL_COLORMAPS.neutral_gray,
      isSplit: false,
    };
  }

  const tonicColor = keyToMirEvalColor(keyStr, mode);
  const relativeMajorColor = keyToMirEvalColor(parsed.relativeMajorKey, mode);

  return {
    tonicColor,
    relativeMajorColor,
    isSplit: parsed.isMode,
  };
}

/**
 * Categorizes a Harte chord into maj, min, other, or none (matching mir_eval)
 */
export function classifyChordQuality(chordStr: string): ChordQualityCategory {
  if (!chordStr || chordStr === "N" || chordStr === "X") {
    return "none";
  }

  // Split root and shorthand/components
  const parts = chordStr.split("/");
  const base = parts[0];
  const colonIdx = base.indexOf(":");
  if (colonIdx === -1) {
    return "maj";
  }

  const rawQuality = base.slice(colonIdx + 1).trim();
  if (!rawQuality) {
    return "maj";
  }
  // Degree-only notation like C:(3,5) without shorthand
  if (rawQuality.startsWith("(")) {
    return "other";
  }

  // Extract base shorthand before any parenthetical degree modifications, e.g. "maj7(9)" -> "maj7"
  const shorthand = rawQuality.split("(")[0].toLowerCase();

  // Diminished, half-diminished, augmented, power/unison chords -> 'other'
  if (
    shorthand === "dim" ||
    shorthand === "dim7" ||
    shorthand === "hdim7" ||
    shorthand === "aug" ||
    shorthand === "aug7" ||
    shorthand === "1" ||
    shorthand === "5"
  ) {
    return "other";
  }

  // Minor qualities (identified by flat 3) -> darker color
  if (
    shorthand === "m" ||
    shorthand === "min" ||
    shorthand === "min6" ||
    shorthand === "min7" ||
    shorthand === "minmaj7" ||
    shorthand === "min9" ||
    shorthand === "min11" ||
    shorthand === "min13" ||
    shorthand.startsWith("min")
  ) {
    return "min";
  }

  // Major qualities (identified by natural 3) and suspended chords -> bright color
  if (
    shorthand.includes("sus") ||
    shorthand === "maj" ||
    shorthand === "maj6" ||
    shorthand === "7" ||
    shorthand === "maj7" ||
    shorthand === "9" ||
    shorthand === "maj9" ||
    shorthand === "11" ||
    shorthand === "maj11" ||
    shorthand === "13" ||
    shorthand === "maj13" ||
    shorthand.startsWith("maj")
  ) {
    return "maj";
  }

  return "other";
}

/**
 * Extracts root note from Harte chord string
 */
export function extractChordRoot(chordStr: string): string | null {
  if (!chordStr || chordStr === "N" || chordStr === "X") {
    return null;
  }
  const asciiChord = toAsciiAccidentals(chordStr.trim());
  const match = asciiChord.match(/^([A-Ga-g][b#]?)/);
  if (!match) return null;
  const raw = match[1];
  return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
}

/**
 * Maps a chord label to an exact hex color using mir_eval circle-of-fifths or chromatic pitch colormap
 * In mir_eval display.py, both 'fifths' and 'pitch' colormaps are 12-element arrays indexed by absolute
 * root semitone number (0=C, 1=C#, 2=D, 3=D#, 4=E, 5=F, 6=F#, 7=G, 8=G#, 9=A, 10=A#, 11=B).
 */
export function chordToMirEvalColor(
  chord: string,
  mode: "fifths" | "pitch" = "fifths"
): string {
  if (!chord || chord === "N" || chord === "X") {
    return MIR_EVAL_COLORMAPS.neutral_gray;
  }

  const root = extractChordRoot(chord);
  if (!root) {
    return MIR_EVAL_COLORMAPS.neutral_gray;
  }

  const qualityCategory = classifyChordQuality(chord);
  const semitoneIdx = CHROMATIC_ROOT_MAP[root] ?? 0;

  if (mode === "fifths") {
    if (qualityCategory === "maj") {
      return MIR_EVAL_COLORMAPS.fifths[semitoneIdx];
    } else if (qualityCategory === "min") {
      return MIR_EVAL_COLORMAPS.fifths_dark[semitoneIdx];
    } else if (qualityCategory === "other") {
      return MIR_EVAL_COLORMAPS.fifths_light[semitoneIdx];
    } else {
      return MIR_EVAL_COLORMAPS.neutral_gray;
    }
  } else {
    if (qualityCategory === "maj") {
      return MIR_EVAL_COLORMAPS.pitch[semitoneIdx];
    } else if (qualityCategory === "min") {
      return MIR_EVAL_COLORMAPS.pitch_dark[semitoneIdx];
    } else if (qualityCategory === "other") {
      return MIR_EVAL_COLORMAPS.pitch_light[semitoneIdx];
    } else {
      return MIR_EVAL_COLORMAPS.neutral_gray;
    }
  }
}

// Automatically register mir_eval colormaps with Vega scheme registry
export function registerMirEvalSchemes(vegaInstance?: any) {
  const v = vegaInstance || vega;
  if (typeof v?.scheme === 'function') {
    try {
      v.scheme('mir_eval_fifths', MIR_EVAL_COLORMAPS.fifths);
      v.scheme('mir_eval_pitch', MIR_EVAL_COLORMAPS.pitch);
      v.scheme('mir_eval_fifths_light', MIR_EVAL_COLORMAPS.fifths_light);
      v.scheme('mir_eval_fifths_dark', MIR_EVAL_COLORMAPS.fifths_dark);
      v.scheme('mir_eval_pitch_light', MIR_EVAL_COLORMAPS.pitch_light);
      v.scheme('mir_eval_pitch_dark', MIR_EVAL_COLORMAPS.pitch_dark);
      v.scheme('fifths', MIR_EVAL_COLORMAPS.fifths);
      v.scheme('pitch', MIR_EVAL_COLORMAPS.pitch);
    } catch {
      // Ignore if already registered
    }
  }
}

// Register on load
registerMirEvalSchemes();
