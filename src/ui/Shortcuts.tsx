import React from 'react';
import { store } from './store';
import { Icon } from './icons';

// Keep in step with hotkeys.ts and transform.ts.
const GROUPS: { title: string; rows: [string, string][] }[] = [
  {
    title: 'View',
    rows: [
      ['Middle-drag', 'Orbit (left-drag on empty space too)'],
      ['Shift + middle-drag', 'Pan (right-drag too)'],
      ['Ctrl + middle-drag / wheel', 'Zoom'],
      ['Numpad 1 / 3 / 7', 'Front / right / top view'],
      ['Ctrl + numpad 1 / 3 / 7', 'Back / left / bottom view'],
      ['Numpad 9', 'Opposite side of the current view'],
      ['Numpad 5', 'Toggle orthographic'],
      ['Numpad 4 / 6 / 8 / 2', 'Orbit in 15° steps'],
      ['Numpad + / -', 'Zoom in / out'],
      ['Numpad .', 'Frame the selected part or decal'],
      ['Home / Shift C', 'Frame the whole ACU'],
      ['Numpad 0', 'Back to the starting view'],
      ['Number row', 'Works like the numpad (Blender\'s Emulate Numpad)'],
      ['Z', 'Next view mode: shaded, albedo, team colour, glow'],
    ],
  },
  {
    title: 'Parts and decals',
    rows: [
      ['Click', 'Select a part on the model (on empty space: deselect)'],
      ['Drag a part', 'Move it'],
      ['G / R / S', 'Move / rotate / resize the selection'],
      ['  then X / Y / Z', 'Lock to an axis; again for the part\'s own axis; again to unlock'],
      ['  then Shift + X / Y / Z', 'Lock to the plane without that axis'],
      ['  then type a number', 'Exact value: distance, degrees or factor'],
      ['  hold Ctrl / Shift', 'Snap / move slowly'],
      ['  click, Enter / right-click, Esc', 'Confirm / cancel'],
      ['Alt G / Alt R / Alt S', 'Clear position / rotation / size'],
      ['Shift D', 'Duplicate and move'],
      ['X / Delete', 'Delete'],
      ['H / Shift H / Alt H', 'Hide / hide the others / show everything'],
      ['Alt A', 'Deselect'],
      ['Shift A', 'Add a part'],
      ['F2', 'Rename'],
    ],
  },
  {
    title: 'Painting',
    rows: [
      ['Tab', 'Paint brush on / off'],
      ['Left-drag', 'Paint'],
      ['Ctrl + left-drag', 'Erase (invert the brush)'],
      ['F / Shift F', 'Brush size / strength (move the mouse, click to confirm)'],
      ['[ / ]', 'Smaller / bigger brush'],
      ['S', 'Pick the colour under the mouse'],
    ],
  },
  {
    title: 'General',
    rows: [
      ['Ctrl Z / Ctrl Shift Z', 'Undo / redo'],
      ['Ctrl S / Ctrl O', 'Save / open a .acuskin file'],
      ['Space', 'Play / pause the walk animation'],
      ['T / N', 'Show / hide the left / right panel'],
      ['Ctrl Space', 'Maximise the viewport'],
      ['Esc', 'Back to the select tool'],
      ['F1 or ?', 'This list'],
    ],
  },
];

export function Shortcuts() {
  const close = () => store.set({ helpOpen: false });
  return (
    <div className="modal-back" onClick={close}>
      <div className="modal shortcuts" onClick={(e) => e.stopPropagation()}>
        <header><h2>Keyboard shortcuts</h2><button className="icon-btn" onClick={close}><Icon.x /></button></header>
        <div className="modal-body">
          <p className="muted small">Blender's keys. They work while the mouse is anywhere outside a text field.</p>
          <div className="sc-grid">
            {GROUPS.map((g) => (
              <section key={g.title}>
                <h3>{g.title}</h3>
                <table>
                  <tbody>
                    {g.rows.map(([k, d]) => (
                      <tr key={k + d}><td className={'sc-key' + (k.startsWith('  ') ? ' sub' : '')}>{k.trim()}</td><td>{d}</td></tr>
                    ))}
                  </tbody>
                </table>
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
