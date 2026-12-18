export type SeedStudio = {
  key: string;
  ownerEmail?: string;
  name: string;
  ownerName?: string;
  businessName: string;
  city: string;
  bio: string;
  ownerBio?: string;
  categories: string[];
};

export const SEED_STUDIOS: SeedStudio[] = [
  {
    key: "nodi",
    name: "Nodi Print Studio",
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
    categories: ["landscapes", "watercolour", "still-life", "abstract-and-modern", "portraits", "everyday-life"],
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
  },
];
