/**
 * @license
 * SPDX-License-Identifier: ISC
 *
 * Shared, XSS-safe Vanilla-DOM BOPP Document Viewer.
 * Powers the JupyterLab File Widget, JupyterLab Notebook MIME Renderer, and Standalone `boppview` CLI.
 */

import embed, { Result as VegaEmbedResult } from 'vega-embed';
import {
  annotationToTabular,
  exportToBoppCsv,
  getDataTabularColumns,
} from '../utils/boppParser';
import {
  buildBoppVegaLiteSpec,
  computeOptimalChartHeight,
  resolveExtentAxis,
  attachBrushLodListener,
  detectPrimaryYField,
} from '../utils/vegaLiteBuilder';
import { validateBoppAnnotation, type ValidationResult } from '../utils/schemaValidator';
import { getExtentTopology } from '../utils/extentTopology';
import { createAnnotationMetadataCardDOM } from './metadataCard';
import type { BoppAnnotation, TabularRecord } from '../types/bopp';

export type BoppViewTab = 'visualizer' | 'table' | 'raw' | 'validation';

export interface BoppDocumentViewOptions {
  /** Compact notebook cell mode (shows Plot / Table / JSON and a footer bar) */
  compact?: boolean;
  /** Optional display filename shown in header (used by standalone CLI) */
  filename?: string;
  /** Show CSV export button */
  showCsvExport?: boolean;
  /** Show validation tab */
  showValidationTab?: boolean;
  /** Optional theme toggle handler (used by standalone CLI) */
  onToggleTheme?: () => void;
  /** Optional reload handler (used by standalone CLI) */
  onReload?: () => void;
}

/**
 * Escapes HTML special characters for safe text rendering.
 */
export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createBadge(text: string, bg: string, fg: string, extra?: Partial<CSSStyleDeclaration>): HTMLSpanElement {
  const span = document.createElement('span');
  span.textContent = text;
  span.style.background = bg;
  span.style.color = fg;
  span.style.fontSize = '10px';
  span.style.fontWeight = '600';
  span.style.padding = '2px 6px';
  span.style.borderRadius = '4px';
  span.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
  if (extra) Object.assign(span.style, extra);
  return span;
}

