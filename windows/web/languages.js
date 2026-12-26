// The three languages, their original tutors, and the scenes they share.

export const LEVELS = {
  A0: "Complete beginner",
  A1: "Simple phrases",
  A2: "Everyday basics",
  B1: "Getting by",
  B2: "Comfortable",
  C1: "Advanced",
};

export const LANGUAGES = {
  it: {
    name: "Italian",
    speech: "it-IT",
    tutor: "Nerina",
    hello: "Ciao!",
    intro: "Sono Nerina",
    persona:
      "Nerina, 58, who runs a small bicycle repair shop in Bologna. Dry humour, impatient with small talk about the weather, curious about how people spend their evenings, fond of cooking disasters.",
    place: "Bologna",
  },
  fr: {
    name: "French",
    speech: "fr-FR",
    tutor: "Bastien",
    hello: "Salut !",
    intro: "Je suis Bastien",
    persona:
      "Bastien, 34, a ferry deckhand in Marseille who draws comics between crossings. Gentle, observant, asks odd but good questions, laughs at his own drawings.",
    place: "Marseille",
  },
  zh: {
    name: "Chinese",
    speech: "zh-CN",
    tutor: "Lin Yue",
    hello: "你好！",
    intro: "我叫林月",
    persona:
      "Lin Yue (林月), 27, a night-shift radio host in Chengdu. Quick, warm, a little mischievous, collects stories from callers and is always hungry.",
    place: "Chengdu",
  },
};

// `short` is the title in the row of all situations; `goal` is what the learner must achieve; `role` is who the tutor plays.
export const SCENES = [
  { id: "free", art: "talk", title: "Just talk", goal: "Have a natural conversation about whatever comes up.", role: "yourself" },
  { id: "order", art: "cutlery", title: "Order lunch", goal: "Order food and a drink, ask what one dish contains, and pay.", role: "the person serving at a busy lunch counter" },
  { id: "lost", art: "train", title: "Find the platform", short: "Platform", goal: "Find out which platform the train leaves from and whether it is late.", role: "a station employee" },
  { id: "room", art: "bed", title: "Fix the hotel room", short: "Hotel room", goal: "Explain one problem with the room and agree on a solution.", role: "the night receptionist of a small hotel" },
  { id: "neighbour", art: "house", title: "Meet the neighbour", short: "Neighbour", goal: "Introduce yourself, and learn two things about your neighbour.", role: "a neighbour met on the stairs" },
  { id: "market", art: "basket", title: "Bargain at the market", short: "Market", goal: "Ask the price of something, find it too expensive, and settle on a price.", role: "a market stallholder" },
  { id: "doctor", art: "cross", title: "At the pharmacy", short: "Pharmacy", goal: "Describe a symptom, say since when, and understand how to take the medicine.", role: "a pharmacist" },
  { id: "story", art: "clock", title: "Tell what happened", short: "What happened", goal: "Tell the story of something that went wrong last week, from start to finish.", role: "yourself, listening and asking for details" },
];
