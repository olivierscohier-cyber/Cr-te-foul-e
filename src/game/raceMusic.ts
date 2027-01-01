/**
 * Procedural Web Audio soundtrack library & lookahead sequencer for Crête & Foulée.
 * Provides 15 distinct, region-inspired musical compositions — one bespoke theme per race —
 * running 100% offline with zero external audio assets and negligible mobile CPU overhead.
 */

export type LeadTimbre =
  | 'acoustic_pluck'
  | 'folk_flute'
  | 'guitar_pick'
  | 'synth_arp'
  | 'alpine_horn'
  | 'festive_flute'
  | 'crystal_bell'
  | 'warm_keys'
  | 'celtic_harp'
  | 'night_synth'
  | 'marimba_mallet'
  | 'alpine_strings'
  | 'canyon_guitar'
  | 'tropical_marimba'
  | 'epic_brass'
  | 'vertical_pulse'
  | 'rockies_banjo'
  | 'appalachian_fiddle'
  | 'sahara_oud'
  | 'aosta_cello'
  | 'pyrenean_pipe';

export interface RaceMusicTrack {
  raceId: string;
  title: string;
  mood: string;
  bpm: number;
  rootMidi: number;
  scale: readonly number[]; // Semitone intervals relative to rootMidi
  chords: readonly (readonly number[])[]; // 4-bar chord degree progressions (scale indices)
  melody: readonly (number | null)[]; // 32 eighth-note steps (scale degree offset, null = rest)
  bass: readonly (number | null)[]; // 16 eighth-note steps (0 = chord root, 4 = fifth, etc.)
  kickSteps: readonly number[]; // 16-step groove (0..15)
  snareSteps: readonly number[]; // 16-step groove (0..15)
  hatSteps: readonly number[]; // 16-step groove (0..15)
  leadTimbre: LeadTimbre;
  padFilterHz: number;
  delaySeconds: number;
  swing: number; // 0..0.18 subtle groove feel
}

// Musical scale interval tables
const MAJOR = [0, 2, 4, 5, 7, 9, 11] as const;
const NATURAL_MINOR = [0, 2, 3, 5, 7, 8, 10] as const;
const DORIAN = [0, 2, 3, 5, 7, 9, 10] as const;
const MIXOLYDIAN = [0, 2, 4, 5, 7, 9, 10] as const;
const LYDIAN = [0, 2, 4, 6, 7, 9, 11] as const;
const PHRYGIAN_DOM = [0, 1, 4, 5, 7, 8, 10] as const;

