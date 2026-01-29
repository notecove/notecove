#!/usr/bin/env node
/**
 * Generate manifest.json for blob emoji pack from SVG files
 *
 * This script:
 * 1. Scans the blob emoji directory for SVG files
 * 2. Generates shortcodes from filenames
 * 3. Creates a manifest.json file
 */

const fs = require('fs');
const path = require('path');

const EMOJI_DIR = path.join(__dirname, '../packages/desktop/public/emojis/blob-emoji');
const OUTPUT_FILE = path.join(EMOJI_DIR, 'manifest.json');

// Category mapping based on common keywords
const CATEGORY_KEYWORDS = {
  smileys: [
    'face',
    'smile',
    'grin',
    'laugh',
    'wink',
    'kiss',
    'love',
    'heart',
    'happy',
    'sad',
    'angry',
    'cry',
    'tear',
    'joy',
    'thinking',
    'surprised',
    'neutral',
  ],
  people: [
    'person',
    'man',
    'woman',
    'child',
    'baby',
    'adult',
    'elder',
    'boy',
    'girl',
    'family',
    'couple',
    'dancing',
    'gesturing',
    'bowing',
    'facepalming',
    'shrugging',
    'pouting',
    'frowning',
    'haircut',
    'massage',
    'walking',
    'running',
    'standing',
    'kneeling',
    'astronaut',
    'artist',
    'cook',
    'construction',
    'detective',
    'elf',
    'firefighter',
    'guard',
    'judge',
    'mechanic',
    'office',
    'pilot',
    'police',
    'scientist',
    'singer',
    'student',
    'teacher',
    'technologist',
  ],
  animals: [
    'animal',
    'dog',
    'cat',
    'mouse',
    'hamster',
    'rabbit',
    'fox',
    'bear',
    'panda',
    'koala',
    'tiger',
    'lion',
    'cow',
    'pig',
    'frog',
    'monkey',
    'chicken',
    'penguin',
    'bird',
    'duck',
    'eagle',
    'owl',
    'bat',
    'wolf',
    'horse',
    'unicorn',
    'zebra',
    'deer',
    'bison',
    'ox',
    'buffalo',
    'camel',
    'llama',
    'giraffe',
    'elephant',
    'mammoth',
    'rhinoceros',
    'hippopotamus',
    'kangaroo',
    'badger',
    'beaver',
    'otter',
    'sloth',
    'skunk',
    'cockroach',
    'beetle',
    'butterfly',
    'snail',
    'bug',
    'ant',
    'bee',
    'ladybug',
    'cricket',
    'spider',
    'scorpion',
    'mosquito',
    'microbe',
    'snake',
    'lizard',
    'turtle',
    'crocodile',
    'dinosaur',
    'dragon',
    'whale',
    'dolphin',
    'seal',
    'fish',
    'shark',
    'octopus',
    'crab',
    'lobster',
    'shrimp',
    'squid',
    'oyster',
  ],
  food: [
    'food',
    'fruit',
    'vegetable',
    'pizza',
    'burger',
    'sandwich',
    'taco',
    'burrito',
    'salad',
    'pasta',
    'rice',
    'bread',
    'cheese',
    'meat',
    'bacon',
    'steak',
    'poultry',
    'egg',
    'milk',
    'ice cream',
    'cake',
    'cupcake',
    'pie',
    'cookie',
    'chocolate',
    'candy',
    'lollipop',
    'honey',
    'coffee',
    'tea',
    'beverage',
    'drink',
    'beer',
    'wine',
    'cocktail',
    'juice',
    'bubble tea',
    'apple',
    'banana',
    'grapes',
    'strawberry',
    'watermelon',
    'orange',
    'lemon',
    'lime',
    'cherry',
    'peach',
    'mango',
    'pineapple',
    'coconut',
    'kiwi',
    'tomato',
    'eggplant',
    'avocado',
    'broccoli',
    'cucumber',
    'pepper',
    'carrot',
    'corn',
    'potato',
    'blueberries',
  ],
  activities: [
    'sport',
    'ball',
    'soccer',
    'basketball',
    'football',
    'baseball',
    'tennis',
    'volleyball',
    'rugby',
    'golf',
    'cricket',
    'hockey',
    'field hockey',
    'ice hockey',
    'lacrosse',
    'table tennis',
    'badminton',
    'boxing',
    'martial arts',
    'wrestling',
    'fencing',
    'skier',
    'snowboarder',
    'skater',
    'surfer',
    'swimmer',
    'weight lifter',
    'cyclist',
    'mountain biker',
    'racing',
    'trophy',
    'medal',
    'award',
    'goal',
    'flag',
    'game',
    'dice',
    'chess',
    'puzzle',
    'arts',
    'music',
    'guitar',
    'violin',
    'drum',
    'saxophone',
    'trumpet',
    'accordion',
    'microphone',
    'headphones',
    'performing arts',
    'ballet',
    'dancing',
    'singing',
  ],
  travel: [
    'car',
    'taxi',
    'bus',
    'train',
    'airplane',
    'rocket',
    'helicopter',
    'ship',
    'boat',
    'ferry',
    'sailboat',
    'speedboat',
    'bicycle',
    'scooter',
    'skateboard',
    'motorcycle',
    'tractor',
    'truck',
    'delivery',
    'police car',
    'ambulance',
    'fire engine',
    'station',
    'traffic',
    'construction',
    'fuel',
    'parking',
    'motorway',
    'railway',
    'monorail',
    'mountain railway',
    'tram',
    'aerial',
    'suspension',
    'mountain',
    'volcano',
    'camping',
    'tent',
    'sunrise',
    'sunset',
    'cityscape',
    'night',
    'bridge',
    'ferris wheel',
    'carousel',
    'fountain',
    'umbrella',
    'beach',
    'desert',
    'island',
    'national park',
    'stadium',
    'classical building',
    'building',
    'houses',
    'house',
    'hut',
    'castle',
    'wedding',
    'tokyo tower',
    'statue of liberty',
    'church',
    'mosque',
    'synagogue',
    'kaaba',
    'shinto',
    'elevator',
  ],
  objects: [
    'watch',
    'phone',
    'computer',
    'keyboard',
    'mouse',
    'trackball',
    'printer',
    'camera',
    'video',
    'film',
    'television',
    'radio',
    'videocassette',
    'magnifying',
    'microscope',
    'telescope',
    'satellite',
    'light bulb',
    'flashlight',
    'candle',
    'fire',
    'flame',
    'bomb',
    'firecracker',
    'sparkler',
    'fireworks',
    'balloon',
    'party',
    'confetti',
    'tanabata',
    'dolls',
    'doll',
    'crystal ball',
    'nazar',
    'joystick',
    'teddy bear',
    'framed',
    'thread',
    'sewing',
    'knot',
    'yarn',
    'safety pin',
    'broom',
    'basket',
    'roll',
    'soap',
    'sponge',
    'bucket',
    'toilet',
    'shower',
    'bathtub',
    'razor',
    'lotion',
    'pill',
    'syringe',
    'thermometer',
    'plunger',
    'door',
    'bed',
    'couch',
    'chair',
    'toilet',
    'bathtub',
    'razor',
    'lotion',
    'safety',
    'axe',
    'wrench',
    'screwdriver',
    'nut',
    'gear',
    'clamp',
    'carpentry saw',
    'hammer',
    'pick',
    'crossed swords',
    'shield',
    'bow',
    'boomerang',
    'coin',
    'money',
    'dollar',
    'yen',
    'euro',
    'pound',
    'bank',
    'credit card',
    'receipt',
    'chart',
    'envelope',
    'incoming',
    'outgoing',
    'package',
    'mailbox',
    'postbox',
    'ballot',
    'pencil',
    'pen',
    'paintbrush',
    'crayon',
    'memo',
    'briefcase',
    'file',
    'folder',
    'calendar',
    'cardboard',
    'card',
    'pushpin',
    'paperclip',
    'link',
    'scissors',
    'lock',
    'key',
    'newspaper',
    'book',
    'bookmark',
    'label',
    'scroll',
  ],
  symbols: [
    'red',
    'orange',
    'yellow',
    'green',
    'blue',
    'purple',
    'brown',
    'black',
    'white',
    'circle',
    'square',
    'triangle',
    'diamond',
    'star',
    'sparkle',
    'collision',
    'speech',
    'thought',
    'zzz',
    'dash',
    'sweat',
    'drops',
    'droplet',
    'wave',
    'hole',
    'bomb',
    'heart',
    'love',
    'broken',
    'mending',
    'sparkling',
    'beating',
    'growing',
    'revolving',
    'two hearts',
    'letter',
    'kiss',
    'ring',
    'gem',
    'bouquet',
    'flower',
    'blossom',
    'rose',
    'wilted',
    'hibiscus',
    'cherry',
    'lotus',
    'ribbon',
    'wrapped',
    'hundred',
    'anger',
    'anger symbol',
    'dizzy',
    'speech balloon',
    'left',
    'right',
    'exclamation',
    'question',
    'white exclamation',
    'white question',
    'double exclamation',
    'interrobang',
    'warning',
    'children crossing',
    'no entry',
    'prohibited',
    'bicycle',
    'no smoking',
    'no littering',
    'non-potable',
    'no pedestrians',
    'no mobile',
    'under eighteen',
    'radioactive',
    'biohazard',
    'up',
    'down',
    'left',
    'right',
    'arrow',
    'play',
    'pause',
    'stop',
    'eject',
    'fast forward',
    'fast reverse',
    'next track',
    'last track',
    'play or pause',
    'reverse',
    'shuffle',
    'repeat',
    'loop',
    'clock',
  ],
  flags: ['flag', 'waving', 'crossed', 'black', 'white', 'rainbow', 'transgender', 'pirate'],
};

