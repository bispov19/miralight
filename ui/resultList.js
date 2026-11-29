// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Scrollable list of results grouped in sections. Rows and headers are
// pooled: they are created on demand once and then only re-filled,
// re-ordered and shown/hidden on each update.

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {ensureActorVisibleInScrollView} from 'resource:///org/gnome/shell/misc/animationUtils.js';

import {categoryTitle} from './strings.js';

const MAX_ROWS = 80;

const ResultRow = GObject.registerClass({
    Signals: {
        'row-pressed': {param_types: [GObject.TYPE_INT]},
    },
}, class MiralightResultRow extends St.BoxLayout {
    _init() {
        super._init({
            style_class: 'miralight-row',
            reactive: true,
            track_hover: true,
            x_expand: true,
        });
        this._icon = new St.Icon({style_class: 'miralight-row-icon', y_align: Clutter.ActorAlign.CENTER});
        this._glyph = new St.Label({style_class: 'miralight-row-glyph', y_align: Clutter.ActorAlign.CENTER, visible: false});
        const text = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
            style_class: 'miralight-row-text',
        });
        this._title = new St.Label({style_class: 'miralight-row-title'});
        this._title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this._subtitle = new St.Label({style_class: 'miralight-row-subtitle'});
        this._subtitle.clutter_text.ellipsize = Pango.EllipsizeMode.MIDDLE;
        text.add_child(this._title);
        text.add_child(this._subtitle);
        this._hint = new St.Label({style_class: 'miralight-row-hint', y_align: Clutter.ActorAlign.CENTER});
        this.add_child(this._icon);
        this.add_child(this._glyph);
        this.add_child(text);
        this.add_child(this._hint);
        this.result = null;
        this.index = -1;
    }

    /**
     * @param {object} result
     * @param {number} index  position in the flat list
     * @param {boolean} topHit
     */
    fill(result, index, topHit) {
        this.result = result;
        this.index = index;
        if (result.glyph) {
            this._icon.hide();
            this._glyph.text = result.glyph;
            this._glyph.show();
        } else {
            this._glyph.hide();
            this._icon.show();
            if (result.gicon)
                this._icon.gicon = result.gicon;
            else
                this._icon.icon_name = result.iconName ?? 'text-x-generic';
            this._icon.icon_size = topHit ? 40 : 32;
        }
        this._title.text = result.title ?? '';
        this._subtitle.text = result.subtitle ?? '';
        this._subtitle.visible = !!result.subtitle;
        this._hint.text = index < 9 ? `Ctrl+${index + 1}` : '';
        if (topHit)
            this.add_style_class_name('top-hit');
        else
            this.remove_style_class_name('top-hit');
        // Calculator / conversion answers are shown big, like a display.
        if (topHit && (result.category === 'calculator' || result.category === 'conversion') && result.data?.plain)
            this.add_style_class_name('answer');
        else
            this.remove_style_class_name('answer');
    }

    set selected(v) {
        if (v)
            this.add_style_pseudo_class('selected');
        else
            this.remove_style_pseudo_class('selected');
    }

    vfunc_button_press_event(event) {
        if (event.get_button() !== Clutter.BUTTON_PRIMARY)
            return Clutter.EVENT_PROPAGATE;
        this.emit('row-pressed', event.get_click_count());
        return Clutter.EVENT_STOP;
    }
});

