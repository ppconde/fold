export const en = {
  shell: {
    menu: 'Menu',
    close: 'Close',
    nav: { home: 'Home', library: 'Library', about: 'About' },
    language: 'Language',
    languageNames: { en: 'English', pt: 'Português' }
  },
  titles: {
    home: 'Fold',
    library: 'Library · Fold',
    about: 'About · Fold',
    model: (name: string) => `${name} · Fold`,
    notFound: 'Page not found · Fold'
  },
  errors: {
    pageNotFound: 'Page not found',
    modelNotFound: 'Model not found',
    modelUnreadable: "This model couldn't be read",
    checkConnection: 'Check your connection and try again.',
    browseLibrary: 'Browse the library'
  },
  home: {
    lede: 'Choose an origami and follow it fold by fold, turning the paper in 3D as you go.',
    start: 'start folding',
    modelLabel: (name: string) => `${name} in paper, drifting slowly. Tap anywhere to unfold it and start folding.`
  },
  library: {
    title: 'Library',
    models: 'Models',
    difficulty: { easy: 'Easy', medium: 'Medium', hard: 'Hard' },
    search: 'Search folds',
    category: 'Category',
    categories: {
      all: 'All',
      animals: 'Animals',
      flowers: 'Flowers',
      objects: 'Objects',
      figures: 'Figures',
      bases: 'Bases'
    },
    level: 'Difficulty',
    noMatch: 'No folds match.',
    clear: 'Clear filters',
    pages: 'Pages',
    page: (n: number) => `Page ${n}`
  },
  about: {
    title: 'About',
    intro: 'Fold teaches origami with a 3D model you can turn in your hands and the crease pattern for every step.',
    howTo:
      'Press next to watch each fold, drag the slider to go at your own pace, and turn the paper to see it from any side.',
    credits: 'Credits',
    creditFold: 'Models use the FOLD file format by Erik Demaine and others.',
    creditFonts: 'Shippori Mincho, Instrument Sans and Zen Kurenaido, under the SIL Open Font License.',
    licence:
      '© 2026 Pedro Conde. All rights reserved. The code, models and paper patterns may not be copied, redistributed or used to train AI systems without permission.'
  },
  papers: {
    plain: 'Plain',
    ichimatsu: 'Ichimatsu',
    shippo: 'Shippō',
    asanoha: 'Asanoha',
    stripes: 'Hand-drawn stripes',
    'mame-shibori': 'Mame shibori',
    'same-komon': 'Same komon',
    'shippo-hanabishi': 'Shippō hanabishi',
    hanabishi: 'Hanabishi lattice',
    ajiro: 'Ajiro weave',
    'wavy-cords': 'Wavy cords',
    kusari: 'Kusari stripes',
    'sakura-komon': 'Sakura komon',
    ume: 'Ume',
    cho: 'Chō (butterflies)',
    ine: 'Ine (rice)',
    'tatewaku-kumo': 'Tatewaku kumo',
    ryusui: 'Ryūsui',
    seigaiha: 'Seigaiha',
    sayagata: 'Sayagata'
  } as Record<string, string>,
  player: {
    firstInstruction: 'Start with your sheet of paper, colored side up.',
    stepOf: (n: number, total: number) => `Step ${n} · ${total}`,
    count: (n: number, total: number) => `${n}/${total}`,
    goToStep: 'Go to step',
    instructions: 'Instructions',
    hideSteps: 'hide steps',
    showSteps: 'show steps',
    reverseFold: 'reverse fold',
    how: 'Moves',
    creases: 'Creases',
    howSteps: [
      "Open the two layers a little. The folded edge in yellow is the one you'll turn inside out",
      'Push the folded edge in at the line: it flips and goes in between the layers',
      'Close and flatten. The folded edge now points the other way: the flap is inside out'
    ],
    insideOut: "The flap turns inside out and goes in between the body's layers.",
    howStepsOutside: [
      "Open the flap's two layers a little. The folded edge in yellow is the one you'll turn inside out",
      'Fold the layers back along the line, round the outside: the folded edge flips and wraps over the body',
      'Close and flatten. The flap now wraps round the outside, inside out'
    ],
    wrapsOut: 'The flap turns inside out and wraps round the outside of the body.',
    help: {
      link: 'help',
      open: 'How to use',
      marks: 'The marks',
      mountain: 'Mountain fold: the paper folds away from you along the line',
      valley: 'Valley fold: the paper folds towards you',
      push: 'Push the folded edge in here',
      tip: 'Where the tip goes',
      edge: "The folded edge you'll turn inside out in a reverse fold",
      buttons: 'The buttons',
      speed: 'Playback speed',
      view: 'The 3D view',
      keys: 'Keys: ← and → step back and on, space plays the step again, R fits the paper back in view.'
    },
    stageLabel: '3D view of the paper. Drag to turn it, pinch or scroll to zoom.',
    noWebgl: "The 3D view isn't available on this device. Follow the crease pattern and instructions instead.",
    stageFailed: "The 3D view didn't load. Follow the crease pattern and instructions instead.",
    tryAgain: 'Try again',
    startOver: 'Start over',
    previous: 'Previous step',
    replay: 'Replay step',
    next: 'Next step',
    speed: (s: number) => `Speed ${s}×`,
    resetView: 'Reset view',
    foldProgress: 'Fold progress',
    percentFolded: (n: number) => `${n}% folded`,
    paper: 'Paper',
    paperIs: (name: string) => `Paper: ${name}`,
    done: 'Done',
    isComplete: (name: string) => `${name} is complete.`,
    diagramTitle: (active: number) =>
      `Crease pattern${active ? `, ${active} crease${active === 1 ? '' : 's'} highlighted for this step` : ''}`
  }
};

export type Dictionary = typeof en;
