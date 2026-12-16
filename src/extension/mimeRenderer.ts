/**
 * @license
 * SPDX-License-Identifier: ISC
 *
 * JupyterLab MIME Renderer for BOPP (Bounded Observation Payload Protocol)
 * Renders 'application/vnd.bopp+json', 'application/vnd.bopp+msgpack', and 'application/vnd.bopp'
 * outputs from Python objects implementing _repr_mimebundle_().
 */

import { IRenderMime } from '@jupyterlab/rendermime-interfaces';
import { Widget } from '@lumino/widgets';
import { IThemeManager } from '@jupyterlab/apputils';
import { parseBoppJson, parseBoppMsgpack } from '../utils/boppParser';
import { BoppDocumentView, renderErrorBox } from './boppDocumentView';
import type { BoppAnnotation } from '../types/bopp';

export const BOPP_MIME_TYPES = [
  'application/vnd.bopp+json',
  'application/vnd.bopp+msgpack',
  'application/vnd.bopp',
] as const;

export type BoppMimeType = (typeof BOPP_MIME_TYPES)[number];

/**
 * Renderer widget displaying BOPP MIME data inside notebook cell outputs.
 */
export class BOPPMimeRenderer extends Widget implements IRenderMime.IRenderer {
  private _mimeType: string;
  private _themeManager: IThemeManager | null;
  private _containerNode: HTMLDivElement;
  private _view: BoppDocumentView;
  private _cachedAnnotation: BoppAnnotation | null = null;

  constructor(options: IRenderMime.IRendererOptions, themeManager: IThemeManager | null = null) {
    super();
    this._mimeType = options.mimeType;
    this._themeManager = themeManager;
    this.addClass('jp-BOPPMimeRenderer');

    this._containerNode = document.createElement('div');
    this._containerNode.className = 'jp-BOPP-mime-root';
    this.node.appendChild(this._containerNode);

    this._view = new BoppDocumentView(this._containerNode, {
      compact: true,
      showCsvExport: false,
      showValidationTab: false,
    });

    if (this._themeManager) {
      this._themeManager.themeChanged.connect(this._onThemeChanged, this);
    }
  }

  public dispose(): void {
    if (this.isDisposed) return;
    if (this._themeManager) {
      this._themeManager.themeChanged.disconnect(this._onThemeChanged, this);
    }
    this._view.dispose();
    this._cachedAnnotation = null;
    super.dispose();
  }

  private _onThemeChanged(): void {
    if (this._cachedAnnotation && !this.isDisposed) {
      this._view.render(this._cachedAnnotation, this._isDark());
    }
  }

  private _isDark(): boolean {
    if (this._themeManager && this._themeManager.theme) {
      return this._themeManager.isLight(this._themeManager.theme) === false;
    }
    return (
      document.body.classList.contains('jp-theme-dark') ||
      document.documentElement.classList.contains('dark')
    );
  }

  /**
   * Render a MIME model from Python _repr_mimebundle_().
   */
  public async renderModel(model: IRenderMime.IMimeModel): Promise<void> {
    const isDark = this._isDark();

    try {
      const annotation = this._extractAnnotation(model);
      this._cachedAnnotation = annotation;
      this._view.render(annotation, isDark);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this._view.dispose();
      renderErrorBox(
        this._containerNode,
        `Failed to render BOPP MIME data (${this._mimeType})`,
        '',
        msg,
        { isDark }
      );
    }
  }

  /**
   * Parse either JSON or MessagePack payload from the model mimebundle.
   */
  private _extractAnnotation(model: IRenderMime.IMimeModel): BoppAnnotation {
    const data = model.data;
    const candidateOrder = [
      this._mimeType,
      'application/vnd.bopp+json',
      'application/vnd.bopp+msgpack',
      'application/vnd.bopp',
    ];

    let matchedMime: string | null = null;
    let raw: unknown = undefined;
    for (const key of candidateOrder) {
      if (data[key] !== undefined && data[key] !== null) {
        matchedMime = key;
        raw = data[key];
        break;
      }
    }

    if (raw === undefined || raw === null) {
      throw new Error(`No BOPP data found under mime types: ${BOPP_MIME_TYPES.join(', ')}`);
    }

    // 1. MessagePack binary or base64 payload
    if (matchedMime === 'application/vnd.bopp+msgpack') {
      if (typeof raw === 'string') {
        const trimmed = raw.trim();
        try {
          const binaryStr = atob(trimmed);
          const bytes = new Uint8Array(binaryStr.length);
          for (let i = 0; i < binaryStr.length; i++) {
            bytes[i] = binaryStr.charCodeAt(i);
          }
          return parseBoppMsgpack(bytes);
        } catch {
          return parseBoppMsgpack(new TextEncoder().encode(trimmed));
        }
      }
      if (raw instanceof Uint8Array) {
        return parseBoppMsgpack(raw);
      }
      if (raw instanceof ArrayBuffer) {
        return parseBoppMsgpack(new Uint8Array(raw));
      }
      if (typeof raw === 'object') {
        const maybeBuf = raw as { type?: string; data?: number[] };
        if (maybeBuf.type === 'Buffer' && Array.isArray(maybeBuf.data)) {
          return parseBoppMsgpack(new Uint8Array(maybeBuf.data));
        }
        return raw as BoppAnnotation;
      }
    }

    // 2. JSON string or plain object payload
    if (typeof raw === 'string') {
      return parseBoppJson(raw);
    }
    if (typeof raw === 'object') {
      return raw as BoppAnnotation;
    }

    throw new Error(`Unsupported BOPP data format: ${typeof raw}`);
  }
}

/**
 * Creates the renderer factory for IRenderMimeRegistry.addFactory()
 */
export function createBOPPRendererFactory(
  themeManager: IThemeManager | null = null
): IRenderMime.IRendererFactory {
  return {
    safe: true,
    mimeTypes: [...BOPP_MIME_TYPES],
    defaultRank: 0,
    createRenderer: (options: IRenderMime.IRendererOptions) => {
      return new BOPPMimeRenderer(options, themeManager);
    },
  };
}