export const ResultList = GObject.registerClass({
    Signals: {
        'activate': {param_types: [GObject.TYPE_JSOBJECT]},
        'selection-changed': {},
    },
}, class MiralightResultList extends St.ScrollView {
    _init() {
        super._init({
            style_class: 'miralight-results',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            // The scrollbar gets its own column next to the rows (never on top of them).
            overlay_scrollbars: false,
            x_expand: true,
            y_expand: true,
        });
        this._box = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'miralight-results-box',
            x_expand: true,
        });
        this.set_child(this._box);

        this._rowPool = [];
        this._headerPool = [];
        this._visibleRows = [];
        this._sectionStarts = [];
        this._selected = -1;
        this._userMoved = false;
    }

    get selectedResult() {
        return this._visibleRows[this._selected]?.result ?? null;
    }

    get count() {
        return this._visibleRows.length;
    }

    _row(i) {
        let row = this._rowPool[i];
        if (!row) {
            row = new ResultRow();
            row.connect('row-pressed', (r, clicks) => {
                this._select(r.index, true);
                if (clicks >= 2)
                    this.emit('activate', r.result);
            });
            this._rowPool[i] = row;
            this._box.add_child(row);
        }
        return row;
    }

    _header(i) {
        let h = this._headerPool[i];
        if (!h) {
            h = new St.Label({style_class: 'miralight-section-header'});
            this._headerPool[i] = h;
            this._box.add_child(h);
        }
        return h;
    }

    /**
     * @param {import('../search/engine.js').View} view
     */
    render(view) {
        const previousKey = this.selectedResult?.key ?? null;
        let pos = 0, rowI = 0, headerI = 0;
        const rows = [];
        const starts = [];

        const place = actor => {
            this._box.set_child_at_index(actor, pos++);
            actor.show();
        };
        const addSection = (category, results, topHit) => {
            if (rowI >= MAX_ROWS)
                return;
            const header = this._header(headerI++);
            header.text = categoryTitle(category);
            place(header);
            starts.push(rows.length);
            for (const r of results) {
                if (rowI >= MAX_ROWS)
                    break;
                const row = this._row(rowI++);
                row.fill(r, rows.length, topHit);
                row.selected = false;
                place(row);
                rows.push(row);
            }
        };

        if (view.topHit)
            addSection('tophit', [view.topHit], true);
        for (const s of view.sections)
            addSection(s.category, s.results, false);

        for (let i = rowI; i < this._rowPool.length; i++) {
            this._rowPool[i].hide();
            this._rowPool[i].result = null;
        }
        for (let i = headerI; i < this._headerPool.length; i++)
            this._headerPool[i].hide();

        this._visibleRows = rows;
        this._sectionStarts = starts;

        // Keep the selection on the same item while results trickle in, as
        // long as the user moved it; otherwise follow the Top Hit.
        let sel = rows.length ? 0 : -1;
        if (this._userMoved && previousKey) {
            const idx = rows.findIndex(r => r.result.key === previousKey);
            if (idx >= 0)
                sel = idx;
            else
                this._userMoved = false;
        }
        this._selected = -1;
        this._select(sel, false);
        if (sel <= 0)
            this.vadjustment.value = 0;
    }

    clear() {
        this.render({topHit: null, sections: [], flat: []});
        this._userMoved = false;
    }

    _select(index, byUser) {
        if (index === this._selected) {
            if (byUser)
                this._userMoved = true;
            return;
        }
        this._visibleRows[this._selected] && (this._visibleRows[this._selected].selected = false);
        this._selected = index;
        const row = this._visibleRows[index];
        if (row) {
            row.selected = true;
            if (byUser) {
                this._userMoved = true;
                if (row.has_allocation())
                    ensureActorVisibleInScrollView(this, row);
            }
        }
        this.emit('selection-changed');
    }

    move(delta) {
        const n = this._visibleRows.length;
        if (!n)
            return;
        const next = Math.max(0, Math.min(n - 1, this._selected + delta));
        this._select(next, true);
    }

    moveToEdge(end) {
        if (this._visibleRows.length)
            this._select(end ? this._visibleRows.length - 1 : 0, true);
    }

    /**
     * Jump to the first row of the next (or previous) section.
     *
     * @param {number} dir  1 or -1
     */
    jumpSection(dir) {
        const starts = this._sectionStarts;
        if (!starts.length)
            return;
        let current = 0;
        for (let i = 0; i < starts.length; i++) {
            if (starts[i] <= this._selected)
                current = i;
        }
        const next = (current + dir + starts.length) % starts.length;
        this._select(starts[next], true);
    }

    resultAt(index) {
        return this._visibleRows[index]?.result ?? null;
    }
});
