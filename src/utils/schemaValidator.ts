/**
 * @license
 * SPDX-License-Identifier: ISC
 *
 * BOPP Schema Validator
 * Validates annotations against BOPP v1.0 (bopp 0.1.0) Draft 2020-12 JSON Schemas.
 */

import type { BoppAnnotation } from '../types/bopp';
import { BOPP_SCHEMAS } from '../schemas/schemaRegistry';

export interface ValidationIssue {
  severity: 'error' | 'warning' | 'info';
  path: string;
  message: string;
  details?: string;
}

export interface ValidationResult {
  isValid: boolean;
  score: number; // 0 to 100
  issues: ValidationIssue[];
  schemaVersion: string;
  checksSummary: {
    passed: number;
    warnings: number;
    errors: number;
  };
}

// Canonical Unicode accidental regexes matching BOPP v1 schemas
export const HARTE_CHORD_REGEX = new RegExp(
  '^((N|X)|(([A-G]([b♭]*|𝄫|[#♯]*|𝄪|♮))((:(maj|min|dim|aug|1|5|sus2|sus4|maj6|min6|7|maj7|min7|dim7|hdim7|minmaj7|aug7|9|maj9|min9|11|maj11|min11|13|maj13|min13)(\\((\\*?(([b♭]*|𝄫|[#♯]*|𝄪|♮)([1-9]|1[0-3]?))(,\\*?(([b♭]*|𝄫|[#♯]*|𝄪|♮)([1-9]|1[0-3]?)))*)\\))?)|(:\\((\\*?(([b♭]*|𝄫|[#♯]*|𝄪|♮)([1-9]|1[0-3]?))(,\\*?(([b♭]*|𝄫|[#♯]*|𝄪|♮)([1-9]|1[0-3]?)))*)\\)))?((/(([b♭]*|𝄫|[#♯]*|𝄪|♮)([1-9]|1[0-3]?)))?)?))$'
);

export const KEY_MODE_REGEX = new RegExp(
  '^((N)|(([A-G]([b♭]*|𝄫|[#♯]*|𝄪|♮))(:(major|minor|ionian|dorian|phrygian|lydian|mixolydian|aeolian|locrian))?))$'
);

