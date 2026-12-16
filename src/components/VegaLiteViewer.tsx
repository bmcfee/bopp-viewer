/**
 * @license
 * SPDX-License-Identifier: ISC
 * 
 * Interactive Vega-Lite Visualizer Component with Intelligent Media Linking
 * Supports Drag & Drop of Audio & Image files, synchronized playhead,
 * real-time FFT spectrogram rendering, and optical sheet music image overlays.
 */

import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import vegaEmbed, { Result as VegaEmbedResult } from 'vega-embed';
import * as vega from 'vega';
import {
  Play,
  Pause,
  RotateCcw,
  Download,
  Filter,
  Eye,
  Info,
  Music,
  Image as ImageIcon,
  Radio,
  Sparkles,
  Layers,
  X,
  Upload,
  ZoomIn,
  ZoomOut,
  Maximize2,
  ChevronLeft,
  ChevronRight,
  Tag,
  Copy,
  Check,
  FileText,
} from 'lucide-react';
import type { BoppAnnotation, TabularRecord } from '../types/bopp';
import {
  buildBoppVegaLiteSpec,
  type VegaLiteBuilderOptions,
  getVegaViewPlotOrigin,
  getScaleRangeSpan,
  resolveVegaTimelineScaleInfo,
  computeOptimalChartHeight,
  resolveExtentAxis,
  arrayMin,
  arrayMax,
  attachBrushLodListener,
  detectPrimaryYField,
} from '../utils/vegaLiteBuilder';
import { BoppAudioPlayer, isSonifiablePayload } from '../utils/audioSynthesizer';
import { computeSummaryStats } from '../utils/boppParser';
import { getExtentTopology, resolveActiveGrouping } from '../utils/extentTopology';
import { AnnotationMetadataCard } from './AnnotationMetadataCard';
import {
  LinkedMedia,
  checkMediaCompatibility,
  generateDemoSheetMusicUrl,
  generateDemoAudioForAnnotation,
} from '../utils/mediaLinker';
import { renderAudioSpectrogram } from '../utils/spectrogramGenerator';
import { PixelBoxImageOverlay } from './PixelBoxImageOverlay';

interface VegaLiteViewerProps {
  annotation: BoppAnnotation;
  tabularData: TabularRecord[];
  theme: 'light' | 'dark';
  activeGroupingIndex?: number | null;
  onActiveGroupingChange?: (index: number | null) => void;
  customSpec?: Record<string, unknown> | null;
  onClearCustomSpec?: () => void;
  onViewSpecClick: () => void;
}

function getElementOffsetInContainer(el: HTMLElement | null, container: Element | null): [number, number] {
  if (!el) return [0, 0];
  if (container && typeof el.getBoundingClientRect === 'function' && typeof container.getBoundingClientRect === 'function') {
    const elRect = el.getBoundingClientRect();
    const cRect = container.getBoundingClientRect();
    if (elRect.width > 0 || elRect.height > 0) {
      return [elRect.left - cRect.left, elRect.top - cRect.top];
    }
  }
  return [el.offsetLeft || 0, el.offsetTop || 0];
}

