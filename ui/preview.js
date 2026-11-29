// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Preview pane shown to the right of the results.
//
// Files: thumbnail (from the system thumbnail cache), the image itself for
// pictures, the first lines of text files, and kind / size / modified / path.
// Other results: the provider's preview() spec, or a large icon and title.
// Everything slow is asynchronous and cancelled when the selection moves.
// Clicking the picture of a file opens it in GNOME Sushi (if installed).

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {tildify} from '../lib/text.js';

const INFO_ATTRS = 'standard::type,standard::content-type,standard::size,time::modified,' +
    'thumbnail::path,thumbnail::is-valid';
const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
const MAX_TEXT_BYTES = 3000;
const TEXT_MIMES = /^(text\/|application\/(json|xml|javascript|x-shellscript|x-yaml|toml|sql))/;

function readHead(file, length, cancellable) {
    return new Promise((resolve, reject) => {
        file.read_async(GLib.PRIORITY_DEFAULT, cancellable, (f, res) => {
            let stream;
            try {
                stream = f.read_finish(res);
            } catch (e) {
                reject(e);
                return;
            }
            stream.read_bytes_async(length, GLib.PRIORITY_DEFAULT, cancellable, (s, r) => {
                try {
                    resolve(s.read_bytes_finish(r).get_data() ?? new Uint8Array());
                } catch (e) {
                    reject(e);
                } finally {
                    s.close_async(GLib.PRIORITY_LOW, null, null);
                }
            });
        });
    });
}

