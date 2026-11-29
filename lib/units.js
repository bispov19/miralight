// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Unit table and conversion. Each unit converts to its dimension's base unit
// by a factor (or by functions, for temperature). Aliases are matched after
// lowercasing and removing accents, in Portuguese and English.

import {normalize} from './text.js';

// [symbol, factor-to-base, aliases, default targets when none is typed]
const DIMENSIONS = {
    length: [
        ['mm', 0.001, 'milimetro milimetros millimeter millimeters millimetre'],
        ['cm', 0.01, 'centimetro centimetros centimeter centimeters centimetre', ['in']],
        ['m', 1, 'metro metros meter meters metre metres', ['ft', 'yd']],
        ['km', 1000, 'quilometro quilometros kilometro kilometer kilometers kilometre kms', ['mi']],
        ['in', 0.0254, 'pol polegada polegadas inch inches "', ['cm']],
        ['ft', 0.3048, 'pe pes feet foot \'', ['m', 'cm']],
        ['yd', 0.9144, 'jarda jardas yard yards', ['m']],
        ['mi', 1609.344, 'milha milhas mile miles', ['km']],
        ['nmi', 1852, 'milha_nautica milhas_nauticas nautical_mile nautical_miles', ['km']],
        ['µm', 1e-6, 'um micrometro micrometros micron microns micrometer'],
    ],
    mass: [
        ['mg', 1e-6, 'miligrama miligramas milligram milligrams'],
        ['g', 0.001, 'grama gramas gram grams gr', ['oz']],
        ['kg', 1, 'quilo quilos quilograma quilogramas kilo kilos kilogram kilograms kgs', ['lb']],
        ['t', 1000, 'tonelada toneladas ton tons tonne tonnes', ['lb']],
        ['oz', 0.028349523125, 'onca oncas ounce ounces', ['g']],
        ['lb', 0.45359237, 'lbs libra libras pound pounds', ['kg']],
        ['st', 6.35029318, 'stone stones', ['kg']],
    ],
    volume: [
        ['ml', 0.001, 'mililitro mililitros milliliter milliliters millilitre', ['fl oz']],
        ['cl', 0.01, 'centilitro centilitros centiliter'],
        ['l', 1, 'litro litros liter liters litre litres lt', ['gal']],
        ['m³', 1000, 'm3 metro_cubico metros_cubicos cubic_meter cubic_meters', ['l']],
        ['gal', 3.785411784, 'galao galoes gallon gallons', ['l']],
        ['qt', 0.946352946, 'quarto quart quarts', ['l']],
        ['pt', 0.473176473, 'pint pints quartilho', ['ml']],
        ['cup', 0.24, 'xicara xicaras cups', ['ml']],
        ['fl oz', 0.0295735295625, 'floz onca_fluida oncas_fluidas fluid_ounce fluid_ounces', ['ml']],
        ['tbsp', 0.015, 'colher_de_sopa colheres_de_sopa tablespoon tablespoons', ['ml']],
        ['tsp', 0.005, 'colher_de_cha colheres_de_cha teaspoon teaspoons', ['ml']],
    ],
    area: [
        ['cm²', 1e-4, 'cm2 centimetro_quadrado centimetros_quadrados square_centimeter'],
        ['m²', 1, 'm2 metro_quadrado metros_quadrados square_meter square_meters sqm', ['ft²']],
        ['km²', 1e6, 'km2 quilometro_quadrado quilometros_quadrados square_kilometer', ['mi²']],
        ['ha', 1e4, 'hectare hectares', ['acre']],
        ['acre', 4046.8564224, 'acres', ['ha']],
        ['ft²', 0.09290304, 'ft2 sqft pe_quadrado pes_quadrados square_foot square_feet', ['m²']],
        ['in²', 0.00064516, 'in2 polegada_quadrada polegadas_quadradas square_inch', ['cm²']],
        ['mi²', 2589988.110336, 'mi2 milha_quadrada milhas_quadradas square_mile', ['km²']],
    ],
    speed: [
        ['m/s', 1, 'mps metro_por_segundo metros_por_segundo', ['km/h']],
        ['km/h', 1 / 3.6, 'kmh kph kmph quilometro_por_hora quilometros_por_hora', ['mph']],
        ['mph', 0.44704, 'mi/h milha_por_hora milhas_por_hora miles_per_hour', ['km/h']],
        ['kn', 0.514444444, 'no nos knot knots', ['km/h']],
        ['ft/s', 0.3048, 'fps pes_por_segundo feet_per_second', ['m/s']],
    ],
    time: [
        ['ms', 0.001, 'milissegundo milissegundos millisecond milliseconds'],
        ['s', 1, 'seg segundo segundos sec second seconds secs', ['min']],
        ['min', 60, 'minuto minutos minute minutes mins', ['s', 'h']],
        ['h', 3600, 'hr hora horas hour hours hrs', ['min']],
        ['d', 86400, 'dia dias day days', ['h']],
        ['wk', 604800, 'semana semanas week weeks', ['d']],
        ['mo', 2629746, 'mes meses month months', ['d']],
        ['yr', 31556952, 'ano anos year years', ['d']],
    ],
    data: [
        ['bit', 0.125, 'bits'],
        ['B', 1, 'b byte bytes', ['bit']],
        ['kB', 1e3, 'kb kilobyte kilobytes quilobyte quilobytes', ['KiB']],
        ['KiB', 1024, 'kib kibibyte kibibytes', ['kB']],
        ['MB', 1e6, 'mb megabyte megabytes', ['MiB']],
        ['MiB', 1048576, 'mib mebibyte mebibytes', ['MB']],
        ['GB', 1e9, 'gb gigabyte gigabytes', ['GiB']],
        ['GiB', 1073741824, 'gib gibibyte gibibytes', ['GB']],
        ['TB', 1e12, 'tb terabyte terabytes', ['TiB']],
        ['TiB', 1099511627776, 'tib tebibyte tebibytes', ['TB']],
        ['Mbit', 125000, 'mbit mbits megabit megabits', ['MB']],
        ['Gbit', 125000000, 'gbit gbits gigabit gigabits', ['GB']],
    ],
    energy: [
        ['J', 1, 'j joule joules', ['cal']],
        ['kJ', 1000, 'kj quilojoule quilojoules kilojoule kilojoules', ['kcal']],
        ['cal', 4.184, 'caloria calorias calorie calories', ['J']],
        ['kcal', 4184, 'quilocaloria quilocalorias kilocalorie kilocalories', ['kJ']],
        ['Wh', 3600, 'wh watt_hora watts_hora watt_hour watt_hours', ['J']],
        ['kWh', 3.6e6, 'kwh quilowatt_hora kilowatt_hour kilowatt_hours', ['MJ']],
        ['MJ', 1e6, 'mj megajoule megajoules', ['kWh']],
    ],
    power: [
        ['W', 1, 'w watt watts', ['hp']],
        ['kW', 1000, 'kw quilowatt quilowatts kilowatt kilowatts', ['hp']],
        ['hp', 745.69987158, 'horsepower', ['kW']],
        ['cv', 735.49875, 'cavalo cavalos cavalo_vapor cavalos_vapor', ['kW']],
    ],
    pressure: [
        ['Pa', 1, 'pa pascal pascals', ['psi']],
        ['kPa', 1000, 'kpa quilopascal kilopascal', ['psi']],
        ['bar', 1e5, 'bares', ['psi']],
        ['atm', 101325, 'atmosfera atmosferas atmosphere atmospheres', ['bar']],
        ['psi', 6894.757293, 'libra_por_polegada_quadrada', ['bar']],
        ['mmHg', 133.322387415, 'mmhg torr', ['kPa']],
    ],
    angle: [
        ['°', 1, 'deg grau graus degree degrees', ['rad']],
        ['rad', 180 / Math.PI, 'radiano radianos radian radians', ['°']],
        ['grad', 0.9, 'gon grado grados gradian gradians', ['°']],
    ],
};

