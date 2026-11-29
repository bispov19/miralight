// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// The floating search box. All actors are built once in the constructor;
// open() and close() only show, hide and animate them.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Graphene from 'gi://Graphene';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {PreviewPane} from './preview.js';
import {ResultList} from './resultList.js';
import {RoundedBlurEffect} from './roundedBlur.js';

const OPEN_MS = 140;
const CLOSE_MS = 110;
const TOAST_MS = 1300;
const COPY_CLOSE_MS = 450;
const TOP_FRACTION = 0.2;

const ENTER_KEYS = new Set([Clutter.KEY_Return, Clutter.KEY_KP_Enter, Clutter.KEY_ISO_Enter]);
const DIGIT_KEYS = new Map([
    [Clutter.KEY_1, 0], [Clutter.KEY_2, 1], [Clutter.KEY_3, 2], [Clutter.KEY_4, 3], [Clutter.KEY_5, 4],
    [Clutter.KEY_6, 5], [Clutter.KEY_7, 6], [Clutter.KEY_8, 7], [Clutter.KEY_9, 8],
    [Clutter.KEY_KP_1, 0], [Clutter.KEY_KP_2, 1], [Clutter.KEY_KP_3, 2], [Clutter.KEY_KP_4, 3],
    [Clutter.KEY_KP_5, 4], [Clutter.KEY_KP_6, 5], [Clutter.KEY_KP_7, 6], [Clutter.KEY_KP_8, 7],
    [Clutter.KEY_KP_9, 8],
]);
const CTRL_KEYS = new Set([Clutter.KEY_Control_L, Clutter.KEY_Control_R]);

const THEME_BASE = {
    dark: [32, 32, 36],
    light: [246, 246, 248],
};

export class MiralightPanel {
    /**
     * @param {object} params
     * @param {import('gi://Gio').default.Settings} params.settings
     * @param {import('../search/engine.js').SearchEngine} params.engine
     */
    constructor({settings, engine}) {
        this._settings = settings;
        this._engine = engine;
        this._isOpen = false;
        this._grab = null;
        this._toastId = 0;
        this._closeId = 0;
        this._focusId = 0;
        this._signals = [];

        this._buildUi();
        this._connectSettings();
        Main.layoutManager.addTopChrome(this._root);
    }

    // ---- construction --------------------------------------------------

