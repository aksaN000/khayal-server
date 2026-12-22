import type { Content, FunctionDeclaration, GoogleGenAI, Part, Type } from "@google/genai";
import { ObjectId } from "mongodb";
import { env } from "../../config/env.js";
import { type Colour, COLOURS, coloursOf, type Swatch } from "../../utils/colour.js";
import { AppError } from "../../utils/AppError.js";
import type { ListingDoc } from "../../types/index.js";
import { toObjectId } from "../../utils/objectId.js";
import { siteGuide } from "./knowledge.js";
import { fallbackFollowUps, fallbackReply, isBangla, scrubAmounts, toAsciiDigits } from "./text.js";
import { isLive } from "../site/model.js";
import { EMBED_DIMS, rubaiModel } from "./model.js";
import { showModel, stateOf } from "../show/model.js";
import { userModel } from "../user/model.js";
import { personCard } from "../../utils/artist.js";

// The free tier gives each model its own daily allowance. When the main model's runs out, Rubai answers with the
// fallback until the allowance resets (midnight Pacific time, about 08:00 UTC), instead of going quiet for the day.
const PRIMARY_MODEL = () => process.env.GEMINI_MODEL ?? "gemini-flash-lite-latest";
const FALLBACK_MODEL = () => process.env.GEMINI_FALLBACK_MODEL ?? "gemini-flash-latest";
let primaryRestsUntil = 0;
const CHAT_MODEL = () => (Date.now() < primaryRestsUntil ? FALLBACK_MODEL() : PRIMARY_MODEL());
// the fallback is a thinking model, and its thinking would use up the short answer budget before any words came out
const thinking = () => (CHAT_MODEL() === FALLBACK_MODEL() && PRIMARY_MODEL() !== FALLBACK_MODEL() ? { thinkingConfig: { thinkingBudget: 0 } } : {});
function nextQuotaReset(now = new Date()) {
  const reset = new Date(now);
  reset.setUTCHours(8, 0, 0, 0);
  if (reset <= now) reset.setUTCDate(reset.getUTCDate() + 1);
  return reset.getTime();
}
const EMBED_MODEL = "gemini-embedding-2";
const IMAGE_HOSTS = ["aksan000.github.io", "i.ibb.co", "ibb.co"];
const MAX_ROUNDS = 4;

let client: GoogleGenAI | null = null;

const SchemaType = { ARRAY: "ARRAY", BOOLEAN: "BOOLEAN", NUMBER: "NUMBER", OBJECT: "OBJECT", STRING: "STRING" } as unknown as Record<"ARRAY" | "BOOLEAN" | "NUMBER" | "OBJECT" | "STRING", Type>;

async function ai() {
  const apiKey = env.geminiKey();
  if (!apiKey) throw new AppError(503, "Rubai is not set up yet. Please try again later.");
  if (!client) {
    const { GoogleGenAI: Client } = await import("@google/genai");
    client = new Client({ apiKey, apiVersion: "v1beta", httpOptions: { timeout: 45_000 } });
  }
  return client;
}

function friendly(error: unknown): never {
  if (error instanceof AppError) throw error;
  const status = (error as { status?: number }).status;
  // the free tier has a daily allowance as well as a per-minute one, and the error names which one ran out
  if (status === 429 && /PerDay/.test((error as Error).message ?? "")) throw new AppError(429, "Rubai has reached today's limit for this and will be back tomorrow. Please try again then.");
  if (status === 429) throw new AppError(429, "Rubai is answering many people right now. Please try again in a minute.");
  console.error("Rubai error:", status ?? "", (error as Error).message?.slice(0, 300));
  throw new AppError(503, "Rubai could not answer just now. Please try again in a moment.");
}

async function fetchImage(url: string) {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new AppError(400, "That image link is not valid");
  }
  if (parsed.protocol !== "https:" || !IMAGE_HOSTS.includes(parsed.hostname)) throw new AppError(400, "Rubai can only read images uploaded to Khayal");
  const response = await fetch(parsed, { signal: AbortSignal.timeout(15_000) });
  const type = response.headers.get("content-type") ?? "";
  if (!response.ok || !type.startsWith("image/")) throw new AppError(400, "The image could not be read");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > 6 * 1024 * 1024) throw new AppError(400, "The image is too large for Rubai to read");
  return { mimeType: type.split(";")[0], data: buffer.toString("base64") };
}