export const VegaLiteViewer: React.FC<VegaLiteViewerProps> = ({
  annotation,
  tabularData,
  theme,
  activeGroupingIndex: controlledGroupingIndex,
  onActiveGroupingChange,
  customSpec,
  onClearCustomSpec,
  onViewSpecClick,
}) => {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const plotCardRef = useRef<HTMLDivElement>(null);
  const vegaResultRef = useRef<VegaEmbedResult | null>(null);
  const spectrogramCanvasRef = useRef<HTMLCanvasElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);

  const [containerWidth, setContainerWidth] = useState<number>(760);
  const [plotBounds, setPlotBounds] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  // Vega-Lite composition states: bidirectional confidence filter & active grouping selector
  const [minConfidenceFilter, setMinConfidenceFilter] = useState<number>(0);
  const [maxConfidenceFilter, setMaxConfidenceFilter] = useState<number>(1);
  const [internalGroupingIndex, setInternalGroupingIndex] = useState<number | null>(
    annotation.groupings && annotation.groupings.length > 0 ? 0 : null
  );
  const activeGroupingIndex =
    controlledGroupingIndex !== undefined ? controlledGroupingIndex : internalGroupingIndex;
  const setActiveGroupingIndex = useCallback(
    (next: number | null) => {
      if (onActiveGroupingChange) {
        onActiveGroupingChange(next);
      } else {
        setInternalGroupingIndex(next);
      }
    },
    [onActiveGroupingChange]
  );

  const audioPlayerRef = useRef<BoppAudioPlayer | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const isPlayingRef = useRef<boolean>(false);
  isPlayingRef.current = isPlaying;
  const [currentTime, setCurrentTime] = useState<number>(0);
  const currentTimeRef = useRef<number>(0);
  const lastUiUpdateTimeRef = useRef<number>(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1.0);
  const [linkedMedia, setLinkedMedia] = useState<LinkedMedia | null>(null);
  const linkedMediaRef = useRef<LinkedMedia | null>(null);
  linkedMediaRef.current = linkedMedia;
  const [activeMediaTab, setActiveMediaTab] = useState<'chart' | 'overlay'>('chart');
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [compatibilityNotice, setCompatibilityNotice] = useState<string | null>(null);
  const [showSpectrogram, setShowSpectrogram] = useState<boolean>(true);
  const [spectrogramFreqRange, setSpectrogramFreqRange] = useState<[number, number]>([0, 8000]);
  const [badgeSearchQuery, setBadgeSearchQuery] = useState<string>('');
  const [copiedBadges, setCopiedBadges] = useState<boolean>(false);

  const revokeMediaUrl = useCallback((media: LinkedMedia | null) => {
    if (media?.url && media.url.startsWith('blob:')) {
      URL.revokeObjectURL(media.url);
    }
  }, []);

  // Revoke any active blob URL on unmount
  useEffect(() => {
    return () => {
      revokeMediaUrl(linkedMediaRef.current);
    };
  }, [revokeMediaUrl]);

  // Media link and transient selection state should reset when swapping out annotation data
  const annotationUniqueKey = `${annotation.id ?? ''}_${annotation.media_id ?? ''}_${annotation.payload?.payload_type ?? ''}_${annotation.extent?.extent_type ?? 'none'}`;
  const prevAnnotationUniqueKeyRef = useRef<string>(annotationUniqueKey);

  useEffect(() => {
    if (prevAnnotationUniqueKeyRef.current !== annotationUniqueKey) {
      prevAnnotationUniqueKeyRef.current = annotationUniqueKey;
      if (linkedMediaRef.current?.type === 'audio') {
        audioPlayerRef.current?.setLinkedAudioElement(null);
      }
      revokeMediaUrl(linkedMediaRef.current);
      setLinkedMedia(null);
      setActiveMediaTab('chart');
      setActiveItem(null);
      setIsPlaying(false);
      setCurrentTime(0);
      setPlotBounds(null);
      if (!onActiveGroupingChange) {
        setInternalGroupingIndex(annotation.groupings && annotation.groupings.length > 0 ? 0 : null);
      }
      setBadgeSearchQuery('');
      setMinConfidenceFilter(0);
      setMaxConfidenceFilter(1);
    }
  }, [annotationUniqueKey, annotation.groupings, onActiveGroupingChange, revokeMediaUrl]);

  // Selected / Hovered item details
  const [activeItem, setActiveItem] = useState<TabularRecord | null>(null);

  const extentType = annotation.extent?.extent_type;
  const payloadType = annotation.payload.payload_type;
  const isDark = theme === 'dark';

  // Identify global tags without confidence rating
  const isGlobalNoConfGenres = useMemo(() => {
    const isGlobal = !extentType;
    const isTag = payloadType === 'tag';
    const hasConf = Boolean(annotation.confidence?.confidence_type) && tabularData.some(d => typeof d.confidence === 'number');
    return isGlobal && isTag && !hasConf;
  }, [extentType, payloadType, annotation.confidence?.confidence_type, tabularData]);

  const filteredTabularData = useMemo(() => {
    if (!isGlobalNoConfGenres || !badgeSearchQuery.trim()) return tabularData;
    const q = badgeSearchQuery.trim().toLowerCase();
    return tabularData.filter(d => String(d.value ?? '').toLowerCase().includes(q));
  }, [isGlobalNoConfGenres, badgeSearchQuery, tabularData]);

  const handleCopyAllBadges = useCallback(() => {
    const sortedTags = [...filteredTabularData]
      .map(d => String(d.value ?? ''))
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }));
    navigator.clipboard.writeText(sortedTags.join(', '));
    setCopiedBadges(true);
    setTimeout(() => setCopiedBadges(false), 2000);
  }, [filteredTabularData]);

  // Check if sonification is functionally meaningful for this payload
  const canSonify = useMemo(
    () => isSonifiablePayload(payloadType, extentType),
    [payloadType, extentType]
  );

  const isTimeFrequency =
    extentType === 'time_frequency_box' ||
    payloadType === 'frequency_hz';

  // Summary stats and topology for metric indicators
  const stats = useMemo(() => computeSummaryStats(annotation, tabularData), [annotation, tabularData]);
  const extentTopology = useMemo(() => getExtentTopology(annotation.extent), [annotation.extent]);
  const activeGrouping = useMemo(
    () => resolveActiveGrouping(annotation, activeGroupingIndex),
    [annotation, activeGroupingIndex]
  );
  const isPixelExtent = extentType === 'pixel_box' || extentType === 'pixel';
  const hasTimeline = Boolean(
    extentType?.includes('time') ||
    extentType?.includes('midi') ||
    extentType?.includes('score') ||
    canSonify ||
    linkedMedia?.type === 'audio'
  );
  const measuredDuration = linkedMedia?.duration ?? stats.duration;
  const duration = measuredDuration ?? 10;
  const durationRef = useRef<number>(duration);
  durationRef.current = duration;

  // Measure container width dynamically from outer plot card with a deadband to eliminate loop warnings
  useEffect(() => {
    const cardEl = plotCardRef.current;
    if (!cardEl) return;
    const updateWidth = () => {
      if (isPlayingRef.current) return; // Prevent container width recalculations and view resets during playback
      const el = plotCardRef.current;
      if (!el) return;
      const w = el.clientWidth;
      if (w && w > 280) {
        // Leave 96px padding for the plot container margins and axis labels
        const targetW = Math.max(300, Math.floor(w - 96));
        setContainerWidth(prev => (Math.abs(prev - targetW) >= 16 ? targetW : prev));
      }
    };
    updateWidth();
    const ro = new ResizeObserver(() => {
      updateWidth();
    });
    ro.observe(cardEl);
    return () => ro.disconnect();
  }, []);

  // Playhead updater ref to decouple playback ticks from Vega view lifecycle
  const updatePlayheadRef = useRef<(t?: number) => void>(() => {});
  // Spectrogram updater ref to synchronize zoom/pan with audio FFT
  const updateSpectrogramRef = useRef<() => void>(() => {});

  // Update playhead overlay position smoothly across detail and overview tracks
  const updatePlayhead = useCallback((tSec?: number) => {
    if (!vegaResultRef.current?.view) return;
    const view = vegaResultRef.current.view;
    const root = chartContainerRef.current;
    if (!root) return;
    const embedEl = (root.classList.contains('vega-embed') ? root : (root.querySelector('.vega-embed') as HTMLElement | null)) || root;
    const svg = embedEl?.querySelector('.bopp-playhead-overlay') as SVGSVGElement | null;
    if (!svg) return;

    const detailLine = svg.querySelector('.bopp-detail-playhead-line') as SVGLineElement | null;
    const detailHandle = svg.querySelector('.bopp-detail-playhead-handle') as SVGPolygonElement | null;
    const overviewLine = svg.querySelector('.bopp-overview-playhead-line') as SVGLineElement | null;

    const hasTimeline = Boolean(
      extentType?.includes('time') ||
      extentType?.includes('midi') ||
      extentType?.includes('score') ||
      canSonify ||
      linkedMedia?.type === 'audio'
    );
    if (!hasTimeline) {
      if (detailLine) detailLine.style.display = 'none';
      if (detailHandle) detailHandle.style.display = 'none';
      if (overviewLine) overviewLine.style.display = 'none';
      return;
    }

    const targetTime = typeof tSec === 'number' ? tSec : currentTimeRef.current;

    if (targetTime === null || targetTime === undefined || isNaN(targetTime) || targetTime < 0) {
      if (detailLine) detailLine.style.display = 'none';
      if (detailHandle) detailHandle.style.display = 'none';
      if (overviewLine) overviewLine.style.display = 'none';
      return;
    }

    // Convert time in seconds to axis coordinate
    let coordVal = targetTime;
    if (extentType?.includes('tick') || extentType?.includes('midi')) {
      coordVal = targetTime * 960; // 480 PPQ @ 120 BPM
    } else if (extentType?.includes('quarter') || extentType?.includes('score')) {
      coordVal = targetTime * 2; // 120 BPM = 2 quarters/s
    }

    const canvas = (embedEl.querySelector('canvas') || embedEl.querySelector('svg:not(.bopp-playhead-overlay)')) as HTMLElement | null;
    if (canvas) {
      canvas.style.display = 'block';
    }
    const [canvasOffsetX, canvasOffsetY] = getElementOffsetInContainer(canvas, svg);

    const [originX, originY] = getVegaViewPlotOrigin(view);
    const {
      detailScaleName,
      overviewScaleName,
      isVConcat,
      detailGroup,
      overviewGroup,
    } = resolveVegaTimelineScaleInfo(view);
    if (!detailScaleName) return;

    const detailScale = view.scale(detailScaleName);
    if (!detailScale || typeof detailScale !== 'function') return;

    const fallbackDetailWidth = detailGroup?.width ?? (typeof view.width === 'function' && view.width() > 0 ? view.width() : containerWidth);
    const detailWidth = getScaleRangeSpan(detailScale, fallbackDetailWidth);
    const detailHeight = overviewGroup && isVConcat
      ? Math.max(60, (overviewGroup.y ?? (detailGroup?.y ?? 0) + 220) - (detailGroup?.y ?? 0) - 10)
      : detailGroup?.height ?? (isVConcat ? 220 : typeof view.height === 'function' && view.height() > 0 ? view.height() : 300);
    const detailGroupX = canvasOffsetX + originX + (detailGroup?.x ?? 0);
    const detailGroupY = canvasOffsetY + originY + (detailGroup?.y ?? 0);

    const dom = typeof detailScale.domain === 'function' ? detailScale.domain() : null;
    const minDomain = dom && typeof dom[0] === 'number' ? dom[0] : 0;
    const maxDomain = dom && typeof dom[1] === 'number' ? dom[1] : Infinity;

    const isSpatial = Boolean(extentType?.startsWith('spherical') || extentType?.startsWith('cartesian'));
    const detailRelX = detailScale(coordVal);
    const isInsideDomain = coordVal >= minDomain - 0.0001 && coordVal <= maxDomain + 0.0001;
    const isInsideDetail = !isSpatial && isInsideDomain && typeof detailRelX === 'number' && !isNaN(detailRelX) && detailRelX >= -0.5 && detailRelX <= detailWidth + 0.5;

    if (isInsideDetail && targetTime >= 0) {
      const clampedRelX = Math.max(0, Math.min(detailWidth, detailRelX));
      const lineX = Math.round(detailGroupX + clampedRelX);
      const topY = Math.round(detailGroupY);
      const botY = Math.round(topY + detailHeight);

      if (detailLine) {
        detailLine.style.display = 'block';
        detailLine.setAttribute('x1', String(lineX));
        detailLine.setAttribute('y1', String(topY));
        detailLine.setAttribute('x2', String(lineX));
        detailLine.setAttribute('y2', String(botY));
      }
      if (detailHandle) {
        detailHandle.style.display = 'block';
        detailHandle.setAttribute('points', `${lineX - 5},${topY} ${lineX + 5},${topY} ${lineX},${topY + 6}`);
      }
    } else {
      if (detailLine) detailLine.style.display = 'none';
      if (detailHandle) detailHandle.style.display = 'none';
    }

    // Overview track playhead
    if (overviewGroup && overviewScaleName && targetTime >= 0) {
      const overviewScale = view.scale(overviewScaleName);
      if (overviewScale && typeof overviewScale === 'function') {
        const oDom = typeof overviewScale.domain === 'function' ? overviewScale.domain() : null;
        const oMin = oDom && typeof oDom[0] === 'number' ? oDom[0] : 0;
        const oMax = oDom && typeof oDom[1] === 'number' ? oDom[1] : Infinity;
        const overviewRelX = overviewScale(coordVal);
        const overviewWidth = getScaleRangeSpan(overviewScale, overviewGroup?.width ?? detailWidth);
        const overviewHeight = overviewGroup?.height ?? 56;
        if (coordVal >= oMin - 0.0001 && coordVal <= oMax + 0.0001 && typeof overviewRelX === 'number' && !isNaN(overviewRelX)) {
          const clampedOverviewRelX = Math.max(0, Math.min(overviewWidth, overviewRelX));
          const lineX = Math.round(canvasOffsetX + originX + (overviewGroup.x ?? 0) + clampedOverviewRelX);
          const topY = Math.round(canvasOffsetY + originY + (overviewGroup.y ?? 0));
          const botY = Math.round(topY + overviewHeight);

          if (overviewLine) {
            overviewLine.style.display = 'block';
            overviewLine.setAttribute('x1', String(lineX));
            overviewLine.setAttribute('y1', String(topY));
            overviewLine.setAttribute('x2', String(lineX));
            overviewLine.setAttribute('y2', String(botY));
          }
        } else if (overviewLine) {
          overviewLine.style.display = 'none';
        }
      }
    } else if (overviewLine) {
      overviewLine.style.display = 'none';
    }
  }, [extentType, containerWidth, canSonify, linkedMedia?.type]);

  useEffect(() => {
    updatePlayheadRef.current = updatePlayhead;
  }, [updatePlayhead]);

  // Sync playhead when currentTime state or isPlaying changes (only when idle/paused/scrubbed to prevent tug-of-war)
  useEffect(() => {
    if (!isPlaying) {
      updatePlayhead(currentTime);
    }
  }, [currentTime, isPlaying, updatePlayhead]);

  // Initialize Audio Player
  useEffect(() => {
    const player = new BoppAudioPlayer();
    audioPlayerRef.current = player;

    player.onTimeUpdate(t => {
      currentTimeRef.current = t;
      // Direct 60fps DOM playhead update with zero React scheduling latency
      updatePlayheadRef.current(t);

      // Throttle React state updates to ~12fps to avoid saturating React fiber scheduler
      const now = performance.now();
      if (now - lastUiUpdateTimeRef.current > 75) {
        lastUiUpdateTimeRef.current = now;
        setCurrentTime(t);
      }
    });

    player.onEnded(() => {
      setIsPlaying(false);
      currentTimeRef.current = 0;
      setCurrentTime(0);
      updatePlayheadRef.current(0);
    });

    return () => {
      player.dispose();
    };
  }, []);

  // Update Audio Player data when annotation or linked audio changes
  useEffect(() => {
    if (audioPlayerRef.current) {
      audioPlayerRef.current.loadAnnotation(annotation, tabularData);
      setIsPlaying(false);
      currentTimeRef.current = 0;
      setCurrentTime(0);
      updatePlayheadRef.current(0);
    }
  }, [annotation, tabularData]);

  // Render spectrogram when audio is linked and time-frequency is active, aligned to plotBounds and current scale domain
  const updateSpectrogram = useCallback(() => {
    if (
      !linkedMedia?.audioBuffer ||
      !isTimeFrequency ||
      !spectrogramCanvasRef.current ||
      !plotBounds
    ) {
      return;
    }
    const view = vegaResultRef.current?.view;
    let startT = 0;
    let endT = linkedMedia.duration || 12;
    let minF = 0;
    let maxF = 8000;

    if (view) {
      const { detailScaleName, detailYScaleName } = resolveVegaTimelineScaleInfo(view);
      const scX = detailScaleName ? view.scale(detailScaleName) : null;
      if (scX && typeof scX.domain === 'function') {
        const dom = scX.domain();
        if (dom && typeof dom[0] === 'number') startT = dom[0];
        if (dom && typeof dom[1] === 'number') endT = dom[1];
      }

      const scY = detailYScaleName ? view.scale(detailYScaleName) : null;
      if (scY && typeof scY.domain === 'function') {
        const yDom = scY.domain();
        if (yDom && typeof yDom[0] === 'number') minF = yDom[0];
        if (yDom && typeof yDom[1] === 'number') maxF = yDom[1];
      }
    }

    setSpectrogramFreqRange([Math.round(minF), Math.round(maxF)]);
    renderAudioSpectrogram(linkedMedia.audioBuffer, spectrogramCanvasRef.current, {
      width: plotBounds.width,
      height: plotBounds.height,
      maxFreqHz: maxF,
      minFreqHz: minF,
      startTimeSec: startT,
      endTimeSec: endT,
      colormap: 'magma',
    });
  }, [linkedMedia?.audioBuffer, linkedMedia?.duration, isTimeFrequency, plotBounds]);

  useEffect(() => {
    updateSpectrogramRef.current = updateSpectrogram;
    updateSpectrogram();
  }, [updateSpectrogram]);

  // Handle Play/Pause
  const togglePlay = () => {
    if (!audioPlayerRef.current) return;
    if (isPlaying) {
      audioPlayerRef.current.pause();
      setIsPlaying(false);
      setCurrentTime(currentTimeRef.current);
      updatePlayheadRef.current(currentTimeRef.current);
    } else {
      audioPlayerRef.current.play();
      setIsPlaying(true);
    }
  };

  const handleSeek = useCallback((newTime: number) => {
    const clamped = Math.max(0, Math.min(durationRef.current, newTime));
    currentTimeRef.current = clamped;
    setCurrentTime(clamped);
    audioPlayerRef.current?.seek(clamped);
    updatePlayheadRef.current(clamped);
  }, []);

  const handleResetPlayback = () => {
    audioPlayerRef.current?.stop();
    setIsPlaying(false);
    currentTimeRef.current = 0;
    setCurrentTime(0);
    updatePlayheadRef.current(0);
  };

  const handleSpeedChange = (spd: number) => {
    setPlaybackSpeed(spd);
    audioPlayerRef.current?.setSpeed(spd);
  };

  const handleZoomPreset = (mode: 'all' | 'in' | 'out' | 'left' | 'right') => {
    if (!vegaResultRef.current?.view) return;
    const view = vegaResultRef.current.view;
    try {
      if (typeof view.signal === 'function') {
        try { view.signal('grid', {}); } catch {}
      }

      const actualXField = extentType?.includes('tick') || extentType?.includes('midi')
        ? 'tick'
        : extentType?.includes('quarter') || extentType?.includes('score')
        ? 'quarter'
        : 'time';

      const brushStore = view.data('brush_store');
      let minX = 0;
      let maxX = typeof duration === 'number' && duration > 0 ? duration : 10;
      if (tabularData && tabularData.length > 0) {
        const startVals = tabularData
          .map(d => typeof d[actualXField] === 'number' ? (d[actualXField] as number) : null)
          .filter((v): v is number => v !== null);
        const endVals = tabularData
          .map(d => {
            const s = typeof d[actualXField] === 'number' ? (d[actualXField] as number) : null;
            if (s === null) return null;
            const dur = typeof d.duration === 'number' ? (d.duration as number) : 0;
            return s + dur;
          })
          .filter((v): v is number => v !== null);
        if (startVals.length > 0 && endVals.length > 0) {
          minX = Math.min(0, arrayMin(startVals, 0));
          maxX = arrayMax(endVals, maxX);
          if (maxX <= minX) maxX = minX + 1;
        }
      }

      let cStart = minX;
      let cEnd = maxX;

      if (brushStore && brushStore.length && brushStore[0]?.values?.[0]) {
        const val = brushStore[0].values[0];
        if (typeof val[0] === 'number') cStart = val[0];
        if (typeof val[1] === 'number') cEnd = val[1];
      } else {
        try {
          const currentBrushSig = typeof view.signal === 'function' ? (view.signal('brush') as any) : null;
          if (currentBrushSig && currentBrushSig[actualXField] && Array.isArray(currentBrushSig[actualXField])) {
            const [bs, be] = currentBrushSig[actualXField];
            if (typeof bs === 'number') cStart = bs;
            if (typeof be === 'number') cEnd = be;
          }
        } catch {}
      }

      const span = Math.max(0.5, cEnd - cStart);
      const mid = (cStart + cEnd) / 2;

      let nextStart = cStart;
      let nextEnd = cEnd;

      if (mode === 'all') {
        nextStart = minX;
        nextEnd = maxX;
      } else if (mode === 'in') {
        const nextSpan = Math.max(1.0, span / 2);
        nextStart = Math.max(minX, mid - nextSpan / 2);
        nextEnd = Math.min(maxX, mid + nextSpan / 2);
      } else if (mode === 'out') {
        const nextSpan = Math.min(maxX - minX, span * 2);
        nextStart = Math.max(minX, mid - nextSpan / 2);
        nextEnd = Math.min(maxX, mid + nextSpan / 2);
      } else if (mode === 'left') {
        const shift = span * 0.35;
        nextStart = Math.max(minX, cStart - shift);
        nextEnd = Math.min(maxX, nextStart + span);
      } else if (mode === 'right') {
        const shift = span * 0.35;
        nextEnd = Math.min(maxX, cEnd + shift);
        nextStart = Math.max(minX, nextEnd - span);
      }

      const storeField = brushStore?.[0]?.fields?.[0]?.field || actualXField;
      const unit = brushStore?.[0]?.unit || 'concat_1_layer_0';
      const fields = brushStore?.[0]?.fields || [{ field: storeField, channel: 'x', type: 'R' }];
      const cs = vega.changeset().remove(() => true).insert([{
        unit,
        fields,
        values: [[nextStart, nextEnd]],
      }]);
      view.change('brush_store', cs);
      try {
        view.signal('brush', { [storeField]: [nextStart, nextEnd] });
      } catch {}
      try {
        const xSc = (view as any).scale?.('concat_1_x');
        if (typeof xSc === 'function') {
          view.signal('brush_x', [xSc(nextStart), xSc(nextEnd)]);
        }
      } catch {}
      view.runAsync().then(() => {
        updatePlayheadRef.current();
        updateSpectrogramRef.current();
      });
    } catch (e) {
      console.warn('Zoom preset error:', e);
    }
  };

  const optimalChartHeight = useMemo(
    () =>
      computeOptimalChartHeight(annotation, tabularData.length, {
        activeGroupingIndex,
        isGlobalNoConfGenres,
        filteredRowCount: filteredTabularData.length,
        containerWidth,
      }),
    [annotation, tabularData.length, activeGroupingIndex, isGlobalNoConfGenres, filteredTabularData.length, containerWidth]
  );

  // Build the Vega-Lite specification - decoupled from currentTime to prevent view re-embedding during playback
  const vegaSpec = useMemo(() => {
    if (customSpec) return customSpec;
    const options: VegaLiteBuilderOptions = {
      theme,
      colorScheme: 'mir_eval_fifths',
      confidenceChannel: 'meter',
      minConfidenceFilter,
      maxConfidenceFilter,
      enableOverviewBrush: true,
      enableZoomPan: true,
      showLabels: true,
      currentTime: null, // Playhead cursor is rendered via high-performance SVG overlay for glitch-free timeline zooming during playback
      chartWidth: containerWidth,
      chartHeight: optimalChartHeight,
      activeGroupingIndex,
    };
    return buildBoppVegaLiteSpec(annotation, isGlobalNoConfGenres ? filteredTabularData : tabularData, options);
  }, [
    customSpec,
    annotation,
    isGlobalNoConfGenres,
    filteredTabularData,
    tabularData,
    theme,
    minConfidenceFilter,
    maxConfidenceFilter,
    containerWidth,
    optimalChartHeight,
    activeGroupingIndex,
  ]);

  // Embed Vega-Lite into DOM
  useEffect(() => {
    let isMounted = true;
    if (!chartContainerRef.current) return;

    if (vegaResultRef.current) {
      vegaResultRef.current.finalize();
      vegaResultRef.current = null;
    }
    chartContainerRef.current.innerHTML = '';

    const embedOptions = {
      actions: false,
      renderer: 'canvas' as const,
      hover: true,
      tooltip: true,
    };

    let detachLod: (() => void) | null = null;

    vegaEmbed(chartContainerRef.current, vegaSpec as unknown as any, embedOptions)
      .then(res => {
        if (!isMounted) {
          res.finalize();
          return;
        }
        vegaResultRef.current = res;

        // Attach dynamic viewport LOD brush listener for large/dense timelines
        if (!customSpec) {
          const lodSource = isGlobalNoConfGenres ? filteredTabularData : tabularData;
          const axis = resolveExtentAxis(annotation.extent?.extent_type, lodSource);
          const yField = detectPrimaryYField(annotation.payload?.payload_type, lodSource[0]);
          detachLod = attachBrushLodListener(res.view, lodSource, axis.xField, yField);
        }

        // Attach high-performance SVG playhead overlay to .vega-embed container
        const root = chartContainerRef.current;
        const embedContainer = root ? ((root.classList.contains('vega-embed') ? root : (root.querySelector('.vega-embed') as HTMLElement | null)) || root) : null;
        if (embedContainer) {
          embedContainer.style.position = 'relative';
          let svgOverlay = embedContainer.querySelector('.bopp-playhead-overlay') as SVGSVGElement | null;
          if (!svgOverlay) {
            svgOverlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svgOverlay.setAttribute('class', 'bopp-playhead-overlay');
            svgOverlay.style.position = 'absolute';
            svgOverlay.style.top = '0';
            svgOverlay.style.left = '0';
            svgOverlay.style.width = '100%';
            svgOverlay.style.height = '100%';
            svgOverlay.style.pointerEvents = 'none';
            svgOverlay.style.zIndex = '25';
            svgOverlay.style.overflow = 'hidden';

            const dLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            dLine.setAttribute('class', 'bopp-detail-playhead-line');
            dLine.setAttribute('stroke', isDark ? '#f87171' : '#ef4444');
            dLine.setAttribute('stroke-width', '2');
            dLine.setAttribute('stroke-dasharray', '4 2');
            dLine.style.pointerEvents = 'none';
            dLine.style.display = 'none';
            svgOverlay.appendChild(dLine);

            const dHandle = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
            dHandle.setAttribute('class', 'bopp-detail-playhead-handle');
            dHandle.setAttribute('fill', isDark ? '#f87171' : '#ef4444');
            dHandle.style.pointerEvents = 'none';
            dHandle.style.display = 'none';
            svgOverlay.appendChild(dHandle);

            const oLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            oLine.setAttribute('class', 'bopp-overview-playhead-line');
            oLine.setAttribute('stroke', isDark ? '#f87171' : '#ef4444');
            oLine.setAttribute('stroke-width', '2');
            oLine.setAttribute('stroke-opacity', '0.9');
            oLine.style.pointerEvents = 'none';
            oLine.style.display = 'none';
            svgOverlay.appendChild(oLine);

            embedContainer.appendChild(svgOverlay);
          }
        }

        // Measure exact inner plot area bounds for precision spectrogram overlay
        try {
          const [originX, originY] = getVegaViewPlotOrigin(res.view);
          const { detailScaleName, detailGroup } = resolveVegaTimelineScaleInfo(res.view);
          const detailScale = detailScaleName ? res.view.scale(detailScaleName) : null;
          const fallbackW = detailGroup?.width ?? (typeof res.view.width === 'function' && res.view.width() > 0 ? res.view.width() : containerWidth);
          const w = getScaleRangeSpan(detailScale, fallbackW);
          const h = detailGroup?.height ?? (typeof res.view.height === 'function' && res.view.height() > 0 ? res.view.height() : 240);
          const canvas = (embedContainer?.querySelector('canvas') || embedContainer?.querySelector('svg:not(.bopp-playhead-overlay)')) as HTMLElement | null;
          const [canvasOffsetX, canvasOffsetY] = getElementOffsetInContainer(canvas, root);
          const nextBounds = {
            left: Math.round(canvasOffsetX + originX + (detailGroup?.x ?? 0)),
            top: Math.round(canvasOffsetY + originY + (detailGroup?.y ?? 0)),
            width: Math.round(w),
            height: Math.round(h),
          };
          setPlotBounds(prev => {
            if (
              prev &&
              prev.left === nextBounds.left &&
              prev.top === nextBounds.top &&
              prev.width === nextBounds.width &&
              prev.height === nextBounds.height
            ) {
              return prev;
            }
            return nextBounds;
          });
        } catch {}

        // Listen for brush signal updates so playhead moves along with interactive zooms/pans in real time
        try {
          const onBrushChange = () => {
            requestAnimationFrame(() => {
              updatePlayheadRef.current();
              updateSpectrogramRef.current();
            });
          };
          res.view.addSignalListener('brush', onBrushChange);
          try {
            res.view.addDataListener('brush_store', onBrushChange);
          } catch {}
        } catch {}

        // Initial playhead position render
        updatePlayheadRef.current(currentTimeRef.current);

        // Listen for clicks anywhere on the display to seek playhead
        res.view.addEventListener('click', (event: any, item: any) => {
          const { detailScaleName, isVConcat, detailGroup, overviewScaleName, overviewGroup } = resolveVegaTimelineScaleInfo(res.view);

          // If clicked within overview navigator or brush window, ignore seek so brush dragging is uninterrupted!
          const isOverviewMark = item?.mark?.name?.includes('brush') ||
            (isVConcat && overviewScaleName && item?.mark?.name?.includes(overviewScaleName.replace('_x', '')));
          if (isOverviewMark) {
            return;
          }

          if (item && item.datum) {
            setActiveItem(item.datum as TabularRecord);
          }

          const isSpatial = Boolean(extentType?.startsWith('spherical') || extentType?.startsWith('cartesian'));
          if (isSpatial) return;

          // Calculate exact clicked time anywhere in the detail plot
          try {
            const canvas = (root?.querySelector('canvas') as HTMLCanvasElement | null) || (root?.querySelector('svg:not(.bopp-playhead-overlay)') as SVGElement | null);
            if (canvas && event && typeof event.clientX === 'number') {
              const rect = canvas.getBoundingClientRect();
              const mx = event.clientX - rect.left;
              const my = event.clientY - rect.top;
              const [originX, originY] = getVegaViewPlotOrigin(res.view);

              const sc = detailScaleName ? res.view.scale(detailScaleName) : null;
              const fallbackDetailWidth = detailGroup?.width ?? (typeof res.view.width === 'function' && res.view.width() > 0 ? res.view.width() : containerWidth);
              const detailWidth = getScaleRangeSpan(sc, fallbackDetailWidth);
              const detailTopY = originY + (detailGroup?.y ?? 0);
              const detailBottomY = overviewGroup && isVConcat
                ? originY + (overviewGroup.y ?? (detailGroup?.y ?? 0) + 220) - 10
                : detailTopY + (detailGroup?.height ?? (isVConcat ? 220 : typeof res.view.height === 'function' && res.view.height() > 0 ? res.view.height() : 300));
              const detailGroupX = originX + (detailGroup?.x ?? 0);

              // Only seek if clicked within the detail plot bounds
              if (
                mx >= detailGroupX &&
                mx <= detailGroupX + detailWidth &&
                my >= detailTopY &&
                my <= detailBottomY
              ) {
                if (sc && typeof sc.invert === 'function') {
                  const clickedCoord = sc.invert(mx - detailGroupX);
                  if (typeof clickedCoord === 'number' && !isNaN(clickedCoord)) {
                    let clickedTime = clickedCoord;
                    if (detailScaleName?.includes('tick') || extentType?.includes('tick') || extentType?.includes('midi')) {
                      clickedTime = clickedCoord / 960;
                    } else if (detailScaleName?.includes('quarter') || extentType?.includes('quarter') || extentType?.includes('score')) {
                      clickedTime = clickedCoord * 0.5;
                    }
                    handleSeek(clickedTime);
                    return;
                  }
                }
              }
            }
          } catch {}

          // Fallback to item datum start time if exact mouse coordinates could not be inverted
          if (item && item.datum) {
            let itemSec: number | null = null;
            if (typeof item.datum.time === 'number') {
              itemSec = item.datum.time;
            } else if (typeof item.datum.tick === 'number') {
              itemSec = item.datum.tick / 960;
            } else if (typeof item.datum.quarter === 'number') {
              itemSec = item.datum.quarter * 0.5;
            }
            if (itemSec !== null && !isNaN(itemSec)) {
              handleSeek(itemSec);
            }
          }
        });
      })
      .catch(err => {
        console.error('Vega-Lite render error:', err);
      });

    return () => {
      isMounted = false;
      if (detachLod) {
        detachLod();
        detachLod = null;
      }
      if (vegaResultRef.current) {
        vegaResultRef.current.finalize();
        vegaResultRef.current = null;
      }
    };
  }, [vegaSpec, handleSeek]);

  // Media Linking Logic
  const handleProcessMediaFile = async (file: File) => {
    const check = checkMediaCompatibility(file.type, file.name, annotation);
    if (!check.compatible) {
      setCompatibilityNotice(`${check.title}: ${check.description}`);
      setTimeout(() => setCompatibilityNotice(null), 6000);
      return;
    }

    revokeMediaUrl(linkedMediaRef.current);
    const url = URL.createObjectURL(file);

    if (check.mediaType === 'audio') {
      const audioEl = new Audio(url);
      audioEl.preload = 'auto';

      let audioBuffer: AudioBuffer | undefined = undefined;
      try {
        if (audioPlayerRef.current) {
          const audioCtx = audioPlayerRef.current.getAudioContext();
          const arrayBuf = await file.arrayBuffer();
          audioBuffer = await audioCtx.decodeAudioData(arrayBuf);
        }
      } catch (e) {
        console.warn('Could not decode audio buffer for spectrogram:', e);
      }

      audioEl.onloadedmetadata = () => {
        const dur = audioEl.duration;
        const validDur = isNaN(dur) ? undefined : dur;
        setLinkedMedia({
          type: 'audio',
          file,
          url,
          name: file.name,
          size: file.size,
          duration: validDur,
          audioBuffer,
        });
        audioPlayerRef.current?.setLinkedAudioElement(audioEl, validDur);
        updatePlayheadRef.current(currentTimeRef.current);
      };

      // Fallback if metadata already ready
      setLinkedMedia({
        type: 'audio',
        file,
        url,
        name: file.name,
        size: file.size,
        audioBuffer,
      });
      audioPlayerRef.current?.setLinkedAudioElement(audioEl);
      updatePlayheadRef.current(currentTimeRef.current);
    } else if (check.mediaType === 'image') {
      setLinkedMedia({
        type: 'image',
        file,
        url,
        name: file.name,
        size: file.size,
      });
      setActiveMediaTab('overlay');
    }
  };

  // Drag & Drop handlers
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);

    const file = e.dataTransfer.files?.[0];
    if (file) {
      handleProcessMediaFile(file);
    }
  };

  // Quick Demo Media loader
  const handleLoadDemoSheetMusic = () => {
    revokeMediaUrl(linkedMediaRef.current);
    const url = generateDemoSheetMusicUrl();
    setLinkedMedia({
      type: 'image',
      file: null,
      url,
      name: 'Prelude_in_C_Major_SheetMusic.svg',
      size: 14200,
    });
    setActiveMediaTab('overlay');
  };

  const handleLoadDemoAudio = async () => {
    revokeMediaUrl(linkedMediaRef.current);
    const demo = generateDemoAudioForAnnotation(annotation);
    const audioEl = new Audio(demo.url);

    let audioBuffer: AudioBuffer | undefined = undefined;
    try {
      if (audioPlayerRef.current) {
        const audioCtx = audioPlayerRef.current.getAudioContext();
        const res = await fetch(demo.url);
        const arrayBuf = await res.arrayBuffer();
        audioBuffer = await audioCtx.decodeAudioData(arrayBuf);
      }
    } catch (e) {
      console.warn('Failed to decode demo audio buffer:', e);
    }

    setLinkedMedia({
      type: 'audio',
      file: null,
      url: demo.url,
      name: demo.name,
      size: 450000,
      duration: demo.duration,
      audioBuffer,
    });
    audioPlayerRef.current?.setLinkedAudioElement(audioEl, demo.duration);
    updatePlayheadRef.current(currentTimeRef.current);
  };

  const handleUnlinkMedia = () => {
    if (linkedMedia?.type === 'audio') {
      audioPlayerRef.current?.setLinkedAudioElement(null);
    }
    revokeMediaUrl(linkedMedia);
    setLinkedMedia(null);
    setActiveMediaTab('chart');
  };

  // Export functions
  const handleExportPng = async () => {
    if (!vegaResultRef.current) return;
    const url = await vegaResultRef.current.view.toImageURL('png');
    const link = document.createElement('a');
    link.download = `${annotation.media_id.replace(/[^a-zA-Z0-9]/g, '_')}_visualization.png`;
    link.href = url;
    link.click();
  };

  const handleExportSvg = async () => {
    if (!vegaResultRef.current) return;
    const svgStr = await vegaResultRef.current.view.toSVG();
    const blob = new Blob([svgStr], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `${annotation.media_id.replace(/[^a-zA-Z0-9]/g, '_')}_visualization.svg`;
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`flex-1 flex flex-col h-full bg-slate-50 dark:bg-neutral-900 overflow-y-auto relative ${
        isDragOver ? 'ring-4 ring-blue-500 ring-inset bg-blue-50/20' : ''
      }`}
    >
      {/* Hidden file input for linking media */}
      <input
        ref={mediaInputRef}
        type="file"
        accept="audio/*,image/*,.mp3,.wav,.ogg,.flac,.m4a,.png,.jpg,.jpeg,.svg,.webp"
        className="hidden"
        onChange={e => {
          const f = e.target.files?.[0];
          if (f) handleProcessMediaFile(f);
          e.target.value = '';
        }}
      />

      {/* Drag & Drop Overlay Indicator */}
      {isDragOver && (
        <div className="absolute inset-0 bg-blue-600/20 backdrop-blur-xs flex flex-col items-center justify-center z-50 pointer-events-none">
          <div className="p-6 bg-white dark:bg-neutral-900 rounded-xl shadow-2xl border-2 border-dashed border-blue-500 flex flex-col items-center gap-2 text-center">
            <Upload className="w-10 h-10 text-blue-600 animate-bounce" />
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Drop Media Object to Link with BOPP
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">
              Temporal annotations link with audio files (.mp3, .wav) for playback & spectrograms. Optical annotations link with images (.png, .jpg).
            </p>
          </div>
        </div>
      )}

      {/* Incompatibility Notification Banner */}
      {compatibilityNotice && (
        <div className="bg-amber-600 text-white px-4 py-2 text-xs flex items-center justify-between shadow-md z-40">
          <span>{compatibilityNotice}</span>
          <button
            onClick={() => setCompatibilityNotice(null)}
            className="ml-3 hover:text-amber-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Visualizer Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 border-b border-slate-300 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-xs">
        {/* Metric Badges */}
        <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300 font-mono">
          <span className="font-bold text-slate-900 dark:text-slate-100">{stats.rowCount}</span>
          <span className="text-slate-500">events</span>
          <span className="text-slate-300 dark:text-neutral-700">·</span>
          <span>extent:</span>
          <span className="text-amber-700 dark:text-amber-400 font-semibold">{stats.extentType}</span>
          <span className="text-slate-300 dark:text-neutral-700">·</span>
          <span>payload:</span>
          <span className="text-blue-700 dark:text-blue-400 font-semibold">{stats.payloadType}</span>
          {stats.confidenceType && (
            <>
              <span className="text-slate-300 dark:text-neutral-700">·</span>
              <span>conf:</span>
              <span className="text-slate-900 dark:text-slate-100 font-bold">{stats.confidenceType}</span>
            </>
          )}
          {measuredDuration !== null && (
            <>
              <span className="text-slate-300 dark:text-neutral-700">·</span>
              <span>span:</span>
              <span className="tabular-nums font-semibold">{measuredDuration.toFixed(2)}s</span>
            </>
          )}
        </div>

        {/* Media Linking & View Actions */}
        <div className="flex items-center gap-1.5">
          {/* Media Link button */}
          <button
            onClick={() => mediaInputRef.current?.click()}
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-300 dark:border-blue-800 rounded hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors shadow-2xs"
            title="Link external audio or image file to this annotation"
          >
            {isPixelExtent ? (
              <ImageIcon className="w-3.5 h-3.5" />
            ) : (
              <Music className="w-3.5 h-3.5" />
            )}
            <span>Link Media</span>
          </button>

          {/* Quick Demo Media Shortcuts */}
          {isPixelExtent && !linkedMedia && (
            <button
              onClick={handleLoadDemoSheetMusic}
              className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-800 rounded hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
              title="Load demo sheet music image to test bounding box alignment"
            >
              <Sparkles className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
              <span>Demo Sheet</span>
            </button>
          )}

          {canSonify && !linkedMedia && (
            <button
              onClick={handleLoadDemoAudio}
              className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 rounded hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors"
              title="Attach demo recorded audio to test playhead synchronization"
            >
              <Sparkles className="w-3 h-3 text-amber-600 dark:text-amber-400" />
              <span>Demo Audio</span>
            </button>
          )}

          {/* Toggle View Mode for Pixel / Pixel Box Annotations */}
          {isPixelExtent && linkedMedia?.type === 'image' && (
            <div className="flex items-center rounded border border-slate-300 dark:border-neutral-700 overflow-hidden text-xs">
              <button
                onClick={() => setActiveMediaTab('chart')}
                className={`px-2 py-1 font-medium ${
                  activeMediaTab === 'chart'
                    ? 'bg-blue-600 text-white'
                    : 'bg-white dark:bg-neutral-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                Chart
              </button>
              <button
                onClick={() => setActiveMediaTab('overlay')}
                className={`px-2 py-1 font-medium ${
                  activeMediaTab === 'overlay'
                    ? 'bg-blue-600 text-white'
                    : 'bg-white dark:bg-neutral-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                Image Overlay
              </button>
            </div>
          )}

          <button
            onClick={onViewSpecClick}
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded hover:bg-slate-100 dark:hover:bg-neutral-700 transition-colors shadow-2xs"
          >
            <Eye className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
            <span>Edit Spec JSON</span>
          </button>
          <button
            onClick={handleExportPng}
            className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded hover:bg-slate-200 dark:hover:bg-neutral-800 transition-colors"
            title="Export as PNG image"
          >
            <Download className="w-3 h-3" />
            <span>PNG</span>
          </button>
          <button
            onClick={handleExportSvg}
            className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded hover:bg-slate-200 dark:hover:bg-neutral-800 transition-colors"
            title="Export as SVG vector"
          >
            <Download className="w-3 h-3" />
            <span>SVG</span>
          </button>
        </div>
      </div>

      {/* Custom Spec Override Banner */}
      {customSpec && (
        <div className="px-4 py-1.5 bg-indigo-50 dark:bg-indigo-950/40 border-b border-indigo-200 dark:border-indigo-900/60 flex items-center justify-between text-xs">
          <span className="font-medium text-indigo-900 dark:text-indigo-200">
            Rendering custom Vega-Lite specification from the Spec Editor.
          </span>
          {onClearCustomSpec && (
            <button
              onClick={onClearCustomSpec}
              className="text-xs text-indigo-700 dark:text-indigo-300 hover:underline font-semibold"
            >
              Restore Generated Spec
            </button>
          )}
        </div>
      )}

      {/* Linked Media Status Badge (if media is currently attached) */}
      {linkedMedia && (
        <div className="px-4 py-1.5 bg-blue-50 dark:bg-blue-950/40 border-b border-blue-200 dark:border-blue-900/60 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            {linkedMedia.type === 'audio' ? (
              <Music className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            ) : (
              <ImageIcon className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            )}
            <span className="font-semibold text-slate-900 dark:text-white">
              Linked {linkedMedia.type === 'audio' ? 'Audio Source' : 'Image Document'}:
            </span>
            <span className="font-mono text-blue-700 dark:text-blue-300 font-bold">{linkedMedia.name}</span>
            {linkedMedia.duration && (
              <span className="text-slate-500 font-mono">({linkedMedia.duration.toFixed(2)}s)</span>
            )}
          </div>
          <button
            onClick={handleUnlinkMedia}
            className="text-xs text-red-600 dark:text-red-400 hover:underline font-medium"
          >
            Unlink Media
          </button>
        </div>
      )}

      {/* Meaningful, Expandable Annotation Metadata Box */}
      <AnnotationMetadataCard annotation={annotation} theme={theme} />

      {/* Main Visualization Viewport or Image Overlay View */}
      {activeMediaTab === 'overlay' && linkedMedia?.type === 'image' ? (
        <div className="p-4 flex-1 flex flex-col min-h-0">
          <PixelBoxImageOverlay
            annotation={annotation}
            tabularData={tabularData}
            imageUrl={linkedMedia.url}
            imageName={linkedMedia.name}
            theme={theme}
            onUnlinkImage={handleUnlinkMedia}
            activeGroupingIndex={activeGroupingIndex}
          />
        </div>
      ) : (
        <div className="p-4 flex-1 flex flex-col min-h-0">
          <div
            ref={plotCardRef}
            className={`w-full flex-1 bg-white dark:bg-neutral-950 rounded-lg border border-slate-300 dark:border-neutral-800 p-4 flex flex-col justify-start overflow-x-auto shadow-2xs relative ${
              isGlobalNoConfGenres ? 'min-h-[180px]' : 'min-h-[420px]'
            }`}
          >
            {/* Interactive Badge Controls Toolbar for Global Genres/Tags without confidence */}
            {isGlobalNoConfGenres && (
              <div className="mb-4 pb-3 border-b border-slate-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-3 text-xs w-full">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-md bg-blue-50 dark:bg-blue-950/80 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800/60">
                    <Tag className="w-3.5 h-3.5" />
                  </div>
                  <div className="flex flex-col">
                    <span className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <span>Alphabetized Badges Collection</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-100 dark:bg-neutral-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-neutral-700">
                        {filteredTabularData.length}{badgeSearchQuery ? ` / ${tabularData.length}` : ''}
                      </span>
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Alphabetized global classification tags (replaces redundant 100% bars)
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {tabularData.length > 4 && (
                    <div className="relative">
                      <input
                        type="text"
                        placeholder="Filter badges..."
                        value={badgeSearchQuery}
                        onChange={e => setBadgeSearchQuery(e.target.value)}
                        className="px-2.5 py-1 text-xs bg-slate-50 dark:bg-neutral-850 border border-slate-300 dark:border-neutral-700 rounded text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500 w-36 sm:w-44"
                      />
                      {badgeSearchQuery && (
                        <button
                          onClick={() => setBadgeSearchQuery('')}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  )}

                  <button
                    onClick={handleCopyAllBadges}
                    className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded hover:bg-slate-200 dark:hover:bg-neutral-700 transition-colors shadow-2xs cursor-pointer"
                    title="Copy all alphabetized tags as a comma-separated list"
                  >
                    {copiedBadges ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedBadges ? 'Copied!' : 'Copy All'}</span>
                  </button>
                </div>
              </div>
            )}

            <div className="w-full flex items-center justify-start md:justify-center">
              <div className="relative inline-block">
                {/* Underlying Spectrogram Overlay / Placeholder (positioned directly behind the plot marks) */}
                {isTimeFrequency && showSpectrogram && plotBounds && (
                  <div
                    style={{
                      position: 'absolute',
                      left: `${plotBounds.left}px`,
                      top: `${plotBounds.top}px`,
                      width: `${plotBounds.width}px`,
                      height: `${plotBounds.height}px`,
                      zIndex: 1,
                      pointerEvents: linkedMedia?.audioBuffer ? 'none' : 'auto',
                    }}
                    className="overflow-hidden rounded-xs"
                  >
                    {linkedMedia?.audioBuffer ? (
                      <div className="w-full h-full relative">
                        <canvas
                          ref={spectrogramCanvasRef}
                          width={plotBounds.width}
                          height={plotBounds.height}
                          className="w-full h-full block opacity-85"
                        />
                        <div className="absolute bottom-1 right-1.5 px-1.5 py-0.5 rounded bg-black/60 text-[10px] font-mono text-white/90 backdrop-blur-xs flex items-center gap-1">
                          <Radio className="w-3 h-3 text-emerald-400" />
                          <span>STFT Spectrogram ({spectrogramFreqRange[0].toLocaleString()}–{spectrogramFreqRange[1].toLocaleString()} Hz)</span>
                        </div>
                      </div>
                    ) : (
                      <div className="w-full h-full relative pointer-events-none">
                        {/* Compact Corner Hint Badge - leaves plot data 100% visible */}
                        <div className="absolute top-2.5 right-2.5 pointer-events-auto bg-white/95 dark:bg-neutral-900/95 backdrop-blur-md border border-slate-200/90 dark:border-neutral-700/90 shadow-md rounded-lg p-2.5 max-w-[270px] text-left transition-all z-20">
                          <div className="flex items-center gap-1.5 mb-1 text-blue-600 dark:text-blue-400">
                            <Radio className="w-3.5 h-3.5" />
                            <span className="font-bold text-[11px] tracking-wide text-slate-800 dark:text-slate-200">
                              Spectrogram Overlay
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight mb-2">
                            Link an audio recording to compute and align the STFT spectrogram behind these bounds.
                          </p>
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => mediaInputRef.current?.click()}
                              className="px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/80 border border-blue-200 dark:border-blue-800 rounded hover:bg-blue-100 transition-colors flex items-center gap-1 cursor-pointer"
                            >
                              <Upload className="w-2.5 h-2.5" />
                              <span>Link Audio</span>
                            </button>
                            <button
                              onClick={handleLoadDemoAudio}
                              className="px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/80 border border-emerald-200 dark:border-emerald-800 rounded hover:bg-emerald-100 transition-colors flex items-center gap-1 cursor-pointer"
                            >
                              <Sparkles className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
                              <span>Demo Audio</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Primary Vega-Lite Chart Canvas */}
                <div
                  ref={chartContainerRef}
                  style={{ position: 'relative', zIndex: 10 }}
                  className="overflow-visible inline-block"
                />
              </div>
            </div>
          </div>

          {/* Synchronized Web Audio & Playback Toolbar */}
          {/* Displayed ONLY when payload is sonifiable OR real audio is linked */}
          {(canSonify || linkedMedia?.type === 'audio') && (
            <div className="mt-3 p-3 bg-white dark:bg-neutral-850 border border-slate-300 dark:border-neutral-800 rounded-lg flex flex-col gap-2 shadow-2xs">
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <button
                    onClick={togglePlay}
                    className="flex items-center justify-center w-7 h-7 rounded-full bg-blue-600 hover:bg-blue-700 text-white transition-colors shadow-xs"
                    title={
                      isPlaying
                        ? 'Pause Audio Playback'
                        : linkedMedia?.type === 'audio'
                        ? 'Play Master Linked Audio'
                        : 'Play Sonification'
                    }
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                  </button>

                  <button
                    onClick={handleResetPlayback}
                    className="p-1.5 text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white rounded hover:bg-slate-100 dark:hover:bg-neutral-800 transition-colors"
                    title="Rewind to start"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>

                  <div className="font-mono text-slate-800 dark:text-slate-200 tabular-nums text-xs font-semibold">
                    <span>{currentTime.toFixed(2)}s</span>
                    <span className="text-slate-400 mx-1">/</span>
                    <span className="text-slate-500">{duration.toFixed(2)}s</span>
                  </div>

                  <span className="text-[11px] px-2 py-0.5 rounded font-mono font-medium ml-2 bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-neutral-700">
                    {linkedMedia?.type === 'audio' ? '🎧 Master Audio File' : `🎹 Sonification (${payloadType})`}
                  </span>
                </div>

                {/* Playback Speed selector */}
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-600 dark:text-slate-400 text-[11px] font-medium">Speed:</span>
                  {[0.5, 1.0, 1.5, 2.0].map(spd => (
                    <button
                      key={spd}
                      onClick={() => handleSpeedChange(spd)}
                      className={`px-2 py-0.5 text-[11px] font-mono rounded font-medium transition-colors ${
                        playbackSpeed === spd
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'bg-slate-100 dark:bg-neutral-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-neutral-700 border border-slate-200 dark:border-neutral-700'
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
              </div>

              {/* Time Scrubber Slider */}
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={0}
                  max={duration}
                  step={0.05}
                  value={currentTime}
                  onChange={e => handleSeek(parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-slate-200 dark:bg-neutral-700 rounded-lg appearance-none cursor-pointer accent-blue-600"
                />
              </div>
            </div>
          )}

          {/* Composition Controls Bar */}
          <div className="mt-3 p-3 bg-white dark:bg-neutral-900 border border-slate-300 dark:border-neutral-800 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs shadow-2xs">
            {/* Bidirectional Confidence Filter */}
            {Boolean(stats.confidenceType && (stats.minConfidence !== null || tabularData.some(d => typeof d.confidence === 'number'))) && (
              <div className="flex items-center gap-2.5 bg-slate-100 dark:bg-neutral-800/80 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-neutral-700">
                <Filter className="w-3.5 h-3.5 text-slate-500" />
                <span className="text-slate-700 dark:text-slate-300 font-semibold text-[11px]">
                  {stats.confidenceType === 'agreement' ? 'Agreement:' : 'Confidence:'}
                </span>

                <div className="flex items-center gap-1.5 font-mono text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">Min:</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={minConfidenceFilter}
                    onChange={e => {
                      const val = parseFloat(e.target.value);
                      setMinConfidenceFilter(Math.min(val, maxConfidenceFilter));
                    }}
                    className="w-16 h-1 bg-slate-200 dark:bg-neutral-700 rounded appearance-none accent-blue-600 cursor-pointer"
                    title={`Minimum confidence: ${minConfidenceFilter.toFixed(2)}`}
                  />
                  <span className="tabular-nums font-semibold text-slate-800 dark:text-slate-200 w-7">
                    {minConfidenceFilter.toFixed(2)}
                  </span>
                </div>

                <span className="text-slate-400 dark:text-slate-600">–</span>

                <div className="flex items-center gap-1.5 font-mono text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">Max:</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={maxConfidenceFilter}
                    onChange={e => {
                      const val = parseFloat(e.target.value);
                      setMaxConfidenceFilter(Math.max(val, minConfidenceFilter));
                    }}
                    className="w-16 h-1 bg-slate-200 dark:bg-neutral-700 rounded appearance-none accent-blue-600 cursor-pointer"
                    title={`Maximum confidence: ${maxConfidenceFilter.toFixed(2)}`}
                  />
                  <span className="tabular-nums font-semibold text-slate-800 dark:text-slate-200 w-7">
                    {maxConfidenceFilter.toFixed(2)}
                  </span>
                </div>

                {(minConfidenceFilter > 0 || maxConfidenceFilter < 1) && (
                  <button
                    type="button"
                    onClick={() => {
                      setMinConfidenceFilter(0);
                      setMaxConfidenceFilter(1);
                    }}
                    className="ml-1 text-[10px] text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 underline cursor-pointer"
                    title="Reset confidence range to 0.00 – 1.00"
                  >
                    Reset
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5 ml-auto">
              {/* Interactive Grouping Selector (when annotation.groupings is present) */}
              {annotation.groupings && annotation.groupings.length > 0 && (
                <div className="flex items-center gap-1.5 bg-indigo-50/90 dark:bg-indigo-950/50 px-2.5 py-1 rounded border border-indigo-300 dark:border-indigo-700/80 shadow-2xs">
                  <Layers className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span className="text-[11px] font-bold text-indigo-900 dark:text-indigo-200">
                    Grouping:
                  </span>
                  <select
                    value={activeGroupingIndex !== null ? activeGroupingIndex : -1}
                    onChange={e => {
                      const val = parseInt(e.target.value, 10);
                      setActiveGroupingIndex(val >= 0 ? val : null);
                    }}
                    className="text-[11px] font-mono font-semibold bg-white dark:bg-neutral-900 text-slate-900 dark:text-slate-100 border border-indigo-200 dark:border-indigo-800 rounded px-1.5 py-0.5 cursor-pointer focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    title="Select which grouping to apply to the visualization"
                  >
                    {annotation.groupings.map((g, idx) => (
                      <option key={idx} value={idx}>
                        {g.name} ({g.disjoint ? 'disjoint' : 'overlapping'}, {g.exhaustive ? 'exhaustive' : 'partial'})
                      </option>
                    ))}
                    <option value={-1}>None (Ungrouped)</option>
                  </select>
                  {activeGrouping && (
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/70 text-indigo-800 dark:text-indigo-300">
                      {activeGrouping.orderedGroupIds.length} groups
                      {activeGrouping.hasUngrouped ? ' + ungrouped' : ''}
                    </span>
                  )}
                </div>
              )}

              {/* Extent Topology Badge (disjoint / exhaustive) */}
              {annotation.extent && (
                <div
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-mono font-medium shadow-2xs ${
                    extentTopology.disjoint
                      ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                      : 'border-amber-300 dark:border-amber-700 bg-amber-50/80 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                  }`}
                  title={`Extent topology: disjoint=${String(extentTopology.disjoint)}, exhaustive=${String(extentTopology.exhaustive)}`}
                >
                  <span className="font-semibold">
                    {extentTopology.disjoint ? 'Disjoint' : 'Overlapping'}
                  </span>
                  <span className="text-slate-400 dark:text-slate-600">·</span>
                  <span>
                    {extentTopology.exhaustive ? 'Exhaustive' : 'Non-Exhaustive'}
                  </span>
                </div>
              )}

              {/* Timeline Zoom Presets (only for temporal / metric timeline extents) */}
              {hasTimeline && (
                <div className="flex items-center gap-1 bg-slate-100 dark:bg-neutral-800 px-1.5 py-0.5 rounded border border-slate-300 dark:border-neutral-700 shadow-2xs">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mr-0.5">Timeline:</span>
                  <button
                    onClick={() => handleZoomPreset('all')}
                    className="flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-white dark:hover:bg-neutral-700 rounded transition-colors"
                    title="Zoom out to show entire piece (100%)"
                  >
                    <Maximize2 className="w-2.5 h-2.5" />
                    <span>All</span>
                  </button>
                  <button
                    onClick={() => handleZoomPreset('in')}
                    className="flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-white dark:hover:bg-neutral-700 rounded transition-colors"
                    title="Zoom in 2x"
                  >
                    <ZoomIn className="w-2.5 h-2.5" />
                    <span>In</span>
                  </button>
                  <button
                    onClick={() => handleZoomPreset('out')}
                    className="flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-white dark:hover:bg-neutral-700 rounded transition-colors"
                    title="Zoom out 2x"
                  >
                    <ZoomOut className="w-2.5 h-2.5" />
                    <span>Out</span>
                  </button>
                  <button
                    onClick={() => handleZoomPreset('left')}
                    className="p-0.5 text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-white dark:hover:bg-neutral-700 rounded transition-colors"
                    title="Pan window left"
                  >
                    <ChevronLeft className="w-3 h-3" />
                  </button>
                  <button
                    onClick={() => handleZoomPreset('right')}
                    className="p-0.5 text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-white dark:hover:bg-neutral-700 rounded transition-colors"
                    title="Pan window right"
                  >
                    <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              )}

              {isTimeFrequency && (
                <label className="flex items-center gap-1.5 cursor-pointer font-medium text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={showSpectrogram}
                    onChange={e => setShowSpectrogram(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>Spectrogram</span>
                </label>
              )}
            </div>
          </div>

          {/* Selected Observation Inspection Drawer (if user clicks an item) */}
          {activeItem && (
            <div className="mt-3 p-3 bg-blue-50 dark:bg-neutral-800 border border-blue-300 dark:border-blue-900 rounded-lg flex items-center justify-between text-xs shadow-2xs">
              <div className="flex items-center gap-2 font-mono text-slate-900 dark:text-slate-100">
                <Info className="w-4 h-4 text-blue-600 flex-shrink-0" />
                <span className="font-bold text-blue-800 dark:text-blue-300">Selected Event:</span>
                <span>val: <strong className="text-slate-900 dark:text-white font-bold">{String(activeItem.value ?? activeItem.label ?? '')}</strong></span>
                {typeof activeItem._group_label === 'string' && activeItem._group_label && (
                  <>
                    <span className="text-slate-400 dark:text-slate-600">·</span>
                    <span>group: <span className="font-semibold text-indigo-700 dark:text-indigo-300">{activeItem._group_label}</span></span>
                  </>
                )}
                {typeof activeItem.time === 'number' && (
                  <>
                    <span className="text-slate-400 dark:text-slate-600">·</span>
                    <span>t: <span className="tabular-nums font-semibold">{activeItem.time.toFixed(3)}s</span></span>
                  </>
                )}
                {typeof activeItem.tick === 'number' && (
                  <>
                    <span className="text-slate-400 dark:text-slate-600">·</span>
                    <span>t: <span className="tabular-nums font-semibold">{(activeItem.tick / 960).toFixed(2)}s ({activeItem.tick} ticks)</span></span>
                  </>
                )}
                {typeof activeItem.quarter === 'number' && (
                  <>
                    <span className="text-slate-400 dark:text-slate-600">·</span>
                    <span>t: <span className="tabular-nums font-semibold">{(activeItem.quarter * 0.5).toFixed(2)}s ({activeItem.quarter} q)</span></span>
                  </>
                )}
                {typeof activeItem.duration === 'number' && (
                  <>
                    <span className="text-slate-400 dark:text-slate-600">·</span>
                    <span>dur: <span className="tabular-nums font-semibold">{typeof activeItem.tick === 'number' ? (activeItem.duration / 960).toFixed(2) + 's (' + activeItem.duration + ' ticks)' : typeof activeItem.quarter === 'number' ? (activeItem.duration * 0.5).toFixed(2) + 's' : activeItem.duration.toFixed(3) + 's'}</span></span>
                  </>
                )}
                {typeof activeItem.confidence === 'number' && (
                  <>
                    <span className="text-slate-400 dark:text-slate-600">·</span>
                    <span>
                      {stats.confidenceType === 'agreement' ? 'agreement: ' : 'conf: '}
                      <span className="tabular-nums font-semibold">
                        {(activeItem.confidence * 100).toFixed(1)}%
                      </span>
                      {Boolean(activeItem.agreement_ratio_str) && (
                        <span className="ml-1 text-slate-500 font-mono">
                          (👥 {String(activeItem.agreement_ratio_str)})
                        </span>
                      )}
                    </span>
                  </>
                )}
                {typeof activeItem.confidence_variance === 'number' && (
                  <>
                    <span className="text-slate-400 dark:text-slate-600">·</span>
                    <span>
                      var σ²: <span className="tabular-nums font-semibold">{activeItem.confidence_variance.toFixed(4)}</span>
                      {typeof activeItem.confidence_std === 'number' && (
                        <span className="ml-1 text-slate-500 font-mono">
                          (σ={activeItem.confidence_std.toFixed(3)})
                        </span>
                      )}
                    </span>
                  </>
                )}
              </div>
              <button
                onClick={() => setActiveItem(null)}
                className="text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white text-xs font-semibold px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-neutral-700"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Interactive Text Document Flow & Transcript Offset Highlighting Viewer */}
          {(extentType === 'text' || extentType === 'text_interval') && (
            <div className="mt-4 p-3.5 bg-slate-50 dark:bg-neutral-850 border border-slate-200 dark:border-neutral-800 rounded-lg text-xs shadow-2xs">
              <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-slate-200 dark:border-neutral-700/60">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-blue-500" />
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Document Flow & Character Span Reader
                  </span>
                  <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-200 dark:bg-neutral-800 text-slate-700 dark:text-slate-300">
                    {tabularData.length} spans
                  </span>
                  {annotation.payload && (annotation.payload as any).language && (
                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                      BCP 47: {(annotation.payload as any).language}
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Click span to link selection with data table
                </span>
              </div>
              <div className="p-3 bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded font-mono text-[13px] leading-relaxed break-words flex flex-wrap items-center gap-2">
                {tabularData.map((d, idx) => {
                  const offset = d.offset ?? 0;
                  const len = d.length ?? 1;
                  const val = String(d.value ?? '');
                  const isActive = activeItem && activeItem.__index === d.__index;
                  return (
                    <span
                      key={idx}
                      onClick={() => setActiveItem(d)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md cursor-pointer transition-all border ${
                        isActive
                          ? 'border-blue-500 bg-blue-100 dark:bg-blue-900 text-blue-900 dark:text-white shadow-xs ring-2 ring-blue-400/40'
                          : 'border-slate-300 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800/80 hover:border-blue-400 dark:hover:border-blue-500 text-slate-900 dark:text-slate-100'
                      }`}
                      title={`Offset: [${offset}, ${offset + len}) | Length: ${len} | Value: "${val}"`}
                    >
                      <span className="text-[10px] font-normal text-slate-400 dark:text-slate-500 select-none">
                        {offset}:{offset + len}
                      </span>
                      <span className="font-semibold underline decoration-blue-400/50 underline-offset-2">
                        {val}
                      </span>
                      {d.confidence != null && (
                        <span className="text-[10px] font-mono px-1 py-0.2 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300/60 dark:border-emerald-800/60">
                          {Math.round(Number(d.confidence) * 100)}%
                        </span>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
