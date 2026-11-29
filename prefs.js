// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Miralight preferences (Libadwaita).

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {buildAboutPage} from './prefs/aboutPage.js';

const PROVIDERS = [
    ['apps', () => _('Applications'), () => _('Installed apps, including Flatpak')],
    ['files', () => _('Files and Folders'), () => _('From the system file index (LocalSearch)')],
    ['calculator', () => _('Calculator'), () => _('Type math like 2+2*3 or 15% of 200')],
    ['converter', () => _('Unit and Currency Conversion'), () => _('10 km in miles, 100 usd in brl')],
    ['settings', () => _('System Settings'), () => _('Panels of the Settings app')],
    ['windows', () => _('Open Windows'), () => _('Switch to a window that is already open')],
    ['system', () => _('System Actions'), () => _('Lock, suspend, restart, power off, log out')],
    ['contacts', () => _('Contacts'), () => _('From GNOME Contacts / Evolution Data Server')],
    ['calendar', () => _('Calendar Events'), () => _('From GNOME Calendar / Evolution Data Server')],
    ['emoji', () => _('Emoji'), () => _('Find emoji by name and copy them')],
    ['dictionary', () => _('Dictionary'), () => _('English definitions from WordNet, if installed (dnf install wordnet)')],
    ['web', () => _('Web Search'), () => _('“Search the web” item and search prefixes')],
];

/** Data shown in the About page; prefs/aboutPage.js only draws it. */
function aboutInfo(metadata, extensionPath) {
    return {
        name: 'Miralight',
        description: _('A universal search box for GNOME Shell.'),
        version: metadata['version-name'] ?? String(metadata.version ?? '?'),
        license: 'MIT + Attribution',
        repoUrl: metadata.url ?? 'https://github.com/bispov19/miralight',
        logoPath: GLib.build_filenamev([extensionPath, 'icons', 'miralight-mark.svg']),
        author: {name: 'ViniB19', role: _('Web Developer · Author and maintainer')},
        features: [
            _('Apps, files and settings'),
            _('Calculator'),
            _('Unit and currency conversion'),
            _('Emoji'),
            _('Clipboard history'),
            _('Preview panel'),
            _('Results that learn from use'),
            _('Nothing you type leaves the computer'),
        ],
    };
}