export const PreviewPane = GObject.registerClass({
    Signals: {
        'quick-look': {param_types: [GObject.TYPE_JSOBJECT]},
    },
}, class MiralightPreviewPane extends St.BoxLayout {
    _init() {
        super._init({
            style_class: 'miralight-preview',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
            y_expand: true,
            clip_to_allocation: true,
        });

        this._art = new St.Button({
            style_class: 'miralight-preview-art',
            x_align: Clutter.ActorAlign.CENTER,
            can_focus: false,
        });
        this._art.connect('clicked', () => {
            if (this._result?.uri)
                this.emit('quick-look', this._result);
        });
        this._icon = new St.Icon({style_class: 'miralight-preview-icon'});
        this._glyph = new St.Label({style_class: 'miralight-preview-glyph'});
        this._art.set_child(this._icon);
        this.add_child(this._art);

        this._title = new St.Label({style_class: 'miralight-preview-title', x_expand: true});
        this._title.clutter_text.set({
            line_wrap: true, line_wrap_mode: Pango.WrapMode.WORD_CHAR, ellipsize: Pango.EllipsizeMode.NONE,
            line_alignment: Pango.Alignment.CENTER,
        });
        this.add_child(this._title);

        this._text = new St.Label({style_class: 'miralight-preview-text', x_expand: true, y_expand: false});
        this._text.clutter_text.set({line_wrap: true, line_wrap_mode: Pango.WrapMode.WORD_CHAR,
            ellipsize: Pango.EllipsizeMode.NONE});
        this.add_child(this._text);

        this._info = new St.BoxLayout({style_class: 'miralight-preview-info', orientation: Clutter.Orientation.VERTICAL,
            x_align: Clutter.ActorAlign.CENTER});
        this._infoRows = [];
        for (let i = 0; i < 5; i++) {
            const row = new St.BoxLayout({style_class: 'miralight-preview-info-row'});
            const k = new St.Label({style_class: 'miralight-preview-key', y_align: Clutter.ActorAlign.START});
            const v = new St.Label({style_class: 'miralight-preview-value', x_expand: true});
            v.clutter_text.set({line_wrap: true, line_wrap_mode: Pango.WrapMode.WORD_CHAR,
                ellipsize: Pango.EllipsizeMode.NONE});
            row.add_child(k);
            row.add_child(v);
            this._info.add_child(row);
            this._infoRows.push({row, k, v});
        }
        this.add_child(this._info);

        this._footer = new St.Label({style_class: 'miralight-preview-footer', x_expand: true});
        this._footer.clutter_text.ellipsize = Pango.EllipsizeMode.MIDDLE;
        this.add_child(this._footer);

        this._cancellable = null;
        this._result = null;
        this._home = GLib.get_home_dir();
    }

    _setArt({gicon = null, iconName = null, glyph = null, bigText = null, size = 112}) {
        if (glyph || bigText) {
            if (this._art.get_child() !== this._glyph)
                this._art.set_child(this._glyph);
            this._glyph.text = glyph ?? bigText;
            if (bigText)
                this._glyph.add_style_class_name('big-text');
            else
                this._glyph.remove_style_class_name('big-text');
        } else {
            if (this._art.get_child() !== this._icon)
                this._art.set_child(this._icon);
            if (gicon)
                this._icon.gicon = gicon;
            else
                this._icon.icon_name = iconName ?? 'text-x-generic';
            this._icon.icon_size = size;
        }
    }

    _setInfo(pairs) {
        this._infoRows.forEach(({row, k, v}, i) => {
            const p = pairs[i];
            row.visible = !!p;
            if (p) {
                k.text = p[0];
                v.text = p[1];
            }
        });
        this._info.visible = pairs.length > 0;
    }

    _setText(text, monospace = false) {
        this._text.visible = !!text;
        this._text.text = text ?? '';
        if (monospace)
            this._text.add_style_class_name('monospace');
        else
            this._text.remove_style_class_name('monospace');
        this._text.clutter_text.line_alignment = monospace ? Pango.Alignment.LEFT : Pango.Alignment.CENTER;
    }

    clear() {
        this._cancellable?.cancel();
        this._cancellable = null;
        this._result = null;
    }

    /**
     * @param {object|null} result
     * @param {object|null} provider
     */
    show(result, provider) {
        this._cancellable?.cancel();
        this._cancellable = null;
        this._result = result;
        if (!result)
            return;

        this._footer.visible = false;
        this._art.reactive = !!result.uri;

        if (result.uri) {
            this._showFile(result);
            return;
        }

        let spec = null;
        try {
            spec = provider?.preview?.(result) ?? null;
        } catch (e) {
            console.debug(`Miralight: preview failed: ${e.message}`);
        }
        spec ??= {gicon: result.gicon, iconName: result.iconName, glyph: result.glyph,
            title: result.title, text: result.subtitle};
        this._setArt({...spec, gicon: spec.gicon ?? result.gicon, iconName: spec.iconName ?? result.iconName});
        this._title.text = spec.title ?? result.title ?? '';
        this._setText(spec.text ?? null, spec.monospace);
        this._setInfo(spec.info ?? []);
        if (spec.footer) {
            this._footer.text = spec.footer;
            this._footer.visible = true;
        }
    }

    _showFile(result) {
        const file = Gio.File.new_for_uri(result.uri);
        const path = file.get_path() ?? result.uri;
        this._setArt({gicon: result.gicon, size: 112});
        this._title.text = result.title;
        this._setText(null);
        const where = tildify(GLib.path_get_dirname(path), this._home);
        this._setInfo([[_('Where'), where]]);

        const cancellable = new Gio.Cancellable();
        this._cancellable = cancellable;
        file.query_info_async(INFO_ATTRS, Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, cancellable,
            (f, res) => {
                let info;
                try {
                    info = f.query_info_finish(res);
                } catch (e) {
                    if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        this._setInfo([[_('Where'), where], [_('Status'), _('File not found')]]);
                    return;
                }
                if (cancellable.is_cancelled())
                    return;
                this._applyInfo(file, info, where, result, cancellable);
            });
    }

    _applyInfo(file, info, where, result, cancellable) {
        const type = info.get_content_type() ?? result.mime ?? '';
        const isDir = info.get_file_type() === Gio.FileType.DIRECTORY;
        const size = info.get_size();
        const pairs = [[_('Kind'), Gio.content_type_get_description(type)]];
        if (!isDir)
            pairs.push([_('Size'), GLib.format_size(size)]);
        const mod = info.get_modification_date_time();
        if (mod)
            pairs.push([_('Modified'), mod.to_local().format('%x %H:%M')]);
        pairs.push([_('Where'), where]);
        this._setInfo(pairs);

        const thumb = info.get_attribute_byte_string('thumbnail::path');
        const thumbValid = !info.has_attribute('thumbnail::is-valid') ||
            info.get_attribute_boolean('thumbnail::is-valid');
        if (thumb && thumbValid) {
            this._setArt({gicon: new Gio.FileIcon({file: Gio.File.new_for_path(thumb)}), size: 200});
        } else if (type.startsWith('image/') && size < MAX_IMAGE_BYTES && !type.includes('svg+xml')) {
            this._setArt({gicon: new Gio.FileIcon({file}), size: 200});
        } else if (type.startsWith('image/svg')) {
            this._setArt({gicon: new Gio.FileIcon({file}), size: 160});
        }

        if (!isDir && TEXT_MIMES.test(type) && size > 0) {
            readHead(file, MAX_TEXT_BYTES, cancellable).then(bytes => {
                if (cancellable.is_cancelled())
                    return;
                let text = new TextDecoder('utf-8', {fatal: false}).decode(bytes);
                if (size > MAX_TEXT_BYTES)
                    text += '\n…';
                // Show the text instead of a generic icon.
                this._setArt({gicon: result.gicon, size: 48});
                this._setText(text, true);
            }).catch(() => {});
        }
    }

    destroy() {
        this.clear();
        super.destroy();
    }
});
