export type SeedStudio = {
  key: string;
  ownerEmail?: string;
  name: string;
  ownerName?: string;
  businessName: string | null;
  city: string;
  bio: string;
  ownerBio?: string;
  categories: string[];
  team?: { email: string; role: string; days: number }[];
  roles?: { key: string; name: string; permissions: ("works" | "orders" | "messages" | "posts" | "shows" | "team" | "settings")[]; showOnPage: boolean }[];
  ownerSells?: { statement: string; category: string; works: number };
};

export const SEED_STUDIOS: SeedStudio[] = [
  {
    key: "nodi",
    name: "Nodi Print Studio",
    roles: [{ key: "printmaker", name: "Printmaker", permissions: ["works", "orders"], showOnPage: true }],
    team: [{ email: "demo.nadia@khayal.art", role: "printmaker", days: 150 }],
    ownerName: "Rumana Akhter",
    ownerBio: "I trained as a printmaker at the Faculty of Fine Art in Dhaka and started Nodi in a rented room near the river. I still check every proof myself before it is signed.",
    businessName: "Nodi Print Studio",
    city: "Dhaka",
    bio: "A small print room near the Buriganga. We make archival prints of public-domain treasures from South Asia: miniatures, textiles, maps and river scenes.",
    categories: ["miniature-painting", "textile-art", "rivers-and-boats", "maps-and-charts", "architecture-and-cities", "photography"],
  },
  {
    key: "shilpa",
    name: "Shilpa Archive Press",
    ownerName: "Imran Chowdhury",
    ownerBio: "Paper conservator turned printer. I spend most days matching colour against museum scans and choosing paper, and the rest framing in our Chattogram workshop.",
    businessName: "Shilpa Archive Press",
    city: "Chattogram",
    bio: "We print Japanese woodblocks, botanical plates and bird studies on cotton rag paper, framed by hand in our Chattogram workshop.",
    categories: ["woodblock-prints", "botanical", "birds-and-animals", "night-and-moonlight", "decorative-art"],
  },
  {
    key: "alo",
    name: "Alo Fine Art Prints",
    ownerName: "Sadia Islam",
    ownerBio: "I paint small watercolours of the tea hills on weekends and run Alo during the week. Light is what I look for, in my own work and in every print we make.",
    businessName: "Alo Fine Art Prints",
    city: "Sylhet",
    bio: "Light is our subject. Landscapes, watercolours, still lifes and the early modern painters, printed with care in Sylhet.",
    categories: ["landscapes", "still-life", "abstract-and-modern", "portraits", "everyday-life"],
  },
  {
    key: "rong",
    ownerEmail: "demo.artist@khayal.art",
    name: "Rong Atelier",
    businessName: "Rong Atelier",
    city: "Rajshahi",
    bio: "Calligraphy, pattern and drawing. We print the quiet arts of the page, from Persian verse to pencil studies.",
    ownerBio: "I learned calligraphy from my grandfather in Rajshahi and still practise every morning before the studio opens. Reed pens, black ink and a great deal of spoiled paper.",
    categories: ["calligraphy", "pattern-and-tiles", "drawing-and-sketch"],
    ownerSells: {
      statement: "My own calligraphy, apart from the family studio: small editions of verses I write in the mornings, each one signed and numbered by hand.",
      category: "calligraphy",
      works: 4,
    },
    team: [
      { email: "tanvir.artist@sample.khayal.art", role: "artist", days: 30 },
      { email: "sumaiya.artist@sample.khayal.art", role: "artist", days: 24 },
      { email: "rokeya.artist@sample.khayal.art", role: "artist", days: 60 },
      { email: "arif.applicant@sample.khayal.art", role: "manager", days: 90 },
    ],
  },
  {
    key: "nadia",
    ownerEmail: "demo.nadia@khayal.art",
    name: "Nadia Rahman",
    ownerName: "Nadia Rahman",
    businessName: null,
    city: "Dhaka",
    bio: "I make small editions of hand-finished watercolour prints after public-domain masters, and sell them under my own name from a corner of my flat in Mohammadpur.",
    ownerBio: "Watercolourist and printer. I learned by copying the old watercolour masters, and now I print and hand-finish small editions of their work, one sheet at a time.",
    categories: ["watercolour"],
  },
];
