import type {
  EquipmentItem,
  MentalStatKey,
  PhysicalStatKey,
  RaceDefinition,
  TerrainType,
} from './types';

export const MENTAL_META: Record<MentalStatKey, { label: string; hint: string }> = {
  concentre: {
    label: 'Concentré / réfléchi',
    hint: 'Meilleure gestion de l’effort et trajectoires propres',
  },
  content: {
    label: 'Content / positif',
    hint: 'Réduit la perte de rythme en montée et fatigue',
  },
  impulsif: {
    label: 'Impulsif / spontané',
    hint: 'Démarrages et dépassements plus vifs',
  },
};

export const PHYSICAL_META: Record<PhysicalStatKey, { label: string; hint: string }> = {
  endurant: {
    label: 'Endurant',
    hint: 'Cardio solide, idéal sur les longues courses régulières',
  },
  resistant: {
    label: 'Résistant',
    hint: 'Sprints rapides puissants, moins économe à rythme constant',
  },
  recuperation: {
    label: 'Récupération',
    hint: 'Regagne plus vite de l’énergie en marchant ou en s’hydratant',
  },
};

export const TERRAIN_META: Record<
  TerrainType,
  { label: string; short: string; color: string; accent: string; textColor: string }
> = {
  foret: {
    label: 'Forêt',
    short: 'FOR',
    color: '#3f5a38',
    accent: '#63804d',
    textColor: '#ffffff',
  },
  route: {
    label: 'Route',
    short: 'RTE',
    color: '#4b5258',
    accent: '#717a82',
    textColor: '#ffffff',
  },
  roche: {
    label: 'Roche',
    short: 'ROC',
    color: '#736c63',
    accent: '#9c9387',
    textColor: '#ffffff',
  },
  neige: {
    label: 'Neige',
    short: 'NEI',
    color: '#c9d7e0',
    accent: '#eef4f8',
    textColor: '#11171a',
  },
  montee: {
    label: 'Montée',
    short: 'MON',
    color: '#8f5d3e',
    accent: '#b87f57',
    textColor: '#ffffff',
  },
  descente: {
    label: 'Descente',
    short: 'DES',
    color: '#466a78',
    accent: '#6a94a3',
    textColor: '#ffffff',
  },
  plaine: {
    label: 'Plaine',
    short: 'PLA',
    color: '#6e7c44',
    accent: '#95a55c',
    textColor: '#ffffff',
  },
};

export const MENTAL_MAX_TOTAL = 20;
export const PHYSICAL_MAX_TOTAL = 20;
export const TERRAIN_MAX_TOTAL = 60;
export const STAT_MAX_SINGLE = 20;
export const STARTING_MONEY = 100;
export const TICKET_SELL_PRICE = 10;
export const AD_REWARD_MONEY = 25;