    _buildUi() {
        this._root = new St.Widget({
            name: 'miralightRoot',
            reactive: true,
            visible: false,
        });
        this._root.connect('button-press-event', () => {
            // Only reached for clicks outside the box (the box stops them).
            this.close();
            return Clutter.EVENT_STOP;
        });

        this._box = new St.BoxLayout({
            style_class: 'miralight-box',
            orientation: Clutter.Orientation.VERTICAL,
            reactive: true,
            pivot_point: new Graphene.Point({x: 0.5, y: 0.25}),
        });
        this._box.connect('button-press-event', () => Clutter.EVENT_STOP);
        this._root.add_child(this._box);

        // Search row
        const searchRow = new St.BoxLayout({style_class: 'miralight-search-row'});
        this._searchIcon = new St.Icon({
            style_class: 'miralight-search-icon',
            icon_name: 'system-search-symbolic',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._entry = new St.Entry({
            style_class: 'miralight-entry',
            hint_text: _('Miralight Search'),
            can_focus: true,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._toast = new St.Label({
            style_class: 'miralight-toast',
            y_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        searchRow.add_child(this._searchIcon);
        searchRow.add_child(this._entry);
        searchRow.add_child(this._toast);
        this._box.add_child(searchRow);

        this._separator = new St.Widget({style_class: 'miralight-separator', visible: false});
        this._box.add_child(this._separator);

        // Body: results on the left, preview on the right
        this._body = new St.BoxLayout({style_class: 'miralight-body', visible: false});
        this._list = new ResultList();
        this._list.connect('activate', (_l, result) => this._activate(result, {}));
        this._list.connect('selection-changed', () => this._updatePreview());
        this._body.add_child(this._list);
        this._preview = new PreviewPane();
        this._preview.connect('quick-look', (_p, result) => this._quickLook(result));
        this._preview.hide();
        this._body.add_child(this._preview);
        this._empty = new St.Label({
            style_class: 'miralight-empty',
            text: _('No Results'),
            x_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        this._body.add_child(this._empty);
        this._box.add_child(this._body);

        const text = this._entry.clutter_text;
        text.connect('text-changed', () => this._onTextChanged());
        text.connect('key-press-event', (_a, ev) => this._onKeyPress(ev));
        text.connect('key-release-event', (_a, ev) => this._onKeyRelease(ev));
        text.connect('activate', () => this._activateSelected({}));

        this._blur = new RoundedBlurEffect({radius: this._settings.get_int('blur-radius')});
    }

    _connectSettings() {
        const s = this._settings;
        const on = (key, fn) => this._signals.push([s, s.connect(`changed::${key}`, fn)]);
        on('theme', () => this._updateTheme());
        on('background-opacity', () => this._updateTheme());
        on('blur', () => this._updateBlur());
        on('show-preview', () => this._updatePreview());
        on('blur-radius', () => {
            this._blur.radius = s.get_int('blur-radius');
        });
        const stSettings = St.Settings.get();
        this._signals.push([stSettings, stSettings.connect('notify::color-scheme', () => this._updateTheme())]);
        this._updateTheme();
        this._updateBlur();
    }

    _isDark() {
        switch (this._settings.get_string('theme')) {
        case 'dark':
            return true;
        case 'light':
            return false;
        default:
            return St.Settings.get().color_scheme !== St.SystemColorScheme.PREFER_LIGHT;
        }
    }

    _updateTheme() {
        const dark = this._isDark();
        this._box.remove_style_class_name(dark ? 'miralight-light' : 'miralight-dark');
        this._box.add_style_class_name(dark ? 'miralight-dark' : 'miralight-light');
        const [r, g, b] = THEME_BASE[dark ? 'dark' : 'light'];
        const a = this._settings.get_double('background-opacity');
        this._box.set_style(`background-color: rgba(${r}, ${g}, ${b}, ${a.toFixed(3)});`);
    }

    _updateBlur() {
        const want = this._settings.get_boolean('blur');
        const has = this._box.get_effect('miralight-blur') !== null;
        if (want && !has)
            this._box.add_effect_with_name('miralight-blur', this._blur);
        else if (!want && has)
            this._box.remove_effect(this._blur);
    }

    // ---- open / close --------------------------------------------------

    get isOpen() {
        return this._isOpen;
    }

    toggle() {
        if (this._isOpen)
            this.close();
        else
            this.open();
    }

    open() {
        if (this._isOpen)
            return;
        if (this._closeId) {
            GLib.source_remove(this._closeId);
            this._closeId = 0;
        }
        this._toast.hide();

        const monitor = Main.layoutManager.currentMonitor ?? Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;
        this._root.set_position(monitor.x, monitor.y);
        this._root.set_size(monitor.width, monitor.height);

        this._box.remove_all_transitions();
        this._root.show();
        const [, natWidth] = this._box.get_preferred_width(-1);
        this._box.set_position(Math.round((monitor.width - natWidth) / 2),
            Math.round(monitor.height * TOP_FRACTION));

        this._grab = Main.pushModal(this._root, {actionMode: Shell.ActionMode.POPUP});
        this._isOpen = true;
        // Other modals closing underneath us (e.g. the overview finishing its
        // hide animation) can reset the key focus; take it back.
        this._focusId = global.stage.connect('notify::key-focus', () => {
            const focus = global.stage.key_focus;
            if (this._isOpen && (!focus || !this._root.contains(focus)))
                this._entry.grab_key_focus();
        });

        const cornerRadius = this._box.get_theme_node().get_border_radius(St.Corner.TOPLEFT);
        this._blur.cornerRadius = cornerRadius;
        this._blur.invalidate();
        this._engine.onOpen();

        this._entry.grab_key_focus();
        const text = this._entry.get_text();
        if (text && this._settings.get_boolean('remember-last-query')) {
            this._entry.clutter_text.set_selection(0, text.length);
            this._engine.search(text);
        } else if (text) {
            this._entry.set_text('');
        }

        this._box.opacity = 0;
        this._box.set_scale(0.96, 0.96);
        this._box.ease({
            opacity: 255,
            scale_x: 1,
            scale_y: 1,
            duration: OPEN_MS,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    }

    close() {
        if (!this._isOpen)
            return;
        this._isOpen = false;
        this._disconnectFocus();
        if (this._grab) {
            Main.popModal(this._grab);
            this._grab = null;
        }
        this._box.remove_style_class_name('show-hints');
        this._box.ease({
            opacity: 0,
            scale_x: 0.98,
            scale_y: 0.98,
            duration: CLOSE_MS,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onStopped: () => {
                if (!this._isOpen)
                    this._root.hide();
            },
        });
    }

    // ---- search --------------------------------------------------------

    _onTextChanged() {
        this._engine.search(this._entry.get_text());
    }

    /**
     * Called by the engine whenever results change.
     *
     * @param {import('../search/engine.js').View} view
     */
    update(view) {
        const hasQuery = !!(view.query && (view.query.text || view.flat.length));
        const hasResults = view.flat.length > 0;
        this._hasResults = hasResults;
        this._list.render(view);
        this._list.visible = hasResults;
        this._empty.visible = hasQuery && !hasResults && view.complete;
        const showBody = hasResults || this._empty.visible || (hasQuery && !view.complete && this._body.visible);
        this._body.visible = showBody;
        this._separator.visible = showBody;
    }

    // ---- keyboard ------------------------------------------------------

    _onKeyPress(event) {
        const key = event.get_key_symbol();
        const state = event.get_state();
        const ctrl = (state & Clutter.ModifierType.CONTROL_MASK) !== 0;
        const shift = (state & Clutter.ModifierType.SHIFT_MASK) !== 0;

        if (CTRL_KEYS.has(key)) {
            this._box.add_style_class_name('show-hints');
            return Clutter.EVENT_PROPAGATE;
        }

        switch (key) {
        case Clutter.KEY_Escape:
            this.close();
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Up:
            this._list.move(-1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Down:
            this._list.move(1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Page_Up:
            this._list.move(-6);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Page_Down:
            this._list.move(6);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Tab:
            this._list.jumpSection(shift ? -1 : 1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_ISO_Left_Tab:
            this._list.jumpSection(-1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_space:
            if (ctrl) {
                this.close();
                return Clutter.EVENT_STOP;
            }
            break;
        }

        if (ENTER_KEYS.has(key)) {
            this._activateSelected({reveal: ctrl});
            return Clutter.EVENT_STOP;
        }

        if (ctrl && DIGIT_KEYS.has(key)) {
            const r = this._list.resultAt(DIGIT_KEYS.get(key));
            if (r)
                this._activate(r, {});
            return Clutter.EVENT_STOP;
        }

        if (ctrl && (key === Clutter.KEY_y || key === Clutter.KEY_Y)) {
            const r = this._list.selectedResult;
            if (r?.uri)
                this._quickLook(r);
            return Clutter.EVENT_STOP;
        }

        if (ctrl && shift && (key === Clutter.KEY_c || key === Clutter.KEY_C)) {
            const r = this._list.selectedResult;
            if (r?.uri) {
                this._copyFile(r);
                return Clutter.EVENT_STOP;
            }
        }

        if (ctrl && (key === Clutter.KEY_c || key === Clutter.KEY_C)) {
            // With text selected in the field, Ctrl+C copies that text instead.
            const hasSelection = !!this._entry.clutter_text.get_selection();
            const r = this._list.selectedResult;
            if (r && !hasSelection) {
                this._copy(r);
                return Clutter.EVENT_STOP;
            }
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _onKeyRelease(event) {
        if (CTRL_KEYS.has(event.get_key_symbol()))
            this._box.remove_style_class_name('show-hints');
        return Clutter.EVENT_PROPAGATE;
    }

    // ---- preview / files -------------------------------------------------

    _updatePreview() {
        const want = this._settings.get_boolean('show-preview') && this._hasResults;
        const result = want ? this._list.selectedResult : null;
        if (want) {
            this._body.add_style_class_name('with-preview');
            this._list.add_style_class_name('with-preview');
        } else {
            this._body.remove_style_class_name('with-preview');
            this._list.remove_style_class_name('with-preview');
        }
        // With the preview the list has a fixed width; without it, it fills the box.
        this._list.x_expand = !want;
        this._preview.visible = want;
        if (want)
            this._preview.show(result, result ? this._engine.providerFor(result) : null);
        else
            this._preview.clear();
    }

    /**
     * Open the file in GNOME Sushi (the file previewer), if installed.
     *
     * @param {object} result
     */
    _quickLook(result) {
        this.close();
        Gio.DBus.session.call('org.gnome.NautilusPreviewer', '/org/gnome/NautilusPreviewer',
            'org.gnome.NautilusPreviewer2', 'ShowFile',
            new GLib.Variant('(ssbs)', [result.uri, '', false, '']),
            null, Gio.DBusCallFlags.NONE, -1, null, (conn, res) => {
                try {
                    conn.call_finish(res);
                } catch (e) {
                    console.log(`Miralight: file previewer not available: ${e.message}`);
                }
            });
    }

    /**
     * Put the file itself on the clipboard, so it can be pasted in Files.
     * (Dragging from the Shell into Wayland apps is not supported.)
     *
     * @param {object} result
     */
    _copyFile(result) {
        const data = new TextEncoder().encode(`copy\n${result.uri}`);
        St.Clipboard.get_default().set_content(St.ClipboardType.CLIPBOARD,
            'x-special/gnome-copied-files', new GLib.Bytes(data));
        this.showToast(_('File copied'));
    }

    _activateSelected(options) {
        const r = this._list.selectedResult;
        if (r)
            this._activate(r, options);
    }

    _activate(result, options) {
        const close = this._engine.activate(result, options);
        if (close)
            this.close();
    }

    _copy(result) {
        const text = this._engine.copyText(result);
        if (!text)
            return;
        St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);
        this.showToast(_('Copied'));
    }

    /**
     * Copy text, show a short confirmation, then close.
     *
     * @param {string} text
     */
    copyAndClose(text) {
        St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);
        this.showToast(_('Copied'));
        if (this._closeId)
            GLib.source_remove(this._closeId);
        this._closeId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, COPY_CLOSE_MS, () => {
            this._closeId = 0;
            this.close();
            return GLib.SOURCE_REMOVE;
        });
    }

    showToast(message) {
        this._toast.text = message;
        this._toast.show();
        if (this._toastId)
            GLib.source_remove(this._toastId);
        this._toastId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, TOAST_MS, () => {
            this._toastId = 0;
            this._toast.hide();
            return GLib.SOURCE_REMOVE;
        });
    }

    // ---- teardown ------------------------------------------------------

    _disconnectFocus() {
        if (this._focusId)
            global.stage.disconnect(this._focusId);
        this._focusId = 0;
    }

    destroy() {
        this._disconnectFocus();
        if (this._isOpen) {
            this._isOpen = false;
            if (this._grab)
                Main.popModal(this._grab);
            this._grab = null;
        }
        if (this._toastId)
            GLib.source_remove(this._toastId);
        this._toastId = 0;
        if (this._closeId)
            GLib.source_remove(this._closeId);
        this._closeId = 0;
        for (const [obj, id] of this._signals)
            obj.disconnect(id);
        this._signals = [];
        this._box.remove_all_transitions();
        Main.layoutManager.removeChrome(this._root);
        this._root.destroy();
        this._root = this._box = this._list = this._entry = this._blur = null;
    }
}
