// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Calculator: "2+2*3", "15% de 200", "sqrt(16)", "2^10", "5!".
// Enter copies the result.

import Gio from 'gi://Gio';

import {Provider} from './provider.js';
import {evaluate} from '../lib/mathParser.js';
import {formatNumber, formatPlain} from '../lib/numbers.js';

const ICON = Gio.ThemedIcon.new_from_names(['org.gnome.Calculator', 'accessories-calculator', 'calc']);

export class CalculatorProvider extends Provider {
    get id() {
        return 'calculator';
    }

    get categories() {
        return ['calculator'];
    }

    query(query) {
        const text = query.text;
        // Cheap pre-check: must contain a digit or a known constant/function.
        if (!/[\d√π]/.test(text) && !/\b(pi|e|tau|phi)\b/i.test(text))
            return [];
        const r = evaluate(text);
        if (!r || !r.isMath || Number.isNaN(r.value))
            return [];

        const value = r.value;
        const shown = Number.isFinite(value) ? formatNumber(value) : (value > 0 ? '∞' : '-∞');
        return [{
            key: 'calc:result',
            category: 'calculator',
            title: shown,
            subtitle: text.replace(/\s+/g, ' ').trim(),
            gicon: ICON,
            score: 1.1,
            noLearning: true,
            data: {value, plain: Number.isFinite(value) ? formatPlain(value) : shown},
        }];
    }

    activate(result) {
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