export const NOTE_SPN_REGEX = /^[A-G]([b♭]*|𝄫|[#♯]*|𝄪|♮)-?[0-9]+$/;

export const BCP47_LANG_REGEX =
  /^[a-zA-Z]{2,3}(-[a-zA-Z]{3})?(-[a-zA-Z]{4})?(-([a-zA-Z]{2}|[0-9]{3}))?(-([a-zA-Z0-9]{5,8}|[0-9][a-zA-Z0-9]{3}))*(-[a-wy-z0-9](-[a-zA-Z0-9]{2,8})+)*(-x(-[a-zA-Z0-9]{1,8})+)?$/;

const UUID_V5_REGEX =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-5[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/;
const MEDIA_ID_REGEX = /^[a-zA-Z0-9]+:.*$/;
const BOPP_VERSION_REGEX = /^1\.\d+$/;

const VALID_RELATION_TYPES = new Set([
  'cover',
  'quote',
  'medley_part',
  'sample',
  'interpolation',
  'remix',
  'live_performance',
]);

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function isValidFraction(val: unknown, nonNegative = false): boolean {
  if (!Array.isArray(val) || val.length !== 2) return false;
  const [num, den] = val;
  if (typeof num !== 'number' || !Number.isInteger(num)) return false;
  if (typeof den !== 'number' || !Number.isInteger(den) || den < 1) return false;
  if (nonNegative && num < 0) return false;
  return true;
}

/**
 * Checks unknown fields against a bundled schema's `properties` when `additionalProperties: false`.
 */
function checkAdditionalProperties(
  obj: Record<string, unknown>,
  schemaRelPath: string,
  basePath: string,
  issues: ValidationIssue[]
): boolean {
  const schema = BOPP_SCHEMAS[schemaRelPath] as
    | { properties?: Record<string, unknown>; additionalProperties?: boolean }
    | undefined;
  if (!schema || schema.additionalProperties !== false || !schema.properties) {
    return true;
  }
  const allowed = new Set(Object.keys(schema.properties));
  let ok = true;
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      ok = false;
      issues.push({
        severity: 'error',
        path: basePath ? `${basePath}.${key}` : key,
        message: `Unknown property "${key}" is not allowed by schema "${schemaRelPath}".`,
      });
    }
  }
  return ok;
}

export function validateBoppAnnotation(data: unknown): ValidationResult {
  const issues: ValidationIssue[] = [];

  if (!isPlainObject(data)) {
    return {
      isValid: false,
      score: 0,
      issues: [{ severity: 'error', path: '$', message: 'Root must be a valid JSON object.' }],
      schemaVersion: 'unknown',
      checksSummary: { passed: 0, warnings: 0, errors: 1 },
    };
  }

  const ann = data as Partial<BoppAnnotation>;
  let passedCount = 0;

  // Root additionalProperties check
  if (checkAdditionalProperties(data, 'annotation.json', '', issues)) {
    passedCount++;
  }

  // 1. media_id check
  if (!ann.media_id) {
    issues.push({ severity: 'error', path: 'media_id', message: 'Missing required field "media_id".' });
  } else if (typeof ann.media_id !== 'string') {
    issues.push({ severity: 'error', path: 'media_id', message: '"media_id" must be a string.' });
  } else if (!MEDIA_ID_REGEX.test(ann.media_id)) {
    issues.push({
      severity: 'error',
      path: 'media_id',
      message: '"media_id" does not match required URI prefix pattern "^[a-zA-Z0-9]+:.*$".',
      details: 'Example: "mbid:c8b417c8-04fb-4972-aeaf-161b4742a08d" or "audio:track_01"',
    });
  } else {
    passedCount++;
  }

  // 2. bopp_version check
  if (!ann.bopp_version) {
    issues.push({ severity: 'error', path: 'bopp_version', message: 'Missing required field "bopp_version".' });
  } else if (typeof ann.bopp_version !== 'string') {
    issues.push({ severity: 'error', path: 'bopp_version', message: '"bopp_version" must be a string.' });
  } else if (!BOPP_VERSION_REGEX.test(ann.bopp_version)) {
    issues.push({
      severity: 'error',
      path: 'bopp_version',
      message: `"bopp_version" must match semantic version pattern "^1\\.\\d+$" (e.g. "1.0"). Got "${ann.bopp_version}".`,
    });
  } else {
    passedCount++;
  }

  // 3. id (UUIDv5) check
  if (ann.id !== undefined) {
    if (typeof ann.id !== 'string' || !UUID_V5_REGEX.test(ann.id)) {
      issues.push({
        severity: 'error',
        path: 'id',
        message: '"id" must be a canonical RFC 4122 UUIDv5 string.',
      });
    } else {
      passedCount++;
    }
  }

  // 3b. parents check
  if (ann.parents !== undefined) {
    if (!Array.isArray(ann.parents)) {
      issues.push({ severity: 'error', path: 'parents', message: '"parents" must be an array of UUIDv5 strings.' });
    } else {
      let invalidParentCount = 0;
      for (const p of ann.parents) {
        if (typeof p !== 'string' || !UUID_V5_REGEX.test(p)) {
          invalidParentCount++;
        }
      }
      if (invalidParentCount > 0) {
        issues.push({
          severity: 'error',
          path: 'parents',
          message: `${invalidParentCount} parent annotation ID(s) do not match RFC 4122 UUIDv5 format.`,
        });
      } else {
        passedCount++;
      }
    }
  }

  // 3c. metadata check (Discriminated union based on metadata_type)
  if (ann.metadata !== undefined) {
    if (!isPlainObject(ann.metadata)) {
      issues.push({ severity: 'error', path: 'metadata', message: '"metadata" must be an object.' });
    } else {
      const meta = ann.metadata as Record<string, unknown>;
      const validMetaTypes = ['human', 'algorithm', 'crowd', 'sensor', 'derived', 'other'];
      if (!meta.metadata_type || typeof meta.metadata_type !== 'string') {
        issues.push({
          severity: 'error',
          path: 'metadata.metadata_type',
          message: 'Missing discriminator "metadata_type". Must be one of: human, algorithm, crowd, sensor, derived, other.',
        });
      } else if (!validMetaTypes.includes(meta.metadata_type)) {
        issues.push({
          severity: 'error',
          path: 'metadata.metadata_type',
          message: `Unknown metadata_type "${meta.metadata_type}". Must be one of: ${validMetaTypes.join(', ')}.`,
        });
      } else {
        passedCount++;
        const mType = meta.metadata_type;
        if (checkAdditionalProperties(meta, `metadata/${mType}.json`, 'metadata', issues)) {
          passedCount++;
        }
        if (mType === 'human') {
          if (typeof meta.annotator_id !== 'string' || !meta.annotator_id) {
            issues.push({ severity: 'error', path: 'metadata.annotator_id', message: 'Human metadata requires string "annotator_id".' });
          } else passedCount++;
          if (typeof meta.tool !== 'string' || !meta.tool) {
            issues.push({ severity: 'error', path: 'metadata.tool', message: 'Human metadata requires string "tool".' });
          } else passedCount++;
        } else if (mType === 'algorithm') {
          if (typeof meta.algorithm_id !== 'string' || !meta.algorithm_id) {
            issues.push({ severity: 'error', path: 'metadata.algorithm_id', message: 'Algorithm metadata requires string "algorithm_id".' });
          } else passedCount++;
          if (typeof meta.version !== 'string' || !meta.version) {
            issues.push({ severity: 'error', path: 'metadata.version', message: 'Algorithm metadata requires string "version".' });
          } else passedCount++;
          if (!isPlainObject(meta.parameters)) {
            issues.push({ severity: 'error', path: 'metadata.parameters', message: 'Algorithm metadata requires object "parameters".' });
          } else passedCount++;
        } else if (mType === 'crowd') {
          if (typeof meta.platform !== 'string' || !meta.platform) {
            issues.push({ severity: 'error', path: 'metadata.platform', message: 'Crowd metadata requires string "platform".' });
          } else passedCount++;
          if (typeof meta.num_annotators !== 'number' || !Number.isInteger(meta.num_annotators) || meta.num_annotators < 1) {
            issues.push({ severity: 'error', path: 'metadata.num_annotators', message: 'Crowd metadata requires positive integer "num_annotators".' });
          } else passedCount++;
          if (typeof meta.consensus !== 'string' || !meta.consensus) {
            issues.push({ severity: 'error', path: 'metadata.consensus', message: 'Crowd metadata requires string "consensus".' });
          } else passedCount++;
        } else if (mType === 'sensor') {
          if (typeof meta.device !== 'string' || !meta.device) {
            issues.push({ severity: 'error', path: 'metadata.device', message: 'Sensor metadata requires string "device".' });
          } else passedCount++;
          if (!isPlainObject(meta.settings)) {
            issues.push({ severity: 'error', path: 'metadata.settings', message: 'Sensor metadata requires object "settings".' });
          } else passedCount++;
        } else if (mType === 'derived') {
          if (typeof meta.transform !== 'string' || !meta.transform) {
            issues.push({ severity: 'error', path: 'metadata.transform', message: 'Derived metadata requires string "transform".' });
          } else passedCount++;
        } else if (mType === 'other') {
          if (typeof meta.notes !== 'string' || !meta.notes) {
            issues.push({ severity: 'error', path: 'metadata.notes', message: 'Other metadata requires string "notes".' });
          } else passedCount++;
        }
      }
    }
  }

  // 3d. sandbox check
  if (ann.sandbox !== undefined) {
    if (!isPlainObject(ann.sandbox)) {
      issues.push({ severity: 'error', path: 'sandbox', message: '"sandbox" must be a JSON object containing arbitrary user-defined fields.' });
    } else {
      passedCount++;
    }
  }

  // 4. payload check
  let payloadLength: number | null = null;
  let isMarkerPayload = false;

  if (!ann.payload) {
    issues.push({ severity: 'error', path: 'payload', message: 'Missing required field "payload".' });
  } else if (!isPlainObject(ann.payload)) {
    issues.push({ severity: 'error', path: 'payload', message: '"payload" must be an object.' });
  } else {
    const payload = ann.payload as unknown as Record<string, unknown>;
    if (!payload.payload_type || typeof payload.payload_type !== 'string') {
      issues.push({ severity: 'error', path: 'payload.payload_type', message: 'Missing discriminator "payload_type".' });
    } else {
      const pType = payload.payload_type;
      const schemaKey = `payload/${pType}.json`;
      if (!BOPP_SCHEMAS[schemaKey]) {
        issues.push({
          severity: 'error',
          path: 'payload.payload_type',
          message: `Unknown payload_type "${pType}".`,
        });
      } else {
        passedCount++;
        if (checkAdditionalProperties(payload, schemaKey, 'payload', issues)) {
          passedCount++;
        }
      }

      if (pType === 'marker') {
        isMarkerPayload = true;
        if (typeof payload.description !== 'string' || !payload.description.trim()) {
          issues.push({ severity: 'error', path: 'payload.description', message: 'Marker payload requires a non-empty string "description".' });
        } else {
          passedCount++;
        }
      } else if (pType === 'mood_thayer') {
        if (!Array.isArray(payload.valence) || !Array.isArray(payload.arousal)) {
          issues.push({ severity: 'error', path: 'payload', message: 'mood_thayer requires both "valence" and "arousal" arrays.' });
        } else if (payload.valence.length !== payload.arousal.length) {
          issues.push({ severity: 'error', path: 'payload', message: `mood_thayer valence length (${payload.valence.length}) != arousal length (${payload.arousal.length}).` });
        } else if (
          payload.valence.some(v => typeof v !== 'number' || !Number.isFinite(v)) ||
          payload.arousal.some(v => typeof v !== 'number' || !Number.isFinite(v))
        ) {
          issues.push({ severity: 'error', path: 'payload', message: 'mood_thayer valence and arousal arrays must contain finite numbers.' });
        } else {
          payloadLength = payload.valence.length;
          passedCount++;
        }
      } else {
        const primaryArray = Array.isArray(payload.value) ? payload.value : null;
        if (!primaryArray) {
          issues.push({ severity: 'error', path: 'payload.value', message: `Payload "${pType}" requires observation array "value".` });
        } else {
          payloadLength = primaryArray.length;
          passedCount++;

          if (pType === 'beat') {
            if (primaryArray.some(v => typeof v !== 'number' || !Number.isInteger(v) || v < 0)) {
              issues.push({ severity: 'error', path: 'payload.value', message: 'Beat payload values must be non-negative integers (>= 0).' });
            } else passedCount++;
          } else if (pType === 'tempo') {
            if (primaryArray.some(v => typeof v !== 'number' || !Number.isFinite(v) || v < 0)) {
              issues.push({ severity: 'error', path: 'payload.value', message: 'Tempo payload values must be non-negative numbers (BPM >= 0).' });
            } else passedCount++;
          } else if (pType === 'note_midi') {
            if (primaryArray.some(v => typeof v !== 'number' || !Number.isFinite(v))) {
              issues.push({ severity: 'error', path: 'payload.value', message: 'note_midi payload values must be numeric MIDI pitch numbers.' });
            } else passedCount++;
          } else if (pType === 'chord') {
            let invalidChordCount = 0;
            for (let i = 0; i < primaryArray.length; i++) {
              const chord = primaryArray[i];
              if (typeof chord !== 'string' || !HARTE_CHORD_REGEX.test(chord)) {
                invalidChordCount++;
                if (invalidChordCount <= 3) {
                  issues.push({
                    severity: 'error',
                    path: `payload.value[${i}]`,
                    message: `Chord "${String(chord)}" does not match Harte notation pattern.`,
                  });
                }
              }
            }
            if (invalidChordCount === 0) passedCount++;
          } else if (pType === 'key_mode') {
            let invalidKey = 0;
            for (let i = 0; i < primaryArray.length; i++) {
              const km = primaryArray[i];
              if (typeof km !== 'string' || !KEY_MODE_REGEX.test(km)) {
                invalidKey++;
                if (invalidKey <= 3) {
                  issues.push({
                    severity: 'error',
                    path: `payload.value[${i}]`,
                    message: `Key/mode "${String(km)}" does not match BOPP v1 key_mode pattern (e.g. "C:major", "A:minor", "D:dorian", "N").`,
                  });
                }
              }
            }
            if (invalidKey === 0) passedCount++;
          } else if (pType === 'note') {
            let invalidNotes = 0;
            for (let i = 0; i < primaryArray.length; i++) {
              const n = primaryArray[i];
              if (typeof n !== 'string' || !NOTE_SPN_REGEX.test(n)) {
                invalidNotes++;
                if (invalidNotes <= 3) {
                  issues.push({
                    severity: 'error',
                    path: `payload.value[${i}]`,
                    message: `Note "${String(n)}" does not match scientific pitch notation pattern.`,
                  });
                }
              }
            }
            if (invalidNotes === 0) passedCount++;
          } else if (pType === 'lyrics') {
            if (primaryArray.some(v => typeof v !== 'string')) {
              issues.push({ severity: 'error', path: 'payload.value', message: 'Lyrics payload values must be strings.' });
            } else passedCount++;
            if (typeof payload.language !== 'string' || !BCP47_LANG_REGEX.test(payload.language)) {
              issues.push({
                severity: 'error',
                path: 'payload.language',
                message: `Lyrics language tag "${String(payload.language)}" must conform to IETF BCP 47 (e.g. "en", "en-US", "fr", "ja").`,
              });
            } else {
              passedCount++;
            }
          } else if (pType === 'tag') {
            if (primaryArray.some(v => typeof v !== 'string')) {
              issues.push({ severity: 'error', path: 'payload.value', message: 'Tag payload values must be strings.' });
            } else passedCount++;
          } else if (pType === 'frequency_hz') {
            if (primaryArray.some(v => typeof v !== 'number' || !Number.isFinite(v) || v < 0)) {
              issues.push({ severity: 'error', path: 'payload.value', message: 'frequency_hz values must be non-negative finite numbers.' });
            } else passedCount++;
            if (payload.voiced !== undefined) {
              if (!Array.isArray(payload.voiced) || payload.voiced.length !== primaryArray.length) {
                issues.push({
                  severity: 'error',
                  path: 'payload.voiced',
                  message: `Voiced flag array length (${Array.isArray(payload.voiced) ? payload.voiced.length : 'not an array'}) must match frequency array length (${primaryArray.length}).`,
                });
              } else if (payload.voiced.some(v => typeof v !== 'boolean')) {
                issues.push({ severity: 'error', path: 'payload.voiced', message: 'Voiced array elements must be booleans.' });
              } else {
                passedCount++;
              }
            }
          } else if (pType === 'object') {
            if (primaryArray.some(v => !isPlainObject(v))) {
              issues.push({ severity: 'error', path: 'payload.value', message: 'Object payload values must be JSON objects.' });
            } else passedCount++;
            if (payload.description !== undefined && typeof payload.description !== 'string') {
              issues.push({ severity: 'error', path: 'payload.description', message: 'Object payload description must be a string.' });
            } else {
              passedCount++;
            }
          } else if (pType === 'relation') {
            if (typeof payload.performance_id !== 'string' || !payload.performance_id) {
              issues.push({ severity: 'error', path: 'payload.performance_id', message: 'Relation payload requires string "performance_id".' });
            } else passedCount++;
            if (primaryArray.some(v => typeof v !== 'string')) {
              issues.push({ severity: 'error', path: 'payload.value', message: 'Relation payload values must be strings.' });
            } else passedCount++;
            if (payload.relation !== undefined) {
              if (!Array.isArray(payload.relation) || payload.relation.length !== primaryArray.length) {
                issues.push({
                  severity: 'error',
                  path: 'payload.relation',
                  message: `Relation types array length must match value array length (${primaryArray.length}).`,
                });
              } else if (payload.relation.some(r => typeof r !== 'string' || !VALID_RELATION_TYPES.has(r))) {
                issues.push({
                  severity: 'error',
                  path: 'payload.relation',
                  message: `Relation values must be one of: ${Array.from(VALID_RELATION_TYPES).join(', ')}.`,
                });
              } else {
                passedCount++;
              }
            }
          } else if (pType === 'ext') {
            if (typeof payload.ext_schema !== 'string' || !payload.ext_schema.trim()) {
              issues.push({ severity: 'error', path: 'payload.ext_schema', message: 'Extension payload requires URI string "ext_schema".' });
            } else passedCount++;
          }
        }
      }
    }
  }

  // 5. extent check & array parallelism
  let extentObservationCount: number | null = null;

  if (ann.extent !== undefined) {
    if (!isPlainObject(ann.extent)) {
      issues.push({ severity: 'error', path: 'extent', message: '"extent" must be an object.' });
    } else {
      const extent = ann.extent as unknown as Record<string, unknown>;
      if (!extent.extent_type || typeof extent.extent_type !== 'string') {
        issues.push({ severity: 'error', path: 'extent.extent_type', message: 'Missing discriminator "extent_type".' });
      } else {
        const eType = extent.extent_type;
        const extentSchemaKey = `extent/${eType}.json`;
        if (!BOPP_SCHEMAS[extentSchemaKey]) {
          issues.push({
            severity: 'error',
            path: 'extent.extent_type',
            message: `Unknown extent_type "${eType}".`,
          });
        } else {
          passedCount++;
          if (checkAdditionalProperties(extent, extentSchemaKey, 'extent', issues)) {
            passedCount++;
          }
        }

        // Required topological flags on all extents
        if (typeof extent.disjoint !== 'boolean') {
          issues.push({ severity: 'error', path: 'extent.disjoint', message: 'Extent requires boolean field "disjoint".' });
        } else if (eType === 'time_uniform' && extent.disjoint !== true) {
          issues.push({ severity: 'error', path: 'extent.disjoint', message: 'time_uniform extent requires "disjoint" to be true.' });
        } else {
          passedCount++;
        }

        if (typeof extent.exhaustive !== 'boolean') {
          issues.push({ severity: 'error', path: 'extent.exhaustive', message: 'Extent requires boolean field "exhaustive".' });
        } else {
          passedCount++;
        }

        if (eType === 'time_uniform') {
          if (typeof extent.start_time !== 'number' || !Number.isFinite(extent.start_time)) {
            issues.push({ severity: 'error', path: 'extent.start_time', message: 'time_uniform requires numeric "start_time".' });
          } else passedCount++;

          if (typeof extent.sampling_period !== 'number' || !Number.isFinite(extent.sampling_period) || extent.sampling_period <= 0) {
            issues.push({ severity: 'error', path: 'extent.sampling_period', message: 'time_uniform requires strictly positive (> 0) numeric "sampling_period".' });
          } else passedCount++;

          extentObservationCount = payloadLength;
        } else {
          // Columnar extent types (exclude scalar Fraction bounds like min_quarter / max_quarter)
          const arrayFields: { name: string; arr: unknown[] }[] = [];
          for (const [k, v] of Object.entries(extent)) {
            if (k !== 'extent_type' && !k.startsWith('min_') && !k.startsWith('max_') && Array.isArray(v)) {
              arrayFields.push({ name: k, arr: v });
            }
          }

          if (arrayFields.length === 0) {
            issues.push({ severity: 'error', path: 'extent', message: `Extent "${eType}" has no columnar arrays.` });
          } else {
            const extentLen = arrayFields[0].arr.length;
            extentObservationCount = extentLen;
            for (const f of arrayFields) {
              if (f.arr.length !== extentLen) {
                issues.push({
                  severity: 'error',
                  path: `extent.${f.name}`,
                  message: `Extent array "${f.name}" length (${f.arr.length}) does not match other extent arrays (${extentLen}).`,
                });
              }
            }

            // Extent vs Payload length parallelism check (BOPP fundamental invariant)
            if (!isMarkerPayload && payloadLength !== null && extentLen !== payloadLength) {
              issues.push({
                severity: 'error',
                path: 'extent',
                message: `Extent length (${extentLen}) does not match parallel Payload length (${payloadLength}). In BOPP, extent and payload arrays must be strictly parallel.`,
              });
            } else if (payloadLength !== null || isMarkerPayload) {
              passedCount++;
            }

            // Specific extent coordinate checks
            if (eType === 'score_quarter' || eType === 'score_interval') {
              const quarters = extent.quarter;
              if (Array.isArray(quarters) && quarters.some(q => !isValidFraction(q, false))) {
                issues.push({ severity: 'error', path: 'extent.quarter', message: 'Score quarter elements must be integer fractions [numerator, denominator >= 1].' });
              } else if (Array.isArray(quarters)) passedCount++;

              if (eType === 'score_interval') {
                const durations = extent.duration;
                if (Array.isArray(durations) && durations.some(d => !isValidFraction(d, true))) {
                  issues.push({ severity: 'error', path: 'extent.duration', message: 'Score interval duration elements must be non-negative fractions [numerator >= 0, denominator >= 1].' });
                } else if (Array.isArray(durations)) passedCount++;
              }
            } else if (eType === 'time_interval' || eType === 'time_frequency_box' || eType.endsWith('_interval')) {
              const durations = extent.duration;
              if (Array.isArray(durations)) {
                const negDur = durations.some(d => typeof d !== 'number' || !Number.isFinite(d) || d < 0);
                if (negDur) {
                  issues.push({ severity: 'error', path: 'extent.duration', message: 'Extent duration values must be non-negative numbers.' });
                } else passedCount++;
              }
            }

            if (eType.startsWith('spherical')) {
              const az = extent.azimuth as unknown[];
              const el = extent.elevation as unknown[];
              const rd = extent.radius as unknown[];
              if (Array.isArray(az) && az.some(v => typeof v !== 'number' || v < -180 || v >= 180)) {
                issues.push({ severity: 'error', path: 'extent.azimuth', message: 'Spherical azimuth must be in range [-180, +180).' });
              } else if (Array.isArray(az)) passedCount++;

              if (typeof extent.max_azimuth === 'number' && (extent.max_azimuth < -180 || extent.max_azimuth >= 180)) {
                issues.push({ severity: 'error', path: 'extent.max_azimuth', message: 'Spherical max_azimuth must be strictly less than 180.' });
              }

              if (Array.isArray(el) && el.some(v => typeof v !== 'number' || v < -90 || v > 90)) {
                issues.push({ severity: 'error', path: 'extent.elevation', message: 'Spherical elevation must be in range [-90, +90].' });
              } else if (Array.isArray(el)) passedCount++;

              if (Array.isArray(rd) && rd.some(v => typeof v !== 'number' || v < 0)) {
                issues.push({ severity: 'error', path: 'extent.radius', message: 'Spherical radius must be non-negative (>= 0).' });
              } else if (Array.isArray(rd)) passedCount++;
            }

            if (eType.startsWith('text')) {
              const offsets = extent.offset as unknown[];
              if (Array.isArray(offsets) && offsets.some(o => typeof o !== 'number' || o < 0 || !Number.isInteger(o))) {
                issues.push({ severity: 'error', path: 'extent.offset', message: 'Text offset must be non-negative integers.' });
              } else if (Array.isArray(offsets)) passedCount++;

              if (eType === 'text_interval') {
                const lengths = extent.length as unknown[];
                if (Array.isArray(lengths) && lengths.some(l => typeof l !== 'number' || l < 0 || !Number.isInteger(l))) {
                  issues.push({ severity: 'error', path: 'extent.length', message: 'Text interval length must be non-negative integers.' });
                } else if (Array.isArray(lengths)) passedCount++;
              }
            }
          }
        }
      }
    }
  } else {
    issues.push({ severity: 'info', path: 'extent', message: 'Extent is omitted (valid in BOPP for ungrounded sequence/document annotations).' });
    passedCount++;
  }

  const effectiveObservationCount = payloadLength !== null ? payloadLength : (extentObservationCount ?? 0);

  // 5b. groupings check & parallelism
  if (ann.groupings !== undefined) {
    if (!Array.isArray(ann.groupings)) {
      issues.push({ severity: 'error', path: 'groupings', message: '"groupings" must be an array.' });
    } else {
      for (let gi = 0; gi < ann.groupings.length; gi++) {
        const grp = ann.groupings[gi] as unknown;
        if (!isPlainObject(grp)) {
          issues.push({ severity: 'error', path: `groupings[${gi}]`, message: 'Grouping item must be an object.' });
        } else {
          if (checkAdditionalProperties(grp, 'grouping.json', `groupings[${gi}]`, issues)) {
            passedCount++;
          }
          if (typeof grp.name !== 'string') {
            issues.push({ severity: 'error', path: `groupings[${gi}].name`, message: 'Grouping requires string "name".' });
          } else passedCount++;

          if (!Array.isArray(grp.ids) || grp.ids.some(id => typeof id !== 'number' || !Number.isInteger(id))) {
            issues.push({ severity: 'error', path: `groupings[${gi}].ids`, message: 'Grouping requires integer array "ids".' });
          } else if (grp.ids.length !== effectiveObservationCount) {
            issues.push({
              severity: 'error',
              path: `groupings[${gi}].ids`,
              message: `Grouping "ids" length (${grp.ids.length}) does not match observation count (${effectiveObservationCount}).`,
            });
          } else {
            passedCount++;
          }

          if (grp.labels !== undefined) {
            if (
              !isPlainObject(grp.labels) ||
              Object.values(grp.labels).some(v => typeof v !== 'number' || !Number.isInteger(v))
            ) {
              issues.push({
                severity: 'error',
                path: `groupings[${gi}].labels`,
                message: 'Grouping "labels" must be an object mapping string names to integer group IDs.',
              });
            } else {
              passedCount++;
            }
          }

          if (typeof grp.disjoint !== 'boolean') {
            issues.push({ severity: 'error', path: `groupings[${gi}].disjoint`, message: 'Grouping requires boolean field "disjoint".' });
          } else if (grp.disjoint && ann.extent === undefined) {
            issues.push({
              severity: 'error',
              path: `groupings[${gi}].disjoint`,
              message: 'Grouping cannot be marked disjoint=true when annotation has no extent.',
            });
          } else {
            passedCount++;
          }

          if (typeof grp.exhaustive !== 'boolean') {
            issues.push({ severity: 'error', path: `groupings[${gi}].exhaustive`, message: 'Grouping requires boolean field "exhaustive".' });
          } else if (grp.exhaustive && ann.extent === undefined) {
            issues.push({
              severity: 'error',
              path: `groupings[${gi}].exhaustive`,
              message: 'Grouping cannot be marked exhaustive=true when annotation has no extent.',
            });
          } else {
            passedCount++;
          }
        }
      }
    }
  }

  // 6. confidence check & parallelism
  if (ann.confidence !== undefined) {
    if (!isPlainObject(ann.confidence)) {
      issues.push({ severity: 'error', path: 'confidence', message: '"confidence" must be an object.' });
    } else {
      const conf = ann.confidence as unknown as Record<string, unknown>;
      if (!conf.confidence_type || typeof conf.confidence_type !== 'string') {
        issues.push({ severity: 'error', path: 'confidence.confidence_type', message: 'Missing discriminator "confidence_type".' });
      } else {
        const cType = conf.confidence_type;
        const confSchemaKey = `confidence/${cType}.json`;
        if (!BOPP_SCHEMAS[confSchemaKey]) {
          issues.push({
            severity: 'error',
            path: 'confidence.confidence_type',
            message: `Unknown confidence_type "${cType}". Must be one of: agreement, likelihood, variance.`,
          });
        } else {
          passedCount++;
          if (checkAdditionalProperties(conf, confSchemaKey, 'confidence', issues)) {
            passedCount++;
          }
        }

        if (!Array.isArray(conf.confidence)) {
          issues.push({ severity: 'error', path: 'confidence.confidence', message: 'Confidence object requires numeric array "confidence".' });
        } else {
          if (conf.confidence.length !== effectiveObservationCount) {
            issues.push({
              severity: 'error',
              path: 'confidence.confidence',
              message: `Confidence array length (${conf.confidence.length}) does not match observation count (${effectiveObservationCount}).`,
            });
          } else {
            passedCount++;
          }

          if (cType === 'likelihood' || cType === 'agreement') {
            const outOfBounds = conf.confidence.some(c => typeof c !== 'number' || !Number.isFinite(c) || c < 0 || c > 1);
            if (outOfBounds) {
              issues.push({ severity: 'error', path: 'confidence.confidence', message: 'Confidence values for likelihood/agreement must be numbers in [0.0, 1.0].' });
            } else {
              passedCount++;
            }
          } else if (cType === 'variance') {
            const negVar = conf.confidence.some(c => typeof c !== 'number' || !Number.isFinite(c) || c < 0);
            if (negVar) {
              issues.push({ severity: 'error', path: 'confidence.confidence', message: 'Variance confidence values must be non-negative numbers (>= 0).' });
            } else {
              passedCount++;
            }
          }

          if (cType === 'agreement') {
            const numAnnotators = conf.num_annotators;
            const numCommon = conf.num_annotators_common;

            if (numAnnotators !== undefined) {
              if (!Array.isArray(numAnnotators) || numAnnotators.length !== conf.confidence.length) {
                issues.push({
                  severity: 'error',
                  path: 'confidence.num_annotators',
                  message: `num_annotators must be an array matching confidence length (${conf.confidence.length}).`,
                });
              } else if (numAnnotators.some(n => typeof n !== 'number' || n < 1 || !Number.isInteger(n))) {
                issues.push({
                  severity: 'error',
                  path: 'confidence.num_annotators',
                  message: 'num_annotators elements must be positive integers (>= 1).',
                });
              } else {
                passedCount++;
              }
            }

            if (numCommon !== undefined) {
              if (typeof numCommon !== 'number' || numCommon < 1 || !Number.isInteger(numCommon)) {
                issues.push({
                  severity: 'error',
                  path: 'confidence.num_annotators_common',
                  message: 'num_annotators_common must be a positive integer (>= 1).',
                });
              } else {
                passedCount++;
              }
            }
          }
        }
      }
    }
  }

  const errors = issues.filter(i => i.severity === 'error').length;
  const warnings = issues.filter(i => i.severity === 'warning').length;
  const isValid = errors === 0;

  const totalChecks = Math.max(1, passedCount + errors + warnings);
  const score = Math.max(0, Math.round((passedCount / totalChecks) * 100));

  return {
    isValid,
    score,
    issues,
    schemaVersion: typeof ann.bopp_version === 'string' ? ann.bopp_version : '1.0',
    checksSummary: {
      passed: passedCount,
      warnings,
      errors,
    },
  };
}
