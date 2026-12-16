/**
 * @license
 * SPDX-License-Identifier: ISC
 *
 * JupyterLab DocumentWidget for BOPP (Bounded Observation Payload Protocol)
 */

import { DocumentWidget, DocumentRegistry, ABCWidgetFactory } from '@jupyterlab/docregistry';
import { Widget } from '@lumino/widgets';
import { IThemeManager } from '@jupyterlab/apputils';
import { parseBoppJson, parseBoppMsgpack } from '../utils/boppParser';
import { BoppDocumentView, renderErrorBox } from './boppDocumentView';
import type { BoppAnnotation } from '../types/bopp';

export class BOPPWidget extends DocumentWidget<Widget> {
  private _themeManager: IThemeManager | null;
  private _containerNode: HTMLDivElement;
  private _view: BoppDocumentView;

  constructor(context: DocumentRegistry.Context, themeManager: IThemeManager | null) {
    const content = new Widget();
    content.addClass('jp-BOPPViewer');
    super({ context, content });

    this._themeManager = themeManager;
    this._containerNode = document.createElement('div');
    this._containerNode.className = 'jp-BOPP-root';
    this._containerNode.style.height = '100%';
    this._containerNode.style.width = '100%';
    this.content.node.appendChild(this._containerNode);

    this._view = new BoppDocumentView(this._containerNode, {
      compact: false,
      showCsvExport: true,
      showValidationTab: true,
    });

    void context.ready.then(() => {
      if (!this.isDisposed) {
        this.render();
      }
    });

    context.model.contentChanged.connect(this.render, this);
    if (this._themeManager) {
      this._themeManager.themeChanged.connect(this.render, this);
    }
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.context.model.contentChanged.disconnect(this.render, this);
    if (this._themeManager) {
      this._themeManager.themeChanged.disconnect(this.render, this);
    }
    this._view.dispose();
    super.dispose();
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

  public render(): void {
    if (this.isDisposed) return;
    const isDark = this._isDark();

    try {
      const model = this.context.model;
      const filePath = this.context.path.toLowerCase();
      let annotation: BoppAnnotation;

      if (filePath.endsWith('.msgpack') || filePath.endsWith('.bin')) {
        const rawContent = model.toString();
        try {
          const binaryStr = atob(rawContent.trim());
          const bytes = new Uint8Array(binaryStr.length);
          for (let i = 0; i < binaryStr.length; i++) {
            bytes[i] = binaryStr.charCodeAt(i);
          }
          annotation = parseBoppMsgpack(bytes);
        } catch {
          annotation = parseBoppMsgpack(new TextEncoder().encode(rawContent));
        }
      } else {
        annotation = parseBoppJson(model.toString());
      }

      this._view.render(annotation, isDark);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this._view.dispose();
      renderErrorBox(this._containerNode, 'Failed to parse BOPP document', this.context.path, msg, {
        isDark,
      });
    }
  }
}

export class BOPPWidgetFactory extends ABCWidgetFactory<BOPPWidget> {
  private _themeManager: IThemeManager | null;

  constructor(options: DocumentRegistry.IWidgetFactoryOptions & { themeManager: IThemeManager | null }) {
    super(options);
    this._themeManager = options.themeManager;
  }

  protected createNewWidget(context: DocumentRegistry.Context): BOPPWidget {
    return new BOPPWidget(context, this._themeManager);
  }
}