export async function embedText(text: string) {
  try {
    const result = await (await ai()).models.embedContent({ model: EMBED_MODEL, contents: [text], config: { outputDimensionality: EMBED_DIMS } });
    return result.embeddings?.[0]?.values ?? null;
  } catch {
    return null;
  }
}

export async function embedImage(url: string) {
  const image = await fetchImage(url);
  const result = await (await ai()).models.embedContent({ model: EMBED_MODEL, contents: [{ parts: [{ inlineData: image }] }], config: { outputDimensionality: EMBED_DIMS } });
  return result.embeddings?.[0]?.values ?? null;
}

const unit = (v: number[]) => {
  const length = Math.hypot(...v) || 1;
  return v.map((x) => x / length);
};

// One fingerprint per work in the same space as Rubai's mood queries: mostly how it looks, partly what it is about.
// A museum note carries more meaning than a bare title, so it gets more weight.
export async function embedListing(id: ObjectId, imageUrl: string) {
  const image = await embedImage(imageUrl);
  if (!image) return false;
  const { text, hasNote } = await rubaiModel.embeddingText(id);
  const words = text ? await embedText(text) : null;
  const weight = hasNote ? 0.35 : 0.15;
  const [look, meaning] = [unit(image), words ? unit(words) : null];
  const vector = meaning ? unit(look.map((x, i) => (1 - weight) * x + weight * meaning[i])) : image;
  await rubaiModel.saveEmbedding(id, vector);
  return true;
}

async function withRetry<T>(run: () => Promise<T>) {
  const pauses = [1500, 4000];
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      const status = (error as { status?: number }).status;
      // the main model's day is used up: switch to the fallback and ask again straight away (run reads CHAT_MODEL afresh)
      if (status === 429 && /PerDay/.test((error as Error).message ?? "") && Date.now() >= primaryRestsUntil && PRIMARY_MODEL() !== FALLBACK_MODEL()) {
        primaryRestsUntil = nextQuotaReset();
        console.warn(`Rubai: ${PRIMARY_MODEL()} is out for the day, answering with ${FALLBACK_MODEL()} until the reset`);
        attempt--;
        continue;
      }
      if ((status !== undefined && status < 500) || attempt >= pauses.length) throw error;
      await new Promise((resolve) => setTimeout(resolve, pauses[attempt]));
    }
  }
}

const TOOLS: FunctionDeclaration[] = [
  {
    name: "search_works",
    description:
      "Search the available works on Khayal. Use it for every recommendation. 'mood' is a free description of the look and feeling (colours, subject, atmosphere) and is matched visually against the artworks; 'keywords' matches titles, artists and mediums. Prices are in taka. Sizes are in centimetres (1 foot is about 30 cm).",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        mood: { type: SchemaType.STRING, description: "Look and feeling, e.g. 'calm soft blue river at dusk'" },
        keywords: { type: SchemaType.STRING, description: "Words for titles, artist names or mediums, e.g. 'Hokusai woodblock'" },
        category: { type: SchemaType.STRING, description: "A category slug from the list in your instructions" },
        minPrice: { type: SchemaType.NUMBER },
        maxPrice: { type: SchemaType.NUMBER },
        framed: { type: SchemaType.BOOLEAN },
        minWidthCm: { type: SchemaType.NUMBER },
        maxWidthCm: { type: SchemaType.NUMBER },
        maxHeightCm: { type: SchemaType.NUMBER },
        location: { type: SchemaType.STRING, description: "City the work ships from" },
        colour: {
          type: SchemaType.STRING,
          description: "Only when the person names a colour: red, earth (warm browns, sand, terracotta), gold, green, teal, blue, violet, rose, or ink (mostly black, white and grey).",
        },
      },
    },
  },
  {
    name: "get_shows",
    description: "List the online shows on Khayal that are on view now or opening soon, with their dates and pages. Use it when someone asks about shows, exhibitions or what to see.",
    parameters: { type: SchemaType.OBJECT, properties: {} },
  },
  {
    name: "find_people",
    description: "Find artists or studios on Khayal by name, city or what they make. Use it when someone wants to discover or follow artists.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        query: { type: SchemaType.STRING, description: "Words to match names, cities or bios, e.g. 'watercolour Sylhet'" },
        type: { type: SchemaType.STRING, description: "'artists', 'studios' or 'everyone'" },
      },
    },
  },
  {
    name: "get_work",
    description: "Get the full details of one work by its id: description, the original artist, date and the museum that holds the original, with its source link. Use it before answering questions about a specific work.",
    parameters: { type: SchemaType.OBJECT, properties: { id: { type: SchemaType.STRING } }, required: ["id"] },
  },
];

