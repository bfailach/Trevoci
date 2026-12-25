// The ingredients of a random encounter. A small model left to itself returns to the
// same few ideas, so chance picks the ingredients and the model makes a scene of them.

const PLACES = [
  "a self-service laundry", "a lift that has just stopped", "a bus stop in the rain", "a bakery at closing time",
  "a night train compartment", "a hardware shop", "a park bench", "the waiting room of a vet", "a shared table in a crowded café",
  "a post office queue", "a museum cloakroom", "a bicycle path", "a hairdresser's", "a courtyard with washing lines",
  "a petrol station at night", "a second-hand bookshop", "a campsite", "a ferry deck", "a taxi in traffic", "a supermarket checkout",
  "a street festival", "a beach kiosk", "a flat viewing", "the staircase of an apartment building", "a mobile phone shop",
  "a swimming pool entrance", "an allotment garden", "a lost property office", "an airport baggage belt", "a mountain hut",
];

const EVENTS = [
  "two people have picked up each other's bag", "someone needs a small favour", "something was delivered to the wrong person",
  "a dog has run off", "the card machine does not work", "someone thinks they know you", "there is only one left and two people want it",
  "someone is lost and has the wrong directions", "a key does not fit", "a noise nobody can explain", "someone asks for an honest opinion",
  "a bill is higher than expected", "an invitation comes out of nowhere", "a booking has disappeared", "someone is celebrating and wants company",
  "a phone keeps ringing and is nobody's", "someone needs help carrying something odd", "the timetable has changed", "a rule nobody told you about",
  "something has been spilled", "someone wants to swap places", "a child asks difficult questions", "someone is selling something unusual",
  "a neighbour has a complaint", "a recipe is missing one ingredient", "someone has found something valuable", "a photo has to be taken",
  "someone needs an explanation of how a thing works", "the last bus has gone", "a gift has to be chosen quickly",
];

const MANNERS = [
  "in a hurry", "very talkative", "shy", "suspicious at first", "in an excellent mood", "tired after a long day",
  "formal and polite", "easily distracted", "sure of being right", "embarrassed", "curious about foreigners", "a little hard of hearing",
];

// What can go wrong halfway. The model makes the one that is drawn fit its scene.
const COMPLICATIONS = [
  "the other person has misunderstood something from the start", "what was agreed turns out to be impossible", "the other person suddenly has very little time",
  "something important has been left somewhere else", "the price or the conditions have changed", "a third person has just called and wants something different",
  "it turns out that the learner has the wrong day, place or person", "the other person changes their mind", "something breaks at the worst moment",
  "the other person asks for a favour in return", "somebody else was here first", "the other person admits that they caused the problem",
  "the rain, the noise or a crowd makes the first plan useless", "only half of what is needed is there",
];

// First names for the people met. They suit the voice in which the tutor of the language plays them.
const NAMES = {
  it: ["Ornella", "Ilaria", "Teresa", "Fiamma", "Lucia", "Ginevra", "Marisa", "Noemi", "Carlotta", "Rosanna", "Elide", "Viola"],
  fr: ["Lucien", "Karim", "Théo", "Gaspard", "Yves", "Idriss", "Marius", "Olivier", "Sami", "Étienne", "Bruno", "Noël"],
  zh: ["小雨", "陈静", "王芳", "阿梅", "李娜", "周敏", "小雪", "赵琳", "孙悦", "阿兰", "何洁", "唐宁"],
};

const RETURNS = 0.4; // how often a random encounter is with somebody met before

const decks = new Map();

/** Draws from a shuffled deck, so that nothing returns before everything has been used. */
function draw(all) {
  if (!decks.get(all)?.length) {
    const deck = [...all];
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    decks.set(all, deck);
  }
  return decks.get(all).pop();
}

const pick = (all) => all[Math.floor(Math.random() * all.length)];

/** What to make a scene of. Nobody in `known`, a list of names, is given as a new person. */
export function ingredients(id, known = []) {
  const free = NAMES[id].filter((name) => !known.includes(name));
  return { where: draw(PLACES), what: draw(EVENTS), manner: draw(MANNERS), complication: draw(COMPLICATIONS), name: pick(free.length ? free : NAMES[id]) };
}

/** Sometimes picks somebody met before, but not the person met last if there is a choice. */
export function whoReturns(people, chance = Math.random) {
  if (!people.length || chance() >= RETURNS) return null;
  const last = (person) => person.met.at(-1).at;
  const others = [...people].sort((a, b) => last(a) - last(b)).slice(0, Math.max(1, people.length - 1));
  return others[Math.floor(chance() * others.length)];
}

/** How many answers the learner gives before the complication. */
export const complicationAfter = () => 2 + Math.floor(Math.random() * 2);