export const EQUIPMENT_CATALOG: EquipmentItem[] = [
  // Shoes (80€ -> 400€)
  {
    id: 'shoe_access_80',
    name: 'Strider Access 80',
    category: 'chaussures',
    price: 80,
    description: 'Chaussures polyvalentes pour débuter sur route et sentiers faciles.',
    effectLabel: '+8 % vitesse · +6 % accroche',
    shoeBonus: 0.08,
  },
  {
    id: 'shoe_forest_150',
    name: 'AlpiGrip Trail 150',
    category: 'chaussures',
    price: 150,
    description: 'Crampons multidirectionnels fiables en forêt et terrain gras.',
    effectLabel: '+16 % vitesse · +12 % accroche',
    shoeBonus: 0.16,
  },
  {
    id: 'shoe_carbon_260',
    name: 'Crête Carbon 260',
    category: 'chaussures',
    price: 260,
    description: 'Plaque carbone légère avec amorti longue distance réactif.',
    effectLabel: '+26 % vitesse · +20 % accroche',
    shoeBonus: 0.26,
  },
  {
    id: 'shoe_apex_400',
    name: 'Apex Mont-Blanc Pro',
    category: 'chaussures',
    price: 400,
    description: 'Modèle élite haute montagne pour la roche, la neige et l’ultra.',
    effectLabel: '+38 % vitesse · +30 % accroche',
    shoeBonus: 0.38,
  },

  // Hydration (10€ -> 50€)
  {
    id: 'hydro_flask_250',
    name: 'Flasque 250 ml',
    category: 'hydratation',
    price: 10,
    description: 'Format poche idéal pour les courses courtes de village.',
    effectLabel: '2 gorgées · récup +18 %',
    hydrationCharges: 2,
    hydrationRecovery: 0.18,
  },
  {
    id: 'hydro_flask_500',
    name: 'Flasque 500 ml',
    category: 'hydratation',
    price: 15,
    description: 'Contenance équilibrée pour les sorties de 10 à 25 km.',
    effectLabel: '3 gorgées · récup +28 %',
    hydrationCharges: 3,
    hydrationRecovery: 0.28,
  },
  {
    id: 'hydro_vest_3l',
    name: 'Sac d’hydratation 3L',
    category: 'hydratation',
    price: 40,
    description: 'Gilet stable avec poche eau 3 litres pour les longs trails.',
    effectLabel: '5 gorgées · récup +42 %',
    hydrationCharges: 5,
    hydrationRecovery: 0.42,
  },
  {
    id: 'hydro_vest_5l',
    name: 'Sac d’hydratation 5L',
    category: 'hydratation',
    price: 50,
    description: 'Capacité ultra-trail complète pour enchaîner les cols.',
    effectLabel: '7 gorgées · récup +58 %',
    hydrationCharges: 7,
    hydrationRecovery: 0.58,
  },

  // Nutrition (consumables)
  {
    id: 'nutri_powder',
    name: 'Poudre énergétique',
    category: 'alimentation',
    price: 1,
    description: 'Boisson isotonique douce qui recharge progressivement votre barre.',
    effectLabel: '+18 énergie · petit boost 3s',
    energyRestore: 18,
    boostStrength: 0.12,
    boostDuration: 3.0,
  },
  {
    id: 'nutri_gel',
    name: 'Gel énergétique',
    category: 'alimentation',
    price: 2,
    description: 'Coup de fouet immédiat pour dépasser un peloton ou passer un col.',
    effectLabel: '+34 énergie · fort boost 4,5s',
    energyRestore: 34,
    boostStrength: 0.28,
    boostDuration: 4.5,
  },

  // Accessories
  {
    id: 'acc_headphones',
    name: 'Écouteurs Trail Audio',
    category: 'accessoire',
    price: 150,
    description: 'Maintiennent le rythme et améliorent la concentration en course.',
    effectLabel: 'Concentration +22 % · régularité',
    concentrationBonus: 0.22,
  },
  {
    id: 'acc_gps_watch',
    name: 'Montre GPS Alti',
    category: 'accessoire',
    price: 200,
    description: 'Optimise l’allure et réduit la dépense d’énergie sur tout parcours.',
    effectLabel: 'Efficacité +18 % en course',
    efficiencyBonus: 0.18,
  },
];

