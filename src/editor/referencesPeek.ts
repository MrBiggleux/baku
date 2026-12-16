// Layout of Monaco's references peek ("N références" lens, Shift+F12): the list of references on
// the left and the preview of the file on the right, as in the "Find references" panel of the
// IDEs Baku users come from. Monaco builds its split view with the preview first and offers no
// option for the side, so the widget is adjusted once, when monaco.ts loads:
// - while the widget fills its body, the second view added to the split view (the tree) goes
//   first;
// - the stored ratio (`layoutData.ratio`, kept by Monaco between peeks) stays the share of the
//   preview, as Monaco writes it, so a size chosen before this change is kept.
// Checked again on each Monaco update (the `references-peek` screenshot shows the layout).
import { ReferenceWidget } from 'monaco-editor/editor/contrib/gotoSymbol/browser/peek/referencesWidget.js';
import { SplitView } from 'monaco-editor/base/browser/ui/splitview/splitview.js';

type Widget = InstanceType<typeof ReferenceWidget>;

let installed = false;

export function installReferencesPeekLayout(): void {
  if (installed) return;
  installed = true;
  const proto = ReferenceWidget.prototype;
  const fillBody = proto._fillBody;
  const layoutBody = proto._doLayoutBody;
  const addView = SplitView.prototype.addView;

  proto._fillBody = function (this: Widget, container: HTMLElement) {
    let added = 0;
    // Only for the duration of this synchronous call: the split view of the widget is created
    // and filled inside it.
    SplitView.prototype.addView = function (this: SplitView, view, size, index, skipLayout) {
      return addView.call(this, view, size, added++ === 1 ? 0 : index, skipLayout);
    };
    try {
      fillBody.call(this, container);
    } finally {
      SplitView.prototype.addView = addView;
    }
    // Registered after Monaco's own listener, which stores the share of view 0 (now the list):
    // store the share of the preview instead.
    this._disposables.add(
      this._splitView.onDidSashChange(() => {
        if (this._dim.width)
          this.layoutData.ratio = 1 - this._splitView.getViewSize(0) / this._dim.width;
      }),
    );
  };

  proto._doLayoutBody = function (this: Widget, height: number, width: number) {
    layoutBody.call(this, height, width);
    this._splitView.resizeView(0, width * (1 - this.layoutData.ratio));
  };
}