/**
 * Determine category for emoji based on filename keywords
 */
function determineCategory(filename) {
  const lowerFilename = filename.toLowerCase();

  for (const [category, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
    for (const keyword of keywords) {
      if (lowerFilename.includes(keyword)) {
        return category;
      }
    }
  }

  // Default category
  return 'other';
}

/**
 * Convert filename to shortcode
 * e.g., "accordion.svg" → "blobaccordion"
 * e.g., "anatomical heart.svg" → "blobanatomical_heart"
 * e.g., "emoji_u1f600.svg" → "blob1f600"
 */
function filenameToShortcode(filename) {
  // Remove .svg extension
  let name = filename.replace(/\.svg$/i, '');

  // Skip skin tone variants for now (they'll be handled separately if needed)
  if (name.includes('skin tone')) {
    return null;
  }

  // Handle Unicode codepoint format (emoji_u1f600)
  if (name.startsWith('emoji_u')) {
    const codepoint = name.replace('emoji_u', '');
    return `blob${codepoint}`;
  }

  // Convert descriptive name to shortcode
  // Replace spaces with underscores, remove special chars
  name = name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '') // Remove special characters
    .replace(/\s+/g, '_') // Replace spaces with underscore
    .replace(/_+/g, '_') // Collapse multiple underscores
    .replace(/^_|_$/g, ''); // Trim underscores from start/end

  return `blob${name}`;
}