export const RACE_MUSIC_TRACKS: Record<string, RaceMusicTrack> = {
  village_5k: {
    raceId: 'village_5k',
    title: 'Matin d’Arve',
    mood: 'Folk ensoleillé de village',
    bpm: 116,
    rootMidi: 55, // G3
    scale: MAJOR,
    chords: [
      [0, 2, 4],
      [4, 6, 8],
      [5, 7, 9],
      [3, 5, 7],
    ],
    melody: [
      7, null, 9, 11, 12, null, 11, 9,
      11, null, 9, 7, 8, null, 7, null,
      9, null, 11, 12, 14, null, 12, 11,
      9, 11, 9, 7, 7, null, null, null,
    ],
    bass: [0, null, 4, null, 0, null, 2, null, 0, null, 4, null, 0, 2, 4, null],
    kickSteps: [0, 6, 8, 14],
    snareSteps: [4, 12],
    hatSteps: [0, 2, 4, 6, 8, 10, 12, 14],
    leadTimbre: 'acoustic_pluck',
    padFilterHz: 1150,
    delaySeconds: 0.25,
    swing: 0.04,
  },

  forest_12k: {
    raceId: 'forest_12k',
    title: 'Écho des Épicéas',
    mood: 'Flûte boisée & sentier mousseux',
    bpm: 120,
    rootMidi: 50, // D3
    scale: DORIAN,
    chords: [
      [0, 2, 4],
      [3, 5, 7],
      [6, 8, 10],
      [0, 2, 4],
    ],
    melody: [
      7, 9, 11, null, 12, 11, 9, null,
      10, null, 9, 7, 6, null, 7, null,
      11, 12, 14, null, 12, 11, 9, 7,
      9, null, 7, 6, 7, null, null, null,
    ],
    bass: [0, null, null, 4, 0, null, 2, null, 0, null, 4, null, 3, null, 2, null],
    kickSteps: [0, 3, 8, 11],
    snareSteps: [4, 12],
    hatSteps: [1, 3, 5, 7, 9, 11, 13, 15],
    leadTimbre: 'folk_flute',
    padFilterHz: 980,
    delaySeconds: 0.31,
    swing: 0.06,
  },

  marseille_cassis_20k: {
    raceId: 'marseille_cassis_20k',
    title: 'Mistral sur la Gineste',
    mood: 'Guitare solaire méditerranéenne',
    bpm: 128,
    rootMidi: 57, // A3
    scale: MIXOLYDIAN,
    chords: [
      [0, 2, 4],
      [6, 8, 10],
      [3, 5, 7],
      [0, 2, 4],
    ],
    melody: [
      7, 7, 9, null, 11, 9, 7, 6,
      7, null, 9, 11, 12, null, 11, 9,
      11, 12, 14, 12, 11, null, 9, 7,
      9, 7, 6, 7, 7, null, null, null,
    ],
    bass: [0, 0, null, 4, 0, null, 4, 6, 0, 0, null, 4, 2, null, 4, null],
    kickSteps: [0, 4, 8, 10, 12],
    snareSteps: [4, 12, 15],
    hatSteps: [0, 2, 3, 6, 8, 10, 11, 14],
    leadTimbre: 'guitar_pick',
    padFilterHz: 1350,
    delaySeconds: 0.23,
    swing: 0.05,
  },

  cretes_25k: {
    raceId: 'cretes_25k',
    title: 'Ligne de Crête',
    mood: 'Arpèges aériens & vent d’altitude',
    bpm: 124,
    rootMidi: 52, // E3
    scale: NATURAL_MINOR,
    chords: [
      [0, 2, 4],
      [5, 7, 9],
      [2, 4, 6],
      [6, 8, 10],
    ],
    melody: [
      7, 11, 14, 11, 9, 11, 12, null,
      12, 14, 16, 14, 12, 11, 9, null,
      9, 12, 14, 12, 11, 9, 7, null,
      6, 9, 11, 13, 14, null, 11, null,
    ],
    bass: [0, null, 0, 4, 0, null, 4, null, 0, null, 0, 4, 2, null, 4, null],
    kickSteps: [0, 6, 8, 12],
    snareSteps: [4, 12],
    hatSteps: [0, 1, 2, 4, 6, 8, 9, 10, 12, 14],
    leadTimbre: 'synth_arp',
    padFilterHz: 1200,
    delaySeconds: 0.28,
    swing: 0.0,
  },

  sierre_zinal_31k: {
    raceId: 'sierre_zinal_31k',
    title: 'Les Cinq 4000',
    mood: 'Cor alpin majestueux du Valais',
    bpm: 132,
    rootMidi: 53, // F3
    scale: LYDIAN,
    chords: [
      [0, 2, 4],
      [1, 3, 5],
      [4, 6, 8],
      [0, 2, 4],
    ],
    melody: [
      7, null, 11, null, 14, null, 13, 11,
      12, null, 11, 9, 8, null, null, null,
      11, null, 14, 15, 16, null, 14, 11,
      13, 11, 9, 11, 7, null, null, null,
    ],
    bass: [0, null, 4, null, 7, null, 4, null, 0, null, 4, null, 2, null, 4, null],
    kickSteps: [0, 4, 8, 12, 14],
    snareSteps: [4, 10, 12],
    hatSteps: [0, 2, 4, 6, 8, 10, 12, 14],
    leadTimbre: 'alpine_horn',
    padFilterHz: 1300,
    delaySeconds: 0.34,
    swing: 0.0,
  },

  zegama_aizkorri_42k: {
    raceId: 'zegama_aizkorri_42k',
    title: 'Ferveur d’Aizkorri',
    mood: 'Rythme basque fougueux & ferveur',
    bpm: 138,
    rootMidi: 59, // B3
    scale: PHRYGIAN_DOM,
    chords: [
      [0, 2, 4],
      [1, 3, 5],
      [6, 8, 10],
      [0, 2, 4],
    ],
    melody: [
      7, 8, 9, 11, 9, 8, 7, null,
      8, 10, 11, 13, 11, 10, 8, null,
      11, 12, 14, 12, 11, 9, 8, 7,
      8, 7, 6, 7, 7, null, 11, null,
    ],
    bass: [0, 0, 4, 0, 0, 2, 4, null, 0, 0, 4, 0, 1, null, 0, null],
    kickSteps: [0, 3, 6, 8, 11, 14],
    snareSteps: [2, 6, 10, 12, 15],
    hatSteps: [0, 1, 3, 4, 6, 7, 9, 10, 12, 13, 15],
    leadTimbre: 'festive_flute',
    padFilterHz: 1250,
    delaySeconds: 0.22,
    swing: 0.08,
  },

  glaciers_45k: {
    raceId: 'glaciers_45k',
    title: 'Souffle Glaciaire',
    mood: 'Carillons cristallins de haute montagne',
    bpm: 126,
    rootMidi: 49, // C#3
    scale: NATURAL_MINOR,
    chords: [
      [0, 2, 4],
      [3, 5, 7],
      [5, 7, 9],
      [4, 6, 8],
    ],
    melody: [
      14, null, 11, 12, 14, null, 16, null,
      15, 14, 12, null, 11, null, 9, null,
      12, null, 14, 16, 18, null, 16, 14,
      15, null, 14, 11, 14, null, null, null,
    ],
    bass: [0, null, null, 0, 4, null, null, 2, 0, null, null, 0, 4, null, 2, null],
    kickSteps: [0, 7, 8, 15],
    snareSteps: [4, 12],
    hatSteps: [0, 2, 4, 6, 8, 10, 12, 14, 15],
    leadTimbre: 'crystal_bell',
    padFilterHz: 1450,
    delaySeconds: 0.36,
    swing: 0.0,
  },

  marathon_mont_blanc_42k: {
    raceId: 'marathon_mont_blanc_42k',
    title: 'Balcon de Chamonix',
    mood: 'Claviers lumineux face aux Aiguilles',
    bpm: 130,
    rootMidi: 50, // D3
    scale: MAJOR,
    chords: [
      [0, 2, 4],
      [3, 5, 7],
      [5, 7, 9],
      [4, 6, 8],
    ],
    melody: [
      7, 9, 11, null, 14, null, 11, 9,
      10, 12, 14, null, 12, null, 10, null,
      12, 14, 16, null, 14, 12, 11, 9,
      11, null, 14, 11, 9, null, 7, null,
    ],
    bass: [0, null, 4, 0, 2, null, 4, null, 0, null, 4, 0, 4, null, 2, null],
    kickSteps: [0, 4, 8, 12],
    snareSteps: [4, 12],
    hatSteps: [2, 6, 10, 14],
    leadTimbre: 'warm_keys',
    padFilterHz: 1300,
    delaySeconds: 0.27,
    swing: 0.03,
  },

  templiers_80k: {
    raceId: 'templiers_80k',
    title: 'Chemins des Causses',
    mood: 'Harpe celtique & tambours des gorges',
    bpm: 118,
    rootMidi: 48, // C3
    scale: DORIAN,
    chords: [
      [0, 2, 4],
      [6, 8, 10],
      [3, 5, 7],
      [5, 7, 9],
    ],
    melody: [
      7, 9, 11, 14, 12, 11, 9, 7,
      6, 9, 11, 13, 11, 9, 6, null,
      10, 12, 14, 15, 14, 12, 10, 9,
      11, 9, 7, 6, 7, null, null, null,
    ],
    bass: [0, null, 4, null, 0, 0, 4, null, 0, null, 4, null, 2, 4, 0, null],
    kickSteps: [0, 3, 6, 8, 12, 14],
    snareSteps: [4, 10, 12],
    hatSteps: [0, 2, 4, 6, 8, 10, 12, 14],
    leadTimbre: 'celtic_harp',
    padFilterHz: 1050,
    delaySeconds: 0.33,
    swing: 0.07,
  },

  saintelyon_82k: {
    raceId: 'saintelyon_82k',
    title: 'Nuit des Monts',
    mood: 'Électro nocturne sous la frontale',
    bpm: 134,
    rootMidi: 54, // F#3
    scale: NATURAL_MINOR,
    chords: [
      [0, 2, 4],
      [5, 7, 9],
      [3, 5, 7],
      [4, 6, 8],
    ],
    melody: [
      7, 7, 11, 7, 14, 11, 12, 11,
      9, 9, 12, 9, 16, 14, 12, 9,
      10, 10, 14, 10, 15, 14, 12, 10,
      11, 11, 14, 16, 14, 11, 9, 7,
    ],
    bass: [0, 0, 7, 0, 0, 0, 7, 4, 0, 0, 7, 0, 0, 4, 2, 4],
    kickSteps: [0, 4, 8, 12],
    snareSteps: [4, 12],
    hatSteps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    leadTimbre: 'night_synth',
    padFilterHz: 1400,
    delaySeconds: 0.22,
    swing: 0.0,
  },

  volcans_85k: {
    raceId: 'volcans_85k',
    title: 'Terre de Basalte',
    mood: 'Marimba profond & percussions des puys',
    bpm: 114,
    rootMidi: 55, // G3
    scale: NATURAL_MINOR,
    chords: [
      [0, 2, 4],
      [3, 5, 7],
      [6, 8, 10],
      [4, 6, 8],
    ],
    melody: [
      7, null, 9, 10, 11, null, 9, 7,
      10, null, 12, 10, 9, null, 7, null,
      6, null, 9, 11, 13, null, 11, 9,
      11, 10, 9, 7, 7, null, null, null,
    ],
    bass: [0, null, 0, null, 4, null, 2, null, 0, null, 0, 3, 4, null, null, null],
    kickSteps: [0, 2, 6, 8, 10, 14],
    snareSteps: [4, 12, 15],
    hatSteps: [0, 3, 4, 7, 8, 11, 12, 15],
    leadTimbre: 'marimba_mallet',
    padFilterHz: 880,
    delaySeconds: 0.3,
    swing: 0.05,
  },

  ccc_100k: {
    raceId: 'ccc_100k',
    title: 'Col Ferret',
    mood: 'Cordes transalpines d’endurance',
    bpm: 122,
    rootMidi: 57, // A3
    scale: NATURAL_MINOR,
    chords: [
      [0, 2, 4],
      [2, 4, 6],
      [5, 7, 9],
      [4, 6, 8],
    ],
    melody: [
      11, null, 12, 14, 12, null, 11, 9,
      12, null, 14, 16, 14, null, 12, null,
      14, null, 16, 18, 16, 14, 12, 11,
      11, null, 14, 12, 11, null, 7, null,
    ],
    bass: [0, null, 4, null, 0, null, 4, 2, 0, null, 4, null, 0, 2, 4, null],
    kickSteps: [0, 4, 8, 11, 12],
    snareSteps: [4, 12],
    hatSteps: [0, 2, 4, 6, 8, 10, 12, 14],
    leadTimbre: 'alpine_strings',
    padFilterHz: 1180,
    delaySeconds: 0.35,
    swing: 0.0,
  },

  western_states_161k: {
    raceId: 'western_states_161k',
    title: 'Canyons d’Auburn',
    mood: 'Guitare folk américaine & poussière des canyons',
    bpm: 125,
    rootMidi: 52, // E3
    scale: MIXOLYDIAN,
    chords: [
      [0, 2, 4],
      [6, 8, 10],
      [3, 5, 7],
      [0, 2, 4],
    ],
    melody: [
      7, 9, 11, 9, 7, null, 6, 7,
      9, 11, 13, 11, 9, null, 7, null,
      10, 12, 14, 12, 10, 9, 7, 6,
      7, 9, 11, 7, 7, null, null, null,
    ],
    bass: [0, null, 4, 2, 0, null, 4, null, 0, null, 4, 2, 0, 6, 4, null],
    kickSteps: [0, 5, 8, 13],
    snareSteps: [4, 12],
    hatSteps: [0, 2, 3, 6, 8, 10, 11, 14],
    leadTimbre: 'canyon_guitar',
    padFilterHz: 1220,
    delaySeconds: 0.26,
    swing: 0.14,
  },

  diagonale_165k: {
    raceId: 'diagonale_165k',
    title: 'Rythme de Mafate',
    mood: 'Percussions syncopées réunionnaises',
    bpm: 136,
    rootMidi: 50, // D3
    scale: DORIAN,
    chords: [
      [0, 2, 4],
      [3, 5, 7],
      [0, 2, 4],
      [6, 8, 10],
    ],
    melody: [
      7, null, 11, 9, 12, null, 11, 7,
      10, 12, null, 14, 12, 10, 9, null,
      7, 9, 11, null, 14, 12, 11, 9,
      13, null, 11, 9, 7, null, 9, null,
    ],
    bass: [0, null, 4, 0, null, 2, 4, null, 0, null, 4, 0, 6, null, 4, null],
    kickSteps: [0, 3, 6, 10, 12, 14],
    snareSteps: [2, 5, 9, 13, 15],
    hatSteps: [0, 1, 3, 4, 6, 7, 9, 10, 12, 13, 15],
    leadTimbre: 'tropical_marimba',
    padFilterHz: 1120,
    delaySeconds: 0.24,
    swing: 0.11,
  },

  utmb_171k: {
    raceId: 'utmb_171k',
    title: 'Sommet du Monde',
    mood: 'Cuivres épiques & ostinato du Mont-Blanc',
    bpm: 129,
    rootMidi: 48, // C3
    scale: NATURAL_MINOR,
    chords: [
      [0, 2, 4],
      [5, 7, 9],
      [2, 4, 6],
      [6, 8, 10],
    ],
    melody: [
      7, null, 11, null, 14, null, 12, 11,
      12, null, 14, 16, 14, null, null, null,
      16, null, 18, 16, 14, null, 12, 11,
      13, null, 14, 16, 14, null, 11, null,
    ],
    bass: [0, 0, 0, 4, 0, 0, 4, 2, 0, 0, 0, 4, 0, 4, 7, 4],
    kickSteps: [0, 2, 4, 6, 8, 10, 12, 14],
    snareSteps: [4, 10, 12, 15],
    hatSteps: [0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14],
    leadTimbre: 'epic_brass',
    padFilterHz: 1480,
    delaySeconds: 0.32,
    swing: 0.0,
  },
  kilometre_vertical_5k: {
    raceId: 'kilometre_vertical_5k',
    title: 'Souffle Vertical',
    mood: 'Impulsion rythmique ascendante face à la pente',
    bpm: 142,
    rootMidi: 50, // D3
    scale: DORIAN,
    chords: [
      [0, 2, 4],
      [3, 5, 7],
      [4, 6, 8],
      [6, 8, 10],
    ],
    melody: [
      7, 9, 11, null, 12, 14, 11, null,
      14, 16, 14, 12, 11, null, 9, null,
      11, 12, 14, null, 16, 18, 16, 14,
      18, null, 16, 14, 12, 11, 9, null,
    ],
    bass: [0, 0, 4, 0, 0, 4, 5, 4, 0, 0, 4, 0, 5, 4, 2, 0],
    kickSteps: [0, 2, 4, 6, 8, 10, 12, 14],
    snareSteps: [4, 12, 15],
    hatSteps: [1, 3, 5, 7, 9, 11, 13, 15],
    leadTimbre: 'vertical_pulse',
    padFilterHz: 1620,
    delaySeconds: 0.21,
    swing: 0.0,
  },
  hardrock_100_161k: {
    raceId: 'hardrock_100_161k',
    title: 'Crêtes de San Juan',
    mood: 'Folk des Rocheuses & corde pincée d’altitude',
    bpm: 126,
    rootMidi: 55, // G3
    scale: MIXOLYDIAN,
    chords: [
      [0, 2, 4],
      [6, 8, 10],
      [3, 5, 7],
      [0, 2, 4],
    ],
    melody: [
      7, 9, 11, 9, 14, null, 11, 9,
      13, 11, 9, null, 7, 9, 11, null,
      10, 12, 14, 12, 16, null, 14, 12,
      11, 9, 7, 9, 11, null, 7, null,
    ],
    bass: [0, null, 4, null, 0, 2, 4, null, 0, null, 4, 2, 0, null, 4, 0],
    kickSteps: [0, 3, 6, 8, 11, 14],
    snareSteps: [4, 12],
    hatSteps: [0, 2, 4, 6, 8, 10, 12, 14],
    leadTimbre: 'rockies_banjo',
    padFilterHz: 1380,
    delaySeconds: 0.24,
    swing: 0.06,
  },
  barkley_160k: {
    raceId: 'barkley_160k',
    title: 'Brume de Frozen Head',
    mood: 'Violon sombre des Appalaches & tension mystérieuse',
    bpm: 114,
    rootMidi: 52, // E3
    scale: NATURAL_MINOR,
    chords: [
      [0, 2, 4],
      [5, 7, 9],
      [3, 5, 7],
      [4, 6, 8],
    ],
    melody: [
      7, null, 8, 7, 5, null, 7, null,
      11, 10, 8, null, 7, null, 5, 4,
      7, null, 10, 11, 12, null, 10, 8,
      7, 5, 4, null, 7, null, null, null,
    ],
    bass: [0, null, null, 2, 0, null, 4, null, 0, null, 3, null, 4, 2, 0, null],
    kickSteps: [0, 6, 8, 13],
    snareSteps: [4, 12],
    hatSteps: [2, 6, 10, 14],
    leadTimbre: 'appalachian_fiddle',
    padFilterHz: 980,
    delaySeconds: 0.36,
    swing: 0.04,
  },
  marathon_des_sables_250k: {
    raceId: 'marathon_des_sables_250k',
    title: 'Mirage du Sahara',
    mood: 'Oud du désert & percussions nomades du Maroc',
    bpm: 118,
    rootMidi: 50, // D3
    scale: PHRYGIAN_DOM,
    chords: [
      [0, 2, 4],
      [1, 3, 5],
      [0, 2, 4],
      [6, 8, 10],
    ],
    melody: [
      7, 8, 9, null, 11, 9, 8, 7,
      8, 9, 11, 12, 11, null, 9, 8,
      14, null, 12, 11, 9, 8, 9, 11,
      9, 8, 7, null, 8, 7, 4, null,
    ],
    bass: [0, null, 0, 4, 0, null, 1, null, 0, null, 4, 0, 6, null, 4, 0],
    kickSteps: [0, 3, 6, 8, 10, 14],
    snareSteps: [2, 4, 11, 12, 15],
    hatSteps: [0, 1, 4, 5, 8, 9, 12, 13],
    leadTimbre: 'sahara_oud',
    padFilterHz: 1260,
    delaySeconds: 0.29,
    swing: 0.05,
  },
  tor_des_geants_330k: {
    raceId: 'tor_des_geants_330k',
    title: 'Hymne des Géants',
    mood: 'Violoncelle alpin majestueux du Val d’Aoste',
    bpm: 110,
    rootMidi: 48, // C3
    scale: DORIAN,
    chords: [
      [0, 2, 4],
      [5, 7, 9],
      [3, 5, 7],
      [4, 6, 8],
    ],
    melody: [
      7, null, null, 9, 11, null, 14, null,
      12, null, 11, 9, 7, null, null, null,
      11, null, 14, null, 16, null, 14, 12,
      14, null, 11, 9, 11, null, 7, null,
    ],
    bass: [0, null, 0, null, 4, null, 2, null, 0, null, 4, null, 5, null, 4, null],
    kickSteps: [0, 4, 8, 12, 14],
    snareSteps: [4, 12],
    hatSteps: [0, 2, 6, 8, 10, 14],
    leadTimbre: 'aosta_cello',
    padFilterHz: 1320,
    delaySeconds: 0.35,
    swing: 0.0,
  },
  transpyrenee_866k: {
    raceId: 'transpyrenee_866k',
    title: 'Traversée des Crêtes',
    mood: 'Chalemie pyrénéenne héroïque de mer à mer',
    bpm: 130,
    rootMidi: 57, // A3
    scale: LYDIAN,
    chords: [
      [0, 2, 4],
      [1, 3, 5],
      [4, 6, 8],
      [0, 2, 4],
    ],
    melody: [
      7, null, 9, 11, 14, null, 13, 11,
      14, 16, 14, null, 11, 9, 11, null,
      16, null, 18, 16, 14, 13, 11, 14,
      16, null, 14, 11, 9, null, 7, null,
    ],
    bass: [0, 0, 4, null, 0, 4, 5, null, 0, 0, 4, 2, 0, 4, 7, 4],
    kickSteps: [0, 4, 7, 8, 12, 15],
    snareSteps: [4, 12],
    hatSteps: [0, 2, 4, 6, 8, 10, 12, 14],
    leadTimbre: 'pyrenean_pipe',
    padFilterHz: 1560,
    delaySeconds: 0.27,
    swing: 0.02,
  },
};