export const RACES_CATALOG: RaceDefinition[] = [
  {
    id: 'village_5k',
    name: 'Course du Village',
    region: 'Vallée d’Arve',
    distanceKm: 5,
    elevationGainM: 65,
    elevationLossM: 65,
    baseAltitudeM: 580,
    durationSeconds: 30,
    entryFee: 0,
    requiredTickets: 0,
    botCount: 16,
    prizeMoneyTop1: 65,
    prizeTicketsTop1: 4,
    biome: 'village',
    dominantTerrains: ['route', 'plaine'],
    description: 'Petite course de village conviviale sur route et chemins herbeux, ponctuée de légers faux-plats et d’un pont sur la rivière.',
    imageKey: 'villageRoad',
    prestigeLabel: 'Débutant',
  },
  {
    id: 'forest_12k',
    name: 'Foulée des Sous-Bois',
    region: 'Chartreuse',
    distanceKm: 12,
    elevationGainM: 420,
    elevationLossM: 380,
    baseAltitudeM: 760,
    durationSeconds: 45,
    entryFee: 15,
    requiredTickets: 2,
    botCount: 22,
    prizeMoneyTop1: 110,
    prizeTicketsTop1: 7,
    biome: 'forest',
    dominantTerrains: ['foret', 'plaine', 'montee'],
    description: 'Sentiers souples sous les épicéas, passages boueux, passerelles de torrents et belles côtes forestières.',
    imageKey: 'forestTrail',
    prestigeLabel: 'Régional',
  },
  {
    id: 'cretes_25k',
    name: 'Trail des Crêtes',
    region: 'Bauges',
    distanceKm: 25,
    elevationGainM: 1420,
    elevationLossM: 1390,
    baseAltitudeM: 920,
    durationSeconds: 65,
    entryFee: 35,
    requiredTickets: 6,
    botCount: 28,
    prizeMoneyTop1: 185,
    prizeTicketsTop1: 12,
    biome: 'alpine',
    dominantTerrains: ['montee', 'roche', 'descente'],
    description: 'Une boucle panoramique exigeante où montées soutenues, crêtes rocheuses et descentes rapides s’enchaînent.',
    imageKey: 'heroAlpine',
    prestigeLabel: 'National',
  },
  {
    id: 'glaciers_45k',
    name: 'Skyrace des Glaciers',
    region: 'Vanoise',
    distanceKm: 45,
    elevationGainM: 3150,
    elevationLossM: 2980,
    baseAltitudeM: 1450,
    durationSeconds: 88,
    entryFee: 75,
    requiredTickets: 14,
    botCount: 34,
    prizeMoneyTop1: 290,
    prizeTicketsTop1: 19,
    biome: 'alpine',
    dominantTerrains: ['neige', 'roche', 'montee', 'descente'],
    description: 'Altitude, névés persistants, torrents glaciaires et crêtes granitiques : prévoyez des chaussures solides.',
    imageKey: 'snowGlacier',
    prestigeLabel: 'Élite Alpine',
  },
  {
    id: 'volcans_85k',
    name: 'Ultra des Volcans',
    region: 'Auvergne',
    distanceKm: 85,
    elevationGainM: 4450,
    elevationLossM: 4450,
    baseAltitudeM: 840,
    durationSeconds: 120,
    entryFee: 130,
    requiredTickets: 26,
    botCount: 42,
    prizeMoneyTop1: 420,
    prizeTicketsTop1: 28,
    biome: 'forest',
    dominantTerrains: ['foret', 'montee', 'roche', 'plaine'],
    description: 'Endurance pure à travers forêts profondes, prairies d’altitude, rivières et puys volcaniques exigeants.',
    imageKey: 'forestTrail',
    prestigeLabel: 'Ultra',
  },
  {
    id: 'diagonale_165k',
    name: 'Diagonale des Fous',
    region: 'Île de La Réunion',
    distanceKm: 165,
    elevationGainM: 9980,
    elevationLossM: 9620,
    baseAltitudeM: 650,
    durationSeconds: 155,
    entryFee: 220,
    requiredTickets: 45,
    botCount: 52,
    prizeMoneyTop1: 680,
    prizeTicketsTop1: 40,
    biome: 'alpine',
    dominantTerrains: ['roche', 'montee', 'descente', 'foret'],
    description: 'Un monument mythique d’ultra-trail. Des montées abruptes, ravines et descentes techniques spectaculaires.',
    imageKey: 'heroAlpine',
    prestigeLabel: 'Légende',
  },
  {
    id: 'utmb_171k',
    name: 'UTMB Mont-Blanc',
    region: 'Chamonix · Alpes',
    distanceKm: 171,
    elevationGainM: 10240,
    elevationLossM: 10240,
    baseAltitudeM: 1035,
    durationSeconds: 180,
    entryFee: 320,
    requiredTickets: 70,
    botCount: 64,
    prizeMoneyTop1: 950,
    prizeTicketsTop1: 55,
    biome: 'alpine',
    dominantTerrains: ['neige', 'roche', 'montee', 'descente', 'foret'],
    description: 'Le sommet mondial du trail : 171 km autour du massif du Mont-Blanc face aux grands cols alpins.',
    imageKey: 'snowGlacier',
    prestigeLabel: 'Mondial',
  },
];

export function getEquipmentById(id: string | null | undefined): EquipmentItem | undefined {
  if (!id) return undefined;
  return EQUIPMENT_CATALOG.find((item) => item.id === id);
}

export function getRaceById(id: string | null | undefined): RaceDefinition | undefined {
  if (!id) return undefined;
  return RACES_CATALOG.find((race) => race.id === id);
}

export const BOT_FIRST_NAMES = [
  'Camille', 'Théo', 'Inès', 'Mathis', 'Léa', 'Romain', 'Chloé', 'Lucas',
  'Manon', 'Hugo', 'Emma', 'Julien', 'Sarah', 'Antoine', 'Clémence', 'Nolan',
  'Julie', 'Maxime', 'Laura', 'Paul', 'Zoé', 'Bastien', 'Claire', 'Yanis',
  'Élodie', 'Sébastien', 'Anaïs', 'Kévin', 'Marion', 'Damien', 'Océane', 'Adrien',
];

export const BOT_JERSEY_COLORS = [
  '#2563eb', // Bleu vif
  '#39e628', // Vert fluo
  '#dc2626', // Rouge
  '#facc15', // Jaune
  '#9333ea', // Violet
  '#f97316', // Orange
  '#06b6d4', // Cyan trail
  '#ec4899', // Magenta
  '#10b981', // Émeraude
  '#1d4ed8', // Bleu roi
  '#ef4444', // Rouge corail
  '#84cc16', // Vert citron
];