export default class MiralightPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window.set_default_size(720, 760);
        window.add(this._generalPage(window, settings));
        window.add(this._searchPage(window, settings));
        window.add(this._webPage(settings));
        window.add(this._privacyPage(settings));

        // Icons of the About page, and its card style (prefs.css).
        const display = Gdk.Display.get_default();
        const iconTheme = Gtk.IconTheme.get_for_display(display);
        const iconsDir = GLib.build_filenamev([this.path, 'icons']);
        if (!iconTheme.get_search_path().includes(iconsDir))
            iconTheme.add_search_path(iconsDir);
        const css = new Gtk.CssProvider();
        css.load_from_path(GLib.build_filenamev([this.path, 'prefs.css']));
        Gtk.StyleContext.add_provider_for_display(display, css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
        window.connect('close-request', () => {
            Gtk.StyleContext.remove_provider_for_display(display, css);
            return false;
        });
        window.add(buildAboutPage({window, info: aboutInfo(this.metadata, this.path)}));
    }

    // ---- General ---------------------------------------------------------

    _generalPage(window, settings) {
        const page = new Adw.PreferencesPage({title: _('General'), icon_name: 'preferences-system-symbolic'});

        const shortcut = new Adw.PreferencesGroup({
            title: _('Keyboard Shortcut'),
            description: _('Ctrl+Space is also used by some input methods (IBus, Fcitx) to switch languages. ' +
                'If the search box does not open, or typing in other languages stops working, choose another shortcut, ' +
                'for example Alt+Space or Ctrl+Alt+Space.'),
        });
        const label = new Gtk.ShortcutLabel({
            disabled_text: _('Disabled'),
            valign: Gtk.Align.CENTER,
        });
        const sync = () => {
            label.accelerator = settings.get_strv('toggle-shortcut')[0] ?? '';
        };
        sync();
        settings.connect('changed::toggle-shortcut', sync);

        const row = new Adw.ActionRow({
            title: _('Open Miralight'),
            activatable: true,
        });
        row.add_suffix(label);
        row.connect('activated', () => this._captureShortcut(window, settings));
        shortcut.add(row);

        const presets = new Adw.ActionRow({title: _('Quick choices')});
        const box = new Gtk.Box({spacing: 6, valign: Gtk.Align.CENTER});
        for (const [accel, text] of [['<Control>space', 'Ctrl+Space'], ['<Alt>space', 'Alt+Space'],
            ['<Control><Alt>space', 'Ctrl+Alt+Space']]) {
            const b = new Gtk.Button({label: text, css_classes: ['flat']});
            b.connect('clicked', () => settings.set_strv('toggle-shortcut', [accel]));
            box.append(b);
        }
        presets.add_suffix(box);
        shortcut.add(presets);
        page.add(shortcut);

        const look = new Adw.PreferencesGroup({title: _('Appearance')});
        const themeRow = new Adw.ComboRow({
            title: _('Theme'),
            model: Gtk.StringList.new([_('Follow system'), _('Light'), _('Dark')]),
        });
        const themes = ['system', 'light', 'dark'];
        themeRow.selected = Math.max(0, themes.indexOf(settings.get_string('theme')));
        themeRow.connect('notify::selected', () => settings.set_string('theme', themes[themeRow.selected]));
        look.add(themeRow);

        look.add(this._scaleRow(settings, 'background-opacity', _('Background opacity'), 0.3, 1.0, 0.01, 2));
        look.add(this._switchRow(settings, 'blur', _('Blur the background'),
            _('Blurs what is behind the search box')));
        const radius = this._scaleRow(settings, 'blur-radius', _('Blur strength'), 4, 80, 1, 0, true);
        settings.bind('blur', radius, 'sensitive', Gio.SettingsBindFlags.GET);
        look.add(radius);
        look.add(this._switchRow(settings, 'show-preview', _('Preview panel'),
            _('Show a preview of the selected item on the right')));
        look.add(this._switchRow(settings, 'remember-last-query', _('Remember last search'),
            _('Reopen with the previous search selected, ready to be replaced')));
        page.add(look);
        return page;
    }

    _captureShortcut(window, settings) {
        const dialog = new Adw.AlertDialog({
            heading: _('Set Shortcut'),
            body: _('Press the new key combination, Esc to cancel or Backspace to disable.'),
        });
        dialog.add_response('cancel', _('Cancel'));
        const controller = new Gtk.EventControllerKey();
        controller.connect('key-pressed', (_c, keyval, keycode, state) => {
            const mods = state & Gtk.accelerator_get_default_mod_mask();
            if (!mods && keyval === Gdk.KEY_Escape) {
                dialog.close();
                return Gdk.EVENT_STOP;
            }
            if (!mods && keyval === Gdk.KEY_BackSpace) {
                settings.set_strv('toggle-shortcut', []);
                dialog.close();
                return Gdk.EVENT_STOP;
            }
            if (!Gtk.accelerator_valid(keyval, mods))
                return Gdk.EVENT_STOP;
            const accel = Gtk.accelerator_name_with_keycode(null, keyval, keycode, mods);
            settings.set_strv('toggle-shortcut', [accel]);
            dialog.close();
            return Gdk.EVENT_STOP;
        });
        dialog.add_controller(controller);
        dialog.present(window);
    }

    // ---- Search ----------------------------------------------------------

    _searchPage(window, settings) {
        const page = new Adw.PreferencesPage({title: _('Search'), icon_name: 'system-search-symbolic'});

        const cats = new Adw.PreferencesGroup({
            title: _('Categories'),
            description: _('Choose which kinds of results appear.'),
        });
        for (const [id, title, subtitle] of PROVIDERS) {
            const row = new Adw.SwitchRow({title: title(), subtitle: subtitle()});
            const sync = () => {
                row.active = !settings.get_strv('disabled-providers').includes(id);
            };
            sync();
            settings.connect('changed::disabled-providers', sync);
            row.connect('notify::active', () => {
                const list = new Set(settings.get_strv('disabled-providers'));
                if (row.active)
                    list.delete(id);
                else
                    list.add(id);
                const next = [...list];
                if (next.join() !== settings.get_strv('disabled-providers').join())
                    settings.set_strv('disabled-providers', next);
            });
            cats.add(row);
        }
        page.add(cats);

        const limits = new Adw.PreferencesGroup({title: _('Results')});
        const spin = new Adw.SpinRow({
            title: _('Results per category'),
            adjustment: new Gtk.Adjustment({lower: 1, upper: 20, step_increment: 1}),
        });
        settings.bind('max-results-per-category', spin, 'value', Gio.SettingsBindFlags.DEFAULT);
        limits.add(spin);
        page.add(limits);

        const files = new Adw.PreferencesGroup({
            title: _('Files'),
            description: _('Files come from the system index. Folders indexed by the system are set in Settings → Search.'),
        });
        files.add(this._switchRow(settings, 'search-file-contents', _('Search inside documents'),
            _('Match words in the contents of indexed documents')));
        files.add(this._folderList(window, settings, 'include-folders', _('Only search in'),
            _('Empty means every indexed folder')));
        files.add(this._folderList(window, settings, 'exclude-folders', _('Never show files from'), ''));
        page.add(files);

        const tips = new Adw.PreferencesGroup({
            title: _('Search Filters'),
            description: _('kind:folder  kind:image  kind:pdf  kind:document  kind:music  kind:video  in:~/Documents\n' +
                'Portuguese words also work: kind:pasta, kind:imagem, em:~/Documentos'),
        });
        page.add(tips);
        return page;
    }

    _folderList(window, settings, key, title, subtitle) {
        const expander = new Adw.ExpanderRow({title, subtitle});
        const rows = [];
        const rebuild = () => {
            rows.forEach(r => expander.remove(r));
            rows.length = 0;
            for (const path of settings.get_strv(key)) {
                const r = new Adw.ActionRow({title: path});
                const del = new Gtk.Button({
                    icon_name: 'user-trash-symbolic',
                    valign: Gtk.Align.CENTER,
                    css_classes: ['flat'],
                    tooltip_text: _('Remove'),
                });
                del.connect('clicked', () =>
                    settings.set_strv(key, settings.get_strv(key).filter(p => p !== path)));
                r.add_suffix(del);
                expander.add_row(r);
                rows.push(r);
            }
            expander.subtitle = settings.get_strv(key).length ? `${settings.get_strv(key).length}` : subtitle;
        };
        const add = new Gtk.Button({
            icon_name: 'list-add-symbolic',
            valign: Gtk.Align.CENTER,
            css_classes: ['flat'],
            tooltip_text: _('Add folder'),
        });
        add.connect('clicked', () => {
            const chooser = new Gtk.FileDialog({title, modal: true});
            chooser.select_folder(window, null, (d, res) => {
                try {
                    const file = d.select_folder_finish(res);
                    let path = file?.get_path();
                    if (!path)
                        return;
                    const home = GLib.get_home_dir();
                    if (path.startsWith(`${home}/`))
                        path = `~${path.slice(home.length)}`;
                    const list = settings.get_strv(key);
                    if (!list.includes(path))
                        settings.set_strv(key, [...list, path]);
                } catch {
                    // cancelled
                }
            });
        });
        expander.add_suffix(add);
        settings.connect(`changed::${key}`, rebuild);
        rebuild();
        return expander;
    }

    // ---- Web -------------------------------------------------------------

    _webPage(settings) {
        const page = new Adw.PreferencesPage({title: _('Web'), icon_name: 'web-browser-symbolic'});
        const group = new Adw.PreferencesGroup({
            title: _('Search Engines'),
            description: _('Type a prefix and a space to search directly, e.g. “g gnome shell”. ' +
                'Use %s where the search text goes. Nothing is sent until you choose a web result.'),
        });
        const list = new Gtk.ListBox({css_classes: ['boxed-list'], selection_mode: Gtk.SelectionMode.NONE});
        group.add(list);

        const defaultRow = new Adw.ComboRow({title: _('Default engine')});
        const rebuild = () => {
            let child;
            while ((child = list.get_first_child()))
                list.remove(child);
            const engines = settings.get_value('web-engines').deepUnpack();
            engines.forEach(([prefix, name, url], i) => {
                const row = new Adw.ExpanderRow({title: name, subtitle: `${prefix}  ·  ${url}`});
                const mk = (title, value, idx) => {
                    const e = new Adw.EntryRow({title, text: value, show_apply_button: true});
                    e.connect('apply', () => {
                        const all = settings.get_value('web-engines').deepUnpack();
                        all[i][idx] = e.text.trim();
                        settings.set_value('web-engines', new GLib.Variant('a(sss)', all));
                    });
                    return e;
                };
                row.add_row(mk(_('Prefix'), prefix, 0));
                row.add_row(mk(_('Name'), name, 1));
                row.add_row(mk(_('URL'), url, 2));
                const del = new Gtk.Button({
                    icon_name: 'user-trash-symbolic', valign: Gtk.Align.CENTER, css_classes: ['flat'],
                    tooltip_text: _('Remove'),
                });
                del.connect('clicked', () => {
                    const all = settings.get_value('web-engines').deepUnpack();
                    all.splice(i, 1);
                    settings.set_value('web-engines', new GLib.Variant('a(sss)', all));
                });
                row.add_suffix(del);
                list.append(row);
            });
            const names = engines.map(e => `${e[1]} (${e[0]})`);
            defaultRow.model = Gtk.StringList.new(names);
            const idx = engines.findIndex(e => e[0] === settings.get_string('default-web-engine'));
            defaultRow.selected = Math.max(0, idx);
        };
        defaultRow.connect('notify::selected', () => {
            const engines = settings.get_value('web-engines').deepUnpack();
            const e = engines[defaultRow.selected];
            if (e && e[0] !== settings.get_string('default-web-engine'))
                settings.set_string('default-web-engine', e[0]);
        });
        settings.connect('changed::web-engines', rebuild);
        rebuild();

        const add = new Gtk.Button({label: _('Add Engine'), halign: Gtk.Align.START, margin_top: 12,
            css_classes: ['pill']});
        add.connect('clicked', () => {
            const all = settings.get_value('web-engines').deepUnpack();
            all.push(['new', _('New engine'), 'https://example.com/search?q=%s']);
            settings.set_value('web-engines', new GLib.Variant('a(sss)', all));
        });
        group.add(add);
        page.add(group);

        const def = new Adw.PreferencesGroup();
        def.add(defaultRow);
        page.add(def);
        return page;
    }

    // ---- Privacy ---------------------------------------------------------

    _privacyPage(settings) {
        const page = new Adw.PreferencesPage({title: _('Privacy'), icon_name: 'security-medium-symbolic'});
        const net = new Adw.PreferencesGroup({
            title: _('Network'),
            description: _('What you type never leaves this computer, except when you open a web search result ' +
                'or when currency rates are downloaded (only the list of rates is requested, never your text).'),
        });
        net.add(this._switchRow(settings, 'currency-online-rates', _('Download currency rates'),
            _('Updated in the background at most a few times per day')));
        page.add(net);

        const clip = new Adw.PreferencesGroup({
            title: _('Clipboard History'),
            description: _('When on, text you copy is kept in memory (never written to disk) so you can search it ' +
                'with the “clip ” prefix. Passwords copied from password managers may end up in the history.'),
        });
        clip.add(this._switchRow(settings, 'clipboard-history', _('Remember clipboard history'), ''));
        const size = new Adw.SpinRow({
            title: _('Entries to keep'),
            adjustment: new Gtk.Adjustment({lower: 5, upper: 200, step_increment: 5}),
        });
        settings.bind('clipboard-history-size', size, 'value', Gio.SettingsBindFlags.DEFAULT);
        settings.bind('clipboard-history', size, 'sensitive', Gio.SettingsBindFlags.GET);
        clip.add(size);
        page.add(clip);

        const learn = new Adw.PreferencesGroup({
            title: _('Learning'),
            description: _('Miralight remembers which results you open to rank them higher. ' +
                'This data stays in ~/.local/share/miralight/usage.json.'),
        });
        const clear = new Adw.ButtonRow({title: _('Forget Usage History')});
        clear.add_css_class('destructive-action');
        clear.connect('activated', () => {
            const file = Gio.File.new_for_path(
                GLib.build_filenamev([GLib.get_user_data_dir(), 'miralight', 'usage.json']));
            file.delete_async(GLib.PRIORITY_DEFAULT, null, () => {});
            // Tell the running extension to drop its in-memory copy.
            settings.set_uint('usage-reset', settings.get_uint('usage-reset') + 1);
        });
        learn.add(clear);
        page.add(learn);
        return page;
    }

    // ---- helpers ---------------------------------------------------------

    _switchRow(settings, key, title, subtitle) {
        const row = new Adw.SwitchRow({title, subtitle});
        settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        return row;
    }

    _scaleRow(settings, key, title, min, max, step, digits, isInt = false) {
        const row = new Adw.ActionRow({title});
        const scale = new Gtk.Scale({
            adjustment: new Gtk.Adjustment({lower: min, upper: max, step_increment: step}),
            digits,
            draw_value: true,
            hexpand: true,
            width_request: 240,
            valign: Gtk.Align.CENTER,
        });
        scale.set_value(isInt ? settings.get_int(key) : settings.get_double(key));
        scale.connect('value-changed', () => {
            if (isInt)
                settings.set_int(key, Math.round(scale.get_value()));
            else
                settings.set_double(key, scale.get_value());
        });
        row.add_suffix(scale);
        return row;
    }
}