export function getTrackForRace(raceId: string): RaceMusicTrack {
  return RACE_MUSIC_TRACKS[raceId] ?? RACE_MUSIC_TRACKS.village_5k;
}

/**
 * Pure scale-degree-to-frequency (Hz) conversion supporting multi-octave offsets.
 */
export function scaleDegreeToFreqHz(
  rootMidi: number,
  scale: readonly number[],
  degree: number,
): number {
  const len = scale.length;
  const oct = Math.floor(degree / len);
  const idx = ((degree % len) + len) % len;
  const midi = rootMidi + oct * 12 + scale[idx];
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Lightweight lookahead Web Audio music sequencer that plays any RaceMusicTrack
 * cleanly with pad, bass, lead voice, stereo-style echo delay, and rhythmic percussion.
 */
export class RaceMusicPlayer {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private delayNode: DelayNode | null = null;
  private delayFeedback: GainNode | null = null;
  private delayFilter: BiquadFilterNode | null = null;

  private activeTrack: RaceMusicTrack | null = null;
  private playing = false;
  private enabled = true;
  private intensity = 0.5; // 0..1 dynamically modulated by effort/progress
  private timerId: ReturnType<typeof setInterval> | null = null;
  private nextStepTime = 0;
  private currentStep = 0; // 0..63 (4 bars of 16 sixteenth-note/eighth-note steps -> here 1 step = 1/8 note? Wait: 16 steps/2 bars = 1/8 note; 32 steps = 4 bars!)

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) {
      this.stopGraph();
    } else if (this.activeTrack && this.ctx) {
      this.start(this.ctx, this.activeTrack.raceId, this.noiseBuf);
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  getActiveTrack(): RaceMusicTrack | null {
    return this.activeTrack;
  }

  setIntensity(intensity01: number) {
    this.intensity = Math.max(0, Math.min(1, intensity01));
    if (this.masterGain && this.ctx && this.playing) {
      const target = 0.145 + this.intensity * 0.055;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.25);
    }
  }

  start(ctx: AudioContext, raceId: string, noiseBuf: AudioBuffer | null) {
    const track = getTrackForRace(raceId);
    const sameTrackPlaying =
      this.playing && this.timerId !== null && this.activeTrack?.raceId === track.raceId;
    this.ctx = ctx;
    this.noiseBuf = noiseBuf;
    this.activeTrack = track;

    if (!this.enabled) return;
    if (sameTrackPlaying) return;

    this.stopGraph();
    this.buildOutputBus(ctx, track);

    this.playing = true;
    this.currentStep = 0;
    this.nextStepTime = ctx.currentTime + 0.06;

    // Schedule notes 180ms ahead every 65ms (drift-free Web Audio lookahead)
    this.timerId = setInterval(() => this.schedulerTick(), 65);
    this.schedulerTick();
  }

  stop() {
    this.stopGraph();
  }

  private stopGraph() {
    this.playing = false;
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.masterGain && this.ctx) {
      try {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setTargetAtTime(0.0001, now, 0.04);
      } catch {
        // Ignore teardown errors
      }
    }
    // Disconnect old bus nodes cleanly after fade or immediately
    const oldMaster = this.masterGain;
    const oldComp = this.compressor;
    const oldDelay = this.delayNode;
    const oldFb = this.delayFeedback;
    const oldDFilter = this.delayFilter;
    this.masterGain = null;
    this.compressor = null;
    this.delayNode = null;
    this.delayFeedback = null;
    this.delayFilter = null;

    if (oldMaster) {
      setTimeout(() => {
        try {
          oldMaster.disconnect();
          oldComp?.disconnect();
          oldDelay?.disconnect();
          oldFb?.disconnect();
          oldDFilter?.disconnect();
        } catch {
          // Ignore
        }
      }, 180);
    }
  }

  private buildOutputBus(ctx: AudioContext, track: RaceMusicTrack) {
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.linearRampToValueAtTime(0.165, now + 0.55);

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-16, now);
    comp.knee.setValueAtTime(14, now);
    comp.ratio.setValueAtTime(3.2, now);
    comp.attack.setValueAtTime(0.01, now);
    comp.release.setValueAtTime(0.18, now);

    // Subtle warm alpine echo send
    const delay = ctx.createDelay(1.0);
    delay.delayTime.setValueAtTime(track.delaySeconds, now);
    const dFilter = ctx.createBiquadFilter();
    dFilter.type = 'lowpass';
    dFilter.frequency.setValueAtTime(1850, now);
    const dFb = ctx.createGain();
    dFb.gain.setValueAtTime(0.24, now);

    delay.connect(dFilter);
    dFilter.connect(dFb);
    dFb.connect(delay);
    dFilter.connect(master);

    master.connect(comp);
    comp.connect(ctx.destination);

    this.masterGain = master;
    this.compressor = comp;
    this.delayNode = delay;
    this.delayFeedback = dFb;
    this.delayFilter = dFilter;
  }

  private schedulerTick() {
    if (!this.playing || !this.ctx || !this.activeTrack || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;

    const track = this.activeTrack;
    const eighthSec = 60 / track.bpm / 2; // 1 step = 1/8 note -> 8 steps per 4/4 bar, 32 steps = 4 bars
    const scheduleAheadSec = 0.2;

    // Catch up cleanly if browser tab was backgrounded
    if (this.nextStepTime < this.ctx.currentTime - 0.35) {
      this.nextStepTime = this.ctx.currentTime + 0.05;
    }

    while (this.nextStepTime < this.ctx.currentTime + scheduleAheadSec) {
      const swingOffset = this.currentStep % 2 === 1 ? eighthSec * track.swing : 0;
      this.scheduleStep(this.currentStep, this.nextStepTime + swingOffset, eighthSec, track);
      this.nextStepTime += eighthSec;
      this.currentStep = (this.currentStep + 1) % 32;
    }
  }

  private scheduleStep(step: number, time: number, stepDur: number, track: RaceMusicTrack) {
    if (!this.ctx || !this.masterGain) return;
    const barIdx = Math.floor(step / 8) % track.chords.length; // 4 bars across 32 eighth-note steps
    const chord = track.chords[barIdx];
    const grooveStep = step % 16;

    // 1. Warm Chord Pad at the start of every 8-step bar
    if (step % 8 === 0) {
      this.triggerPadChord(this.ctx, time, stepDur * 8.15, chord, track);
    }

    // 2. Melodic Lead Voice
    const melodyDeg = track.melody[step % track.melody.length];
    if (melodyDeg !== null && melodyDeg !== undefined) {
      const freq = scaleDegreeToFreqHz(track.rootMidi, track.scale, melodyDeg);
      this.triggerLeadNote(this.ctx, time, stepDur * 1.45, freq, track);
    }

    // 3. Bassline anchored to the active chord root
    const bassOffset = track.bass[grooveStep % track.bass.length];
    if (bassOffset !== null && bassOffset !== undefined) {
      const rootDeg = chord[0] + bassOffset;
      const bassFreq = scaleDegreeToFreqHz(track.rootMidi - 12, track.scale, rootDeg);
      this.triggerBassNote(this.ctx, time, stepDur * 0.92, bassFreq, track);
    }

    // 4. Percussion groove (Kick, Snare/Rim, Brushed Hi-Hat)
    if (track.kickSteps.includes(grooveStep)) {
      this.triggerKick(this.ctx, time, track.leadTimbre === 'epic_brass' ? 0.42 : 0.34);
    }
    if (track.snareSteps.includes(grooveStep)) {
      this.triggerSnare(this.ctx, time, 0.14 + this.intensity * 0.04);
    }
    if (track.hatSteps.includes(grooveStep)) {
      this.triggerHat(this.ctx, time, 0.055 + this.intensity * 0.035);
    }
  }

  private triggerPadChord(
    ctx: AudioContext,
    time: number,
    dur: number,
    chord: readonly number[],
    track: RaceMusicTrack,
  ) {
    if (!this.masterGain) return;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(track.padFilterHz + this.intensity * 320, time);
    filter.Q.setValueAtTime(0.9, time);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(0.11, time + Math.min(0.45, dur * 0.25));
    gain.gain.setValueAtTime(0.095, time + dur * 0.72);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    filter.connect(gain);
    gain.connect(this.masterGain);

    for (let i = 0; i < chord.length; i++) {
      const freq = scaleDegreeToFreqHz(track.rootMidi, track.scale, chord[i]);
      const osc = ctx.createOscillator();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, time);
      osc.detune.setValueAtTime(i === 1 ? 5 : i === 2 ? -5 : 0, time);
      osc.connect(filter);
      osc.start(time);
      osc.stop(time + dur + 0.03);
    }
  }

  private triggerLeadNote(
    ctx: AudioContext,
    time: number,
    dur: number,
    freq: number,
    track: RaceMusicTrack,
  ) {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    let attack = 0.014;
    let peak = 0.16;
    let cutoff = 2400;
    let releaseDur = dur;

    switch (track.leadTimbre) {
      case 'acoustic_pluck':
      case 'guitar_pick':
      case 'canyon_guitar':
        osc.type = 'triangle';
        osc2.type = 'sawtooth';
        osc2.detune.setValueAtTime(4, time);
        cutoff = track.leadTimbre === 'canyon_guitar' ? 2100 : 2600;
        attack = 0.006;
        peak = 0.16;
        releaseDur = Math.min(dur, 0.36);
        break;
      case 'folk_flute':
      case 'festive_flute':
        osc.type = 'sine';
        osc2.type = 'triangle';
        osc2.detune.setValueAtTime(3, time);
        cutoff = 2900;
        attack = 0.035;
        peak = 0.15;
        break;
      case 'alpine_horn':
      case 'epic_brass':
        osc.type = 'sawtooth';
        osc2.type = 'triangle';
        osc2.detune.setValueAtTime(-6, time);
        cutoff = track.leadTimbre === 'epic_brass' ? 1950 : 1550;
        attack = 0.045;
        peak = 0.14;
        break;
      case 'crystal_bell':
        osc.type = 'sine';
        osc2.type = 'sine';
        osc2.frequency.setValueAtTime(freq * 2, time);
        cutoff = 4200;
        attack = 0.005;
        peak = 0.13;
        releaseDur = dur * 1.4;
        break;
      case 'marimba_mallet':
      case 'tropical_marimba':
        osc.type = 'sine';
        osc2.type = 'triangle';
        osc2.frequency.setValueAtTime(freq * 2, time);
        cutoff = 2400;
        attack = 0.004;
        peak = 0.18;
        releaseDur = Math.min(dur, 0.28);
        break;
      case 'celtic_harp':
        osc.type = 'triangle';
        osc2.type = 'sine';
        osc2.frequency.setValueAtTime(freq * 2, time);
        cutoff = 3100;
        attack = 0.006;
        peak = 0.15;
        releaseDur = dur * 1.3;
        break;
      case 'night_synth':
      case 'synth_arp':
      case 'vertical_pulse':
        osc.type = 'sawtooth';
        osc2.type = track.leadTimbre === 'vertical_pulse' ? 'triangle' : 'square';
        osc2.detune.setValueAtTime(track.leadTimbre === 'vertical_pulse' ? 5 : 7, time);
        cutoff = (track.leadTimbre === 'vertical_pulse' ? 2600 : 2200) + this.intensity * 1100;
        attack = 0.006;
        peak = track.leadTimbre === 'vertical_pulse' ? 0.14 : 0.11;
        releaseDur = Math.min(dur, 0.24);
        break;
      case 'rockies_banjo':
      case 'sahara_oud':
        osc.type = 'triangle';
        osc2.type = 'sawtooth';
        osc2.frequency.setValueAtTime(freq * (track.leadTimbre === 'sahara_oud' ? 1.5 : 2), time);
        cutoff = track.leadTimbre === 'sahara_oud' ? 2300 : 3200;
        attack = 0.004;
        peak = 0.16;
        releaseDur = Math.min(dur, track.leadTimbre === 'sahara_oud' ? 0.42 : 0.26);
        break;
      case 'appalachian_fiddle':
      case 'aosta_cello':
        osc.type = 'sawtooth';
        osc2.type = 'triangle';
        osc2.detune.setValueAtTime(track.leadTimbre === 'aosta_cello' ? -4 : 6, time);
        cutoff = track.leadTimbre === 'aosta_cello' ? 1450 : 2150;
        attack = track.leadTimbre === 'aosta_cello' ? 0.055 : 0.032;
        peak = 0.14;
        break;
      case 'pyrenean_pipe':
        osc.type = 'square';
        osc2.type = 'sine';
        osc2.detune.setValueAtTime(4, time);
        cutoff = 2500;
        attack = 0.022;
        peak = 0.12;
        break;
      case 'warm_keys':
      case 'alpine_strings':
      default:
        osc.type = 'triangle';
        osc2.type = 'sine';
        osc2.detune.setValueAtTime(5, time);
        cutoff = 2100;
        attack = 0.03;
        peak = 0.16;
        break;
    }

    osc.frequency.setValueAtTime(freq, time);
    if (
      track.leadTimbre !== 'crystal_bell' &&
      track.leadTimbre !== 'marimba_mallet' &&
      track.leadTimbre !== 'tropical_marimba' &&
      track.leadTimbre !== 'celtic_harp' &&
      track.leadTimbre !== 'rockies_banjo' &&
      track.leadTimbre !== 'sahara_oud'
    ) {
      osc2.frequency.setValueAtTime(freq, time);
    }

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff + this.intensity * 450, time);
    filter.frequency.exponentialRampToValueAtTime(Math.max(480, cutoff * 0.42), time + releaseDur);
    filter.Q.setValueAtTime(1.2, time);

    const osc2Gain = ctx.createGain();
    osc2Gain.gain.setValueAtTime(0.32, time);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(peak, time + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + releaseDur);

    osc.connect(filter);
    osc2.connect(osc2Gain);
    osc2Gain.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    if (this.delayNode) {
      const send = ctx.createGain();
      send.gain.setValueAtTime(0.28, time);
      gain.connect(send);
      send.connect(this.delayNode);
    }

    osc.start(time);
    osc2.start(time);
    osc.stop(time + releaseDur + 0.03);
    osc2.stop(time + releaseDur + 0.03);
  }

  private triggerBassNote(
    ctx: AudioContext,
    time: number,
    dur: number,
    freq: number,
    track: RaceMusicTrack,
  ) {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = track.leadTimbre === 'night_synth' || track.leadTimbre === 'epic_brass' ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(freq, time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(340 + this.intensity * 140, time);
    filter.Q.setValueAtTime(1.0, time);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(0.24, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  private triggerKick(ctx: AudioContext, time: number, volume: number) {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.11);
    gain.gain.setValueAtTime(volume, time);
    gain.gain.exponentialRampToValueAtTime(0.0008, time + 0.15);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(time);
    osc.stop(time + 0.16);
  }

  private triggerSnare(ctx: AudioContext, time: number, volume: number) {
    if (!this.masterGain || !this.noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1650, time);
    bp.Q.setValueAtTime(1.1, time);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, time);
    gain.gain.exponentialRampToValueAtTime(0.0008, time + 0.11);
    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.masterGain);
    src.start(time, Math.random() * 0.6, 0.12);
  }

  private triggerHat(ctx: AudioContext, time: number, volume: number) {
    if (!this.masterGain || !this.noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(6200, time);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, time);
    gain.gain.exponentialRampToValueAtTime(0.0006, time + 0.045);
    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.masterGain);
    src.start(time, Math.random() * 0.6, 0.055);
  }
}