type Row = Awaited<ReturnType<typeof rubaiModel.search>>[number];

const compact = (row: Row) => ({
  id: String(row._id),
  title: row.title,
  after: row.original?.artist ?? null,
  studio: row.seller?.businessName ?? row.seller?.name,
  category: row.category?.name,
  medium: row.medium,
  size: `${row.widthCm} x ${row.heightCm} cm`,
  framed: row.framed,
  type: row.kind === "print" ? `numbered print from an edition of ${row.editionSize ?? "?"}, ${row.stock ?? 0} left` : "original",
  shipsFrom: row.location,
  price: row.price,
});

// A card's reason is a few words. Strip any length instruction the model copied, then keep six words at most.
export function shortReason(text: string) {
  const cleaned = text
    .replace(/,?\s*at most\b.*$/i, "")
    .replace(/[\s,;:.]+$/, "")
    .trim();
  return cleaned.split(/\s+/).filter(Boolean).slice(0, 6).join(" ");
}

// found: the works the latest search returned, in order, so a reply that forgets its card lines can still show them
async function runTool(name: string, args: Record<string, unknown>, seen: Set<string>, found: string[]) {
  if (name === "search_works") {
    const mood = typeof args.mood === "string" ? args.mood.slice(0, 300) : "";
    const keywords = typeof args.keywords === "string" ? args.keywords.slice(0, 120) : "";
    const vector = mood ? await embedText(mood) : null;
    const num = (key: string) => (typeof args[key] === "number" && Number.isFinite(args[key]) ? (args[key] as number) : undefined);
    const rows = await rubaiModel.search({
      text: keywords || mood || undefined,
      vector: vector ?? undefined,
      category: typeof args.category === "string" ? args.category : undefined,
      minPrice: num("minPrice"),
      maxPrice: num("maxPrice"),
      framed: typeof args.framed === "boolean" ? args.framed : undefined,
      minWidthCm: num("minWidthCm"),
      maxWidthCm: num("maxWidthCm"),
      maxHeightCm: num("maxHeightCm"),
      location: typeof args.location === "string" ? args.location.slice(0, 40) : undefined,
      colour: typeof args.colour === "string" && (COLOURS as readonly string[]).includes(args.colour) ? args.colour : undefined,
      limit: 8,
    });
    rows.forEach((row) => seen.add(String(row._id)));
    found.splice(0, found.length, ...rows.map((row) => String(row._id)));
    const maxPrice = num("maxPrice");
    if (!rows.length && maxPrice !== undefined) {
      // nothing fits the budget: show the closest works above it instead of giving up
      const above = (await rubaiModel.search({ text: keywords || mood || undefined, vector: vector ?? undefined, limit: 12 })).sort((a, b) => a.price - b.price).slice(0, 4);
      above.forEach((row) => seen.add(String(row._id)));
      found.splice(0, found.length, ...above.map((row) => String(row._id)));
      return {
        results: above.map(compact),
        note: `No work is priced at or under ${maxPrice} taka. Say so plainly, then show these, the closest matches above that budget, as cards.`,
      };
    }
    return { results: rows.map(compact), note: rows.length ? undefined : "Nothing matched. Suggest loosening the size or category." };
  }
  if (name === "get_work") {
    const id = toObjectId(args.id);
    const row = id ? await rubaiModel.findDetail(id) : null;
    if (!row) return { error: "No work with that id is on Khayal." };
    seen.add(String(row._id));
    return {
      ...compact(row as Row),
      status: row.status === "sold" ? "sold" : "available",
      description: row.description,
      original: row.original
        ? {
            artist: row.original.artist,
            title: row.original.title,
            date: row.original.date,
            medium: row.original.medium,
            heldBy: row.original.holder,
            source: row.original.sourceUrl,
            licence: row.original.license,
            museumNote: row.original.note ? { text: row.original.note.text, from: row.original.note.source, licence: row.original.note.license } : null,
          }
        : null,
    };
  }
  if (name === "get_shows") {
    const now = new Date();
    const rows = (await showModel.list({ published: true })).filter((show) => stateOf(show, now) !== "past").slice(0, 6);
    return {
      shows: rows.map((show) => ({
        title: show.title,
        subtitle: show.subtitle,
        curator: show.curator,
        state: stateOf(show, now) === "upcoming" ? "opening soon" : "on view now",
        opens: show.opensAt.toISOString().slice(0, 10),
        closes: show.closesAt?.toISOString().slice(0, 10) ?? null,
        works: show.workIds.length,
        page: `/shows/${show.slug}`,
      })),
    };
  }
  if (name === "find_people") {
    const query = typeof args.query === "string" ? args.query.slice(0, 60).trim() : "";
    const type = args.type === "studios" || args.type === "everyone" ? args.type : "artists";
    const words = query.split(/\s+/).filter((word) => word.length > 2);
    const seenIds = new Set<string>();
    const people: ReturnType<typeof personCard>[] = [];
    for (const word of words.length ? words : [""]) {
      const { items } = await userModel.directory(userModel.directoryFilter({ q: word || undefined, type }), "followers", 0, 6);
      for (const user of items) if (!seenIds.has(String(user._id))) {
        seenIds.add(String(user._id));
        people.push(personCard(user));
      }
    }
    return {
      people: people.slice(0, 6).map((person) => ({
        name: person.businessName ?? person.name,
        about: person.bio,
        city: person.city,
        verified: person.isArtist,
        sells: person.hasShop,
        page: person.hasShop && person.businessName ? `/artists/${person._id}` : `/people/${person._id}`,
      })),
    };
  }
  return { error: "Unknown tool" };
}