const TEMPERATURE = [
    {symbol: '°C', aliases: 'c celsius centigrado graus_celsius', to: ['°F'], toBase: v => v, fromBase: v => v},
    {symbol: '°F', aliases: 'f fahrenheit graus_fahrenheit', to: ['°C'], toBase: v => (v - 32) * 5 / 9, fromBase: v => v * 9 / 5 + 32},
    {symbol: 'K', aliases: 'k kelvin kelvins', to: ['°C'], toBase: v => v - 273.15, fromBase: v => v + 273.15},
];

/** @type {Map<string, object>} normalized alias -> unit */
const BY_ALIAS = new Map();
/** @type {Map<string, object>} symbol -> unit */
const BY_SYMBOL = new Map();

function key(s) {
    return normalize(s).replace(/\s+/g, ' ').replace(/\.$/, '').trim();
}

// Aliases are space separated; "_" joins the words of a multi-word alias.
function splitAliases(aliases) {
    return aliases.split(' ').map(a => a.replace(/_/g, ' '));
}

function register(unit, aliases) {
    BY_SYMBOL.set(unit.symbol, unit);
    for (const a of [unit.symbol, ...aliases]) {
        const k = key(a);
        if (k && !BY_ALIAS.has(k))
            BY_ALIAS.set(k, unit);
    }
}

for (const [dimension, list] of Object.entries(DIMENSIONS)) {
    for (const [symbol, factor, aliases, to] of list)
        register({symbol, dimension, factor, to: to ?? []}, splitAliases(aliases));
}
for (const t of TEMPERATURE) {
    register({symbol: t.symbol, dimension: 'temperature', toBase: t.toBase, fromBase: t.fromBase, to: t.to},
        splitAliases(t.aliases));
}

/**
 * Find a unit by what the user typed.
 *
 * @param {string} text
 * @returns {object|null}
 */
export function findUnit(text) {
    if (!text)
        return null;
    // Exact symbol first, so "MB", "B" and "K" keep their meaning.
    const trimmed = text.trim();
    if (BY_SYMBOL.has(trimmed))
        return BY_SYMBOL.get(trimmed);
    let k = key(trimmed);
    if (!BY_ALIAS.has(k))
        k = k.replace(/^(graus?|degrees?) /, '');   // "graus c" -> "c"
    if (BY_ALIAS.has(k))
        return BY_ALIAS.get(k);
    // Plurals that are not listed: "polegadas" -> "polegada".
    for (const suffix of ['es', 's']) {
        if (k.endsWith(suffix) && BY_ALIAS.has(k.slice(0, -suffix.length)))
            return BY_ALIAS.get(k.slice(0, -suffix.length));
    }
    return null;
}

/**
 * @param {number} value
 * @param {object} from
 * @param {object} to
 * @returns {number}  NaN if dimensions differ
 */
export function convert(value, from, to) {
    if (from.dimension !== to.dimension)
        return NaN;
    const base = from.toBase ? from.toBase(value) : value * from.factor;
    return to.fromBase ? to.fromBase(base) : base / to.factor;
}

/**
 * Default targets for "10 km" with no target.
 *
 * @param {object} unit
 * @returns {object[]}
 */
export function defaultTargets(unit) {
    return unit.to.map(s => BY_SYMBOL.get(s)).filter(Boolean);
}

/** @param {string} symbol */
export function unitBySymbol(symbol) {
    return BY_SYMBOL.get(symbol) ?? null;
}
