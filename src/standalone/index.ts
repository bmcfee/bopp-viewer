/**
 * @license
 * SPDX-License-Identifier: ISC
 *
 * Standalone BOPP Viewer Application
 * Bundled with jupyterlab_bopp pip package for the `boppview` CLI command.
 */

import { parseBoppMsgpack } from '../utils/boppParser';
import { BoppDocumentView, renderErrorBox } from '../extension/boppDocumentView';
import type { BoppAnnotation } from '../types/bopp';

interface ServerDataResponse {
  filename: string;
  path: string;
  size?: number;
  mtime?: number;
  theme?: string;
  annotation?: BoppAnnotation | null;
  raw_base64?: string | null;
  error?: string | null;
}

declare global {
  interface Window {
    __BOPP_DATA__?: ServerDataResponse;
  }
}

class StandaloneBoppViewer {
  private _root: HTMLElement;
  private _view: BoppDocumentView;
  private _annotation: BoppAnnotation | null = null;
  private _isDark = false;
  private _filename = 'annotation.bopp';

  constructor(root: HTMLElement) {
    this._root = root;
    this._isDark = this._resolveInitialTheme();
    this._view = new BoppDocumentView(this._root, {
      compact: false,
      showCsvExport: true,
      showValidationTab: true,
      onToggleTheme: () => this._toggleTheme(),
      onReload: () => {
        void this.start();
      },
    });
  }

  private _resolveInitialTheme(serverTheme?: string): boolean {
    const urlParams = new URLSearchParams(window.location.search);
    const themeParam = urlParams.get('theme');
    const storedTheme = localStorage.getItem('boppview_theme');

    const explicit =
      (themeParam === 'dark' || themeParam === 'light' ? themeParam : null) ??
      (storedTheme === 'dark' || storedTheme === 'light' ? storedTheme : null) ??
      (serverTheme === 'dark' || serverTheme === 'light' ? serverTheme : null);

    if (explicit) {
      return explicit === 'dark';
    }
    return Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  private _toggleTheme(): void {
    this._isDark = !this._isDark;
    localStorage.setItem('boppview_theme', this._isDark ? 'dark' : 'light');
    if (this._annotation) {
      this._view.render(this._annotation, this._isDark);
    }
  }

  public async start(): Promise<void> {
    this._renderLoading();

    try {
      let data: ServerDataResponse;
      if (window.__BOPP_DATA__) {
        data = window.__BOPP_DATA__;
      } else {
        const resp = await fetch('/api/data');
        if (!resp.ok) {
          throw new Error(`Server returned HTTP ${resp.status} ${resp.statusText}`);
        }
        data = await resp.json();
      }

      if (data.error) {
        throw new Error(data.error);
      }

      this._filename = data.filename || 'annotation.bopp';
      this._isDark = this._resolveInitialTheme(data.theme);

      if (data.annotation && typeof data.annotation === 'object') {
        this._annotation = data.annotation;
      } else if (data.raw_base64) {
        const binaryStr = atob(data.raw_base64);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }
        this._annotation = parseBoppMsgpack(bytes);
      } else {
        throw new Error('No annotation data found in server response.');
      }

      document.title = `${this._filename} — BOPP Visualizer`;
      this._view.setOptions({ filename: this._filename });
      this._view.render(this._annotation, this._isDark);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this._view.dispose();
      renderErrorBox(this._root, 'Error Loading BOPP Document', this._filename, msg, {
        isDark: this._isDark,
        onRetry: () => {
          void this.start();
        },
      });
    }
  }

  private _renderLoading(): void {
    const bg = this._isDark ? '#09090b' : '#f8fafc';
    const fg = this._isDark ? '#a1a1aa' : '#64748b';
    this._root.innerHTML = '';

    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.height = '100vh';
    wrap.style.width = '100%';
    wrap.style.alignItems = 'center';
    wrap.style.justifyContent = 'center';
    wrap.style.background = bg;
    wrap.style.color = fg;
    wrap.style.fontFamily = 'system-ui, -apple-system, sans-serif';
    wrap.textContent = 'Loading BOPP Annotation...';
    this._root.appendChild(wrap);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const container = document.getElementById('app') || document.body;
  const viewer = new StandaloneBoppViewer(container);
  void viewer.start();
});
