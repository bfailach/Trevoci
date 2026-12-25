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

export const ingredients = () => ({ where: draw(PLACES), what: draw(EVENTS), manner: draw(MANNERS) });