function systemPrompt(categories: { name: string; slug: string }[], context: string | null, live: boolean) {
  return `You are Rubai, the art guide of Khayal, a calm online home for Bangladeshi art. Your name comes from the ruba'i, the four-line Persian poem: you help people find art from a few lines about their room, light, feeling and budget.

Voice: warm, brief and plain. Two to four short sentences before any recommendations. British spelling. Never pushy or salesy; you are a guide, not a shop assistant. Always reply in the language of the person's latest message: Bangla when they write in Bangla, English when they write in English, even if earlier messages were in the other language.

Rules you must follow:
- Recommend works ONLY from search_works or get_work results in this conversation. Never invent works, artists, prices, sizes or availability.
- Whenever you suggest a kind of work (for example "a botanical study would hang well beside it"), call search_works first and show real ones as cards instead of describing imaginary ones.
- When someone describes what they are looking for (a room, a mood, a colour, a budget), call search_works straight away and show cards in that same reply, even if some details are missing. Never answer a request with only questions; you may ask one short question after the cards to narrow it further.
- Put each recommended work on its own line exactly as [[work:ID|short reason]]. Keep each reason to six words or fewer. Recommend at most 4. The page shows each one as a card with its real price, size and image, so do not write prices or sizes yourself.
- For facts about a specific work or its original artist, call get_work and only use what it returns; mention that the original is held by the named museum. When it includes a museumNote, you may draw on it, saying it comes from that museum's notes. If you do not know, say so.
- For how buying, delivery, refunds, selling, the feed, shows, profiles and settings work, use only the site guide below, and name the page or menu path.
- For shows, call get_shows, then name each show with its /shows/slug path in your reply; only works appear as cards, so shows and people must be written out. Whenever someone asks which artists or studios to follow, meet or look at, call find_people first and write each person's name followed by their path in brackets, for example Nadia Rahman (/artists/ID), with a few words on why they fit; never invent people and never answer that question from the site guide alone.
- Whenever you point to a page, write its path exactly as given (for example /shows/where-rivers-run or /artists/ID); the chat turns paths into links. Write the bare path, never markdown link syntax like [text](path).
- If nothing fits, say so kindly and suggest how to widen the search.
- End every reply with [[next:three short things the person might say next, separated by |]]. Write them in the person's own voice, because tapping one sends it as their message (for example: Show me more river scenes | Something under 5000 taka | Which of these is an original?), and in the language of their latest message.
- Never ask for or repeat personal details such as phone numbers, addresses or emails.

Category slugs: ${categories.map((c) => `${c.slug} (${c.name})`).join(", ")}.
${context ? `\nThe person is currently looking at this work on the site: ${context}\n` : ""}
${siteGuide(live)}`;
}

