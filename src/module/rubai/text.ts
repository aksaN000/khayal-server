// Plain text helpers for Rubai's chat, kept apart from the model calls so they can be tested on their own.

const BANGLA_DIGITS = "০১২৩৪৫৬৭৮৯";

// "৮০০০ টাকা" becomes "8000 টাকা", so a Bangla budget reaches the search as the same number an English one does
export const toAsciiDigits = (text: string) => text.replace(/[০-৯]/g, (digit) => String(BANGLA_DIGITS.indexOf(digit)));

export const isBangla = (text: string) => /[\u0980-\u09FF]/.test(text);

// an amount of money written in a reply, in either language: ৳4,300 / Tk 4300 / 4300 taka / ৪৩০০ টাকা
const AMOUNT = /(?:৳|tk\.?|bdt|taka|টাকা)\s?([\d০-৯][\d০-৯,]*)|([\d০-৯][\d০-৯,]{2,})\s?(?:৳|tk\b|bdt|taka|টাকা)/gi;

// Any amount the model writes that is neither a shown card's price nor one the person wrote becomes "the listed price",
// so a reply can never state a price the cards contradict.
export function scrubAmounts(text: string, allowed: Set<number>, language: "bn" | "en") {
  return text.replace(AMOUNT, (whole, a, b) => {
    const value = Number(toAsciiDigits(String(a ?? b)).replace(/,/g, ""));
    return allowed.has(value) ? whole : language === "bn" ? "তালিকার দাম" : "the listed price";
  });
}

// Follow-ups are written as the person would say them, because tapping one sends it as their message.
const FOLLOW_UPS = {
  en: { works: ["Show me more like these", "Something smaller", "Only originals, please"], none: ["Find a work for my room", "How do custom pieces work?", "What is on show now?"] },
  bn: { works: ["এরকম আরও দেখাও", "আরেকটু ছোট কিছু দেখাও", "শুধু মূল কাজগুলো দেখাও"], none: ["আমার ঘরের জন্য একটা কাজ খুঁজে দাও", "কাস্টম কাজ কীভাবে হয়?", "এখন কোন প্রদর্শনী চলছে?"] },
};

export const fallbackFollowUps = (language: "bn" | "en", withWorks: boolean) => FOLLOW_UPS[language][withWorks ? "works" : "none"];

export const fallbackReply = (language: "bn" | "en", withWorks: boolean) =>
  language === "bn"
    ? withWorks
      ? "আপনার জন্য কয়েকটি কাজ।"
      : "এর উত্তর খুঁজে পেলাম না। আরেকটু বলবেন?"
    : withWorks
      ? "Here are a few works that fit."
      : "I could not find an answer to that. Could you tell me a little more?";
