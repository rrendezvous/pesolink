'use strict';
// ============================================================
// Local or overseas job vacancy, read from the job post's work location text (PESO reports only).
// Job posts have one free-text Location; PESO's reports split vacancies into Local and Overseas.
// Rule (docs/REPORTS_COUNTING_RULES.md):
//   1. The location names a Philippine province, city or Region X municipality (PSA PSGC list)  -> local
//      (so "El Salvador City", "Mexico, Pampanga" and "Jordan, Guimaras" stay local)
//   2. else it names a foreign country (the NSRP overseas country list), a common short form
//      (UAE, KSA, USA, UK ...) or a city abroad where Filipinos often work (Dubai, Riyadh, London ...) -> overseas
//   3. else -> local
// Barangay names are not used in step 1: common ones ("San Jose", "Santa Ana") also name places abroad.
// Words are matched whole, ignoring capitals, accents and punctuation ("U.S.A." = "USA").
// ============================================================
const placeNames = require('./nsrpPlaceNames.json');
const { countries } = require('./countryNames.json');

function words(value) {
  return ` ${String(value ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/\b(?:[A-Z]\.){2,}/g, (m) => m.replace(/\./g, '')) // U.S.A. -> USA, U.K. -> UK
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()} `;
}

// Short forms and cities abroad. Each was checked against the Philippine list (no Philippine place uses it).
const OVERSEAS_WORDS = [
  'OVERSEAS', 'ABROAD',
  // Regions abroad as job posts often write them ("Asia", "International" and "Gulf" left out: "Mall of Asia",
  // "... International Airport" and "Davao Gulf" are in the Philippines)
  'MIDDLE EAST', 'GCC', 'EUROPE', 'SCANDINAVIA', 'AFRICA', 'OCEANIA', 'CARIBBEAN', 'LATIN AMERICA',
  'UAE', 'KSA', 'USA', 'UK', 'HONGKONG', 'HKSAR', 'ROK', 'KOREA', 'MACAO', 'ENGLAND', 'SCOTLAND', 'WALES',
  'NORTHERN IRELAND', 'HOLLAND', 'EMIRATES',
  'DUBAI', 'ABU DHABI', 'SHARJAH', 'AJMAN', 'AL AIN', 'FUJAIRAH', 'RAS AL KHAIMAH',
  'RIYADH', 'JEDDAH', 'JIDDAH', 'DAMMAM', 'KHOBAR', 'JUBAIL', 'MAKKAH', 'MECCA', 'MADINAH', 'YANBU',
  'DOHA', 'MANAMA', 'MUSCAT', 'KUWAIT CITY', 'BEIRUT', 'TEL AVIV', 'JERUSALEM',
  'TAIPEI', 'KAOHSIUNG', 'TAICHUNG', 'TAOYUAN', 'HSINCHU',
  'TOKYO', 'OSAKA', 'NAGOYA', 'YOKOHAMA', 'FUKUOKA', 'OKINAWA', 'SEOUL', 'BUSAN', 'INCHEON',
  'BEIJING', 'SHANGHAI', 'SHENZHEN', 'GUANGZHOU', 'KUALA LUMPUR', 'SABAH', 'SARAWAK', 'BANDAR SERI BEGAWAN',
  'JAKARTA', 'BANGKOK', 'HANOI', 'HO CHI MINH',
  'LONDON', 'MANCHESTER', 'BIRMINGHAM', 'EDINBURGH', 'DUBLIN', 'ROME', 'MILAN', 'PARIS', 'MADRID', 'BARCELONA',
  'BERLIN', 'MUNICH', 'FRANKFURT', 'AMSTERDAM', 'ZURICH', 'GENEVA', 'VIENNA', 'ATHENS', 'OSLO', 'STOCKHOLM', 'WARSAW',
  'NEW YORK', 'LOS ANGELES', 'CHICAGO', 'HOUSTON', 'LAS VEGAS', 'SEATTLE', 'CALIFORNIA', 'TEXAS',
  'HAWAII', 'HONOLULU', 'ALASKA', 'FLORIDA', 'NEW JERSEY', 'GUAM', 'SAIPAN', 'NORTHERN MARIANA',
  'TORONTO', 'VANCOUVER', 'CALGARY', 'EDMONTON', 'WINNIPEG', 'MONTREAL', 'OTTAWA', 'ALBERTA', 'ONTARIO',
  'BRITISH COLUMBIA', 'MANITOBA', 'SASKATCHEWAN',
  'SYDNEY', 'MELBOURNE', 'BRISBANE', 'PERTH', 'ADELAIDE', 'DARWIN', 'AUCKLAND', 'WELLINGTON', 'CHRISTCHURCH',
];

const PH_NAMES = [...placeNames.provinces, ...placeNames.cities, ...placeNames.municipalities].map(words);
const ABROAD_NAMES = [...countries, ...OVERSEAS_WORDS].map(words);
const hasName = (text, names) => names.some((n) => n.trim() && text.includes(n));

/** 'overseas' or 'local' for a job post's work location (blank -> local). */
function workLocationKind(location) {
  const text = words(location);
  if (!text.trim()) return 'local';
  if (hasName(text, PH_NAMES)) return 'local';
  return hasName(text, ABROAD_NAMES) ? 'overseas' : 'local';
}

module.exports = { workLocationKind, OVERSEAS_WORDS, words };