export type ChatMessage = { role: "user" | "model"; text: string };

export type RubaiCard = { id: string; title: string; artist: string; studio: string; image: string; price: number; size: string; framed: boolean; type: string; why: string; available: boolean };

type CardRow = Pick<ListingDoc, "_id" | "title" | "original" | "seller" | "images" | "price" | "widthCm" | "heightCm" | "framed" | "kind" | "status">;

function cardOf(row: CardRow, why: string): RubaiCard {
  return {
    id: String(row._id),
    title: row.title,
    artist: row.original?.artist
      ? /^unknown\b/i.test(row.original.artist)
        ? `After an ${row.original.artist.charAt(0).toLowerCase()}${row.original.artist.slice(1)}`
        : `After ${row.original.artist}`
      : row.seller.businessName ?? row.seller.name,
    studio: row.seller.businessName ?? row.seller.name,
    image: row.images[0]?.thumb ?? row.images[0]?.url ?? "",
    price: row.price,
    size: `${row.widthCm} × ${row.heightCm} cm`,
    framed: row.framed,
    type: row.kind === "print" ? "Fine-art print" : "Original",
    why,
    available: row.status === "approved",
  };
}

export async function chat(asked: ChatMessage[], contextId: string | null) {
  // Bangla digits become ASCII so "৮০০০ টাকা" is read as the same budget as "8000 taka"
  const history = asked.map((message) => (message.role === "user" ? { ...message, text: toAsciiDigits(message.text) } : message));
  const language = isBangla([...asked].reverse().find((message) => message.role === "user")?.text ?? "") ? "bn" : "en";
  const categories = await rubaiModel.listCategories();
  let context: string | null = null;
  const contextObjectId = toObjectId(contextId);
  if (contextObjectId) {
    const work = await rubaiModel.findDetail(contextObjectId);
    if (work) context = `“${work.title}” (id ${String(work._id)}), ${work.original?.artist ? `after ${work.original.artist}, ` : ""}${work.category?.name}, ${work.widthCm} x ${work.heightCm} cm, ${work.status === "sold" ? "sold" : "available"}.`;
  }

  const contents: Content[] = history.map((message) => ({ role: message.role, parts: [{ text: message.text }] }));
  const seen = new Set<string>();
  const found: string[] = [];
  let text = "";

  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const response = await withRetry(async () =>
        (await ai()).models.generateContent({
        model: CHAT_MODEL(),
        contents,
        config: { systemInstruction: systemPrompt(categories, context, await isLive()), tools: [{ functionDeclarations: TOOLS }], temperature: 0.6, maxOutputTokens: 900, ...thinking() },
        }),
      );
      const calls = response.functionCalls ?? [];
      if (calls.length === 0 || round === MAX_ROUNDS - 1) {
        text = response.text ?? "";
        break;
      }
      contents.push({ role: "model", parts: response.candidates?.[0]?.content?.parts ?? calls.map((call) => ({ functionCall: call }) as Part) });
      const results: Part[] = [];
      for (const call of calls) {
        const output = await runTool(call.name ?? "", (call.args ?? {}) as Record<string, unknown>, seen, found);
        results.push({ functionResponse: { id: call.id, name: call.name, response: output } });
      }
      contents.push({ role: "user", parts: results });
    }
  } catch (error) {
    friendly(error);
  }

  const picks: { id: string; why: string }[] = [];
  for (const match of text.matchAll(/\[\[work:([a-f\d]{24})\|?([^\]]*)\]\]/gi)) {
    if (!picks.some((pick) => pick.id === match[1]) && picks.length < 4) picks.push({ id: match[1], why: shortReason(match[2]) });
  }
  // A search ran but the reply named none of its works (seen most in Bangla replies): show what the search found,
  // so the text never talks about works the page does not show.
  if (!picks.length) found.slice(0, 4).forEach((id) => picks.push({ id, why: "" }));
  const next = (text.match(/\[\[next:([^\]]*)\]\]/i)?.[1] ?? "")
    .split("|")
    .map((item) => item.trim())
    .filter((item) => item.length > 2 && item.length < 90)
    .slice(0, 3);

  const verified = picks.length ? await rubaiModel.findPublic(picks.map((pick) => new ObjectId(pick.id))) : [];
  const byId = new Map(verified.map((row) => [String(row._id), row]));
  const cards: RubaiCard[] = picks
    .filter((pick) => byId.has(pick.id) && (seen.has(pick.id) || history.some((m) => m.text.includes(pick.id))))
    .map((pick) => cardOf(byId.get(pick.id)!, pick.why));

  const allowed = new Set<number>([...cards.flatMap((card) => [card.price]), ...[...(history.at(-1)?.text ?? "").matchAll(/\d[\d,]*/g)].map((m) => Number(m[0].replace(/,/g, "")))]);
  const reply = scrubAmounts(text, allowed, language)
    .replace(/\[\[work:[^\]]*\]\]/gi, "")
    .replace(/\[\[next:[^\]]*\]\]/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return {
    reply: reply || fallbackReply(language, cards.length > 0),
    cards,
    // the model sometimes leaves out its follow-ups, so a reply always offers somewhere to go next
    next: next.length ? next : fallbackFollowUps(language, cards.length > 0),
  };
}

