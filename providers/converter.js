// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Unit and currency conversion:
//   "10 km em milhas", "5 ft em cm", "32 f to c", "1 gib em mb"
//   "100 usd em brl", "R$ 50 em euros", "100 dólares"
// Without a target ("10 km", "100 usd") the most useful targets are shown.
// Enter copies the converted number.

import Gio from 'gi://Gio';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Provider} from './provider.js';
import {findUnit, convert, defaultTargets} from '../lib/units.js';
import {CurrencyRates, findCurrency, localCurrency} from '../lib/currency.js';
import {parseNumber, formatNumber, formatPlain, formatMoney} from '../lib/numbers.js';
import {normalize} from '../lib/text.js';

const UNIT_ICON = Gio.ThemedIcon.new_from_names(['org.gnome.Calculator', 'accessories-calculator', 'calc']);
const MONEY_ICON = Gio.ThemedIcon.new_from_names(['money-symbolic', 'emblem-money', 'org.gnome.Calculator',
    'accessories-calculator']);

const SYMBOL = '(R\\$|US\\$|\\$|€|£|¥|₹|₩)';
const NUMBER = '([+-]?\\d+(?:[.,]\\d+)*)';
const SEPARATOR = '(?:em|in|para|pra|to|into|->|=>|=|→)';
const TARGET = `(?:\\s+${SEPARATOR}\\s+(.+?))?\\s*$`;
// "10 km em milhas", "10 in in cm", "100 usd"
const UNIT_RE = new RegExp(`^\\s*${NUMBER}\\s*(\\S.*?)${TARGET}`, 'iu');
// "R$ 50 em euros", "$100"
const SYMBOL_RE = new RegExp(`^\\s*${SYMBOL}\\s*${NUMBER}${TARGET}`, 'iu');

export class ConverterProvider extends Provider {
    get id() {
        return 'converter';
    }

    get categories() {
        return ['conversion'];
    }

    enable() {
        this._rates = new CurrencyRates({
            settings: this.ctx.settings,
            onUpdated: () => this.ctx.refresh(),
        });
        this._local = localCurrency();
    }

    destroy() {
        this._rates?.destroy();
        this._rates = null;
    }

    query(query) {
        let numText, fromRaw, toText;
        let m = SYMBOL_RE.exec(query.text);
        if (m) {
            [, fromRaw, numText, toText] = m;
        } else {
            m = UNIT_RE.exec(query.text);
            if (!m)
                return [];
            [, numText, fromRaw, toText] = m;
        }
        const value = parseNumber(numText);
        if (!Number.isFinite(value))
            return [];

        const fromCurrency = findCurrency(normalize(fromRaw), fromRaw);
        if (fromCurrency)
            return this._currency(value, fromCurrency, toText, query.text);

        const from = findUnit(fromRaw);
        if (!from)
            return [];
        let targets;
        if (toText) {
            const to = findUnit(toText);
            if (!to || to.dimension !== from.dimension || to === from)
                return [];
            targets = [to];
        } else {
            targets = defaultTargets(from);
        }
        return targets.map((to, i) => {
            const v = convert(value, from, to);
            const shown = `${formatNumber(v, {digits: 6})} ${to.symbol}`;
            return {
                key: `conv:${to.symbol}:${i}`,
                category: 'conversion',
                title: shown,
                subtitle: `${formatNumber(value, {digits: 10})} ${from.symbol} = ${shown}`,
                gicon: UNIT_ICON,
                score: toText ? 1.1 : 1.0 - i * 0.01,
                noLearning: true,
                data: {plain: formatPlain(v, 10)},
            };
        });
    }

    _currency(value, from, toText, text) {
        let targets;
        if (toText) {
            const to = findCurrency(normalize(toText), toText);
            if (!to || to === from)
                return [];
            targets = [to];
        } else {
            targets = [this._local, 'USD', 'EUR'].filter((c, i, a) => c !== from && a.indexOf(c) === i).slice(0, 2);
        }

        this._rates.ensureFresh();

        if (!this._rates.hasRates) {
            const message = this._rates.onlineEnabled
                ? _('Updating exchange rates…')
                : _('Exchange rates are turned off in the preferences');
            return [{
                key: 'conv:currency:pending',
                category: 'conversion',
                title: message,
                subtitle: text,
                gicon: MONEY_ICON,
                score: 0.5,
                noTopHit: true,
                noLearning: true,
                data: {plain: null},
            }];
        }

        const date = this._rates.date
            ? new Date(`${this._rates.date}T12:00:00`).toLocaleDateString()
            : '';
        return targets.map((to, i) => {
            const rate = this._rates.rate(from, to);
            if (rate === null)
                return null;
            const v = value * rate;
            return {
                key: `conv:${to}:${i}`,
                category: 'conversion',
                title: formatMoney(v, to),
                // Translators: "%s = %s" is "amount = amount", then the rates date.
                subtitle: `${formatMoney(value, from)} = ${formatMoney(v, to)}  ·  ${
                    _('ECB rates of %s').format(date)}`,
                gicon: MONEY_ICON,
                score: toText ? 1.1 : 1.0 - i * 0.01,
                noLearning: true,
                data: {plain: formatPlain(Math.round(v * 100) / 100, 12)},
            };
        }).filter(Boolean);
    }

    activate(result) {
        if (result.data.plain)
            this.ctx.ui.copyAndClose(result.data.plain);
        return false;
    }

    copyText(result) {
        return result.data.plain;
    }

    preview(result) {
        return {bigText: result.title, title: result.subtitle};
    }
}