function formatCellValue(val: unknown): string {
  if (val === undefined || val === null) return '';
  if (typeof val === 'number') {
    return Number.isInteger(val) ? String(val) : val.toFixed(4).replace(/\.?0+$/, '');
  }
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

/**
 * Renders an error box into a container using safe DOM textContent (never raw HTML interpolation).
 */
export function renderErrorBox(
  container: HTMLElement,
  title: string,
  subtitle: string,
  message: string,
  options: { isDark?: boolean; onRetry?: () => void } = {}
): void {
  const isDark = options.isDark ?? false;
  container.innerHTML = '';

  const wrapper = document.createElement('div');
  wrapper.style.padding = '20px';
  wrapper.style.fontFamily = 'system-ui, -apple-system, sans-serif';
  wrapper.style.color = '#ef4444';
  wrapper.style.background = isDark ? 'rgba(239, 68, 68, 0.1)' : 'rgba(239, 68, 68, 0.06)';
  wrapper.style.border = '1px solid rgba(239, 68, 68, 0.28)';
  wrapper.style.borderRadius = '8px';
  wrapper.style.margin = '8px';

  const heading = document.createElement('div');
  heading.style.fontWeight = '700';
  heading.style.fontSize = '14px';
  heading.style.marginBottom = '4px';
  heading.textContent = title;
  wrapper.appendChild(heading);

  if (subtitle) {
    const sub = document.createElement('div');
    sub.style.fontSize = '12px';
    sub.style.color = isDark ? '#94a3b8' : '#64748b';
    sub.style.marginBottom = '8px';
    sub.textContent = subtitle;
    wrapper.appendChild(sub);
  }

  const pre = document.createElement('pre');
  pre.style.margin = '0';
  pre.style.padding = '10px 12px';
  pre.style.borderRadius = '6px';
  pre.style.background = isDark ? 'rgba(0,0,0,0.3)' : 'rgba(0,0,0,0.05)';
  pre.style.fontSize = '12px';
  pre.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
  pre.style.whiteSpace = 'pre-wrap';
  pre.style.wordBreak = 'break-word';
  pre.textContent = message;
  wrapper.appendChild(pre);

  if (options.onRetry) {
    const btnRow = document.createElement('div');
    btnRow.style.marginTop = '12px';
    const retryBtn = document.createElement('button');
    retryBtn.textContent = 'Retry';
    retryBtn.style.background = '#2563eb';
    retryBtn.style.color = '#ffffff';
    retryBtn.style.border = 'none';
    retryBtn.style.padding = '6px 14px';
    retryBtn.style.borderRadius = '6px';
    retryBtn.style.fontSize = '12px';
    retryBtn.style.fontWeight = '600';
    retryBtn.style.cursor = 'pointer';
    retryBtn.onclick = options.onRetry;
    btnRow.appendChild(retryBtn);
    wrapper.appendChild(btnRow);
  }

  container.appendChild(wrapper);
}

/**
 * Self-contained BOPP interactive document view with lifecycle cleanup (Vega View & ResizeObserver).
 */
export class BoppDocumentView {
  private _root: HTMLElement;
  private _options: BoppDocumentViewOptions;
  private _annotation: BoppAnnotation | null = null;
  private _isDark = false;
  private _activeTab: BoppViewTab = 'visualizer';
  private _activeGroupingIndex: number | null = 0;
  private _tableFilter = '';
  private _vegaResult: VegaEmbedResult | null = null;
  private _detachLod: (() => void) | null = null;
  private _resizeObserver: ResizeObserver | null = null;
  private _renderGeneration = 0;

  constructor(root: HTMLElement, options: BoppDocumentViewOptions = {}) {
    this._root = root;
    this._options = options;
  }

  public setOptions(partial: Partial<BoppDocumentViewOptions>): void {
    this._options = { ...this._options, ...partial };
  }

  public render(annotation: BoppAnnotation, isDark: boolean): void {
    const isNewDoc = this._annotation !== annotation;
    this._annotation = annotation;
    this._isDark = isDark;
    if (isNewDoc) {
      this._activeGroupingIndex = annotation.groupings && annotation.groupings.length > 0 ? 0 : null;
      this._tableFilter = '';
    }
    this._renderCurrent();
  }

  public dispose(): void {
    this._renderGeneration++;
    this._cleanupViz();
    this._annotation = null;
  }

  private _cleanupViz(): void {
    if (this._detachLod) {
      this._detachLod();
      this._detachLod = null;
    }
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    if (this._vegaResult) {
      this._vegaResult.finalize();
      this._vegaResult = null;
    }
  }

  private _renderCurrent(): void {
    if (!this._annotation) return;
    this._cleanupViz();
    const generation = ++this._renderGeneration;

    const annotation = this._annotation;
    const isDark = this._isDark;
    const compact = Boolean(this._options.compact);
    const showValidationTab = this._options.showValidationTab ?? !compact;
    const showCsvExport = this._options.showCsvExport ?? !compact;

    const tabular = annotationToTabular(annotation, this._activeGroupingIndex);
    const validation = validateBoppAnnotation(annotation);
    const extentType = annotation.extent?.extent_type ?? 'none';
    const payloadType = annotation.payload?.payload_type ?? 'unknown';
    const confidenceType = annotation.confidence?.confidence_type ?? 'none';
    const topology = getExtentTopology(annotation.extent);

    const bg = isDark ? '#09090b' : '#f8fafc';
    const surfaceBg = isDark ? '#141416' : '#ffffff';
    const fg = isDark ? '#f4f4f5' : '#0f172a';
    const mutedFg = isDark ? '#a1a1aa' : '#64748b';
    const border = isDark ? '#27272a' : '#e2e8f0';
    const headerBg = isDark ? '#1c1c20' : '#f8fafc';
    const badgeBg = isDark ? '#27272a' : '#f1f5f9';
    const activeTabBg = isDark ? '#27272a' : '#ffffff';

    this._root.setAttribute('data-theme', isDark ? 'dark' : 'light');
    this._root.innerHTML = '';
    this._root.style.display = 'flex';
    this._root.style.flexDirection = 'column';
    this._root.style.width = '100%';
    this._root.style.background = compact ? surfaceBg : bg;
    this._root.style.color = fg;
    this._root.style.fontFamily = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    if (compact) {
      this._root.style.border = `1px solid ${border}`;
      this._root.style.borderRadius = '8px';
      this._root.style.overflow = 'hidden';
      this._root.style.margin = '6px 0';
    } else {
      this._root.style.height = '100%';
      this._root.style.minHeight = '100%';
    }

    // 1. Header Toolbar
    const toolbar = document.createElement('header');
    toolbar.style.display = 'flex';
    toolbar.style.alignItems = 'center';
    toolbar.style.justifyContent = 'space-between';
    toolbar.style.flexWrap = 'wrap';
    toolbar.style.gap = '8px';
    toolbar.style.padding = compact ? '8px 12px' : '10px 16px';
    toolbar.style.background = headerBg;
    toolbar.style.borderBottom = `1px solid ${border}`;

    // Left: Identity & Schema Badges
    const leftInfo = document.createElement('div');
    leftInfo.style.display = 'flex';
    leftInfo.style.alignItems = 'center';
    leftInfo.style.flexWrap = 'wrap';
    leftInfo.style.gap = '6px';

    leftInfo.appendChild(createBadge('BOPP', 'rgba(37, 99, 235, 0.14)', '#2563eb', { fontWeight: '700' }));

    const titleSpan = document.createElement('span');
    titleSpan.style.fontWeight = '600';
    titleSpan.style.fontSize = compact ? '12px' : '13px';
    titleSpan.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
    titleSpan.title = annotation.media_id || '';
    titleSpan.textContent = this._options.filename || annotation.media_id || 'BOPP Annotation';
    leftInfo.appendChild(titleSpan);

    if (this._options.filename && annotation.media_id) {
      const mediaSpan = document.createElement('span');
      mediaSpan.style.fontSize = '11px';
      mediaSpan.style.color = mutedFg;
      mediaSpan.textContent = `(${annotation.media_id})`;
      leftInfo.appendChild(mediaSpan);
    }

    leftInfo.appendChild(createBadge(`v${annotation.bopp_version || '1.0'}`, 'rgba(59, 130, 246, 0.12)', '#3b82f6'));
    leftInfo.appendChild(createBadge(`ext: ${extentType}`, 'rgba(16, 185, 129, 0.12)', '#10b981'));
    if (extentType !== 'none') {
      leftInfo.appendChild(
        createBadge(
          `${topology.disjoint ? 'disjoint' : 'overlapping'} · ${topology.exhaustive ? 'exhaustive' : 'partial'}`,
          badgeBg,
          mutedFg
        )
      );
    }
    leftInfo.appendChild(createBadge(`payload: ${payloadType}`, 'rgba(139, 92, 246, 0.12)', '#8b5cf6'));
    if (confidenceType !== 'none') {
      leftInfo.appendChild(createBadge(`conf: ${confidenceType}`, 'rgba(245, 158, 11, 0.12)', '#f59e0b'));
    }
    if (!validation.isValid) {
      leftInfo.appendChild(
        createBadge(`Invalid (${validation.checksSummary.errors})`, 'rgba(239, 68, 68, 0.14)', '#ef4444')
      );
    }

    // Center: Navigation Tabs
    const tabsNav = document.createElement('nav');
    tabsNav.style.display = 'flex';
    tabsNav.style.alignItems = 'center';
    tabsNav.style.gap = '2px';
    tabsNav.style.background = badgeBg;
    tabsNav.style.padding = '2px';
    tabsNav.style.borderRadius = '6px';

    const tabs: Array<{ id: BoppViewTab; label: string }> = [
      { id: 'visualizer', label: 'Plot' },
      { id: 'table', label: `Table (${tabular.length})` },
      { id: 'raw', label: 'JSON' },
    ];
    if (showValidationTab) {
      tabs.push({ id: 'validation', label: `Validation (${validation.score}%)` });
    }

    for (const tab of tabs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = tab.label;
      const isActive = this._activeTab === tab.id;
      btn.style.border = 'none';
      btn.style.background = isActive ? activeTabBg : 'transparent';
      btn.style.color = isActive ? fg : mutedFg;
      btn.style.fontWeight = isActive ? '600' : '500';
      btn.style.fontSize = '11px';
      btn.style.padding = '4px 10px';
      btn.style.borderRadius = '4px';
      btn.style.cursor = 'pointer';
      btn.onclick = () => {
        this._activeTab = tab.id;
        this._renderCurrent();
      };
      tabsNav.appendChild(btn);
    }

    // Right: Grouping Selector & Utility Actions
    const actions = document.createElement('div');
    actions.style.display = 'flex';
    actions.style.alignItems = 'center';
    actions.style.flexWrap = 'wrap';
    actions.style.gap = '6px';

    if (annotation.groupings && annotation.groupings.length > 0) {
      const groupSelect = document.createElement('select');
      groupSelect.style.fontSize = '11px';
      groupSelect.style.padding = '4px 8px';
      groupSelect.style.borderRadius = '4px';
      groupSelect.style.border = `1px solid ${border}`;
      groupSelect.style.background = surfaceBg;
      groupSelect.style.color = fg;
      groupSelect.style.cursor = 'pointer';

      const noneOpt = document.createElement('option');
      noneOpt.value = 'none';
      noneOpt.textContent = 'Group: None (Ungrouped)';
      if (this._activeGroupingIndex === null) noneOpt.selected = true;
      groupSelect.appendChild(noneOpt);

      annotation.groupings.forEach((g, idx) => {
        const opt = document.createElement('option');
        opt.value = String(idx);
        opt.textContent = `Group: ${g.name || `Grouping #${idx + 1}`} (${g.disjoint ? 'disjoint' : 'overlapping'})`;
        if (this._activeGroupingIndex === idx) opt.selected = true;
        groupSelect.appendChild(opt);
      });

      groupSelect.onchange = () => {
        const val = groupSelect.value;
        this._activeGroupingIndex = val === 'none' ? null : Number(val);
        this._renderCurrent();
      };
      actions.appendChild(groupSelect);
    }

    const makeActionButton = (label: string, title: string, onClick: () => void) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      btn.title = title;
      btn.style.fontSize = '11px';
      btn.style.fontWeight = '500';
      btn.style.padding = '4px 9px';
      btn.style.borderRadius = '4px';
      btn.style.border = `1px solid ${border}`;
      btn.style.background = surfaceBg;
      btn.style.color = fg;
      btn.style.cursor = 'pointer';
      btn.onclick = onClick;
      return btn;
    };

    if (this._options.onToggleTheme) {
      actions.appendChild(
        makeActionButton(
          isDark ? 'Light' : 'Dark',
          `Switch to ${isDark ? 'light' : 'dark'} theme`,
          this._options.onToggleTheme
        )
      );
    }

    if (showCsvExport) {
      actions.appendChild(
        makeActionButton('Export CSV', 'Download annotation as CSV', () => {
          const csv = exportToBoppCsv(annotation, tabular);
          const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `${(annotation.media_id || 'bopp').replace(/[^a-zA-Z0-9_-]/g, '_')}.bopp.csv`;
          a.click();
          URL.revokeObjectURL(url);
        })
      );
    }

    if (this._options.onReload) {
      actions.appendChild(makeActionButton('Reload', 'Reload file from disk', this._options.onReload));
    }

    toolbar.appendChild(leftInfo);
    toolbar.appendChild(tabsNav);
    toolbar.appendChild(actions);
    this._root.appendChild(toolbar);

    // 2. Content Body
    const body = document.createElement('div');
    body.style.flex = '1';
    body.style.overflow = 'auto';
    body.style.padding = compact ? '12px' : '16px';
    body.style.boxSizing = 'border-box';
    if (!compact) {
      body.style.maxWidth = '1400px';
      body.style.width = '100%';
      body.style.margin = '0 auto';
    }
    this._root.appendChild(body);

    if (this._activeTab === 'visualizer') {
      this._renderVisualizer(body, annotation, tabular, isDark, compact, generation);
    } else if (this._activeTab === 'table') {
      this._renderTable(body, tabular, isDark, compact);
    } else if (this._activeTab === 'raw') {
      this._renderRaw(body, annotation, isDark, compact);
    } else if (this._activeTab === 'validation') {
      this._renderValidation(body, validation, isDark);
    }

    // 3. Compact Footer Bar (for notebook cell outputs)
    if (compact) {
      const footer = document.createElement('div');
      footer.style.display = 'flex';
      footer.style.alignItems = 'center';
      footer.style.justifyContent = 'space-between';
      footer.style.padding = '6px 12px';
      footer.style.background = headerBg;
      footer.style.borderTop = `1px solid ${border}`;
      footer.style.fontSize = '10px';
      footer.style.color = mutedFg;

      const countSpan = document.createElement('span');
      countSpan.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
      countSpan.textContent = `${tabular.length} observations · BOPP v${annotation.bopp_version || '1.0'}`;
      footer.appendChild(countSpan);

      const desc =
        String((annotation.sandbox as Record<string, unknown> | undefined)?.description || '') ||
        'Interactive BOPP Visualization';
      const descSpan = document.createElement('span');
      descSpan.style.overflow = 'hidden';
      descSpan.style.textOverflow = 'ellipsis';
      descSpan.style.whiteSpace = 'nowrap';
      descSpan.style.maxWidth = '60%';
      descSpan.title = desc;
      descSpan.textContent = desc;
      footer.appendChild(descSpan);

      this._root.appendChild(footer);
    }
  }

  private _renderVisualizer(
    container: HTMLElement,
    annotation: BoppAnnotation,
    tabular: TabularRecord[],
    isDark: boolean,
    compact: boolean,
    generation: number
  ): void {
    const metadataCard = createAnnotationMetadataCardDOM(annotation, isDark, {
      defaultExpanded: false,
      compact,
    });
    container.appendChild(metadataCard);

    const border = isDark ? '#27272a' : '#e2e8f0';
    const surfaceBg = isDark ? '#141416' : '#ffffff';

    const chartCard = document.createElement('div');
    if (!compact) {
      chartCard.style.background = surfaceBg;
      chartCard.style.border = `1px solid ${border}`;
      chartCard.style.borderRadius = '10px';
      chartCard.style.padding = '16px';
      chartCard.style.overflowX = 'auto';
    }

    const chartDiv = document.createElement('div');
    chartDiv.style.width = '100%';
    chartDiv.style.display = 'flex';
    chartDiv.style.justifyContent = 'center';
    chartCard.appendChild(chartDiv);
    container.appendChild(chartCard);

    const extentType = annotation.extent?.extent_type;
    const payloadType = annotation.payload?.payload_type;
    const isGlobal = !extentType;
    const isTag = payloadType === 'tag';
    const hasConf =
      Boolean(annotation.confidence?.confidence_type) &&
      tabular.some(d => typeof d.confidence === 'number');

    const renderPlot = () => {
      if (generation !== this._renderGeneration) return;
      if (this._detachLod) {
        this._detachLod();
        this._detachLod = null;
      }
      if (this._vegaResult) {
        this._vegaResult.finalize();
        this._vegaResult = null;
      }

      const availableW = chartCard.clientWidth || this._root.clientWidth || (compact ? 780 : 960);
      const chartWidth = Math.max(320, Math.min(1100, availableW - 56));
      const optimalHeight = computeOptimalChartHeight(annotation, tabular.length, {
        isGlobalNoConfGenres: isGlobal && isTag && !hasConf,
        containerWidth: chartWidth,
        activeGroupingIndex: this._activeGroupingIndex,
      });

      chartDiv.style.minHeight = `${optimalHeight + 40}px`;
      chartDiv.innerHTML = '';

      try {
        const spec = buildBoppVegaLiteSpec(annotation, tabular, {
          theme: isDark ? 'dark' : 'light',
          chartWidth,
          chartHeight: optimalHeight,
          showLabels: true,
          enableOverviewBrush: true,
          enableZoomPan: true,
          activeGroupingIndex: this._activeGroupingIndex,
        });

        embed(chartDiv, spec as any, {
          actions: { export: true, source: false, compiled: false, editor: false },
          renderer: 'canvas',
          hover: true,
          tooltip: true,
        })
          .then(res => {
            if (generation !== this._renderGeneration) {
              res.finalize();
              return;
            }
            this._vegaResult = res;
            const axis = resolveExtentAxis(annotation.extent?.extent_type, tabular);
            const yField = detectPrimaryYField(annotation.payload?.payload_type, tabular[0]);
            this._detachLod = attachBrushLodListener(res.view, tabular, axis.xField, yField);
          })
          .catch(err => {
            if (generation !== this._renderGeneration) return;
            const msg = err instanceof Error ? err.message : String(err);
            renderErrorBox(chartDiv, 'Vega-Lite Visualization Error', '', msg, { isDark });
          });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        renderErrorBox(chartDiv, 'Vega-Lite Specification Error', '', msg, { isDark });
      }
    };

    renderPlot();

    if (typeof ResizeObserver !== 'undefined') {
      let prevWidth = chartCard.clientWidth;
      this._resizeObserver = new ResizeObserver(entries => {
        for (const entry of entries) {
          const newW = entry.contentRect.width;
          if (Math.abs(newW - prevWidth) >= 40) {
            prevWidth = newW;
            renderPlot();
          }
        }
      });
      this._resizeObserver.observe(chartCard);
    }
  }

  private _renderTable(
    container: HTMLElement,
    tabular: TabularRecord[],
    isDark: boolean,
    compact: boolean
  ): void {
    const border = isDark ? '#27272a' : '#e2e8f0';
    const surfaceBg = isDark ? '#141416' : '#ffffff';
    const headerBg = isDark ? '#1c1c20' : '#f8fafc';
    const fg = isDark ? '#f4f4f5' : '#0f172a';
    const mutedFg = isDark ? '#a1a1aa' : '#64748b';

    if (tabular.length === 0) {
      const empty = document.createElement('div');
      empty.style.padding = '24px';
      empty.style.color = mutedFg;
      empty.textContent = 'No observation records in this annotation.';
      container.appendChild(empty);
      return;
    }

    const columns = getDataTabularColumns(tabular);
    const maxRows = compact ? 150 : 500;

    const topBar = document.createElement('div');
    topBar.style.display = 'flex';
    topBar.style.justifyContent = 'space-between';
    topBar.style.alignItems = 'center';
    topBar.style.marginBottom = '10px';
    topBar.style.gap = '10px';
    topBar.style.flexWrap = 'wrap';

    const countEl = document.createElement('div');
    countEl.style.fontSize = '12px';
    countEl.style.color = mutedFg;
    topBar.appendChild(countEl);

    const searchInput = document.createElement('input');
    searchInput.type = 'text';
    searchInput.placeholder = 'Filter rows...';
    searchInput.value = this._tableFilter;
    searchInput.style.padding = '5px 10px';
    searchInput.style.fontSize = '12px';
    searchInput.style.borderRadius = '6px';
    searchInput.style.border = `1px solid ${border}`;
    searchInput.style.background = surfaceBg;
    searchInput.style.color = fg;
    searchInput.style.minWidth = '200px';
    topBar.appendChild(searchInput);
    container.appendChild(topBar);

    const wrapper = document.createElement('div');
    wrapper.style.overflow = 'auto';
    wrapper.style.maxHeight = compact ? '340px' : '640px';
    wrapper.style.border = `1px solid ${border}`;
    wrapper.style.borderRadius = '6px';
    wrapper.style.background = surfaceBg;

    const table = document.createElement('table');
    table.style.width = '100%';
    table.style.borderCollapse = 'collapse';
    table.style.fontSize = '11px';
    table.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
    table.style.textAlign = 'left';

    const thead = document.createElement('thead');
    const headTr = document.createElement('tr');
    headTr.style.background = headerBg;
    headTr.style.position = 'sticky';
    headTr.style.top = '0';
    headTr.style.borderBottom = `2px solid ${border}`;

    const thIdx = document.createElement('th');
    thIdx.style.padding = '7px 10px';
    thIdx.style.fontWeight = '600';
    thIdx.textContent = '#';
    headTr.appendChild(thIdx);

    for (const col of columns) {
      const th = document.createElement('th');
      th.style.padding = '7px 10px';
      th.style.fontWeight = '600';
      th.textContent = col;
      headTr.appendChild(th);
    }
    thead.appendChild(headTr);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    table.appendChild(tbody);
    wrapper.appendChild(table);
    container.appendChild(wrapper);

    const populateRows = () => {
      tbody.innerHTML = '';
      const q = this._tableFilter.trim().toLowerCase();
      const filtered = q
        ? tabular.filter(row =>
            columns.some(col => formatCellValue(row[col]).toLowerCase().includes(q))
          )
        : tabular;

      const visible = filtered.slice(0, maxRows);
      countEl.textContent =
        visible.length < filtered.length
          ? `Showing ${visible.length} of ${filtered.length} matching rows (${tabular.length} total)`
          : `${filtered.length} of ${tabular.length} observations`;

      visible.forEach((row, idx) => {
        const tr = document.createElement('tr');
        tr.style.borderBottom = `1px solid ${border}`;
        if (idx % 2 === 1) {
          tr.style.background = isDark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.02)';
        }

        const tdIdx = document.createElement('td');
        tdIdx.style.padding = '5px 10px';
        tdIdx.style.color = mutedFg;
        tdIdx.textContent = String((row.__index ?? idx) + 1);
        tr.appendChild(tdIdx);

        for (const col of columns) {
          const td = document.createElement('td');
          td.style.padding = '5px 10px';
          td.textContent = formatCellValue(row[col]);
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      });
    };

    searchInput.oninput = () => {
      this._tableFilter = searchInput.value;
      populateRows();
    };
    populateRows();
  }

  private _renderRaw(
    container: HTMLElement,
    annotation: BoppAnnotation,
    isDark: boolean,
    compact: boolean
  ): void {
    const border = isDark ? '#27272a' : '#e2e8f0';
    const jsonStr = JSON.stringify(annotation, null, 2);

    const MAX_RAW_PREVIEW_CHARS = 120_000;
    const isTruncated = jsonStr.length > MAX_RAW_PREVIEW_CHARS;

    const topBar = document.createElement('div');
    topBar.style.display = 'flex';
    topBar.style.justifyContent = 'space-between';
    topBar.style.alignItems = 'center';
    topBar.style.marginBottom = '8px';

    const heading = document.createElement('span');
    heading.style.fontSize = '12px';
    heading.style.fontWeight = '600';
    heading.textContent = isTruncated
      ? `BOPP Annotation JSON (previewing first 120 KB of ${(jsonStr.length / 1024 / 1024).toFixed(2)} MB — Copy copies full document)`
      : 'BOPP Annotation JSON';
    topBar.appendChild(heading);

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.textContent = 'Copy JSON';
    copyBtn.style.fontSize = '11px';
    copyBtn.style.padding = '4px 10px';
    copyBtn.style.borderRadius = '4px';
    copyBtn.style.border = `1px solid ${border}`;
    copyBtn.style.background = isDark ? '#27272a' : '#f1f5f9';
    copyBtn.style.color = isDark ? '#f4f4f5' : '#0f172a';
    copyBtn.style.cursor = 'pointer';
    copyBtn.onclick = () => {
      if (navigator?.clipboard?.writeText) {
        void navigator.clipboard.writeText(jsonStr);
      }
      copyBtn.textContent = 'Copied!';
      setTimeout(() => {
        copyBtn.textContent = 'Copy JSON';
      }, 2000);
    };
    topBar.appendChild(copyBtn);
    container.appendChild(topBar);

    const pre = document.createElement('pre');
    pre.style.margin = '0';
    pre.style.padding = '12px';
    pre.style.border = `1px solid ${border}`;
    pre.style.borderRadius = '6px';
    pre.style.fontSize = '11px';
    pre.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
    pre.style.whiteSpace = 'pre-wrap';
    pre.style.wordBreak = 'break-word';
    pre.style.maxHeight = compact ? '340px' : '640px';
    pre.style.overflow = 'auto';
    pre.style.background = isDark ? '#111113' : '#f8fafc';
    pre.style.color = isDark ? '#e4e4e7' : '#0f172a';
    pre.textContent = isTruncated
      ? `${jsonStr.slice(0, MAX_RAW_PREVIEW_CHARS)}\n\n... [truncated ${(jsonStr.length - MAX_RAW_PREVIEW_CHARS).toLocaleString()} characters for responsive rendering; use "Copy JSON" for the full document]`
      : jsonStr;
    container.appendChild(pre);
  }

  private _renderValidation(
    container: HTMLElement,
    validation: ValidationResult,
    isDark: boolean
  ): void {
    const border = isDark ? '#27272a' : '#e2e8f0';
    const mutedFg = isDark ? '#a1a1aa' : '#64748b';
    const cardBg = isDark ? '#141416' : '#ffffff';

    const card = document.createElement('div');
    card.style.maxWidth = '840px';
    card.style.padding = '20px';
    card.style.background = cardBg;
    card.style.border = `1px solid ${border}`;
    card.style.borderRadius = '8px';

    const headerRow = document.createElement('div');
    headerRow.style.display = 'flex';
    headerRow.style.alignItems = 'center';
    headerRow.style.gap = '16px';
    headerRow.style.marginBottom = '16px';

    const scoreEl = document.createElement('div');
    scoreEl.style.fontSize = '32px';
    scoreEl.style.fontWeight = '700';
    scoreEl.style.color = validation.isValid ? '#10b981' : '#ef4444';
    scoreEl.textContent = `${validation.score}%`;
    headerRow.appendChild(scoreEl);

    const summaryCol = document.createElement('div');
    const statusTitle = document.createElement('div');
    statusTitle.style.fontWeight = '600';
    statusTitle.style.fontSize = '14px';
    statusTitle.textContent = validation.isValid
      ? 'Valid BOPP v1.0 Annotation'
      : 'Schema Validation Errors Detected';
    summaryCol.appendChild(statusTitle);

    const counts = document.createElement('div');
    counts.style.color = mutedFg;
    counts.style.fontSize = '12px';
    counts.textContent = `Passed: ${validation.checksSummary.passed} · Warnings: ${validation.checksSummary.warnings} · Errors: ${validation.checksSummary.errors}`;
    summaryCol.appendChild(counts);
    headerRow.appendChild(summaryCol);
    card.appendChild(headerRow);

    const divider = document.createElement('div');
    divider.style.borderTop = `1px solid ${border}`;
    divider.style.paddingTop = '12px';

    if (validation.issues.length === 0) {
      const ok = document.createElement('div');
      ok.style.color = '#10b981';
      ok.style.fontSize = '12px';
      ok.textContent = 'All required discriminators, parallel arrays, and schema constraints passed.';
      divider.appendChild(ok);
    } else {
      for (const issue of validation.issues) {
        const color =
          issue.severity === 'error' ? '#ef4444' : issue.severity === 'warning' ? '#f59e0b' : '#3b82f6';
        const item = document.createElement('div');
        item.style.marginBottom = '8px';
        item.style.padding = '8px 12px';
        item.style.borderRadius = '6px';
        item.style.background = `${color}15`;
        item.style.borderLeft = `3px solid ${color}`;

        const sevSpan = document.createElement('span');
        sevSpan.style.fontWeight = '700';
        sevSpan.style.fontSize = '11px';
        sevSpan.style.textTransform = 'uppercase';
        sevSpan.style.color = color;
        sevSpan.textContent = `[${issue.severity}] `;
        item.appendChild(sevSpan);

        const pathSpan = document.createElement('span');
        pathSpan.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
        pathSpan.style.fontSize = '11px';
        pathSpan.style.fontWeight = '600';
        pathSpan.textContent = `${issue.path}: `;
        item.appendChild(pathSpan);

        const msgSpan = document.createElement('span');
        msgSpan.style.fontSize = '12px';
        msgSpan.textContent = issue.message;
        item.appendChild(msgSpan);

        if (issue.details) {
          const det = document.createElement('div');
          det.style.fontSize = '11px';
          det.style.color = mutedFg;
          det.style.marginTop = '4px';
          det.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
          det.textContent = issue.details;
          item.appendChild(det);
        }
        divider.appendChild(item);
      }
    }

    card.appendChild(divider);
    container.appendChild(card);
  }
}