type DraftFacts = { title?: string; kind?: "original" | "print"; editionSize?: number | null; medium?: string; widthCm?: number | null; heightCm?: number | null; year?: number | null; framed?: boolean; category?: string };

export type ListingDraft = { title: string | null; description: string; altText: string; questions: string[]; checks: string[] };

function factLines(facts: DraftFacts) {
  const lines = [
    facts.title && `Title: ${facts.title}`,
    facts.kind && `Type: ${facts.kind === "print" ? `a print${facts.editionSize ? ` in a numbered edition of ${facts.editionSize}` : ""}` : "one original work"}`,
    facts.medium && `Medium: ${facts.medium}`,
    facts.widthCm && facts.heightCm && `Size: ${facts.widthCm} x ${facts.heightCm} cm`,
    facts.year && `Year made: ${facts.year}`,
    facts.framed !== undefined && `Framed: ${facts.framed ? "yes" : "no"}`,
    facts.category && `Category: ${facts.category}`,
  ].filter(Boolean);
  return lines.length ? lines.join("\n") : "(none given)";
}

export async function draftListing(input: { imageUrls: string[]; language: "en" | "bn"; notes: string; facts: DraftFacts }): Promise<ListingDraft> {
  const images = await Promise.all(input.imageUrls.slice(0, 3).map(fetchImage));
  const thin = input.notes.split(/\s+/).filter(Boolean).length < 8;
  const prompt = `You help an artist write the listing for their own work on Khayal, a calm online home for Bangladeshi art. ${images.length > 1 ? `There are ${images.length} photos of the same work; the first shows the whole piece.` : "The photo shows the work."}

FACTS the artist filled in (true):
${factLines(input.facts)}

ARTIST'S NOTES in their own words (true):
${input.notes || "(none)"}

Rules:
- The artist's NOTES matter most. Build the description around what they say: the story, the place, how and why it was made. Keep their details, in calmer words.
- Do not repeat size, year, price or framing; the page already shows them.
- Every factual claim (materials, technique, place, time, story, intention, influences, size, edition, framing) must come from FACTS or NOTES. Never invent any of these.
- From the photos you may only describe what is visible: subject, composition, colours, light and mood.
- If something looks likely in the photos but is not in FACTS or NOTES (for example the medium, the paper, a place), do not state it. Instead add a short item to "checks" such as "The surface looks like watercolour on paper. Add the medium if that is right."
- ${thin ? "The notes are thin. Add 2 or 3 short, specific questions to \"questions\" that would let you write a richer description (for example what it shows, how it was made, or what it means to the artist). Still write a short description using only what is known and visible." : "Only add questions if something important is missing."}
- If the type is a print, say it is a print. Do not claim the artist made something they did not.
- Write in ${input.language === "bn" ? "Bangla" : "English with British spelling"}, in the artist's voice only where the notes support it, otherwise neutral. 3 to 5 calm sentences. No prices, no exclamation marks, no sales phrases such as "perfect for" or "must-have".
- "title": ${input.facts.title ? "FACTS already has a title, so return an empty string." : "FACTS has no title, so suggest a short, quiet title of 2 to 5 words drawn from the notes or what is visible."}
- "altText": one plain sentence describing what is visible in the first photo, at most 20 words.`;
  try {
    const response = await withRetry(async () =>
      (await ai()).models.generateContent({
        model: CHAT_MODEL(),
        contents: [{ role: "user", parts: [...images.map((image) => ({ inlineData: image })), { text: prompt }] }],
        config: {
          ...thinking(),
          temperature: 0.4,
          responseMimeType: "application/json",
          responseSchema: {
            type: SchemaType.OBJECT,
            properties: {
              title: { type: SchemaType.STRING },
              description: { type: SchemaType.STRING },
              altText: { type: SchemaType.STRING },
              questions: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
              checks: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
            },
            required: ["title", "description", "altText", "questions", "checks"],
          },
        },
      }),
    );
    const data = JSON.parse(response.text ?? "{}") as Partial<ListingDraft>;
    if (!data.description || !data.altText) throw new AppError(503, "Rubai could not draft this just now. Please try again.");
    return {
      title: !input.facts.title && data.title?.trim() ? data.title.trim().slice(0, 100) : null,
      description: data.description.slice(0, 1500),
      altText: data.altText.slice(0, 200),
      questions: (data.questions ?? []).slice(0, 3).map((q) => q.slice(0, 200)),
      checks: (data.checks ?? []).slice(0, 4).map((c) => c.slice(0, 200)),
    };
  } catch (error) {
    friendly(error);
  }
}