/**
 * Generate tags for search
 */
function generateTags(filename, shortcode) {
  const tags = [];

  // Add filename words as tags
  const words = filename
    .replace(/\.svg$/i, '')
    .toLowerCase()
    .split(/[\s-_]+/)
    .filter((word) => word.length > 2 && word !== 'skin' && word !== 'tone');

  tags.push(...words);

  // Add shortcode without blob prefix
  const shortcodeWithoutBlob = shortcode.replace(/^blob/, '');
  if (shortcodeWithoutBlob !== shortcode) {
    tags.push(shortcodeWithoutBlob);
  }

  // Remove duplicates
  return [...new Set(tags)];
}

/**
 * Main function to generate manifest
 */
function generateManifest() {
  console.log(`Scanning ${EMOJI_DIR} for SVG files...`);

  // Read all files in the directory
  const files = fs.readdirSync(EMOJI_DIR);
  const svgFiles = files.filter((f) => f.endsWith('.svg'));

  console.log(`Found ${svgFiles.length} SVG files`);

  // Process each file
  const emojis = [];
  let skipped = 0;

  for (const filename of svgFiles) {
    const shortcode = filenameToShortcode(filename);

    // Skip skin tone variants (handled separately)
    if (!shortcode) {
      skipped++;
      continue;
    }

    const category = determineCategory(filename);
    const tags = generateTags(filename, shortcode);

    emojis.push({
      shortcode,
      filename,
      category,
      tags,
      animated: false, // SVG files are not animated by default
    });
  }

  console.log(`Processed ${emojis.length} emojis`);
  console.log(`Skipped ${skipped} skin tone variants`);

  // Create manifest
  const manifest = {
    id: 'blob-emoji',
    name: 'Blob Emoji',
    version: '1.0.0',
    author: 'C1710/blobmoji',
    license: 'Apache 2.0 / OFL 1.1',
    source: 'https://github.com/C1710/blobmoji',
    format: 'svg',
    emojis: emojis.sort((a, b) => a.shortcode.localeCompare(b.shortcode)),
  };

  // Write manifest file
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(manifest, null, 2));
  console.log(`\nManifest written to ${OUTPUT_FILE}`);
  console.log(`\nCategory breakdown:`);

  // Show category stats
  const categoryCounts = {};
  for (const emoji of emojis) {
    categoryCounts[emoji.category] = (categoryCounts[emoji.category] || 0) + 1;
  }

  for (const [category, count] of Object.entries(categoryCounts).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${category}: ${count}`);
  }
}

// Run the script
try {
  generateManifest();
  console.log('\n✅ Manifest generation complete!');
} catch (error) {
  console.error('❌ Error generating manifest:', error);
  process.exit(1);
}