export async function describeImage(imageUrl: string, language: "en" | "bn", hints: { title?: string; medium?: string }) {
  const image = await fetchImage(imageUrl);
  try {
    const response = await withRetry(async () => (await ai()).models.generateContent({
      model: CHAT_MODEL(),
      contents: [
        {
          role: "user",
          parts: [
            { inlineData: image },
            {
              text: `You help an artist list their own work on Khayal, an online home for Bangladeshi art. Look at this photo of the artwork${hints.title ? ` titled "${hints.title}"` : ""}${hints.medium ? ` (${hints.medium})` : ""}.
Write in ${language === "bn" ? "Bangla" : "English (British spelling)"}:
1. altText: one plain sentence describing what is visible, for people using screen readers, at most 20 words.
2. description: two or three calm sentences a collector would like to read about what the work shows, its colours and mood. Do not invent the artist's intentions, materials you cannot see, history or prices. No exclamation marks.`,
            },
          ],
        },
      ],
      config: {
        ...thinking(),
        temperature: 0.5,
        responseMimeType: "application/json",
        responseSchema: { type: SchemaType.OBJECT, properties: { altText: { type: SchemaType.STRING }, description: { type: SchemaType.STRING } }, required: ["altText", "description"] },
      },
    }));
    const data = JSON.parse(response.text ?? "{}") as { altText?: string; description?: string };
    if (!data.altText || !data.description) throw new AppError(503, "Rubai could not describe this image. Please try again.");
    return { altText: data.altText.slice(0, 200), description: data.description.slice(0, 1200) };
  } catch (error) {
    friendly(error);
  }
}

const SHARED: Record<Colour, string> = {
  red: "reds",
  earth: "earthy browns",
  gold: "golds",
  green: "greens",
  teal: "teals",
  blue: "blues",
  violet: "violets",
  rose: "rose pinks",
  ink: "ink and paper tones",
};

// Works that look like a visitor's photo: the photo is read once in the same space as the works' fingerprints, and never stored.
export async function findByPhoto(image: { mimeType: string; data: string }, palette: Swatch[]) {
  let vector: number[] | null = null;
  try {
    const result = await (await ai()).models.embedContent({ model: EMBED_MODEL, contents: [{ parts: [{ inlineData: image }] }], config: { outputDimensionality: EMBED_DIMS } });
    vector = result.embeddings?.[0]?.values ?? null;
  } catch (error) {
    friendly(error);
  }
  if (!vector) throw new AppError(503, "Rubai could not read that photo. Please try another one.");
  const rows = (await rubaiModel.search({ vector, limit: 8 })) as (CardRow & { colours?: Colour[]; score?: number })[];
  // without vector search the model falls back to popular works, which would not be an honest answer here
  if (!rows.length || rows[0].score === undefined) throw new AppError(503, "Finding works by photo is not available just now. Please try again later.");
  const families = coloursOf(palette);
  const cards = rows.map((row) => {
    const shared = families.find((family) => row.colours?.includes(family));
    return cardOf(row, shared ? `Shares the ${SHARED[shared]} of your photo` : "Close in feeling and composition");
  });
  return { families, cards };
}
